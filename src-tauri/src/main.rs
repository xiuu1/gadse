// Hide the console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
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
    /// what she does with herself, see MODES
    mode: String,
    /// true = now and then she goes off and comes back with a letter
    letters: bool,
    /// how big she is, as a fraction of her full size (1.0 = full size, the largest;
    /// she starts out "Medium")
    size: f64,
    /// autostart is on by default: it gets switched on once, on the first run
    autostart_initialized: bool,
    /// the first-start intro (the parcel she arrives in) has been played to the end
    intro_done: bool,
    /// what she's called (chosen in the intro)
    name: String,
    /// from before there were modes: only read, to pick the mode (see load_settings)
    #[serde(skip_serializing)]
    roam: Option<bool>,
    #[serde(skip_serializing)]
    follow: Option<bool>,
}

/// What she can be set to, and how it's called in the menu.
const MODES: [(&str, &str); 3] = [("stay", "Stay put"), ("wander", "Roam freely"), ("follow", "Follow the mouse")];

impl Default for Settings {
    fn default() -> Self {
        Self {
            always_on_top: true,
            mode: String::new(), // (load_settings fills it in)
            letters: true,
            size: 0.85,
            autostart_initialized: false,
            intro_done: false,
            name: String::new(),
            roam: None,
            follow: None,
        }
    }
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    let stored = settings_path(app).and_then(|p| fs::read_to_string(p).ok());
    read_settings(stored.as_deref())
}

/// Settings from before there were modes say what she did with two switches.
fn read_settings(stored: Option<&str>) -> Settings {
    let mut settings: Settings = stored.and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    if !MODES.iter().any(|(id, _)| *id == settings.mode) {
        settings.mode = match (settings.follow, settings.roam) {
            (Some(true), _) => "follow",
            (_, Some(false)) => "stay",
            _ => "wander",
        }
        .into();
    }
    settings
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
/// Until the intro is done she stays on the top layer either way: the name
/// field needs a window that can take the keyboard (desktop mode can't).
fn on_top(settings: &Settings) -> bool {
    settings.always_on_top || !settings.intro_done
}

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

/// Changes the stored settings and saves them; returns what they are now.
fn update_settings(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Settings {
    let mut settings = load_settings(app);
    change(&mut settings);
    save_settings(app, &settings);
    settings
}

fn set_on_top(app: &AppHandle, always_on_top: bool) {
    let settings = update_settings(app, |s| s.always_on_top = always_on_top);
    apply_layer(app, on_top(&settings));
}

fn set_mode(app: &AppHandle, mode: &str) {
    if MODES.iter().any(|(id, _)| *id == mode) {
        update_settings(app, |s| s.mode = mode.into());
        FOLLOWING.store(mode == "follow", Ordering::Relaxed);
    }
}

fn set_intro_done(app: &AppHandle, done: bool) {
    let settings = update_settings(app, |s| s.intro_done = done);
    apply_layer(app, on_top(&settings));
}

fn set_name(app: &AppHandle, name: &str) {
    update_settings(app, |s| s.name = name.trim().chars().take(24).collect());
}

fn set_letters(app: &AppHandle, letters: bool) {
    update_settings(app, |s| s.letters = letters);
}

/// The sizes offered in the menu: full size is the largest.
const SIZES: [(f64, &str); 4] = [(1.0, "Big"), (0.85, "Medium"), (0.7, "Small"), (0.55, "Tiny")];

fn set_size(app: &AppHandle, size: f64) {
    update_settings(app, |s| s.size = size.clamp(0.3, 1.0));
}

fn set_autostart(app: &AppHandle, enabled: bool) {
    let autolaunch = app.autolaunch();
    let _ = if enabled { autolaunch.enable() } else { autolaunch.disable() };
}

/// "Start with computer" defaults to on: switch it on once, on the first run.
/// After that it's the user's choice (and the OS keeps the state). Debug builds
/// skip this so `tauri dev` doesn't register the dev binary for autostart.
fn init_autostart(app: &AppHandle) {
    if cfg!(debug_assertions) || load_settings(app).autostart_initialized {
        return;
    }
    set_autostart(app, true);
    update_settings(app, |s| s.autostart_initialized = true);
}

/// intro: she's still in her parcel (the first-start intro): only what makes
/// sense before she's out (no mode, no letters).
fn build_menu(app: &AppHandle, intro: bool) -> tauri::Result<Menu<Wry>> {
    let settings = load_settings(app);
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);

    let on_top = CheckMenuItem::with_id(app, "on_top", "Always on top", true, settings.always_on_top, None::<&str>)?;
    let mode = Submenu::with_id(app, "mode", "Mode", true)?;
    for (id, label) in MODES {
        mode.append(&CheckMenuItem::with_id(app, format!("mode:{id}"), label, true, settings.mode == id, None::<&str>)?)?;
    }
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with computer", true, autostart_enabled, None::<&str>)?;
    let letters = CheckMenuItem::with_id(app, "letters", "Bring letters", true, settings.letters, None::<&str>)?;
    let size = Submenu::with_id(app, "size", "Size", true)?;
    for (value, label) in SIZES {
        let checked = (settings.size - value).abs() < 0.01;
        size.append(&CheckMenuItem::with_id(app, format!("size:{value}"), label, true, checked, None::<&str>)?)?;
    }
    let quit = MenuItem::with_id(app, "quit", "Quit gadse", true, None::<&str>)?;

    if intro {
        return Menu::with_items(app, &[&on_top, &size, &autostart, &PredefinedMenuItem::separator(app)?, &quit]);
    }
    Menu::with_items(
        app,
        &[&mode, &on_top, &letters, &size, &autostart, &PredefinedMenuItem::separator(app)?, &quit],
    )
}

fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "on_top" => set_on_top(app, !load_settings(app).always_on_top),
        "letters" => set_letters(app, !load_settings(app).letters),
        "autostart" => set_autostart(app, !app.autolaunch().is_enabled().unwrap_or(false)),
        "quit" => app.exit(0),
        id if id.starts_with("mode:") => set_mode(app, &id["mode:".len()..]),
        id if id.starts_with("size:") => {
            if let Ok(v) = id["size:".len()..].parse::<f64>() {
                set_size(app, v);
            }
        }
        _ => {}
    }
    let _ = app.emit("settings-changed", ());
}

