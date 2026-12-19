// Hide the console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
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
}

/// What she can be set to, and how it's called in the menu.
/// (There used to be "Follow the mouse" too: now she follows the cucumber instead,
/// and a stored "follow" reads as the default.)
const MODES: [(&str, &str); 2] = [("stay", "Stay put"), ("wander", "Roam freely")];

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
    // (a file saved by Notepad or PowerShell may start with a byte order mark,
    // which serde_json won't read: it'd reset everything to the defaults)
    let stored = stored.map(|s| s.trim_start_matches('\u{feff}'));
    let mut settings = stored.and_then(parse_settings).unwrap_or_default();
    if !MODES.iter().any(|(id, _)| *id == settings.mode) {
        settings.mode = if settings.roam == Some(false) { "stay" } else { "wander" }.into();
    }
    settings
}

/// One unreadable value (say a hand-edited `"size": "big"`) only drops that
/// value: the rest, her name too, is kept.
fn parse_settings(text: &str) -> Option<Settings> {
    let mut value: serde_json::Value = serde_json::from_str(text).ok()?;
    if let Some(fields) = value.as_object_mut() {
        fields.retain(|key, field| {
            let one = serde_json::json!({ key.as_str(): field.clone() });
            serde_json::from_value::<Settings>(one).is_ok()
        });
    }
    serde_json::from_value(value).ok()
}

fn save_settings(app: &AppHandle, settings: &Settings) {
    if let Some(path) = settings_path(app) {
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string_pretty(settings) {
            let _ = write_whole(&path, &json);
        }
    }
}

/// Written next to it first, then swapped in: a write cut short (power cut,
/// crash) never leaves a half file, which would read as no settings at all
/// (the parcel again, her name gone, autostart back on).
fn write_whole(path: &std::path::Path, text: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut file = fs::File::create(&tmp)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?; // (on disk before the swap, or a power cut could keep an empty file)
    }
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// Puts the cat window on the top layer, or on the desktop layer (below all
/// other windows, but still visible on the desktop and after "Show desktop").
/// Until the intro is done she stays on the top layer either way: the name
/// field needs a window that can take the keyboard (desktop mode can't).
fn on_top(settings: &Settings) -> bool {
    settings.always_on_top || !settings.intro_done
}

/// The marks window (scratch marks, hearts and bubbles she leaves behind) goes
/// on the same layer as her: on the desktop layer, a window that's merely not
/// topmost would still sit in front of all your other windows.
fn apply_layer(app: &AppHandle, always_on_top: bool) {
    for label in ["main", "marks"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_always_on_top(always_on_top);
            attach_to_desktop(&window, !always_on_top);
        }
    }
    lift_marks_over(app, always_on_top);
}

/// The marks are on the glass in front of her: their window goes just above
/// hers, on whichever layer she's on (clicking her can bring her in front).
fn lift_marks_over(app: &AppHandle, always_on_top: bool) {
    let (Some(marks), Some(cat)) = (app.get_webview_window("marks"), app.get_webview_window("main")) else { return };
    place_above(&marks, &cat, always_on_top);
}

/// The marks window asks for this when new marks arrive, before showing them.
#[tauri::command]
fn lift_marks(app: AppHandle) {
    lift_marks_over(&app, on_top(&load_settings(&app)));
}

