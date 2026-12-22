use std::path::{Path, PathBuf};

use serde::{Deserialize, Deserializer, Serialize};
use tauri::LogicalSize;

use crate::i18n::LocalePreference;

pub const DEFAULT_PACK: &str = "mx-blue";

/// An output the user picked. The name is kept so the choice can still be
/// shown while the device is unplugged.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutputDevice {
    pub id: String,
    pub name: String,
}

/// The desktop widget's stage width in logical pixels. The height follows at
/// 64/360, so every 45-pixel step keeps both sides whole.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "serde_json::Value", into = "u32")]
pub struct IslandWidth(u32);

impl IslandWidth {
    const MIN: u32 = 270;
    const MAX: u32 = 540;
    const STEP: u32 = 45;
}

impl Default for IslandWidth {
    fn default() -> Self {
        IslandWidth(360)
    }
}

/// A width off the steps or out of range snaps to the nearest step.
impl From<serde_json::Value> for IslandWidth {
    fn from(value: serde_json::Value) -> Self {
        let Some(width) = value.as_f64().filter(|width| width.is_finite()) else { return Self::default() };
        let (min, max, step) = (f64::from(Self::MIN), f64::from(Self::MAX), f64::from(Self::STEP));
        let steps = ((width.clamp(min, max) - min) / step).round() as u32;
        IslandWidth(Self::MIN + steps * Self::STEP)
    }
}

impl From<IslandWidth> for u32 {
    fn from(width: IslandWidth) -> Self {
        width.0
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "serde_json::Value", into = "&'static str")]
pub enum IslandStyle {
    #[default]
    Classic,
    Frost,
}

impl From<serde_json::Value> for IslandStyle {
    fn from(value: serde_json::Value) -> Self {
        if value == "frost" { IslandStyle::Frost } else { IslandStyle::Classic }
    }
}

impl From<IslandStyle> for &'static str {
    fn from(style: IslandStyle) -> Self {
        match style {
            IslandStyle::Classic => "classic",
            IslandStyle::Frost => "frost",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub volume: f32,
    pub paused: bool,
    pub pause_on_mic: bool,
    pub pause_on_media: bool,
    pub island: bool,
    pub island_width: IslandWidth,
    pub island_style: IslandStyle,
    pub pack: String,
    pub locale: LocalePreference,
    /// `None` follows the system default output.
    #[serde(deserialize_with = "output_device_or_system", skip_serializing_if = "Option::is_none")]
    pub output_device: Option<OutputDevice>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_size: Option<LogicalSize<u32>>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            volume: 0.6,
            paused: false,
            pause_on_mic: false,
            pause_on_media: false,
            island: true,
            island_width: IslandWidth::default(),
            island_style: IslandStyle::Classic,
            pack: DEFAULT_PACK.to_owned(),
            locale: LocalePreference::System,
            output_device: None,
            window_size: None,
        }
    }
}