/// Called from the cat on right-click: shows the settings menu at the cursor.
/// The menu is rebuilt each time so it always shows the current state.
#[tauri::command]
fn show_menu(app: AppHandle, window: WebviewWindow, intro: Option<bool>) -> Result<(), String> {
    let menu = build_menu(&app, intro.unwrap_or(false)).map_err(|e| e.to_string())?;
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

/// The stored settings, plus the autostart state the OS keeps.
#[derive(Serialize)]
struct SettingsView {
    #[serde(flatten)]
    settings: Settings,
    autostart: bool,
}

#[tauri::command]
fn get_settings(app: AppHandle) -> SettingsView {
    SettingsView { settings: load_settings(&app), autostart: app.autolaunch().is_enabled().unwrap_or(false) }
}

#[tauri::command]
fn set_setting(app: AppHandle, key: String, value: serde_json::Value) {
    let on = value.as_bool().unwrap_or(false);
    match key.as_str() {
        "always_on_top" => set_on_top(&app, on),
        "mode" => set_mode(&app, value.as_str().unwrap_or("")),
        "letters" => set_letters(&app, on),
        "size" => set_size(&app, value.as_f64().unwrap_or(1.0)),
        "autostart" => set_autostart(&app, on),
        "intro_done" => set_intro_done(&app, on),
        "name" => set_name(&app, value.as_str().unwrap_or("")),
        _ => {}
    }
    let _ = app.emit("settings-changed", ());
}

// ---------------------------------------------------------------------------
// Surfaces to land on: dropped close above the top edge of a window, she lands
// right on it. Returns the visible stretches of other apps' window tops
// (physical px) as [left, top, right]: a top edge only counts where no window
// in front of it covers it, so one window can give several stretches.
// ---------------------------------------------------------------------------
#[cfg(windows)]
#[tauri::command]
fn surfaces() -> Vec<[i32; 3]> {
    use windows_sys::Win32::{
        Foundation::{BOOL, HWND, LPARAM, RECT},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic,
            IsWindowVisible, GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
        },
    };

    // a window on screen, front to back; `surface`: whether its top is one to land on
    struct Win {
        r: RECT,
        surface: bool,
    }

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let out = &mut *(lparam as *mut Vec<Win>);
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            return 1; // the cat's own windows
        }
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if ex & WS_EX_TRANSPARENT != 0 {
            return 1; // click-through overlays
        }
        let mut cloaked = 0u32;
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut u32 as *mut _, 4);
        if cloaked != 0 {
            return 1; // on another virtual desktop, or a suspended app
        }
        // the visible frame (GetWindowRect includes the invisible resize borders)
        let mut r: RECT = std::mem::zeroed();
        let size = std::mem::size_of::<RECT>() as u32;
        if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut RECT as *mut _, size) != 0 {
            GetWindowRect(hwnd, &mut r);
        }
        if r.right - r.left < 8 || r.bottom - r.top < 8 {
            return 1;
        }
        // tool windows (tooltips, the taskbar, popups) still cover what's
        // behind them, but aren't a surface of their own
        out.push(Win { r, surface: ex & WS_EX_TOOLWINDOW == 0 });
        1
    }

    let mut wins: Vec<Win> = Vec::new();
    unsafe { EnumWindows(Some(collect), &mut wins as *mut Vec<Win> as LPARAM) };

    let mut result = Vec::new();
    for (i, w) in wins.iter().enumerate() {
        if !w.surface {
            continue;
        }
        let top = w.r.top;
        // cut the top edge into the stretches no window in front of it covers
        let mut spans = vec![(w.r.left, w.r.right)];
        for f in &wins[..i] {
            if f.r.top > top || f.r.bottom <= top {
                continue;
            }
            spans = spans
                .into_iter()
                .flat_map(|(a, b)| {
                    if f.r.right <= a || f.r.left >= b {
                        vec![(a, b)]
                    } else {
                        [(a, f.r.left.min(b)), (f.r.right.max(a), b)].into_iter().filter(|(x, y)| y > x).collect()
                    }
                })
                .collect();
        }
        result.extend(spans.into_iter().map(|(a, b)| [a, top, b]));
    }
    result
}