/// macOS: what AppKit does with her windows that Tauri has no setting for.
#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;

    use objc2::{
        ffi, msg_send,
        runtime::{AnyObject, Imp, Sel},
        sel,
    };

    /// NSWindowCollectionBehaviorStationary: Show Desktop and Mission Control
    /// leave the window where it is, like the desktop itself, instead of
    /// sweeping it off the screen with all the other windows.
    const STATIONARY: usize = 1 << 4;
    /// NSPopUpMenuWindowLevel: above the floating level she's on.
    const POP_UP_MENU_LEVEL: isize = 101;

    unsafe fn object<'a>(ns_window: *mut c_void) -> Option<&'a AnyObject> {
        (ns_window as *const AnyObject).as_ref()
    }

    /// Show Desktop doesn't sweep the window away (see STATIONARY).
    pub unsafe fn stay_on_show_desktop(ns_window: *mut c_void) {
        let Some(w) = object(ns_window) else { return };
        let behavior: usize = msg_send![w, collectionBehavior];
        let _: () = msg_send![w, setCollectionBehavior: behavior | STATIONARY];
    }

    /// The window goes on a level above hers, so clicking her (which brings
    /// her window to the front of its level) can't cover it.
    pub unsafe fn above_her(ns_window: *mut c_void) {
        let Some(w) = object(ns_window) else { return };
        let _: () = msg_send![w, setLevel: POP_UP_MENU_LEVEL];
    }

    /// To the front of its level, without activating the app.
    pub unsafe fn order_front(ns_window: *mut c_void) {
        let Some(w) = object(ns_window) else { return };
        let _: () = msg_send![w, orderFrontRegardless];
    }

    /// Lets her windows go up past the top of the screen, as they can on
    /// Windows. AppKit pulls a window back down whenever its top edge would be
    /// above the menu bar (constrainFrameRect:toScreen:), even a borderless
    /// one, so with the empty room her window has above her she'd stop well
    /// short of the top when dragged. This answers it with the frame
    /// unchanged, for the window class all of ours share (tao's TaoWindow).
    pub unsafe fn unconstrain(ns_window: *mut c_void) {
        #[repr(C)]
        #[derive(Clone, Copy)]
        struct Rect {
            x: f64,
            y: f64,
            w: f64,
            h: f64,
        }
        extern "C-unwind" fn unconstrained(_this: *mut AnyObject, _cmd: Sel, frame: Rect, _screen: *mut AnyObject) -> Rect {
            frame
        }
        let Some(w) = object(ns_window) else { return };
        let class = w.class() as *const _ as *mut _;
        const TYPES: &std::ffi::CStr = c"{CGRect={CGPoint=dd}{CGSize=dd}}@:{CGRect={CGPoint=dd}{CGSize=dd}}@";
        let imp: Imp = std::mem::transmute(unconstrained as extern "C-unwind" fn(_, _, _, _) -> _);
        // (adds it to that class, over NSWindow's: false if it's there already)
        ffi::class_addMethod(class, sel!(constrainFrameRect:toScreen:), imp, TYPES.as_ptr());
    }
}

/// macOS, at the start (on the main thread): all her windows may go past the
/// top of the screen and stay put through Show Desktop, and the cucumber is
/// on a level above hers.
#[cfg(target_os = "macos")]
fn macos_windows(app: &tauri::App) {
    for (label, window) in app.webview_windows() {
        let Ok(ns_window) = window.ns_window() else { continue };
        unsafe {
            macos::unconstrain(ns_window);
            macos::stay_on_show_desktop(ns_window);
            if label == "cucumber" {
                macos::above_her(ns_window);
            }
        }
    }
}

