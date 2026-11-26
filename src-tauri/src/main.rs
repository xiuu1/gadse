// Hide the console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

/// Settings that are stored by the app itself. (Autostart state is owned by the OS,
/// so we read it from the autostart plugin instead of storing it here.)
#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Settings {
    /// true = cat floats above all windows, false = cat stays on the desktop (below all windows)
    always_on_top: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { always_on_top: true }
    }
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(app: &AppHandle, settings: &Settings) {
    if let Some(path) = settings_path(app) {
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string_pretty(settings) {
            let _ = fs::write(path, json);
        }
    }
}

/// Puts the cat window on the top layer or on the desktop layer.
fn apply_layer(app: &AppHandle, always_on_top: bool) {
    if let Some(window) = app.get_webview_window("main") {
        if always_on_top {
            let _ = window.set_always_on_bottom(false);
            let _ = window.set_always_on_top(true);
        } else {
            let _ = window.set_always_on_top(false);
            let _ = window.set_always_on_bottom(true);
        }
    }
}

fn main() {
    tauri::Builder::default()
        // Must be registered first: launching the app a second time just calls the cat home.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = app.emit("reset-position", ());
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .setup(|app| {
            // macOS: no Dock icon, the cat lives in the menu bar only.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle().clone();
            let settings = load_settings(&handle);
            apply_layer(&handle, settings.always_on_top);

            let autostart_enabled = handle.autolaunch().is_enabled().unwrap_or(false);

            let autostart_item = CheckMenuItem::with_id(
                app,
                "autostart",
                "Start with computer",
                true,
                autostart_enabled,
                None::<&str>,
            )?;
            let on_top_item = CheckMenuItem::with_id(
                app,
                "on_top",
                "Always on top (off = desktop only)",
                true,
                settings.always_on_top,
                None::<&str>,
            )?;
            let home_item = MenuItem::with_id(app, "home", "Call cat home", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &home_item,
                    &PredefinedMenuItem::separator(app)?,
                    &on_top_item,
                    &autostart_item,
                    &PredefinedMenuItem::separator(app)?,
                    &quit_item,
                ],
            )?;

            let autostart_ref = autostart_item.clone();
            let on_top_ref = on_top_item.clone();

            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Gadse")
                .menu(&menu)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "autostart" => {
                        let autolaunch = app.autolaunch();
                        let currently = autolaunch.is_enabled().unwrap_or(false);
                        let _ = if currently {
                            autolaunch.disable()
                        } else {
                            autolaunch.enable()
                        };
                        // Always show the real OS state, even if enabling failed.
                        let _ = autostart_ref.set_checked(autolaunch.is_enabled().unwrap_or(false));
                    }
                    "on_top" => {
                        let mut settings = load_settings(app);
                        settings.always_on_top = !settings.always_on_top;
                        apply_layer(app, settings.always_on_top);
                        save_settings(app, &settings);
                        let _ = on_top_ref.set_checked(settings.always_on_top);
                    }
                    "home" => {
                        let _ = app.emit("reset-position", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Gadse");
}
