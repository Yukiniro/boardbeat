mod engine;
mod i18n;
#[cfg(target_os = "macos")]
mod macos_menu;
mod media;
mod microphone;
mod settings;
mod surface;
#[cfg(any(target_os = "macos", windows))]
mod system_audio;
mod update;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use boardbeat_core::{PackInfo, PhysicalKey, Soundpack, TrackerStats};
use boardbeat_input::{InputError, InputEvent, InputService, Permission};
use serde::Serialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::path::BaseDirectory;
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, RunEvent, State, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use engine::{AudioStatus, AutoPause, Command, EngineHandle, PreviewEdge};
use i18n::{Locale, LocalePreference, messages};
use settings::{DEFAULT_PACK, IslandStyle, IslandWidth, OutputDevice, Settings, SettingsFile, clamp_volume};
use update::UpdateState;

const SOUNDS_RESOURCE: &str = "sounds";
const ISLAND_CHANGED: &str = "boardbeat://island-changed";
const PACK_MENU_PREFIX: &str = "pack:";
const VOLUME_MENU_PREFIX: &str = "volume:";
const UPDATE_MENU_ID: &str = "update";
const PERMISSION_POLL: Duration = Duration::from_millis(1500);
/// Passed by the login item, so a launch at login stays in the tray.
const AUTOSTART_ARG: &str = "--autostart";

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum InputStatus {
    Running,
    NeedsPermission,
    Unsupported,
    Failed { message: String },
}

struct Input {
    service: Option<InputService>,
    status: InputStatus,
}

struct Tray {
    icon: TrayIcon<Wry>,
    update: MenuItem<Wry>,
    pause: MenuItem<Wry>,
    volume_menu: Submenu<Wry>,
    volume_items: Vec<CheckMenuItem<Wry>>,
    pack_menu: Submenu<Wry>,
    pack_items: Vec<CheckMenuItem<Wry>>,
    open: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

struct AppState {
    engine: EngineHandle,
    /// Whether this system can tell other apps' playback from BoardBeat's own.
    media_available: bool,
    packs: Vec<Arc<Soundpack>>,
    settings: Mutex<Settings>,
    settings_file: SettingsFile,
    pending_size: Mutex<Option<LogicalSize<u32>>>,
    system_locale: Option<String>,
    input: Mutex<Input>,
    autostart: Mutex<bool>,
    update: Mutex<UpdateState>,
    tray: Tray,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    platform: &'static str,
    input: InputStatus,
    audio: AudioStatus,
    paused: bool,
    pause_on_mic: bool,
    mic_active: Option<bool>,
    pause_on_media: bool,
    media_active: Option<bool>,
    media_available: bool,
    island: bool,
    island_width: IslandWidth,
    island_style: IslandStyle,
    volume: f32,
    autostart: bool,
    pack: PackInfo,
    packs: Vec<PackInfo>,
    locale: Locale,
    locale_preference: LocalePreference,
    output_device: Option<OutputDevice>,
    version: String,
    update: UpdateState,
    stats: TrackerStats,
    voices_played: u64,
}

impl AppState {
    fn status(&self) -> Status {
        let settings = self.settings.lock().unwrap().clone();
        let engine = self.engine.status();
        Status {
            platform: std::env::consts::OS,
            input: self.input.lock().unwrap().status.clone(),
            audio: engine.audio,
            paused: settings.paused,
            pause_on_mic: settings.pause_on_mic,
            mic_active: engine.mic_active,
            pause_on_media: settings.pause_on_media && self.media_available,
            media_active: engine.media_active,
            media_available: self.media_available,
            island: settings.island,
            island_width: settings.island_width,
            island_style: settings.island_style,
            volume: settings.volume,
            autostart: *self.autostart.lock().unwrap(),
            pack: self.pack(&settings.pack).info.clone(),
            packs: self.packs.iter().map(|p| p.info.clone()).collect(),
            locale: i18n::resolve(settings.locale, self.system_locale.as_deref()),
            locale_preference: settings.locale,
            output_device: settings.output_device,
            version: self.tray.icon.app_handle().package_info().version.to_string(),
            update: self.update.lock().unwrap().clone(),
            stats: engine.stats,
            voices_played: engine.voices_played,
        }
    }

