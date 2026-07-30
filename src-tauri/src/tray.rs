use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Listener, Manager, PhysicalPosition, PhysicalSize, Rect, WebviewWindow,
    WindowEvent,
};

use crate::state::AppState;
use crate::tunnel::TunnelStatus;

// Debounce window (ms) for the blur-hide/re-click race: clicking the tray icon while the
// popup is open blurs the window (hiding it) just before the tray Click event re-toggles it,
// which would otherwise instantly reopen the popup the user was trying to close.
const BLUR_REOPEN_GUARD_MS: u64 = 150;

static LAST_BLUR_HIDE_MS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn tray_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("tray")
}

fn position_tray_window(app: &AppHandle, win: &WebviewWindow, icon_rect: &Rect) {
    let scale = win.scale_factor().unwrap_or(1.0);
    let icon_pos: PhysicalPosition<f64> = icon_rect.position.to_physical(scale);
    let icon_size: PhysicalSize<f64> = icon_rect.size.to_physical(scale);
    let win_size = win.outer_size().unwrap_or(PhysicalSize::new(360, 480));

    let gap = 4.0 * scale;
    let mut x = icon_pos.x + icon_size.width - win_size.width as f64;
    let mut y = icon_pos.y + icon_size.height + gap;

    if let Ok(Some(monitor)) = app.monitor_from_point(icon_pos.x, icon_pos.y) {
        let min_x = monitor.position().x as f64;
        let max_x = (min_x + monitor.size().width as f64 - win_size.width as f64).max(min_x);
        x = x.clamp(min_x, max_x);

        let min_y = monitor.position().y as f64;
        let max_y = (min_y + monitor.size().height as f64 - win_size.height as f64).max(min_y);
        y = y.clamp(min_y, max_y);
    }

    let _ = win.set_position(PhysicalPosition::new(x, y));
}

fn toggle_tray_window(app: &AppHandle, icon_rect: Rect) {
    if let Some(win) = tray_window(app) {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            let since_blur = now_ms().saturating_sub(LAST_BLUR_HIDE_MS.load(Ordering::Relaxed));
            if since_blur < BLUR_REOPEN_GUARD_MS {
                return;
            }
            position_tray_window(app, &win, &icon_rect);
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
                rect,
                ..
            } = event
            {
                toggle_tray_window(tray.app_handle(), rect);
            }
        })
        .build(app)?;

    if let Some(win) = tray_window(app.handle()) {
        let win_clone = win.clone();
        win.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                LAST_BLUR_HIDE_MS.store(now_ms(), Ordering::Relaxed);
                let _ = win_clone.hide();
            }
        });
    }

    let handle = app.handle().clone();
    app.listen("tunnel-status-changed", move |_event| {
        refresh_tray_title(&handle);
    });

    Ok(())
}
