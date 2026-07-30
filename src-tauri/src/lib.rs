mod commands;
mod config;
mod error;
mod keychain;
mod state;
mod tray;
mod tunnel;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let cfg = config::load_config().expect("failed to load config");
            app.manage(state::AppState::new(cfg));

            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            tray::setup_tray(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            commands::list_environments,
            commands::create_environment,
            commands::update_environment,
            commands::delete_environment,
            commands::list_connections,
            commands::create_connection,
            commands::update_connection,
            commands::delete_connection,
            commands::duplicate_connection,
            commands::connect_tunnel,
            commands::disconnect_tunnel,
            commands::get_tunnel_status,
            commands::check_port,
            commands::suggest_free_port,
            commands::get_credentials,
            commands::get_password,
            commands::set_credential_secret,
            commands::copy_launch_command,
            commands::pick_identity_file,
            commands::show_main_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                let state = app_handle.state::<state::AppState>();
                let tunnels = std::mem::take(&mut *state.tunnels.lock().unwrap());
                for (_, handle) in tunnels {
                    tauri::async_runtime::block_on(tunnel::kill_tunnel(&handle)).ok();
                }
            }
        });
}
