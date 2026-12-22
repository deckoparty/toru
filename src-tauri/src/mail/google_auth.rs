//! Google Desktop OAuth. Only a one-use loopback launch URL crosses the webview boundary.
use super::{gmail::Gmail, Mail, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{sync::Mutex, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::oneshot,
    time::timeout,
};

const SCOPE: &str = "https://www.googleapis.com/auth/gmail.modify";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const CONFIG: &str =
    "Google 데스크톱 OAuth 설정이 올바르지 않아요. 데스크톱 앱용 JSON 파일을 확인하세요.";
const AUTH: &str = "Google 인증에 실패했어요. 앱 설정과 계정 권한을 확인하고 다시 연결하세요.";
const CANCELLED: &str = "Google 로그인을 취소했어요.";
const EXPIRED: &str = "Google 로그인 시간이 지났어요. 다시 시작하세요.";

#[derive(Clone, Copy, PartialEq, Eq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GoogleMode {
    Direct,
    File,
}

pub(super) struct ClientConfig {
    id: String,
    secret: String,
}

// A desktop registration is a public client, not proof of the user's identity.
// The release build supplies only the installed client's two fields, never tokens.
const BUNDLED: Option<&str> = option_env!("TORU_BUNDLED_GOOGLE_DESKTOP");

#[tauri::command]
pub fn google_mode(webview: tauri::Webview) -> Result<GoogleMode> {
    if webview.label() != "main" {
        return Err(AUTH);
    }
    Ok(if ClientConfig::load(&webview)?.is_some() {
        GoogleMode::Direct
    } else {
        GoogleMode::File
    })
}

impl ClientConfig {
    fn load(webview: &tauri::Webview) -> Result<Option<Self>> {
        match (
            std::env::var_os("TORU_GOOGLE_CLIENT_ID"),
            std::env::var_os("TORU_GOOGLE_CLIENT_SECRET"),
        ) {
            (None, None) => Self::resolve(
                crate::google_desktop_config(webview, false)?.as_deref(),
                BUNDLED,
            ),
            (Some(id), Some(secret)) => Self::new(
                id.into_string().map_err(|_| CONFIG)?,
                secret.into_string().map_err(|_| CONFIG)?,
            )
            .map(Some),
            _ => Err("Google 설정 환경 변수 두 개를 함께 지정하거나 모두 해제하세요."),
        }
    }

    fn resolve(local: Option<&[u8]>, bundled: Option<&str>) -> Result<Option<Self>> {
        local
            .or_else(|| bundled.map(str::as_bytes))
            .map(Self::from_json)
            .transpose()
    }

    fn from_json(bytes: &[u8]) -> Result<Self> {
        #[derive(Deserialize)]
        struct Desktop {
            installed: Credentials,
        }
        #[derive(Deserialize)]
        struct Credentials {
            client_id: String,
            client_secret: String,
        }
        let desktop: Desktop = serde_json::from_slice(bytes).map_err(|_| CONFIG)?;
        Self::new(desktop.installed.client_id, desktop.installed.client_secret)
    }

    fn new(id: String, secret: String) -> Result<Self> {
        if !id.ends_with(".apps.googleusercontent.com") || secret.trim().is_empty() {
            return Err(CONFIG);
        }
        Ok(Self { id, secret })
    }

    fn token_form<'a>(&'a self, grant: &[(&'a str, &'a str)]) -> Vec<(&'a str, &'a str)> {
        let mut form = grant.to_vec();
        form.extend([
            ("client_id", self.id.as_str()),
            ("client_secret", self.secret.as_str()),
        ]);
        form
    }

    pub(super) async fn exchange(&self, client: &Client, grant: &[(&str, &str)]) -> Result<Tokens> {
        let form = self.token_form(grant);
        let tokens: Tokens = client
            .post(TOKEN)
            .form(&form)
            .send()
            .await
            .map_err(|_| AUTH)?
            .error_for_status()
            .map_err(|_| AUTH)?
            .json()
            .await
            .map_err(|_| AUTH)?;
        if tokens.access_token.is_empty()
            || !tokens.token_type.eq_ignore_ascii_case("bearer")
            || tokens
                .scope
                .as_ref()
                .is_some_and(|s| !s.split_whitespace().any(|part| part == SCOPE))
        {
            return Err("Gmail 읽기 및 변경 권한에 동의해야 연결할 수 있어요.");
        }
        Ok(tokens)
    }
}