/// Windows: puts `window` directly above `below` in the z-order (under
/// whatever was above `below`), without activating it. Both are on the same
/// band (topmost or not, as `topmost` says). Inserting under a window of the
/// other band would pull `window` into that band: when the one above `below`
/// is topmost and they aren't, `below` is already the highest normal window,
/// so the top of the normal band is the same spot.
#[cfg(windows)]
fn place_above(window: &WebviewWindow, below: &WebviewWindow, topmost: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindow, GetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GW_HWNDPREV, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, WS_EX_TOPMOST,
    };
    let (Ok(hwnd), Ok(below)) = (window.hwnd(), below.hwnd()) else { return };
    let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
    unsafe {
        let prev = GetWindow(below.0 as _, GW_HWNDPREV);
        if prev == hwnd {
            return; // (already there)
        }
        let prev_topmost = !prev.is_null() && GetWindowLongPtrW(prev, GWL_EXSTYLE) & WS_EX_TOPMOST as isize != 0;
        let after = if prev.is_null() || prev_topmost != topmost { HWND_TOP } else { prev };
        SetWindowPos(hwnd, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

/// macOS: both sit on the same level as each other (no order between them is
/// guaranteed, but the marks are click-through and mostly clear of her).
#[cfg(not(windows))]
fn place_above(_window: &WebviewWindow, _below: &WebviewWindow, _topmost: bool) {}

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
/// Only ever set, never unset: unsetting it puts the window back on the normal
/// level, which would undo the floating level apply_layer has just set.
#[cfg(not(windows))]
fn attach_to_desktop(window: &WebviewWindow, on_desktop: bool) {
    if on_desktop {
        let _ = window.set_always_on_bottom(true);
    }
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

/// The sizes offered in the menu (in this order): full size is the largest.
const SIZES: [(f64, &str); 4] = [(1.0, "Large"), (0.85, "Medium"), (0.7, "Small"), (0.55, "Tiny")];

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

// ---------------------------------------------------------------------------
// The right-click menu: our own little window (menu.html), not a native menu,
// so it can be one flat list with what each thing is set to on the right, and
// even padding all round. Tapping a setting changes it right there and the
// menu stays open; the cucumber and Quit close it. It closes when it loses
// focus, on Escape, and (Windows) on any click outside it: in desktop mode
// her window never takes focus, so the menu may not get it either.
// ---------------------------------------------------------------------------
/// One row: kind is "action", "toggle", "choice" or "sep".
#[derive(Serialize)]
struct MenuEntry {
    id: &'static str,
    kind: &'static str,
    label: String,
    on: bool,
    value: String,
    options: Vec<String>,
    enabled: bool,
}

impl MenuEntry {
    fn new(id: &'static str, kind: &'static str, label: impl Into<String>) -> Self {
        Self { id, kind, label: label.into(), on: false, value: String::new(), options: Vec::new(), enabled: true }
    }
    fn toggle(id: &'static str, label: &str, on: bool) -> Self {
        Self { on, ..Self::new(id, "toggle", label) }
    }
    fn choice(id: &'static str, label: &str, value: &str, options: impl Iterator<Item = &'static str>) -> Self {
        Self { value: value.into(), options: options.map(String::from).collect(), ..Self::new(id, "choice", label) }
    }
    fn sep() -> Self {
        Self::new("", "sep", "")
    }
}

/// What the menu was opened for: still in her parcel (the first-start intro:
/// only what makes sense before she's out, no mode, no letters, no cucumber),
/// and no_treat (no giving her a cucumber: she's asleep, off for a letter or
/// has one in her mouth).
static MENU_FOR: Mutex<(bool, bool)> = Mutex::new((false, false));
/// The menu window is on screen.
static MENU_OPEN: AtomicBool = AtomicBool::new(false);
/// Where it was opened (the cursor, physical px).
static MENU_AT: Mutex<[i32; 2]> = Mutex::new([0, 0]);

fn size_label(size: f64) -> &'static str {
    SIZES.iter().find(|(value, _)| (size - value).abs() < 0.01).map_or("Custom", |(_, label)| *label)
}

fn menu_entries(app: &AppHandle) -> Vec<MenuEntry> {
    let (intro, no_treat) = *MENU_FOR.lock().unwrap();
    let settings = load_settings(app);
    let out = CUCUMBER.load(Ordering::Relaxed);
    let name = settings.name.trim();
    let treat = if out {
        "Put the cucumber away".to_string()
    } else if name.is_empty() {
        "Give her a cucumber".to_string()
    } else {
        format!("Give {name} a cucumber")
    };
    let mode_now = MODES.iter().find(|(id, _)| *id == settings.mode).map_or("", |(_, label)| *label);
    let size_now = size_label(settings.size);
    // (a size the dev panel set that isn't one of these is shown as it is)
    let sizes = SIZES.iter().map(|(_, label)| *label).chain((size_now == "Custom").then_some("Custom"));

    let on_top = MenuEntry::toggle("on_top", "Always on top", settings.always_on_top);
    let size = MenuEntry::choice("size", "Size", size_now, sizes);
    let autostart = MenuEntry::toggle("autostart", "Start with computer", app.autolaunch().is_enabled().unwrap_or(false));
    let quit = MenuEntry::new("quit", "action", "Quit gadse");
    if intro {
        return vec![size, on_top, autostart, MenuEntry::sep(), quit];
    }
    // feeding her, then the settings (what she does first, then how she
    // looks, then the app's own), then Quit
    vec![
        MenuEntry { enabled: out || !no_treat, ..MenuEntry::new("cucumber", "action", treat) },
        MenuEntry::sep(),
        MenuEntry::choice("mode", "Mode", mode_now, MODES.iter().map(|(_, label)| *label)),
        MenuEntry::toggle("letters", "Bring letters", settings.letters),
        size,
        on_top,
        autostart,
        MenuEntry::sep(),
        quit,
    ]
}

/// The menu page (re)draws the list; open: it's about to be shown, and it
/// answers with its size (menu_open).
fn send_menu(app: &AppHandle, open: bool) {
    let _ = app.emit_to("menu", "menu", serde_json::json!({ "items": menu_entries(app), "open": open }));
}

/// Called from the cat on right-click: the menu opens at the cursor.
#[tauri::command]
fn show_menu(app: AppHandle, intro: Option<bool>, no_treat: Option<bool>) {
    *MENU_FOR.lock().unwrap() = (intro.unwrap_or(false), no_treat.unwrap_or(false));
    if let Ok(c) = app.cursor_position() {
        *MENU_AT.lock().unwrap() = [c.x.round() as i32, c.y.round() as i32];
    }
    send_menu(&app, true);
}

/// The page is drawn and this big (logical px, with its margin): it goes
/// with its top left corner at the cursor (the panel's, inside the margin),
/// or its right or bottom edge where there's no room, inside the screen.
#[tauri::command]
fn menu_open(app: AppHandle, w: f64, h: f64) {
    const MARGIN: f64 = 14.0; // (menu.html: --margin)
    let Some(window) = app.get_webview_window("menu") else { return };
    let [cx, cy] = *MENU_AT.lock().unwrap();
    let (cursor, area, unit) = screen_at(&app, [cx as f64, cy as f64]);
    let (w, h, m) = ((w * unit).round(), (h * unit).round(), (MARGIN * unit).round());
    let [cx, cy] = cursor;
    let mut x = cx - m;
    let mut y = cy - m;
    if let Some([left, top, right, bottom]) = area {
        if x + w - m > right {
            x = cx - w + m;
        }
        if y + h - m > bottom {
            y = cy - h + m;
        }
        x = x.clamp(left - m, (right - w + m).max(left - m));
        y = y.clamp(top - m, (bottom - h + m).max(top - m));
    }
    place_menu(&window, [x, y], [w, h]);
    let _ = window.show();
    raise(&window); // (in front of her, whatever layer she's on)
    let _ = window.set_focus();
    MENU_OPEN.store(true, Ordering::Relaxed);
}

/// The cursor (given in physical px, as cursor_position has it) and the work
/// area of the screen it's on, [left, top, right, bottom], in the units the
/// menu is placed in, and how many of those a logical px is: physical px
/// (Windows), or points on macOS. (There, cursor_position is in the main
/// screen's pixels but monitor_from_point wants points, so on a Retina screen
/// asking with the cursor as it is finds no screen, or the wrong one.)
#[cfg(target_os = "macos")]
fn screen_at(app: &AppHandle, cursor: [f64; 2]) -> ([f64; 2], Option<[f64; 4]>, f64) {
    let main = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    let c = [cursor[0] / main, cursor[1] / main];
    let area = app.monitor_from_point(c[0], c[1]).ok().flatten().map(|m| {
        let (a, s) = (m.work_area(), m.scale_factor());
        let (left, top) = (a.position.x as f64 / s, a.position.y as f64 / s);
        [left, top, left + a.size.width as f64 / s, top + a.size.height as f64 / s]
    });
    (c, area, 1.0)
}

#[cfg(not(target_os = "macos"))]
fn screen_at(app: &AppHandle, cursor: [f64; 2]) -> ([f64; 2], Option<[f64; 4]>, f64) {
    let monitor = app.monitor_from_point(cursor[0], cursor[1]).ok().flatten();
    let scale = monitor.as_ref().map_or(1.0, |m| m.scale_factor());
    let area = monitor.map(|m| {
        let a = m.work_area();
        let (left, top) = (a.position.x as f64, a.position.y as f64);
        [left, top, left + a.size.width as f64, top + a.size.height as f64]
    });
    (cursor, area, scale)
}

/// Puts the menu there, this big (in screen_at's units).
#[cfg(target_os = "macos")]
fn place_menu(window: &WebviewWindow, at: [f64; 2], size: [f64; 2]) {
    let _ = window.set_position(tauri::LogicalPosition::new(at[0], at[1]));
    let _ = window.set_size(tauri::LogicalSize::new(size[0], size[1]));
}

#[cfg(not(target_os = "macos"))]
fn place_menu(window: &WebviewWindow, at: [f64; 2], size: [f64; 2]) {
    let _ = window.set_position(tauri::PhysicalPosition::new(at[0] as i32, at[1] as i32));
    let _ = window.set_size(tauri::PhysicalSize::new(size[0] as u32, size[1] as u32));
}

#[tauri::command]
fn menu_close(app: AppHandle) {
    close_menu(&app);
}

fn close_menu(app: &AppHandle) {
    if MENU_OPEN.swap(false, Ordering::Relaxed) {
        if let Some(window) = app.get_webview_window("menu") {
            let _ = window.hide();
        }
    }
}

/// A row was tapped: a tick goes on or off, a choice goes on to the next one
/// (and round again), and the menu shows it; the cucumber and Quit close it.
#[tauri::command]
fn menu_pick(app: AppHandle, id: String) {
    let settings = load_settings(&app);
    match id.as_str() {
        "cucumber" => {
            close_menu(&app);
            let (_, no_treat) = *MENU_FOR.lock().unwrap();
            let out = CUCUMBER.load(Ordering::Relaxed);
            if out || !no_treat {
                set_cucumber(&app, !out, false);
            }
            return;
        }
        "quit" => {
            close_menu(&app);
            app.exit(0);
            return;
        }
        "on_top" => set_on_top(&app, !settings.always_on_top),
        "letters" => set_letters(&app, !settings.letters),
        "autostart" => set_autostart(&app, !app.autolaunch().is_enabled().unwrap_or(false)),
        "mode" => {
            let i = MODES.iter().position(|(id, _)| *id == settings.mode).map_or(0, |i| i + 1);
            set_mode(&app, MODES[i % MODES.len()].0);
        }
        "size" => {
            let i = SIZES.iter().position(|(v, _)| (settings.size - v).abs() < 0.01).map_or(0, |i| i + 1);
            set_size(&app, SIZES[i % SIZES.len()].0);
        }
        _ => return,
    }
    let _ = app.emit("settings-changed", ());
    send_menu(&app, false);
    // (switching "Always on top" puts her window back on the top layer, in
    // front of the menu and the cucumber: they go back in front of her)
    for label in ["menu", "cucumber"] {
        if let Some(window) = app.get_webview_window(label) {
            raise(&window);
        }
    }
}

/// Puts a window of ours that's always on top back in front of the others.
#[cfg(windows)]
fn raise(window: &WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE};
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        SetWindowPos(hwnd.0 as _, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

/// macOS: to the front of its level, without making gadse the active app.
/// (Not by switching "always on top" off and on, as Linux does: that would put
/// the cucumber back on the floating level, under her, see macos_windows.)
#[cfg(target_os = "macos")]
fn raise(window: &WebviewWindow) {
    let w = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(ns_window) = w.ns_window() {
            unsafe { macos::order_front(ns_window) };
        }
    });
}

#[cfg(not(any(windows, target_os = "macos")))]
fn raise(window: &WebviewWindow) {
    let _ = window.set_always_on_top(false);
    let _ = window.set_always_on_top(true);
}

/// Windows: a click anywhere outside the open menu closes it (watch_cursor
/// asks every tick). pressed: whether a mouse button was down last time, so
/// only a new press counts (not the one that opened it).
#[cfg(windows)]
fn menu_click_outside(app: &AppHandle, cursor: [i32; 2], pressed: &mut bool) {
    use windows_sys::Win32::{
        Foundation::RECT,
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON},
            WindowsAndMessaging::GetWindowRect,
        },
    };
    let down = unsafe { [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].iter().any(|&k| GetAsyncKeyState(k as i32) as u16 & 0x8000 != 0) };
    let new_press = down && !*pressed;
    *pressed = down;
    if !new_press || !MENU_OPEN.load(Ordering::Relaxed) {
        return;
    }
    let Some(window) = app.get_webview_window("menu") else { return };
    let Ok(hwnd) = window.hwnd() else { return };
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    if unsafe { GetWindowRect(hwnd.0 as _, &mut r) } == 0 {
        return;
    }
    if cursor[0] < r.left || cursor[0] >= r.right || cursor[1] < r.top || cursor[1] >= r.bottom {
        close_menu(app);
    }
}