    fn locale(&self) -> Locale {
        i18n::resolve(self.settings.lock().unwrap().locale, self.system_locale.as_deref())
    }

    fn relabel_menus(&self) {
        let paused = self.settings.lock().unwrap().paused;
        let locale = self.locale();
        let text = messages(locale);
        let tray = &self.tray;
        let _ = tray.icon.set_tooltip(Some(&text.tray_tooltip));
        let _ = tray.pause.set_text(pause_label(locale, paused));
        let volume = self.settings.lock().unwrap().volume;
        self.show_volume(volume);
        let _ = tray.pack_menu.set_text(&text.tone);
        for item in &tray.pack_items {
            let menu_id = item.id();
            let Some(id) = menu_id.as_ref().strip_prefix(PACK_MENU_PREFIX) else { continue };
            let Some(pack) = self.packs.iter().find(|pack| pack.info.id == id) else { continue };
            let _ = item.set_text(pack_label(locale, &pack.info));
        }
        let _ = tray.open.set_text(&text.open_app_settings);
        self.refresh_update_menu();
        let _ = tray.quit.set_text(&text.quit);
        #[cfg(target_os = "macos")]
        if let Err(error) = macos_menu::install(tray.icon.app_handle(), text) {
            eprintln!("Could not localize the application menu: {error}");
        }
    }

    fn update_settings(&self, change: impl FnOnce(&mut Settings)) -> Settings {
        let mut settings = self.settings.lock().unwrap();
        change(&mut settings);
        if let Err(error) = self.settings_file.save(&settings) {
            eprintln!("Could not save settings: {error}");
        }
        settings.clone()
    }

    // Keep resize events in memory while dragging. Flush on blur, hide or quit.
    fn save_window_size(&self) {
        if let Some(size) = self.pending_size.lock().unwrap().take() {
            self.update_settings(|settings| settings.window_size = Some(size));
        }
    }

    fn flush_for_update(&self) -> std::io::Result<()> {
        let size = self.pending_size.lock().unwrap().take();
        let mut settings = self.settings.lock().unwrap();
        if size.is_some() {
            settings.window_size = size;
        }
        self.settings_file.save(&settings)
    }

    /// The pack with this id, or the first pack when the id is unknown
    /// (e.g. a pack that a newer version removed).
    fn pack(&self, id: &str) -> &Arc<Soundpack> {
        self.packs.iter().find(|p| p.info.id == id).unwrap_or(&self.packs[0])
    }

    fn set_pack(&self, id: &str) {
        let pack = Arc::clone(self.pack(id));
        self.update_settings(|s| s.pack = pack.info.id.clone());
        self.engine.send(Command::SetPack(Arc::clone(&pack)));
        for item in &self.tray.pack_items {
            let _ = item.set_checked(item.id().as_ref() == pack_menu_id(&pack.info.id));
        }
    }

    fn show_volume(&self, volume: f32) {
        let percent = (volume * 100.0).round() as u8;
        let label = format!("{}  {percent}%", messages(self.locale()).volume);
        let _ = self.tray.volume_menu.set_text(label);
        for item in &self.tray.volume_items {
            let _ = item.set_checked(volume_percent(item.id().as_ref()) == Some(percent));
        }
    }

    fn set_volume(&self, volume: f32) {
        let volume = clamp_volume(volume);
        self.update_settings(|s| s.volume = volume);
        self.engine.send(Command::SetVolume(volume));
        self.show_volume(volume);
    }

    fn set_paused(&self, paused: bool) {
        self.update_settings(|s| s.paused = paused);
        self.engine.send(Command::SetPaused(paused));
        let _ = self.tray.pause.set_text(pause_label(self.locale(), paused));
    }

