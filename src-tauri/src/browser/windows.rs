use super::{allowed, BrowserManager, Result};
use tauri::{
    webview::{NewWindowFeatures, NewWindowResponse},
    AppHandle, Manager, Url, Webview, WebviewWindow, WebviewWindowBuilder, Wry,
};
use webview2_com::{Microsoft::Web::WebView2::Win32::ICoreWebView2_3, TrySuspendCompletedHandler};
use windows_core::Interface;

// Keep the original WebView2 window request (including window.opener, POST body,
// window.close and its profile). Replaying just the URL breaks popup sign-in.
pub(super) fn popup(
    app: &AppHandle,
    id: &str,
    url: &Url,
    features: NewWindowFeatures,
) -> Option<NewWindowResponse<Wry>> {
    if !allowed(url) && url.as_str() != "about:blank" {
        return None;
    }
    // The callback runs on the window thread. Never wait on a thread that may be
    // dispatching another native view operation back to this thread.
    let visible = {
        let manager = app.state::<BrowserManager>();
        let registry = manager.0.try_lock().ok()?;
        let visible = registry.visible.as_deref() == Some(id);
        if !visible && !registry.runs.contains_key(id) {
            return None;
        }
        visible
    };
    let name = format!("popup-{id}");
    if let Some(existing) = app.get_webview_window(&name) {
        if visible {
            let _ = existing.set_focus();
        }
        return None;
    }
    let main = app.get_window("main")?.hwnd().ok()?;
    let window = WebviewWindowBuilder::new(
        app,
        name,
        tauri::WebviewUrl::External(Url::parse("about:blank").ok()?),
    )
    .window_features(features)
    .owner_raw(main)
    .visible(visible)
    .focused(visible)
    .title(url.origin().ascii_serialization())
    .inner_size(520., 680.)
    .center()
    .on_navigation(|next| next.as_str() == "about:blank" || allowed(next))
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .on_page_load(|window, load| {
        let _ = window.set_title(&load.url().origin().ascii_serialization());
    })
    .build()
    .ok()?;
    Some(NewWindowResponse::Create { window })
}

pub(super) fn child(view: &Webview, id: &str) -> Option<WebviewWindow> {
    view.get_webview_window(&format!("popup-{id}"))
}

// Suspension is best-effort. A runtime without ICoreWebView2_3 can still show pages.
pub(super) fn idle(view: &Webview, suspend: bool) -> Result<()> {
    view.with_webview(move |platform| unsafe {
        let Ok(core) = platform
            .controller()
            .CoreWebView2()
            .and_then(|c| c.cast::<ICoreWebView2_3>())
        else {
            return;
        };
        if suspend {
            let complete = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
            let _ = core.TrySuspend(&complete);
        } else {
            let _ = core.Resume();
        }
    })
    .map_err(|e| e.to_string())
}