#[cfg(not(windows))]
fn menu_click_outside(_app: &AppHandle, _cursor: [i32; 2], _pressed: &mut bool) {}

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
// Out of sight: whether anyone can see her right now (main.js asks every half
// second). `rect` is her body on the screen (physical px: left, top, right,
// bottom). 2: no one's there at all, the screen is locked or off (or a
// screen saver runs, or another user's session is on screen): she waits,
// her whole life paused. 1: she isn't drawn, a game has the screen to itself (exclusive
// fullscreen) or one window in front of her covers all of her. 0: seen.
// Anything uncertain counts as seen: a cat left frozen in view would be far
// worse than one drawn for no one. Also: how long (s) since anyone last
// touched the mouse or keyboard.
// ---------------------------------------------------------------------------
#[cfg(windows)]
#[tauri::command]
fn out_of_sight(app: AppHandle, rect: [i32; 4]) -> (u8, u32) {
    (sight(&app, rect), idle_secs())
}

/// Whether the display is on (dimmed counts as on): Windows says so whenever
/// it changes (watch_display), and once at the start.
#[cfg(windows)]
static DISPLAY_ON: AtomicBool = AtomicBool::new(true);

#[cfg(windows)]
fn watch_display() {
    use windows_sys::Win32::{
        System::{
            Power::{PowerSettingRegisterNotification, DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, POWERBROADCAST_SETTING},
            SystemServices::GUID_CONSOLE_DISPLAY_STATE,
        },
        UI::WindowsAndMessaging::{DEVICE_NOTIFY_CALLBACK, PBT_POWERSETTINGCHANGE},
    };
    unsafe extern "system" fn changed(_: *const std::ffi::c_void, kind: u32, setting: *const std::ffi::c_void) -> u32 {
        if kind == PBT_POWERSETTINGCHANGE && !setting.is_null() {
            let s = &*(setting as *const POWERBROADCAST_SETTING);
            if s.DataLength >= 4 { // (the only setting asked for: GUID_CONSOLE_DISPLAY_STATE)
                let state = std::ptr::read_unaligned(s.Data.as_ptr() as *const u32);
                DISPLAY_ON.store(state != 0, Ordering::Relaxed); // 0 off, 1 on, 2 dimmed
            }
        }
        0
    }
    // (both live as long as the app: never unregistered)
    let params = Box::leak(Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback: Some(changed), Context: std::ptr::null_mut() }));
    let mut handle = std::ptr::null_mut();
    unsafe {
        PowerSettingRegisterNotification(
            &GUID_CONSOLE_DISPLAY_STATE,
            DEVICE_NOTIFY_CALLBACK,
            params as *mut DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS as _,
            &mut handle,
        );
    }
}

