mod engine;
mod settings;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use keysound_core::{PackInfo, SoundGroup, Soundpack, TrackerStats};
use keysound_input::{InputError, InputService, Permission};
use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::path::BaseDirectory;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use engine::{AudioStatus, Command, EngineHandle};
use settings::{Settings, SettingsFile, clamp_volume};

const PACK_RESOURCE: &str = "sounds/mx-blue";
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

struct AppState {
    engine: EngineHandle,
    pack: PackInfo,
    settings: Mutex<Settings>,
    settings_file: SettingsFile,
    input: Mutex<Input>,
    autostart: Mutex<bool>,
    pause_item: MenuItem<Wry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    platform: &'static str,
    input: InputStatus,
    audio: AudioStatus,
    paused: bool,
    volume: f32,
    autostart: bool,
    pack: PackInfo,
    stats: TrackerStats,
    voices_played: u64,
}

impl AppState {
    fn status(&self) -> Status {
        let settings = *self.settings.lock().unwrap();
        let engine = self.engine.status();
        Status {
            platform: std::env::consts::OS,
            input: self.input.lock().unwrap().status.clone(),
            audio: engine.audio,
            paused: settings.paused,
            volume: settings.volume,
            autostart: *self.autostart.lock().unwrap(),
            pack: self.pack.clone(),
            stats: engine.stats,
            voices_played: engine.voices_played,
        }
    }

    fn update_settings(&self, change: impl FnOnce(&mut Settings)) -> Settings {
        let mut settings = self.settings.lock().unwrap();
        change(&mut settings);
        self.settings_file.save(&settings);
        *settings
    }

    fn set_paused(&self, paused: bool) {
        self.update_settings(|s| s.paused = paused);
        self.engine.send(Command::SetPaused(paused));
        let _ = self.pause_item.set_text(pause_label(paused));
    }

    /// Starts observing the keyboard if it is not already running. Safe to
    /// call repeatedly, e.g. while waiting for the permission to be granted.
    fn start_input(&self) {
        let mut input = self.input.lock().unwrap();
        if input.service.is_some() {
            return;
        }
        let tx = self.engine.sender();
        let sink = Box::new(move |event| {
            let _ = tx.send(Command::Input(event));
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

fn pause_label(paused: bool) -> &'static str {
    if paused { "恢复音效" } else { "暂停音效" }
}

#[tauri::command]
fn get_status(state: State<'_, AppState>) -> Status {
    state.status()
}

#[tauri::command]
fn set_volume(state: State<'_, AppState>, volume: f32) -> Status {
    let volume = clamp_volume(volume);
    state.update_settings(|s| s.volume = volume);
    state.engine.send(Command::SetVolume(volume));
    state.status()
}

#[tauri::command]
fn set_paused(state: State<'_, AppState>, paused: bool) -> Status {
    state.set_paused(paused);
    state.status()
}

#[tauri::command]
fn set_autostart(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> Result<Status, String> {
    let manager = app.autolaunch();
    if enabled { manager.enable() } else { manager.disable() }.map_err(|e| e.to_string())?;
    *state.autostart.lock().unwrap() = manager.is_enabled().unwrap_or(enabled);
    Ok(state.status())
}

#[tauri::command]
fn preview(state: State<'_, AppState>, group: SoundGroup) {
    state.engine.send(Command::Preview(group));
}

#[tauri::command]
fn request_input_permission(state: State<'_, AppState>) -> Status {
    if keysound_input::request_permission() == Permission::Granted {
        state.start_input();
    }
    state.status()
}

#[tauri::command]
fn open_input_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    Err("系统设置入口仅在 macOS 上可用".into())
}

#[tauri::command]
fn restart_app(app: AppHandle) {
    app.restart();
}

fn show_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    let pack_dir = app.path().resolve(PACK_RESOURCE, BaseDirectory::Resource)?;
    let pack = Arc::new(Soundpack::load_dir(&pack_dir)?);
    let settings_file = SettingsFile::new(&app.path().app_config_dir()?);
    let settings = settings_file.load();
    let engine = engine::spawn(Arc::clone(&pack), settings.volume, settings.paused);

    let pause_item = MenuItem::with_id(app, "pause", pause_label(settings.paused), true, None::<&str>)?;
    let open_item = MenuItem::with_id(app, "open", "打开设置…", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 Keysound", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&pause_item, &open_item, &PredefinedMenuItem::separator(app)?, &quit_item])?;
    let mut tray = TrayIconBuilder::with_id("keysound")
        .tooltip("Keysound 键盘音效")
        .menu(&menu)
        // The menu bar convention is a menu on click; the Windows tray
        // convention is the window on left click and the menu on right.
        .show_menu_on_left_click(!cfg!(windows))
        .on_tray_icon_event(|tray, event| {
            if cfg!(windows)
                && let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event
            {
                show_settings(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "pause" => {
                let state = app.state::<AppState>();
                let paused = !state.settings.lock().unwrap().paused;
                state.set_paused(paused);
            }
            "open" => show_settings(app),
            "quit" => app.exit(0),
            _ => {}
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
    tray.build(app)?;

    app.manage(AppState {
        engine,
        pack: pack.info.clone(),
        settings: Mutex::new(settings),
        settings_file,
        input: Mutex::new(Input { service: None, status: InputStatus::NeedsPermission }),
        autostart: Mutex::new(app.autolaunch().is_enabled().unwrap_or(false)),
        pause_item,
    });
    app.state::<AppState>().start_input();
    if !std::env::args().any(|arg| arg == AUTOSTART_ARG) {
        show_settings(app.handle());
    }

    let handle = app.handle().clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(PERMISSION_POLL);
            let state = handle.state::<AppState>();
            let waiting = matches!(state.input.lock().unwrap().status, InputStatus::NeedsPermission);
            if waiting && keysound_input::permission() == Permission::Granted {
                state.start_input();
            }
            if !waiting {
                break;
            }
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![AUTOSTART_ARG])))
        .setup(setup)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            set_volume,
            set_paused,
            set_autostart,
            preview,
            request_input_permission,
            open_input_settings,
            restart_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Keysound");
}
