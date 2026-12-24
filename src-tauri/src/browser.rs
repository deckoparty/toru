//! Native half of Toru's BrowserBackend. No guest shares the shell's data directory or debugger.
#[cfg(windows)]
pub(crate) mod agent;
#[cfg(windows)]
mod windows;

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, sync::Mutex};
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, EventTarget, Manager, State, Url, Webview,
};

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
pub struct BrowserManager(Mutex<Registry>);
#[derive(Default)]
struct Registry {
    pages: HashMap<String, Page>,
    visible: Option<String>,
    #[cfg(windows)]
    runs: HashMap<String, uuid::Uuid>,
}
struct Page {
    profile: String,
    port: u16,
    view: Webview,
}

fn owner(caller: &Webview) -> Result<()> {
    if caller.label() != "main" {
        return Err("메인 화면에서만 사용할 수 있습니다.".into());
    }
    Ok(())
}
fn allowed(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str() != Some("tauri.localhost")
}
fn label(page: &str) -> Result<String> {
    if page.len() != 36
        || !page.bytes().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
    {
        return Err("잘못된 탭입니다.".into());
    }
    Ok(format!("browser-{page}"))
}

#[derive(Clone, Serialize)]
struct Change<'a> {
    id: &'a str,
    kind: &'a str,
    value: &'a str,
}
fn notify(app: &AppHandle, id: &str, kind: &str, value: &str) {
    let _ = app.emit_to(
        EventTarget::webview("main"),
        "browser-change",
        Change { id, kind, value },
    );
}