#[cfg(not(windows))]
fn watch_display() {}

#[cfg(windows)]
fn idle_secs() -> u32 {
    use windows_sys::Win32::{
        System::SystemInformation::GetTickCount,
        UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
    };
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0;
    }
    unsafe { GetTickCount() }.wrapping_sub(info.dwTime) / 1000
}

#[cfg(windows)]
fn sight(app: &AppHandle, rect: [i32; 4]) -> u8 {
    use windows_sys::Win32::{
        Foundation::{BOOL, HWND, LPARAM, RECT},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
        UI::{
            Shell::{SHQueryUserNotificationState, QUNS_NOT_PRESENT, QUNS_RUNNING_D3D_FULL_SCREEN},
            WindowsAndMessaging::{
                EnumWindows, GetWindowLongPtrW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE,
                WS_EX_TRANSPARENT,
            },
        },
    };

    // (off, but someone just touched the mouse or keyboard: it's coming back
    // on, or a message saying it is went missing; either way, she's seen)
    if !DISPLAY_ON.load(Ordering::Relaxed) && idle_secs() >= 2 {
        return 2;
    }
    let mut state = 0;
    if unsafe { SHQueryUserNotificationState(&mut state) } == 0 {
        if state == QUNS_NOT_PRESENT {
            return 2;
        }
        if state == QUNS_RUNNING_D3D_FULL_SCREEN {
            return 1;
        }
    }

    let Some(Ok(hwnd)) = app.get_webview_window("main").map(|w| w.hwnd()) else { return 0 };
    struct Look {
        cat: HWND,
        body: [i32; 4],
        covered: bool,
    }
    // the windows in front of hers, front to back, until hers
    unsafe extern "system" fn look(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let l = &mut *(lparam as *mut Look);
        if hwnd == l.cat {
            return 0;
        }
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            return 1; // her own (the marks over her are see-through)
        }
        if GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT != 0 {
            return 1; // click-through overlays, likely see-through
        }
        let mut cloaked = 0u32;
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut u32 as *mut _, 4);
        if cloaked != 0 {
            return 1;
        }
        let mut r: RECT = std::mem::zeroed();
        let size = std::mem::size_of::<RECT>() as u32;
        if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut RECT as *mut _, size) != 0 {
            return 1;
        }
        let [x0, y0, x1, y1] = l.body;
        if r.left <= x0 && r.top <= y0 && r.right >= x1 && r.bottom >= y1 {
            l.covered = true;
            return 0;
        }
        1
    }
    let mut l = Look { cat: hwnd.0 as HWND, body: rect, covered: false };
    unsafe { EnumWindows(Some(look), &mut l as *mut Look as LPARAM) };
    l.covered as u8
}