    /// Starts observing the keyboard if it is not already running. Safe to
    /// call repeatedly, e.g. while waiting for the permission to be granted.
    fn start_input(&self, app: &AppHandle) {
        let mut input = self.input.lock().unwrap();
        if input.service.is_some() {
            return;
        }
        let tx = self.engine.sender();
        let app = app.clone();
        let sink = Box::new(move |event| {
            let code = match &event {
                InputEvent::Down { key, repeat: false } => Some(key.code()),
                _ => None,
            };
            let _ = tx.send(Command::Input(event));
            if let Some(code) = code {
                let ui = app.clone();
                // The event callback runs on the input thread. Emitting there waits on the
                // webview, which can be waiting on this callback.
                app.run_on_main_thread(move || {
                    let _ = ui.emit("key-strike", code);
                })
                .ok();
            }
        });
        match InputService::start(sink) {
            Ok(service) => {
                input.service = Some(service);
                input.status = InputStatus::Running;
            }
            Err(InputError::PermissionDenied) => input.status = InputStatus::NeedsPermission,
            Err(InputError::Unsupported) => input.status = InputStatus::Unsupported,
            Err(e) => input.status = InputStatus::Failed { message: e.to_string() },
        }
    }
}

fn pause_label(locale: Locale, paused: bool) -> &'static str {
    let text = messages(locale);
    if paused { &text.resume } else { &text.pause }
}

fn update_label(locale: Locale, version: &str) -> String {
    messages(locale).update_to.replace("{version}", version)
}

fn pack_label(locale: Locale, pack: &PackInfo) -> String {
    let text = messages(locale);
    let name = text.pack_name(pack);
    match text.pack_line(pack) {
        Some(line) => format!("{name} — {line}"),
        None => name.to_owned(),
    }
}

fn volume_percent(id: &str) -> Option<u8> {
    id.strip_prefix(VOLUME_MENU_PREFIX)?.parse().ok().filter(|&n| n <= 100)
}

fn pack_menu_id(pack: &str) -> String {
    format!("{PACK_MENU_PREFIX}{pack}")
}

/// Loads every pack under the bundled sounds directory. A broken pack is
/// skipped so it cannot keep the app from starting.
fn load_packs(dir: &std::path::Path) -> Result<Vec<Arc<Soundpack>>, Box<dyn std::error::Error>> {
    let mut packs = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if !path.join("pack.json").is_file() {
            continue;
        }
        match Soundpack::load_dir(&path) {
            Ok(pack) => packs.push(Arc::new(pack)),
            Err(e) => eprintln!("skipping sound pack {}: {e}", path.display()),
        }
    }
    // The default pack first, so it is also the fallback.
    packs.sort_by(|a, b| {
        (a.info.id != DEFAULT_PACK, &a.info.name).cmp(&(b.info.id != DEFAULT_PACK, &b.info.name))
    });
    if packs.is_empty() {
        return Err(format!("no sound packs found in {}", dir.display()).into());
    }
    Ok(packs)
}

#[tauri::command]
fn get_status(state: State<'_, AppState>) -> Status {
    state.status()
}

#[tauri::command]
fn set_volume(state: State<'_, AppState>, volume: f32) -> Status {
    state.set_volume(volume);
    state.status()
}

#[tauri::command]
fn set_paused(state: State<'_, AppState>, paused: bool) -> Status {
    state.set_paused(paused);
    state.status()
}

#[tauri::command]
fn set_pause_on_mic(state: State<'_, AppState>, enabled: bool) -> Status {
    state.update_settings(|s| s.pause_on_mic = enabled);
    state.engine.auto_pause(AutoPause::Mic, enabled);
    state.status()
}

#[tauri::command]
fn set_pause_on_media(state: State<'_, AppState>, enabled: bool) -> Status {
    let enabled = enabled && state.media_available;
    state.update_settings(|s| s.pause_on_media = enabled);
    state.engine.auto_pause(AutoPause::Media, enabled);
    state.status()
}

