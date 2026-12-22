//! A direct worker inherits a local, run-scoped pipe. Its only operation is to
//! activate the already selected page. No port, URL or profile comes from Node.
use super::{open_page, AgentTarget, BrowserManager, Result};
use std::{process::Command, time::Duration};
use tauri::{AppHandle, Manager};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::windows::named_pipe::{NamedPipeServer, ServerOptions},
    time::timeout,
};
use uuid::Uuid;

pub(crate) struct Lease {
    app: AppHandle,
    id: String,
    run: Uuid,
    task: tauri::async_runtime::JoinHandle<()>,
}
impl Drop for Lease {
    fn drop(&mut self) {
        self.task.abort();
        let manager = self.app.state::<BrowserManager>();
        if let Ok(mut registry) = manager.0.lock() {
            if registry.runs.get(&self.id) == Some(&self.run) {
                registry.runs.remove(&self.id);
            }
        };
    }
}

pub(crate) fn bind(app: &AppHandle, cmd: &mut Command, target: AgentTarget) -> Result<Lease> {
    let AgentTarget { id, project } = target;
    super::label(&id)?;
    if !project.starts_with("project:") {
        return Err("세션이 필요합니다.".into());
    }
    let run = Uuid::new_v4();
    let path = format!(r"\\.\pipe\toru-browser-{run}");
    let mut server = ServerOptions::new()
        .first_pipe_instance(true)
        .reject_remote_clients(true)
        .create(&path)
        .map_err(|e| e.to_string())?;
    app.state::<BrowserManager>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .runs
        .insert(id.clone(), run);
    cmd.env("TORU_BROWSER_PIPE", path);
    let app_handle = app.clone();
    let page_id = id.clone();
    let task = tauri::async_runtime::spawn(async move {
        while server.connect().await.is_ok() {
            let app = app_handle.clone();
            let id = page_id.clone();
            let scope = project.clone();
            let opened = tauri::async_runtime::spawn_blocking(move || {
                let main = app.get_webview("main").ok_or("메인 화면이 없습니다.")?;
                open_page(&app, &main, &id, &scope, Some(run))
            })
            .await;
            if let Ok(Ok(port)) = opened {
                let _ = timeout(
                    Duration::from_secs(5),
                    send_target(&mut server, port, &page_id),
                )
                .await;
            }
            if server.disconnect().is_err() {
                break;
            }
        }
    });
    Ok(Lease {
        app: app.clone(),
        id,
        run,
        task,
    })
}

// Disconnecting a Windows pipe discards unread bytes. Wait for acknowledgement.
async fn send_target(server: &mut NamedPipeServer, port: u16, id: &str) -> std::io::Result<u8> {
    server
        .write_all(format!("{port} {id}\n").as_bytes())
        .await?;
    server.read_u8().await
}

#[cfg(test)]
#[test]
fn node_helper_reads_the_local_pipe_and_acknowledges_the_endpoint() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    runtime.block_on(async {
        let id = Uuid::new_v4().to_string();
        let path = format!(r"\\.\pipe\toru-browser-{}", Uuid::new_v4());
        let mut server = ServerOptions::new().first_pipe_instance(true)
            .reject_remote_clients(true).create(&path).unwrap();
        let mut child = Command::new("node")
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .env("TORU_BROWSER_PIPE", path)
            .args(["-e", "require('./resources/toru-browser.cjs').endpoint().then(([p,id])=>console.log(p,id))"])
            .stdout(std::process::Stdio::piped()).spawn().unwrap();
        let result = timeout(Duration::from_secs(10), async {
            server.connect().await?;
            send_target(&mut server, 8118, &id).await
        }).await;
        if !matches!(result, Ok(Ok(b'1'))) {let _ = child.kill();}
        assert_eq!(result.unwrap().unwrap(), b'1');
        server.disconnect().unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), format!("8118 {id}"));
    });
}