#[cfg(not(windows))]
#[tauri::command]
fn out_of_sight(_app: AppHandle, _rect: [i32; 4]) -> (u8, u32) {
    (0, 0)
}

// ---------------------------------------------------------------------------
// The cursor: her window is click-through but for the cat herself, so the page
// has to know when the cursor is over it (and, with the cucumber out, where it
// is anywhere). Watching it here costs next to nothing; the page only hears
// about it ("cursor": [x, y], physical px) when it matters: at once while the
// cursor is in her window (or the cucumber is out) and something has moved, a
// few times a second while all is still (she changes shape under a resting
// cursor), and just now and then while it's somewhere else.
// ---------------------------------------------------------------------------
/// Whether the cucumber is out (on the cursor): then she follows it, and she's
/// told where it is all the time.
static CUCUMBER: AtomicBool = AtomicBool::new(false);
/// Whether its window is on the cursor: a little longer than it's out, while
/// it shrinks away there (cucumber.html animates it in and out).
static CUCUMBER_SHOWN: AtomicBool = AtomicBool::new(false);
/// Counts every out and away, so a put-away that's overtaken by the next one
/// doesn't park it.
static CUCUMBER_GEN: AtomicU64 = AtomicU64::new(0);
/// How long it shrinks away on the cursor before it's parked (a touch longer
/// than cucumber.html's animation, so it has painted itself empty).
const CUCUMBER_OUT_MS: u64 = 260;
/// Eaten: the page draws a slice of its own right where it was (and takes it
/// to her mouth); this one is gone at once, parked as soon as it has painted
/// itself empty.
const CUCUMBER_GONE_MS: u64 = 60;

