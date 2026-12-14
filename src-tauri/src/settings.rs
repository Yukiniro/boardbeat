use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const DEFAULT_PACK: &str = "mx-blue";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub volume: f32,
    pub paused: bool,
    pub pack: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { volume: 0.6, paused: false, pack: DEFAULT_PACK.to_owned() }
    }
}

pub struct SettingsFile {
    path: PathBuf,
}

impl SettingsFile {
    pub fn new(dir: &Path) -> SettingsFile {
        SettingsFile { path: dir.join("settings.json") }
    }

    /// A missing or unreadable file means first launch: use defaults.
    pub fn load(&self) -> Settings {
        let settings: Settings = std::fs::read(&self.path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Settings { volume: clamp_volume(settings.volume), ..settings }
    }

    pub fn save(&self, settings: &Settings) {
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_vec_pretty(settings) {
            let _ = std::fs::write(&self.path, json);
        }
    }
}

pub fn clamp_volume(volume: f32) -> f32 {
    if volume.is_finite() { volume.clamp(0.0, 1.0) } else { Settings::default().volume }
}