#[derive(Deserialize)]
pub(super) struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_in: u64,
    token_type: String,
    scope: Option<String>,
}

fn random() -> Result<String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| AUTH)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

struct Login {
    state: String,
    verifier: String,
    start: String,
    redirect: String,
    authority: String,
}
impl Login {
    fn new(port: u16) -> Result<Self> {
        let authority = format!("127.0.0.1:{port}");
        Ok(Self {
            state: random()?,
            verifier: random()?,
            start: format!("/start/{}", random()?),
            redirect: format!("http://{authority}/oauth2/callback"),
            authority,
        })
    }
    fn authorize(&self, id: &str) -> Result<Url> {
        let mut url =
            Url::parse("https://accounts.google.com/o/oauth2/v2/auth").map_err(|_| AUTH)?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(self.verifier.as_bytes()));
        url.query_pairs_mut().extend_pairs([
            ("client_id", id),
            ("response_type", "code"),
            ("redirect_uri", &self.redirect),
            ("scope", SCOPE),
            ("state", &self.state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("access_type", "offline"),
            ("prompt", "select_account consent"),
        ]);
        Ok(url)
    }
    fn callback(&self, path: &str) -> Option<Result<String>> {
        let query = path.strip_prefix("/oauth2/callback?")?;
        let params: Vec<_> = reqwest::Url::parse(&format!("{}?{query}", self.redirect))
            .ok()?
            .query_pairs()
            .into_owned()
            .collect();
        let single = |key: &str| {
            let mut values = params.iter().filter(|(name, _)| name == key);
            let value = &values.next()?.1;
            (values.next().is_none() && !value.is_empty()).then_some(value)
        };
        if single("state")? != &self.state {
            return None;
        }
        if params.iter().any(|(name, _)| name == "error") {
            return Some(Err(CANCELLED));
        }
        Some(single("code").cloned().ok_or(AUTH))
    }
}

async fn request(socket: &mut TcpStream, authority: &str) -> Option<String> {
    let mut lines = BufReader::new(socket.take(16384)).lines();
    let line = lines.next_line().await.ok()??;
    let path = line.strip_prefix("GET ")?.strip_suffix(" HTTP/1.1")?;
    let mut valid_host = false;
    while let Some(header) = lines.next_line().await.ok()? {
        if header.is_empty() {
            return valid_host.then(|| path.to_owned());
        }
        let (key, value) = header.split_once(':')?;
        if key.eq_ignore_ascii_case("host") {
            if valid_host || value.trim() != authority {
                return None;
            }
            valid_host = true;
        }
    }
    None
}

async fn reply(socket: &mut TcpStream, status: &str, location: &str, text: &str) {
    let response = format!("HTTP/1.1 {status}\r\n{location}Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{text}", text.len());
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;
}

async fn receive_callback(
    listener: &TcpListener,
    flow: &Login,
    url: &Url,
) -> Result<(TcpStream, Result<String>)> {
    let mut started = false;
    let (mut socket, code) = loop {
        let (mut socket, _) = listener.accept().await.map_err(|_| AUTH)?;
        let Ok(Some(path)) = timeout(
            Duration::from_secs(2),
            request(&mut socket, &flow.authority),
        )
        .await
        else {
            continue;
        };
        if !started && path == flow.start {
            started = true;
            reply(
                &mut socket,
                "302 Found",
                &format!("Location: {url}\r\n"),
                "",
            )
            .await;
        } else if let Some(code) = flow.callback(&path).filter(|_| started) {
            break (socket, code);
        } else {
            reply(&mut socket, "404 Not Found", "", "").await;
        }
    };
    Ok((socket, code))
}

