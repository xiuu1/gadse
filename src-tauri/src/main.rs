// Hide the console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    AppHandle, Emitter, Manager, WebviewWindow, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

/// Settings that are stored by the app itself. (Autostart state is owned by the OS,
/// so we read it from the autostart plugin instead of storing it here.)
#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Settings {
    /// true = cat floats above all windows, false = cat stays on the desktop (other windows cover it)
    always_on_top: bool,
    /// true = she wanders around the screen now and then, false = she stays where you put her
    roam: bool,
    /// autostart is on by default: it gets switched on once, on the first run
    autostart_initialized: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { always_on_top: true, roam: true, autostart_initialized: false }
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

/// Puts the cat window on the top layer, or on the desktop layer (below all
/// other windows, but still visible on the desktop and after "Show desktop").
fn apply_layer(app: &AppHandle, always_on_top: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_always_on_top(always_on_top);
        attach_to_desktop(&window, !always_on_top);
    }
}

/// Windows: a plain bottom-most window ends up *behind* the desktop and vanishes,
/// and "Show desktop" hides normal windows. Making the desktop (Progman) the
/// window's owner keeps the cat just above the wallpaper and immune to Win+D.
#[cfg(windows)]
fn attach_to_desktop(window: &WebviewWindow, on_desktop: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT,
        GWL_EXSTYLE, HWND_BOTTOM, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_NOACTIVATE,
    };
    let Ok(hwnd) = window.hwnd() else { return };
    let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
    let class: Vec<u16> = "Progman\0".encode_utf16().collect();
    unsafe {
        let owner = if on_desktop {
            FindWindowW(class.as_ptr(), std::ptr::null())
        } else {
            std::ptr::null_mut()
        };
        SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner as isize);

        // Never take focus in desktop mode. Otherwise, when you close a window,
        // Windows may activate the cat, which pops it in front of the closing animation.
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let ex = if on_desktop {
            ex | WS_EX_NOACTIVATE as isize
        } else {
            ex & !(WS_EX_NOACTIVATE as isize)
        };
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex);

        if on_desktop {
            SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }
}

/// macOS: a window level just below normal windows but above the desktop icons.
#[cfg(not(windows))]
fn attach_to_desktop(window: &WebviewWindow, on_desktop: bool) {
    let _ = window.set_always_on_bottom(on_desktop);
}

fn set_on_top(app: &AppHandle, on_top: bool) {
    let mut settings = load_settings(app);
    settings.always_on_top = on_top;
    apply_layer(app, on_top);
    save_settings(app, &settings);
}

fn set_roam(app: &AppHandle, roam: bool) {
    let mut settings = load_settings(app);
    settings.roam = roam;
    save_settings(app, &settings);
}

fn set_autostart(app: &AppHandle, enabled: bool) {
    let autolaunch = app.autolaunch();
    let _ = if enabled { autolaunch.enable() } else { autolaunch.disable() };
}

/// "Start with computer" defaults to on: switch it on once, on the first run.
/// After that it's the user's choice (and the OS keeps the state). Debug builds
/// skip this so `tauri dev` doesn't register the dev binary for autostart.
fn init_autostart(app: &AppHandle) {
    let mut settings = load_settings(app);
    if settings.autostart_initialized || cfg!(debug_assertions) {
        return;
    }
    set_autostart(app, true);
    settings.autostart_initialized = true;
    save_settings(app, &settings);
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let settings = load_settings(app);
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);

    let on_top = CheckMenuItem::with_id(app, "on_top", "Always on top", true, settings.always_on_top, None::<&str>)?;
    let roam = CheckMenuItem::with_id(app, "roam", "Wander around", true, settings.roam, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with computer", true, autostart_enabled, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit gadse", true, None::<&str>)?;

    Menu::with_items(app, &[&on_top, &roam, &autostart, &PredefinedMenuItem::separator(app)?, &quit])
}

fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "on_top" => set_on_top(app, !load_settings(app).always_on_top),
        "roam" => set_roam(app, !load_settings(app).roam),
        "autostart" => set_autostart(app, !app.autolaunch().is_enabled().unwrap_or(false)),
        "quit" => app.exit(0),
        _ => {}
    }
    let _ = app.emit("settings-changed", ());
}

/// Called from the cat on right-click: shows the settings menu at the cursor.
/// The menu is rebuilt each time so it always shows the current state.
#[tauri::command]
fn show_menu(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let menu = build_menu(&app).map_err(|e| e.to_string())?;
    window.popup_menu(&menu).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Dev mode: start with `--dev` (or GADSE_DEV=1) to get a dev panel window with
// all settings, triggers for every state and live stats.
// ---------------------------------------------------------------------------
fn dev_mode() -> bool {
    std::env::args().any(|a| a == "--dev") || std::env::var("GADSE_DEV").map(|v| v == "1").unwrap_or(false)
}

#[tauri::command]
fn is_dev() -> bool {
    dev_mode()
}

#[derive(Serialize)]
struct SettingsView {
    always_on_top: bool,
    roam: bool,
    autostart: bool,
}

#[tauri::command]
fn get_settings(app: AppHandle) -> SettingsView {
    let settings = load_settings(&app);
    SettingsView {
        always_on_top: settings.always_on_top,
        roam: settings.roam,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
fn set_setting(app: AppHandle, key: String, value: bool) {
    match key.as_str() {
        "always_on_top" => set_on_top(&app, value),
        "roam" => set_roam(&app, value),
        "autostart" => set_autostart(&app, value),
        _ => {}
    }
    let _ = app.emit("settings-changed", ());
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

fn main() {
    tauri::Builder::default()
        // Must be registered first: launching the app a second time just calls the cat home.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = app.emit("reset-position", ());
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![show_menu, is_dev, get_settings, set_setting, quit])
        .on_menu_event(handle_menu_event)
        .setup(|app| {
            // macOS: no Dock icon, the cat is the whole app (unless the dev panel is open).
            #[cfg(target_os = "macos")]
            if !dev_mode() {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            let handle = app.handle().clone();
            apply_layer(&handle, load_settings(&handle).always_on_top);
            init_autostart(&handle);

            // Clicking the cat brings it to the front; in desktop mode, sink it back
            // under the other windows as soon as you click somewhere else.
            if let Some(window) = app.get_webview_window("main") {
                let handle = handle.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        if !load_settings(&handle).always_on_top {
                            apply_layer(&handle, false);
                        }
                    }
                });
            }

            if dev_mode() {
                tauri::WebviewWindowBuilder::new(app, "dev", tauri::WebviewUrl::App("dev.html".into()))
                    .title("gadse – dev")
                    .inner_size(330.0, 640.0)
                    .min_inner_size(280.0, 300.0)
                    .build()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running gadse");
}