#[cfg(not(windows))]
#[tauri::command]
fn surfaces() -> Vec<[i32; 3]> {
    Vec::new()
}

// ---------------------------------------------------------------------------
// The cursor: her window is click-through but for the cat herself, so the page
// has to know when the cursor is over it (and, following the mouse, where it
// is anywhere). Watching it here costs next to nothing; the page only hears
// about it ("cursor": [x, y], physical px) when it matters: at once while the
// cursor is in her window (or she follows it) and something has moved, a few
// times a second while all is still (she changes shape under a resting
// cursor), and just now and then while it's somewhere else.
// ---------------------------------------------------------------------------
/// Whether she follows the mouse (the mode): then she's told where it is all the time.
static FOLLOWING: AtomicBool = AtomicBool::new(false);

/// Where the cursor is, and her window: [left, top, right, bottom] (physical px).
#[cfg(windows)]
fn cursor_and_window(_app: &AppHandle, window: &WebviewWindow) -> Option<([i32; 2], [i32; 4])> {
    use windows_sys::Win32::{
        Foundation::{POINT, RECT},
        UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect},
    };
    let hwnd = window.hwnd().ok()?.0 as windows_sys::Win32::Foundation::HWND;
    let mut p = POINT { x: 0, y: 0 };
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    if unsafe { GetCursorPos(&mut p) == 0 || GetWindowRect(hwnd, &mut r) == 0 } {
        return None;
    }
    Some(([p.x, p.y], [r.left, r.top, r.right, r.bottom]))
}