async fn login(
    mail: &Mail,
    launch: tauri::ipc::Channel<String>,
    config: ClientConfig,
) -> Result<u32> {
    let client = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| AUTH)?;
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|_| AUTH)?;
    let flow = Login::new(listener.local_addr().map_err(|_| AUTH)?.port())?;
    let url = flow.authorize(&config.id)?;
    launch
        .send(format!("http://{}{}", flow.authority, flow.start))
        .map_err(|_| CANCELLED)?;
    let (mut socket, code) = receive_callback(&listener, &flow, &url).await?;
    drop(listener);
    let result = async {
        let code = code?;
        let tokens = config
            .exchange(
                &client,
                &[
                    ("grant_type", "authorization_code"),
                    ("code", &code),
                    ("redirect_uri", &flow.redirect),
                    ("code_verifier", &flow.verifier),
                ],
            )
            .await?;
        let (email, gmail) = Gmail::connect(config, client, tokens).await?;
        mail.add(
            email,
            super::Backend::Google(tokio::sync::Mutex::new(gmail)),
        )
    }
    .await;
    let message = match result {
        Ok(_) => "또루에 Gmail을 연결했습니다. 이 탭을 닫아도 됩니다.",
        Err(CANCELLED) => "Google 로그인을 취소했습니다. 이 탭을 닫아도 됩니다.",
        Err(_) => "Gmail을 연결하지 못했습니다. 또루에서 다시 시도하세요.",
    };
    reply(&mut socket, "200 OK", "", message).await;
    result
}

#[derive(Default)]
pub struct GoogleLogin(Mutex<Option<(String, oneshot::Sender<()>)>>);