#[tauri::command]
fn set_island(app: AppHandle, state: State<'_, AppState>, island: bool) -> Status {
    state.update_settings(|s| s.island = island);
    if !island && let Some(window) = app.get_webview_window("island") {
        surface::clear_cards(&window);
        let _ = window.hide();
    }
    state.status()
}

#[derive(Clone, Serialize)]
struct IslandLook {
    width: IslandWidth,
    style: IslandStyle,
}

/// The widget otherwise reads its settings only when a key is struck.
fn restyle_island(app: &AppHandle, settings: &Settings) {
    let look = IslandLook { width: settings.island_width, style: settings.island_style };
    let _ = app.emit_to("island", ISLAND_CHANGED, look);
}

#[tauri::command]
fn set_island_width(app: AppHandle, state: State<'_, AppState>, width: IslandWidth) -> Status {
    restyle_island(&app, &state.update_settings(|s| s.island_width = width));
    state.status()
}

#[tauri::command]
fn set_island_style(app: AppHandle, state: State<'_, AppState>, style: IslandStyle) -> Status {
    restyle_island(&app, &state.update_settings(|s| s.island_style = style));
    state.status()
}

#[tauri::command]
fn arm_island(app: AppHandle) {
    if let Some(window) = app.get_webview_window("island") {
        let _ = window.set_ignore_cursor_events(true);
    }
}