// WebView2 SourceChanged also covers history.pushState and fragment changes.
#[cfg(windows)]
fn observe_source(view: &Webview, app: AppHandle, id: String) -> Result<()> {
    use webview2_com::{take_pwstr, SourceChangedEventHandler};
    view.with_webview(move |platform| unsafe {
        let Ok(core) = platform.controller().CoreWebView2() else {
            return;
        };
        let handler = SourceChangedEventHandler::create(Box::new(move |sender, _| {
            if let Some(sender) = sender {
                let mut source = Default::default();
                sender.Source(&mut source)?;
                notify(&app, &id, "url", &take_pwstr(source));
            }
            Ok(())
        }));
        // The guest owns the subscription; the handler does not retain its sender.
        let mut token = 0;
        let _ = core.add_SourceChanged(&handler, &mut token);
    })
    .map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct AgentTarget {
    id: String,
    project: String,
}

#[tauri::command]
pub async fn browser_open(
    app: AppHandle,
    webview: Webview,
    id: String,
    project: String,
) -> Result<()> {
    owner(&webview)?;
    open_page(&app, &webview, &id, &project, None).map(|_| ())
}

fn open_page(
    app: &AppHandle,
    webview: &Webview,
    id: &str,
    project: &str,
    #[cfg(windows)] run: Option<uuid::Uuid>,
    #[cfg(not(windows))] _run: Option<()>,
) -> Result<u16> {
    let name = label(id)?;
    let manager = app.state::<BrowserManager>();
    let mut registry = manager.0.lock().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    if run.is_some() && registry.runs.get(id).copied() != run {
        return Err("종료된 작업입니다.".into());
    }
    let digest = Sha256::digest(project.as_bytes());
    let profile: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    if let Some(page) = registry.pages.get(id) {
        if page.profile != profile {
            return Err("다른 세션의 탭입니다.".into());
        }
        #[cfg(windows)]
        windows::idle(&page.view, false)?;
        return Ok(page.port);
    }
    // A WebView2 user-data folder has one browser process and one debugging endpoint.
    #[cfg(windows)]
    let port = if project == "office" {
        0
    } else {
        match registry.pages.values().find(|p| p.profile == profile) {
            Some(page) => page.port,
            None => std::net::TcpListener::bind("127.0.0.1:0")
                .and_then(|s| s.local_addr())
                .map_err(|e| e.to_string())?
                .port(),
        }
    };
    #[cfg(not(windows))]
    let port = 0;
    let id = id.to_owned();
    let title_id = id.clone();
    let load_id = id.clone();
    let popup_id = id.clone();
    let handle = app.clone();
    let builder = WebviewBuilder::new(
        name,
        tauri::WebviewUrl::External(Url::parse("about:blank").map_err(|e| e.to_string())?),
    )
    .focused(false)
    .initialization_script(format!(
        "Object.defineProperty(window,'__toruPage',{{value:'{id}'}});"
    ))
    .on_navigation(|url| url.as_str() == "about:blank" || allowed(url))
    .on_new_window(move |url, features| {
        #[cfg(windows)]
        {
            windows::popup(&handle, &popup_id, &url, features).unwrap_or(NewWindowResponse::Deny)
        }
        #[cfg(not(windows))]
        {
            let _ = features;
            if allowed(&url) {
                notify(&handle, &popup_id, "popup", url.as_str());
            }
            NewWindowResponse::Deny
        }
    })
    .on_document_title_changed(move |view, title| {
        notify(view.app_handle(), &title_id, "title", &title)
    })
    .on_page_load(move |view, load| {
        let kind = if matches!(load.event(), PageLoadEvent::Started) {
            "start"
        } else {
            "finish"
        };
        notify(view.app_handle(), &load_id, kind, load.url().as_str());
    });
    #[cfg(windows)]
    let builder = if port != 0 {
        builder.additional_browser_args(&format!("--remote-debugging-port={port}"))
    } else {
        builder
    };
    #[cfg(not(target_os = "macos"))]
    let builder = builder.data_directory(
        app.path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?
            .join("browser-profiles")
            .join(&profile),
    );
    #[cfg(target_os = "macos")]
    let builder = builder.data_store_identifier(digest[..16].try_into().unwrap());
    let view = webview
        .window()
        .add_child(
            builder,
            // Give the worker a useful layout before the first preview is shown.
            tauri::LogicalPosition::new(-1280., -800.),
            tauri::LogicalSize::new(1280., 800.),
        )
        .map_err(|e| e.to_string())?;
    if let Err(e) = view.hide() {
        let _ = view.close();
        return Err(e.to_string());
    }
    #[cfg(windows)]
    if let Err(e) = observe_source(&view, app.clone(), id.clone()) {
        let _ = view.close();
        return Err(e);
    }
    registry.pages.insert(
        id,
        Page {
            profile,
            port,
            view,
        },
    );
    Ok(port)
}

impl Registry {
    fn get(&self, id: &str) -> Result<Webview> {
        self.pages
            .get(id)
            .map(|p| p.view.clone())
            .ok_or_else(|| "이미 닫힌 탭입니다.".into())
    }
    fn hide(&mut self, id: &str) -> Result<()> {
        if self.visible.as_deref() == Some(id) {
            let view = self.get(id)?;
            view.hide().map_err(|e| e.to_string())?;
            self.visible = None;
            #[cfg(windows)]
            if let Some(popup) = windows::child(&view, id) {
                let _ = popup.hide();
            }
            let _ = view.eval("document.documentElement?.querySelector(':scope > [data-claude-office-agent-pointer]')?.remove()");
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn browser_show(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
    bounds: [f64; 4],
    zoom: f64,
) -> Result<()> {
    owner(&webview)?;
    let mut registry = manager.0.lock().map_err(|e| e.to_string())?;
    let view = registry.get(&id)?;
    let [x, y, w, h] = bounds;
    if let Some(other) = registry.visible.clone().filter(|v| v != &id) {
        registry.hide(&other)?;
    }
    view.set_bounds(tauri::Rect {
        position: tauri::LogicalPosition::new(x, y).into(),
        size: tauri::LogicalSize::new(w.max(1.), h.max(1.)).into(),
    })
    .map_err(|e| e.to_string())?;
    // Below 1 the page lays out wider than the view, which reproduces a device size.
    view.set_zoom(zoom.clamp(0.25, 1.0))
        .map_err(|e| e.to_string())?;
    if registry.visible.as_ref() != Some(&id) {
        #[cfg(windows)]
        windows::idle(&view, false)?;
        view.show().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        if let Some(popup) = windows::child(&view, &id) {
            let _ = popup.show();
        }
        registry.visible = Some(id);
    }
    Ok(())
}
#[tauri::command]
pub async fn browser_hide(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
) -> Result<()> {
    owner(&webview)?;
    manager.0.lock().map_err(|e| e.to_string())?.hide(&id)
}
#[tauri::command]
pub async fn browser_close(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
) -> Result<()> {
    owner(&webview)?;
    let mut registry = manager.0.lock().map_err(|e| e.to_string())?;
    registry.hide(&id)?;
    #[cfg(windows)]
    registry.runs.remove(&id);
    if let Some(page) = registry.pages.get(&id) {
        #[cfg(windows)]
        if let Some(popup) = windows::child(&page.view, &id) {
            popup.destroy().map_err(|e| e.to_string())?;
        }
        page.view.close().map_err(|e| e.to_string())?;
        registry.pages.remove(&id);
    }
    Ok(())
}
#[tauri::command]
pub async fn browser_idle(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
) -> Result<()> {
    owner(&webview)?;
    let registry = manager.0.lock().map_err(|e| e.to_string())?;
    if registry.visible.as_ref() == Some(&id) {
        return Ok(());
    }
    #[cfg(windows)]
    if !registry.runs.contains_key(&id) {
        if let Some(page) = registry.pages.get(&id) {
            if windows::child(&page.view, &id).is_none() {
                windows::idle(&page.view, true)?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_go(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
    url: String,
) -> Result<()> {
    owner(&webview)?;
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if !allowed(&url) {
        return Err("열 수 없는 주소입니다.".into());
    }
    let view = manager.0.lock().map_err(|e| e.to_string())?.get(&id)?;
    view.navigate(url).map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn browser_action(
    webview: Webview,
    manager: State<'_, BrowserManager>,
    id: String,
    action: String,
) -> Result<()> {
    owner(&webview)?;
    let view = manager.0.lock().map_err(|e| e.to_string())?.get(&id)?;
    match action.as_str() {
        "back" => view.eval("history.back()"),
        "forward" => view.eval("history.forward()"),
        "reload" => view.reload(),
        "stop" => view.eval("window.stop()"),
        _ => return Err("알 수 없는 동작".into()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_shell_and_non_web_addresses() {
        for url in [
            "https://tauri.localhost/",
            "file:///tmp/x",
            "javascript:void(0)",
            "https://a@b.com/",
        ] {
            assert!(!allowed(&Url::parse(url).unwrap()));
        }
        assert!(allowed(&Url::parse("http://localhost:5173").unwrap()));
    }
    #[test]
    fn only_page_ids_are_usable_as_labels() {
        assert!(label("main").is_err());
        assert!(label("../other").is_err());
        assert!(label("4928caff-1f8b-4f2f-911d-4d48eb25020d").is_ok());
    }
}