/// Out or away: the page hears about it ("cucumber": bool), and so does the
/// cucumber's own page ("cucumber-anim": "in" | "out" | "gone"); the
/// watch_cursor thread puts its window on the cursor. Away, it shrinks away
/// and is then hidden (see park_cucumber). instant: she took it.
/// An open menu is redrawn, so its row says give or put away as it is now
/// (she can eat it while the menu's still open).
fn set_cucumber(app: &AppHandle, out: bool, instant: bool) {
    let was = CUCUMBER.swap(out, Ordering::Relaxed);
    let gen = CUCUMBER_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    if out {
        CUCUMBER_SHOWN.store(true, Ordering::Relaxed);
        let _ = app.emit_to("cucumber", "cucumber-anim", "in");
    } else if was || CUCUMBER_SHOWN.load(Ordering::Relaxed) {
        let _ = app.emit_to("cucumber", "cucumber-anim", if instant { "gone" } else { "out" });
        let wait = if instant { CUCUMBER_GONE_MS } else { CUCUMBER_OUT_MS };
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(wait));
            if CUCUMBER_GEN.load(Ordering::Relaxed) == gen {
                CUCUMBER_SHOWN.store(false, Ordering::Relaxed);
            }
        });
    }
    let _ = app.emit_to("main", "cucumber", out);
    if MENU_OPEN.load(Ordering::Relaxed) {
        send_menu(app, false);
    }
}

/// Called from the page: she ate it (instant), or it's put away (she fell
/// asleep, ...).
#[tauri::command]
fn cucumber(app: AppHandle, out: bool, instant: Option<bool>) {
    set_cucumber(&app, out, instant.unwrap_or(false));
}

/// The cucumber's window is CUCUMBER_SIZE logical px square; the cursor's tip
/// is at CUCUMBER_TIP in it (so the piece sits just above and left of the tip,
/// the arrow pointing into it). Must match cucumber.html / tauri.conf.json.
const CUCUMBER_TIP: [f64; 2] = [42.0, 40.0];

/// Moves the cucumber's window there (physical px) and shows it, keeping it
/// above everything, her window too (clicking her brings hers to the front).
#[cfg(windows)]
fn place_cucumber(window: &WebviewWindow, at: [i32; 2]) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOSIZE, SWP_SHOWWINDOW};
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        SetWindowPos(hwnd.0 as _, HWND_TOPMOST, at[0], at[1], 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

/// Put away: hidden, and parked far off the screen too. Only parking it isn't
/// enough: Windows pulls windows that are on no screen back onto one when the
/// displays change (waking up, a monitor plugged in or out, scaling), and it
/// would sit in the top left corner. (Hidden and shown right here, with the
/// same call that moves it, so the webview inside is left as it is.)
#[cfg(windows)]
fn park_cucumber(window: &WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER};
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        SetWindowPos(hwnd.0 as _, 0 as _, -20000, -20000, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_HIDEWINDOW);
    }
}

/// Windows: whether it's her window under the cursor (and not some other
/// window in front of her there). Ours that let clicks through (the
/// cucumber, the marks) don't count.
#[cfg(windows)]
fn hers_at(window: &WebviewWindow, cursor: [i32; 2]) -> bool {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{GetAncestor, WindowFromPoint, GA_ROOT},
    };
    let Ok(hwnd) = window.hwnd() else { return true };
    unsafe {
        let at = WindowFromPoint(POINT { x: cursor[0], y: cursor[1] });
        !at.is_null() && std::ptr::eq(GetAncestor(at, GA_ROOT), hwnd.0 as _)
    }
}

#[cfg(not(windows))]
fn hers_at(_window: &WebviewWindow, _cursor: [i32; 2]) -> bool {
    true
}

#[cfg(not(windows))]
fn place_cucumber(window: &WebviewWindow, at: [i32; 2]) {
    let _ = window.set_position(tauri::PhysicalPosition::new(at[0], at[1]));
    let _ = window.show();
}