#[tauri::command]
pub async fn google_connect(
    webview: tauri::Webview,
    mail: tauri::State<'_, Mail>,
    pending: tauri::State<'_, GoogleLogin>,
    attempt: String,
    mode: GoogleMode,
    launch: tauri::ipc::Channel<String>,
) -> Result<u32> {
    if webview.label() != "main" {
        return Err(AUTH);
    }
    let config = match mode {
        GoogleMode::Direct => ClientConfig::load(&webview)?.ok_or(CONFIG)?,
        GoogleMode::File => {
            let bytes = crate::google_desktop_config(&webview, true)?.ok_or(CONFIG)?;
            ClientConfig::from_json(&bytes)?
        }
    };
    let (send, receive) = oneshot::channel();
    *pending.0.lock().map_err(|_| AUTH)? = Some((attempt.clone(), send));
    let result = tokio::select! {
        biased;
        _ = receive => Err(CANCELLED),
        result = timeout(Duration::from_secs(600), login(&mail, launch, config)) => result.unwrap_or(Err(EXPIRED)),
    };
    let mut current = pending.0.lock().map_err(|_| AUTH)?;
    if current.as_ref().is_some_and(|(id, _)| id == &attempt) {
        current.take();
    }
    if result.is_ok() {
        let window = webview.window();
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    result
}

#[tauri::command]
pub fn google_cancel(
    webview: tauri::Webview,
    pending: tauri::State<'_, GoogleLogin>,
    attempt: String,
) -> Result<()> {
    if webview.label() != "main" {
        return Err(AUTH);
    }
    let mut current = pending.0.lock().map_err(|_| AUTH)?;
    if current.as_ref().is_some_and(|(id, _)| id == &attempt) {
        current.take();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_only_desktop_json_without_using_custom_endpoints() {
        let config = ClientConfig::from_json(br#"{"installed":{"client_id":"sample.apps.googleusercontent.com","client_secret":"fixture","auth_uri":"https://example.invalid"}}"#).unwrap();
        assert_eq!(config.id, "sample.apps.googleusercontent.com");
        for invalid in [
            r#"{"web":{"client_id":"sample.apps.googleusercontent.com","client_secret":"fixture"}}"#,
            r#"{"installed":{"client_id":"sample.apps.googleusercontent.com","client_secret":""}}"#,
            "not JSON",
        ] {
            assert!(matches!(
                ClientConfig::from_json(invalid.as_bytes()),
                Err(CONFIG)
            ));
        }
    }

    #[test]
    fn clean_install_uses_bundled_desktop_client_for_both_grants() {
        let installed = r#"{"installed":{"client_id":"sample.apps.googleusercontent.com","client_secret":"fixture"}}"#;
        let config = ClientConfig::resolve(None, Some(installed))
            .unwrap()
            .unwrap();
        for kind in ["authorization_code", "refresh_token"] {
            let fields = config.token_form(&[("grant_type", kind)]);
            assert!(fields.contains(&("client_id", "sample.apps.googleusercontent.com")));
            assert!(fields.contains(&("client_secret", "fixture")));
        }
        assert!(ClientConfig::resolve(None, None).unwrap().is_none());
        assert!(ClientConfig::resolve(None, Some(r#"{"web":{}}"#)).is_err());
    }

    #[test]
    fn explicit_config_wins_and_invalid_overrides_do_not_silently_fall_back() {
        let local = br#"{"installed":{"client_id":"local.apps.googleusercontent.com","client_secret":"fixture"}}"#;
        let config = ClientConfig::resolve(Some(local), Some("invalid"))
            .unwrap()
            .unwrap();
        assert_eq!(config.id, "local.apps.googleusercontent.com");
        assert!(ClientConfig::resolve(Some(b"invalid"), std::str::from_utf8(local).ok()).is_err());
    }

    #[test]
    fn compiled_desktop_registration_supports_loopback_without_local_files() {
        let Some(bytes) = BUNDLED else { return };
        let config = ClientConfig::resolve(None, Some(bytes)).unwrap().unwrap();
        let flow = Login::new(52309).unwrap();
        let url = flow.authorize(&config.id).unwrap();
        assert_eq!(url.host_str(), Some("accounts.google.com"));
        assert!(url
            .query_pairs()
            .any(|(k, v)| k == "client_id" && v == config.id));
        assert!(!url.query_pairs().any(|(k, _)| k == "client_secret"));
    }

    #[test]
    fn desktop_flow_uses_bound_port_and_pkce() {
        let flow = Login::new(51443).unwrap();
        let url = flow.authorize("desktop").unwrap();
        assert_eq!(url.host_str(), Some("accounts.google.com"));
        let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
        assert_eq!(
            params["redirect_uri"],
            "http://127.0.0.1:51443/oauth2/callback"
        );
        assert_eq!(params["code_challenge_method"], "S256");
        assert_eq!(params["scope"], SCOPE);
        assert!(!url.as_str().contains(&flow.verifier));
        assert_ne!(flow.state, Login::new(51443).unwrap().state);
    }
    #[tokio::test]
    async fn loopback_launch_redirect_and_return() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let flow = Login::new(listener.local_addr().unwrap().port()).unwrap();
        let url = flow.authorize("sample").unwrap();
        let browser = async {
            let client = Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(4))
                .build()
                .unwrap();
            let start = format!("http://{}{}", flow.authority, flow.start);
            let launch = client.get(&start).send().await.unwrap();
            assert_eq!(launch.status(), 302);
            assert_eq!(launch.headers()["location"], url.as_str());
            assert_eq!(client.get(start).send().await.unwrap().status(), 404);
            let callback = format!("{}?state={}&code=sample", flow.redirect, flow.state);
            let done = client.get(callback).send().await.unwrap();
            assert_eq!(done.status(), 200);
            assert_eq!(done.headers()["cache-control"], "no-store");
        };
        let app = async {
            let (mut socket, code) = receive_callback(&listener, &flow, &url).await.unwrap();
            assert_eq!(code.unwrap(), "sample");
            reply(&mut socket, "200 OK", "", "done").await;
        };
        timeout(Duration::from_secs(6), async {
            tokio::join!(browser, app);
        })
        .await
        .unwrap();
    }

    #[test]
    fn callback_only_consumes_matching_attempt() {
        let flow = Login::new(51443).unwrap();
        let prefix = format!("/oauth2/callback?state={}", flow.state);
        assert_eq!(
            flow.callback(&format!("{prefix}&code=a%2Bb")),
            Some(Ok("a+b".into()))
        );
        assert_eq!(
            flow.callback(&format!("{prefix}&error=access_denied")),
            Some(Err(CANCELLED))
        );
        assert!(flow
            .callback("/oauth2/callback?state=other&code=x")
            .is_none());
        assert!(flow
            .callback(&format!("{prefix}&state=other&code=x"))
            .is_none());
        assert!(flow.callback("/other").is_none());
    }
}