#[cfg(not(windows))]
fn cursor_and_window(app: &AppHandle, window: &WebviewWindow) -> Option<([i32; 2], [i32; 4])> {
    let c = app.cursor_position().ok()?;
    let p = window.outer_position().ok()?;
    let s = window.outer_size().ok()?;
    Some(([c.x as i32, c.y as i32], [p.x, p.y, p.x + s.width as i32, p.y + s.height as i32]))
}

fn watch_cursor(app: AppHandle) {
    const TICK: Duration = Duration::from_millis(33);
    const STILL: u32 = 8; // ticks between two reports while nothing moves
    const AWAY: u32 = 30; // ... while the cursor is somewhere else
    let Some(window) = app.get_webview_window("main") else { return };
    std::thread::spawn(move || {
        let mut last = None;
        let mut was_inside = false;
        let mut since = AWAY;
        loop {
            std::thread::sleep(TICK);
            let Some((cursor, rect)) = cursor_and_window(&app, &window) else { continue };
            let inside = cursor[0] >= rect[0] && cursor[0] < rect[2] && cursor[1] >= rect[1] && cursor[1] < rect[3];
            let moved = last != Some((cursor, rect));
            last = Some((cursor, rect));
            since += 1;
            let every = match (inside || FOLLOWING.load(Ordering::Relaxed), moved) {
                (true, true) => 1,
                (true, false) => STILL,
                (false, _) => AWAY,
            };
            // (leaving her window: said at once, so it lets go of the mouse)
            if since >= every || inside != was_inside {
                since = 0;
                let _ = app.emit_to("main", "cursor", cursor);
            }
            was_inside = inside;
        }
    });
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
        .invoke_handler(tauri::generate_handler![show_menu, is_dev, get_settings, set_setting, surfaces, quit])
        .on_menu_event(handle_menu_event)
        .setup(|app| {
            // macOS: no Dock icon, the cat is the whole app (unless the dev panel is open).
            #[cfg(target_os = "macos")]
            if !dev_mode() {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            let handle = app.handle().clone();
            let settings = load_settings(&handle);
            apply_layer(&handle, on_top(&settings));
            FOLLOWING.store(settings.mode == "follow", Ordering::Relaxed);
            init_autostart(&handle);
            watch_cursor(handle.clone());

            // Clicking the cat brings it to the front; in desktop mode, sink it back
            // under the other windows as soon as you click somewhere else.
            if let Some(window) = app.get_webview_window("main") {
                let handle = handle.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        if !on_top(&load_settings(&handle)) {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn mode(stored: &str) -> String {
        read_settings(Some(stored)).mode
    }

    #[test]
    fn mode_from_settings() {
        assert_eq!(read_settings(None).mode, "wander");
        assert_eq!(mode("{}"), "wander");
        assert_eq!(mode(r#"{"mode":"stay"}"#), "stay");
        assert_eq!(mode(r#"{"mode":"follow"}"#), "follow");
        assert_eq!(mode(r#"{"mode":"nonsense"}"#), "wander");
        // from before there were modes
        assert_eq!(mode(r#"{"roam":true}"#), "wander");
        assert_eq!(mode(r#"{"roam":false}"#), "stay");
        assert_eq!(mode(r#"{"roam":false,"follow":true}"#), "follow");
        // a chosen mode wins over the old switches, which aren't written any more
        assert_eq!(mode(r#"{"mode":"stay","roam":true,"follow":true}"#), "stay");
        let json = serde_json::to_string(&read_settings(Some(r#"{"roam":false}"#))).unwrap();
        assert!(json.contains(r#""mode":"stay""#) && !json.contains("roam"));
    }
}