/// A malformed entry follows the system instead of discarding every other setting.
fn output_device_or_system<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<OutputDevice>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value::<OutputDevice>(value).ok().filter(|device| !device.id.is_empty()))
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

    pub fn save(&self, settings: &Settings) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        // Leave the previous file intact if the disk fills up during an update.
        let staged = self.path.with_extension("tmp");
        std::fs::write(&staged, serde_json::to_vec_pretty(settings)?)?;
        std::fs::rename(staged, &self.path)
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
        assert!(!settings.pause_on_media);
        assert_eq!(settings.locale, LocalePreference::System);
        assert_eq!(settings.output_device, None);
        assert_eq!(settings.window_size, None);
        assert_eq!(u32::from(settings.island_width), 360);
        assert_eq!(settings.island_style, IslandStyle::Classic);
    }

    #[test]
    fn island_width_snaps_to_the_nearest_step() {
        for (stored, width) in [
            ("270", 270),
            ("360", 360),
            ("540", 540),
            ("400", 405),
            ("382.4", 360),
            ("382.5", 405),
            ("0", 270),
            ("-90", 270),
            ("10000", 540),
            ("true", 360),
            (r#""405""#, 360),
            ("null", 360),
        ] {
            let settings = load("island-width", &format!(r#"{{ "pack": "mx-red", "islandWidth": {stored} }}"#));
            assert_eq!(u32::from(settings.island_width), width, "{stored}");
            assert_eq!(settings.pack, "mx-red", "{stored}");
        }
    }

    #[test]
    fn an_unknown_island_style_is_classic() {
        for style in [r#""frosted""#, r#""FROST""#, r#""""#, "1", "null"] {
            let settings = load("island-style", &format!(r#"{{ "pack": "mx-red", "islandStyle": {style} }}"#));
            assert_eq!(settings.island_style, IslandStyle::Classic, "{style}");
            assert_eq!(settings.pack, "mx-red", "{style}");
        }
    }

    #[test]
    fn island_size_and_style_round_trip() {
        let dir = temp_dir("island-look");
        let file = SettingsFile::new(&dir);
        let width = IslandWidth::from(serde_json::json!(495));
        file.save(&Settings { island_width: width, island_style: IslandStyle::Frost, ..Settings::default() }).unwrap();
        let json = std::fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(json.contains(r#""islandWidth": 495"#), "{json}");
        assert!(json.contains(r#""islandStyle": "frost""#), "{json}");
        let settings = file.load();
        assert_eq!((settings.island_width, settings.island_style), (width, IslandStyle::Frost));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn failed_save_keeps_the_last_good_settings() {
        let dir = temp_dir("save-failure");
        let file = SettingsFile::new(&dir);
        file.save(&Settings { volume: 0.25, ..Settings::default() }).unwrap();
        std::fs::create_dir(dir.join("settings.tmp")).unwrap();
        assert!(file.save(&Settings::default()).is_err());
        assert_eq!(file.load().volume, 0.25);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_picked_output_device_round_trips() {
        let dir = temp_dir("output-device");
        let file = SettingsFile::new(&dir);
        let device = OutputDevice { id: "wasapi:{0.0.0.00000000}.{a1}".into(), name: "Speakers (USB Audio)".into() };
        file.save(&Settings { output_device: Some(device.clone()), ..Settings::default() }).unwrap();
        assert_eq!(file.load().output_device, Some(device));
        file.save(&Settings::default()).unwrap();
        let json = std::fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(!json.contains("outputDevice"), "{json}");
        assert_eq!(file.load().output_device, None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_malformed_output_device_follows_the_system_and_keeps_the_rest() {
        let malformed = [
            "null",
            "3",
            r#""coreaudio:BuiltInSpeakerDevice""#,
            r#"{ "id": "", "name": "Gone" }"#,
            r#"{ "name": "No id" }"#,
        ];
        for device in malformed {
            let json = format!(r#"{{ "pack": "mx-red", "volume": 0.2, "outputDevice": {device} }}"#);
            let settings = load("bad-output-device", &json);
            assert_eq!(settings.output_device, None, "{device}");
            assert_eq!((settings.pack.as_str(), settings.volume), ("mx-red", 0.2), "{device}");
        }
    }

    #[test]
    fn window_size_round_trips_in_logical_pixels() {
        let dir = temp_dir("window-size");
        let file = SettingsFile::new(&dir);
        let size = Some(LogicalSize::new(1152, 540));
        file.save(&Settings { window_size: size, pause_on_mic: true, pause_on_media: true, ..Settings::default() }).unwrap();
        assert!(file.load().pause_on_mic);
        assert!(file.load().pause_on_media);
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
        file.save(&Settings { locale: LocalePreference::Fixed(Locale::En), ..Settings::default() }).unwrap();
        assert_eq!(file.load().locale, LocalePreference::Fixed(Locale::En));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
