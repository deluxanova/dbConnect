use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Listener, Manager, WebviewWindow,
};

use crate::state::AppState;
use crate::tunnel::TunnelStatus;

fn tray_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("tray")
}

fn toggle_tray_window(app: &AppHandle) {
    if let Some(win) = tray_window(app) {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(tray) = tray_window(app) {
        let _ = tray.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
}

fn active_tunnel_count(app: &AppHandle) -> usize {
    let state = app.state::<AppState>();
    let tunnels = state.tunnels.lock().unwrap();
    let count = tunnels
        .values()
        .filter(|h| matches!(h.status, TunnelStatus::Connected { .. }))
        .count();
    count
}

fn refresh_tray_title(app: &AppHandle) {
    let count = active_tunnel_count(app);
    if let Some(tray) = app.tray_by_id("main-tray") {
        let title = if count > 0 { format!("●{count}") } else { String::new() };
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(Some(title));
        #[cfg(not(target_os = "macos"))]
        let _ = (tray, title);
    }
}

pub fn setup_tray(app: &App) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open_main", "Open full window", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

    let _tray = TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_main" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_tray_window(tray.app_handle());
            }
        })
        .build(app)?;

    let handle = app.handle().clone();
    app.listen("tunnel-status-changed", move |_event| {
        refresh_tray_title(&handle);
    });

    Ok(())
}