#[cfg(not(windows))]
fn park_cucumber(window: &WebviewWindow) {
    let _ = window.hide();
    let _ = window.set_position(tauri::PhysicalPosition::new(-20000, -20000));
}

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
    const TICK_CUCUMBER: Duration = Duration::from_millis(15); // (it keeps up with the cursor)
    const STILL: u32 = 8; // ticks between two reports while nothing moves
    const AWAY: u32 = 30; // ... while the cursor is somewhere else
    let Some(window) = app.get_webview_window("main") else { return };
    let treat = app.get_webview_window("cucumber");
    std::thread::spawn(move || {
        let mut last = None;
        let mut was_inside = false;
        let mut since = AWAY;
        let mut placed: Option<[i32; 2]> = None; // where the cucumber's window is (None: away)
        let mut scale = 1.0;
        let mut pressed = false; // (a mouse button was down, see menu_click_outside)
        loop {
            let quick = CUCUMBER_SHOWN.load(Ordering::Relaxed) || MENU_OPEN.load(Ordering::Relaxed);
            std::thread::sleep(if quick { TICK_CUCUMBER } else { TICK });
            let out = CUCUMBER.load(Ordering::Relaxed);
            let shown = CUCUMBER_SHOWN.load(Ordering::Relaxed);
            let Some((cursor, rect)) = cursor_and_window(&app, &window) else { continue };
            menu_click_outside(&app, cursor, &mut pressed);
            // the cucumber stays on the cursor (while it's out, and while it
            // shrinks away); gone, it's parked (here too, in case it was put
            // back on the cursor just as it was put away)
            if let Some(treat) = &treat {
                if shown {
                    if placed.is_none() {
                        scale = treat.scale_factor().unwrap_or(1.0);
                    }
                    let at = [
                        cursor[0] - (CUCUMBER_TIP[0] * scale).round() as i32,
                        cursor[1] - (CUCUMBER_TIP[1] * scale).round() as i32,
                    ];
                    if placed != Some(at) {
                        place_cucumber(treat, at);
                        placed = Some(at);
                    }
                } else if placed.take().is_some() {
                    park_cucumber(treat);
                }
            }
            let inside = cursor[0] >= rect[0] && cursor[0] < rect[2] && cursor[1] >= rect[1] && cursor[1] < rect[3];
            let moved = last != Some((cursor, rect));
            last = Some((cursor, rect));
            since += 1;
            let every = match (inside || out, moved) {
                (true, true) => 1,
                (true, false) => STILL,
                (false, _) => AWAY,
            };
            // (leaving her window: said at once, so it lets go of the mouse)
            if since >= every || inside != was_inside {
                since = 0;
                // (with the cucumber out: whether she's really there to be fed)
                let seen = !out || hers_at(&window, cursor);
                let _ = app.emit_to("main", "cursor", [cursor[0], cursor[1], seen as i32]);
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
        .invoke_handler(tauri::generate_handler![
            show_menu, menu_open, menu_pick, menu_close, is_dev, get_settings, set_setting, surfaces, out_of_sight, cucumber, lift_marks, quit
        ])
        .setup(|app| {
            // macOS: no Dock icon, the cat is the whole app (unless the dev panel is open).
            #[cfg(target_os = "macos")]
            if !dev_mode() {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            #[cfg(target_os = "macos")]
            macos_windows(app);

            let handle = app.handle().clone();
            let settings = load_settings(&handle);
            apply_layer(&handle, on_top(&settings));
            // the cucumber on the cursor never takes a click
            // (and it starts put away: created shown, so its page draws, then hidden)
            if let Some(treat) = app.get_webview_window("cucumber") {
                let _ = treat.set_ignore_cursor_events(true);
                park_cucumber(&treat);
            }
            // the menu closes when it loses focus
            if let Some(menu) = app.get_webview_window("menu") {
                let handle = handle.clone();
                menu.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(false) = event {
                        close_menu(&handle);
                    }
                });
            }
            init_autostart(&handle);
            watch_cursor(handle.clone());
            watch_display();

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
        // "Follow the mouse" is gone (she follows the cucumber now)
        assert_eq!(mode(r#"{"mode":"follow"}"#), "wander");
        assert_eq!(mode(r#"{"mode":"nonsense"}"#), "wander");
        // from before there were modes
        assert_eq!(mode(r#"{"roam":true}"#), "wander");
        assert_eq!(mode(r#"{"roam":false}"#), "stay");
        assert_eq!(mode(r#"{"roam":false,"follow":true}"#), "stay");
        // a chosen mode wins over the old switches, which aren't written any more
        assert_eq!(mode(r#"{"mode":"stay","roam":true,"follow":true}"#), "stay");
        let json = serde_json::to_string(&read_settings(Some(r#"{"roam":false}"#))).unwrap();
        assert!(json.contains(r#""mode":"stay""#) && !json.contains("roam"));
        // a byte order mark in front doesn't lose her settings
        let bom = read_settings(Some("\u{feff}{\"mode\":\"stay\",\"intro_done\":true,\"name\":\"MO\"}"));
        assert!(bom.mode == "stay" && bom.intro_done && bom.name == "MO");
        // one unreadable value only loses that one
        let bad = read_settings(Some(r#"{"size":"big","intro_done":true,"name":"MO"}"#));
        assert!(bad.size == 0.85 && bad.intro_done && bad.name == "MO");
    }

    #[test]
    fn settings_replaced_whole() {
        let dir = std::env::temp_dir().join(format!("gadse-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        write_whole(&path, r#"{"mode":"stay","name":"A LONG NAME"}"#).unwrap();
        write_whole(&path, r#"{"mode":"wander"}"#).unwrap(); // (shorter: nothing of the old one left over)
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"mode":"wander"}"#);
        assert!(!path.with_extension("json.tmp").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
