use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::LogicalSize;

use crate::i18n::LocalePreference;

pub const DEFAULT_PACK: &str = "mx-blue";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub volume: f32,
    pub paused: bool,
    pub pause_on_mic: bool,
    pub island: bool,
    pub pack: String,
    pub locale: LocalePreference,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_size: Option<LogicalSize<u32>>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            volume: 0.6,
            paused: false,
            pause_on_mic: false,
            island: true,
            pack: DEFAULT_PACK.to_owned(),
            locale: LocalePreference::System,
            window_size: None,
        }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::i18n::Locale;

    fn temp_dir(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("boardbeat-{name}-{}", std::process::id()))
    }

    fn load(name: &str, json: &str) -> Settings {
        let dir = temp_dir(name);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("settings.json"), json).unwrap();
        let settings = SettingsFile::new(&dir).load();
        std::fs::remove_dir_all(&dir).unwrap();
        settings
    }

    #[test]
    fn a_file_without_locale_keeps_its_settings_and_follows_the_system() {
        let settings = load("no-locale", r#"{ "volume": 0.3, "paused": true, "pack": "mx-red" }"#);
        assert_eq!((settings.volume, settings.paused, settings.pack.as_str()), (0.3, true, "mx-red"));
        assert!(settings.island);
        assert!(!settings.pause_on_mic);
        assert_eq!(settings.locale, LocalePreference::System);
        assert_eq!(settings.window_size, None);
    }

    #[test]
    fn window_size_round_trips_in_logical_pixels() {
        let dir = temp_dir("window-size");
        let file = SettingsFile::new(&dir);
        let size = Some(LogicalSize::new(1152, 540));
        file.save(&Settings { window_size: size, pause_on_mic: true, ..Settings::default() });
        assert!(file.load().pause_on_mic);
        assert_eq!(file.load().window_size, size);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_unknown_locale_follows_the_system() {
        for locale in [r#""""#, r#""fr""#, "3", "null"] {
            let settings = load("unknown-locale", &format!(r#"{{ "pack": "mx-red", "locale": {locale} }}"#));
            assert_eq!(settings.locale, LocalePreference::System, "{locale}");
            assert_eq!(settings.pack, "mx-red");
        }
    }

    #[test]
    fn a_saved_locale_loads_back() {
        let dir = temp_dir("saved-locale");
        let file = SettingsFile::new(&dir);
        file.save(&Settings { locale: LocalePreference::Fixed(Locale::En), ..Settings::default() });
        assert_eq!(file.load().locale, LocalePreference::Fixed(Locale::En));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