#[tauri::command]
fn set_autostart(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> Result<Status, String> {
    let manager = app.autolaunch();
    if enabled { manager.enable() } else { manager.disable() }.map_err(|e| e.to_string())?;
    *state.autostart.lock().unwrap() = manager.is_enabled().unwrap_or(enabled);
    Ok(state.status())
}

#[tauri::command]
fn set_pack(state: State<'_, AppState>, id: String) -> Status {
    state.set_pack(&id);
    state.status()
}

#[tauri::command]
fn set_locale(state: State<'_, AppState>, preference: LocalePreference) -> Status {
    state.update_settings(|s| s.locale = preference);
    state.relabel_menus();
    state.status()
}

#[tauri::command(async)]
fn list_output_devices() -> Vec<OutputDevice> {
    engine::output_devices()
}

#[tauri::command]
fn set_output_device(state: State<'_, AppState>, device: Option<OutputDevice>) -> Status {
    let device = device.filter(|device| !device.id.is_empty());
    let id = device.as_ref().map(|device| device.id.clone());
    state.update_settings(|s| s.output_device = device);
    state.engine.send(Command::SetOutputDevice(id));
    state.status()
}

#[tauri::command]
fn preview(state: State<'_, AppState>, key: PhysicalKey, edge: PreviewEdge, pack: Option<String>) -> Result<(), String> {
    let pack = pack.map(|id| {
        state.packs.iter().find(|p| p.info.id == id).cloned().ok_or_else(|| format!("Unknown sound pack: {id}"))
    }).transpose()?;
    state.engine.send(Command::Preview(key, edge, pack));
    Ok(())
}

#[tauri::command]
fn open_settings(app: AppHandle, updates: bool) {
    show_settings(&app);
    if updates {
        let _ = app.emit_to("main", "boardbeat://updates", ());
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn request_input_permission(app: AppHandle, state: State<'_, AppState>) -> Status {
    if boardbeat_input::permission() != Permission::Granted {
        boardbeat_input::request_permission();
    }
    state.start_input(&app);
    state.status()
}

// `cfg!` rather than `#[cfg]` keeps every message read on every platform.
#[tauri::command]
fn reveal_running_app(state: State<'_, AppState>) -> Result<(), String> {
    let text = messages(state.locale());
    if !cfg!(target_os = "macos") {
        return Err(text.macos_only.clone());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let app = exe.ancestors().find(|path| path.extension().is_some_and(|ext| ext == "app"))
        .ok_or_else(|| text.dev_permission_hint.clone())?;
    std::process::Command::new("/usr/bin/open")
        .arg("-R")
        .arg(app)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_input_settings(state: State<'_, AppState>) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err(messages(state.locale()).macos_settings_only.clone());
    }
    std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn restart_app(app: AppHandle) {
    if !app.state::<AppState>().update.lock().unwrap().installing() {
        app.request_restart();
    }
}

fn over_tray_icon(app: &AppHandle) -> bool {
    let Some(icon) = app.tray_by_id("boardbeat") else { return false };
    let (Ok(Some(rect)), Ok(point)) = (icon.rect(), app.cursor_position()) else { return false };
    let origin = rect.position.to_physical::<f64>(1.0);
    let size = rect.size.to_physical::<f64>(1.0);
    (origin.x..origin.x + size.width).contains(&point.x) && (origin.y..origin.y + size.height).contains(&point.y)
}

fn dismiss_tray(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("tray") {
        let _ = window.emit_to("tray", "tray-close", ());
        surface::clear_cards(&window);
        let _ = window.hide();
    }
}

fn show_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn restore_window_size(window: &tauri::WebviewWindow, saved: Option<LogicalSize<u32>>) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let inner = window.inner_size()?;
    let current = inner.to_logical::<u32>(scale);
    let mut size = saved.filter(|s| s.width > 0 && s.height > 0).unwrap_or(current);
    // The saved content size excludes the window frame and title bar.
    if let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) {
        let work = monitor.work_area().size.to_logical::<u32>(monitor.scale_factor());
        let outer = window.outer_size()?.to_logical::<u32>(scale);
        size.width = size.width.min(work.width.saturating_sub(outer.width.saturating_sub(current.width)));
        size.height = size.height.min(work.height.saturating_sub(outer.height.saturating_sub(current.height)));
    }
    if size != current {
        window.set_size(size)?;
    }
    window.center()
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    let packs = load_packs(&app.path().resolve(SOUNDS_RESOURCE, BaseDirectory::Resource)?)?;
    let config_dir = app.path().app_config_dir()?;
    let (update, resuming_update) = update::startup_state(app.handle(), &config_dir);
    let settings_file = SettingsFile::new(&config_dir);
    let settings = settings_file.load();
    if let Some(window) = app.get_webview_window("main") {
        if let Err(error) = restore_window_size(&window, settings.window_size) {
            eprintln!("Could not restore window size: {error}");
        }
        surface::prepare(&window);
    }
    let pack = packs.iter().find(|p| p.info.id == settings.pack).unwrap_or(&packs[0]);
    let output_device = settings.output_device.as_ref().map(|device| device.id.clone());
    let media_available = media::available();
    let auto_pause = [
        (AutoPause::Mic, settings.pause_on_mic),
        (AutoPause::Media, settings.pause_on_media && media_available),
    ]
    .into_iter()
    .filter_map(|(source, on)| on.then_some(source))
    .collect();
    let engine = engine::spawn(Arc::clone(pack), settings.volume, settings.paused, auto_pause, output_device);
    let pack_items = packs
        .iter()
        .map(|p| CheckMenuItem::with_id(app, pack_menu_id(&p.info.id), "", true, p.info.id == pack.info.id, None::<&str>))
        .collect::<Result<Vec<_>, _>>()?;
    let pack_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> =
        pack_items.iter().map(|i| i as &dyn tauri::menu::IsMenuItem<Wry>).collect();
    let pack_menu = Submenu::with_items(app, "", true, &pack_refs)?;

    let volume_menu = Submenu::new(app, "", true)?;
    let mut volume_items = Vec::new();
    for percent in (0..=100).step_by(10) {
        let item = CheckMenuItem::with_id(
            app, format!("{VOLUME_MENU_PREFIX}{percent}"), format!("{percent}%"), true, false, None::<&str>,
        )?;
        volume_menu.append(&item)?;
        volume_items.push(item);
    }

    let pause_item = MenuItem::with_id(app, "pause", "", true, None::<&str>)?;
    let open_item = MenuItem::with_id(app, "open", "", true, None::<&str>)?;
    let update_item = MenuItem::with_id(app, UPDATE_MENU_ID, "", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&pause_item, &volume_menu, &pack_menu, &open_item, &update_item, &PredefinedMenuItem::separator(app)?, &quit_item],
    )?;
    let mut tray = TrayIconBuilder::with_id("boardbeat")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .show_menu_on_right_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click { button, button_state: MouseButtonState::Up, position, .. } = event else { return };
            let app = tray.app_handle();
            if cfg!(windows) && button == MouseButton::Left {
                dismiss_tray(app);
                show_settings(app);
            } else if matches!(button, MouseButton::Left | MouseButton::Right)
                && let Some(window) = app.get_webview_window("tray")
            {
                if window.is_visible().unwrap_or(false) {
                    dismiss_tray(app);
                } else if window.emit_to("tray", "tray-open", position).is_err() {
                    let _ = tray.show_menu();
                }
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "pause" => {
                let state = app.state::<AppState>();
                let paused = !state.settings.lock().unwrap().paused;
                state.set_paused(paused);
            }
            "open" => show_settings(app),
            UPDATE_MENU_ID => open_settings(app.clone(), true),
            "quit" => app.exit(0),
            id => {
                if let Some(percent) = volume_percent(id) {
                    app.state::<AppState>().set_volume(f32::from(percent) / 100.0);
                } else if let Some(pack) = id.strip_prefix(PACK_MENU_PREFIX) {
                    app.state::<AppState>().set_pack(pack);
                }
            }
        });
    #[cfg(target_os = "macos")]
    {
        let template = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
        tray = tray.icon_templated(template);
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    let tray = tray.build(app)?;

    app.manage(AppState {
        engine,
        media_available,
        packs: packs.clone(),
        settings: Mutex::new(settings),
        settings_file,
        pending_size: Mutex::new(None),
        system_locale: i18n::system_locale(),
        input: Mutex::new(Input { service: None, status: InputStatus::NeedsPermission }),
        autostart: Mutex::new(app.autolaunch().is_enabled().unwrap_or(false)),
        update: Mutex::new(update),
        tray: Tray {
            icon: tray, update: update_item, pause: pause_item, volume_menu, volume_items, pack_menu, pack_items,
            open: open_item, quit: quit_item,
        },
    });
    if let Some(island) = app.get_webview_window("island") {
        let _ = island.set_ignore_cursor_events(true);
    }
    app.state::<AppState>().relabel_menus();
    app.state::<AppState>().start_input(app.handle());
    if resuming_update || !std::env::args().any(|arg| arg == AUTOSTART_ARG) {
        show_settings(app.handle());
    }

    let handle = app.handle().clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(PERMISSION_POLL);
            let state = handle.state::<AppState>();
            let waiting = matches!(state.input.lock().unwrap().status, InputStatus::NeedsPermission);
            if waiting && boardbeat_input::permission() == Permission::Granted {
                state.start_input(&handle);
            }
            if !waiting {
                break;
            }
        }
    });

    update::schedule_checks(app.handle());
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == AUTOSTART_ARG) {
                show_settings(app);
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![AUTOSTART_ARG])))
        .setup(setup)
        .on_window_event(|window, event| {
            if window.label() == "tray" {
                match event {
                    WindowEvent::CloseRequested { api, .. } => api.prevent_close(),
                    // The tray icon takes focus before the click event reaches its toggle handler.
                    WindowEvent::Focused(false) if !over_tray_icon(window.app_handle()) => {}
                    _ => return,
                }
                dismiss_tray(window.app_handle());
                return;
            }
            if window.label() != "main" {
                return;
            }
            let Some(state) = window.try_state::<AppState>() else { return };
            match event {
                WindowEvent::Resized(size) if size.width > 0 && size.height > 0 => {
                    if let Ok(scale) = window.scale_factor()
                        && !window.is_minimized().unwrap_or(true)
                        && !window.is_maximized().unwrap_or(true)
                        && !window.is_fullscreen().unwrap_or(true)
                    {
                        *state.pending_size.lock().unwrap() = Some(size.to_logical(scale));
                    }
                }
                WindowEvent::Focused(false) => state.save_window_size(),
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    state.save_window_size();
                    let _ = window.hide();
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            open_settings,
            quit_app,
            set_volume,
            set_paused,
            set_pause_on_mic,
            set_pause_on_media,
            set_island,
            set_island_width,
            set_island_style,
            arm_island,
            set_autostart,
            set_pack,
            set_locale,
            list_output_devices,
            set_output_device,
            preview,
            request_input_permission,
            reveal_running_app,
            open_input_settings,
            update::check_update,
            update::install_update,
            update::open_update,
            restart_app,
            surface::set_window_surface,
        ])
        .build(tauri::generate_context!())
        .expect("error while building BoardBeat")
        .run(|app, event| {
            if let RunEvent::ExitRequested { code, api, .. } = event {
                let state = app.state::<AppState>();
                if code != Some(tauri::RESTART_EXIT_CODE) && state.update.lock().unwrap().installing() {
                    api.prevent_exit();
                }
                state.save_window_size();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack(id: &str, name: &str, description: Option<&str>) -> PackInfo {
        PackInfo {
            id: id.to_owned(),
            name: name.to_owned(),
            description: description.map(str::to_owned),
            author: String::new(),
            license: String::new(),
            source: None,
        }
    }

    #[test]
    fn tray_volume_accepts_only_percentages() {
        for n in (0..=100).step_by(10) {
            assert_eq!(volume_percent(&format!("volume:{n}")), Some(n));
        }
        for id in ["volume:101", "volume:-1", "volume:", "pack:50", "pause"] {
            assert_eq!(volume_percent(id), None);
        }
    }

    #[test]
    fn pause_labels_follow_the_locale() {
        assert_eq!(pause_label(Locale::ZhCn, false), "暂停音效");
        assert_eq!(pause_label(Locale::ZhCn, true), "恢复音效");
        assert_eq!(pause_label(Locale::ZhTw, false), "暫停音效");
        assert_eq!(pause_label(Locale::ZhTw, true), "恢復音效");
        assert_eq!(pause_label(Locale::En, false), "Pause sound");
        assert_eq!(pause_label(Locale::En, true), "Resume sound");
    }

    #[test]
    fn update_labels_name_the_version_in_the_locale() {
        assert_eq!(update_label(Locale::ZhCn, "0.4.0"), "更新到 0.4.0");
        assert_eq!(update_label(Locale::ZhTw, "0.4.0"), "更新到 0.4.0");
        assert_eq!(update_label(Locale::En, "0.10.0"), "Update to 0.10.0");
    }

    #[test]
    fn bundled_pack_labels_follow_the_locale() {
        let blue = pack("mx-blue", "Ignored", Some("fallback"));
        assert_eq!(pack_label(Locale::ZhCn, &blue), "青轴 — 咔嗒 · 清脆，段落声明显");
        assert_eq!(pack_label(Locale::ZhTw, &blue), "青軸 — 咔嗒 · 清脆，段落聲明顯");
        assert_eq!(pack_label(Locale::En, &blue), "MX Blue — Click · Bright and crisp");
    }

    #[test]
    fn generic_sound_names_follow_the_tray_language() {
        let spring = pack("buckling-spring", "Buckling Spring", None);
        let typewriter = pack("typewriter", "Typewriter", None);
        for (locale, spring_name, typewriter_name) in [
            (Locale::ZhCn, "屈曲弹簧", "打字机"),
            (Locale::ZhTw, "屈曲彈簧", "打字機"),
            (Locale::En, "Buckling Spring", "Typewriter"),
        ] {
            assert!(pack_label(locale, &spring).starts_with(&format!("{spring_name} — ")));
            assert!(pack_label(locale, &typewriter).starts_with(&format!("{typewriter_name} — ")));
        }
    }

    #[test]
    fn an_unknown_pack_keeps_its_own_description() {
        let added = pack("my-board", "My Board", Some("自制 · 很响"));
        assert_eq!(pack_label(Locale::En, &added), "My Board — 自制 · 很响");
        assert_eq!(pack_label(Locale::En, &pack("bare", "Bare", None)), "Bare");
    }
}
