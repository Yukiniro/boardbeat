use std::collections::HashMap;
use std::sync::LazyLock;

use boardbeat_core::PackInfo;
use serde::{Deserialize, Serialize, Serializer};

const CATALOG: &str = include_str!("../../src/messages.json");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Locale {
    ZhCn,
    ZhTw,
    En,
}

impl Locale {
    pub const ALL: [Locale; 3] = [Locale::ZhCn, Locale::ZhTw, Locale::En];

    pub fn tag(self) -> &'static str {
        match self {
            Locale::ZhCn => "zh-CN",
            Locale::ZhTw => "zh-TW",
            Locale::En => "en",
        }
    }
}

impl Serialize for Locale {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.tag())
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "serde_json::Value", into = "&'static str")]
pub enum LocalePreference {
    #[default]
    System,
    Fixed(Locale),
}

impl LocalePreference {
    fn or_system(value: serde_json::Value) -> Self {
        Locale::ALL.into_iter().find(|locale| value == locale.tag()).map_or(Self::System, Self::Fixed)
    }
}

impl From<serde_json::Value> for LocalePreference {
    fn from(value: serde_json::Value) -> Self {
        Self::or_system(value)
    }
}

impl From<LocalePreference> for &'static str {
    fn from(preference: LocalePreference) -> Self {
        match preference {
            LocalePreference::System => "system",
            LocalePreference::Fixed(locale) => locale.tag(),
        }
    }
}

pub fn resolve(preference: LocalePreference, system_locale: Option<&str>) -> Locale {
    match preference {
        LocalePreference::Fixed(locale) => locale,
        LocalePreference::System => locale_for_tag(system_locale.unwrap_or("")),
    }
}

fn locale_for_tag(tag: &str) -> Locale {
    let mut parts = tag.split(['-', '_']);
    let language = parts.next().unwrap_or("");
    if !language.eq_ignore_ascii_case("zh") {
        return Locale::En;
    }
    let mut script_hans = false;
    let mut script_hant = false;
    let mut region_hant = false;
    for part in parts {
        let token = part.split(['.', '@']).next().unwrap_or("");
        if token.eq_ignore_ascii_case("hans") {
            script_hans = true;
        } else if token.eq_ignore_ascii_case("hant") {
            script_hant = true;
        } else if token.eq_ignore_ascii_case("tw")
            || token.eq_ignore_ascii_case("hk")
            || token.eq_ignore_ascii_case("mo")
        {
            region_hant = true;
        }
    }
    if script_hant || (region_hant && !script_hans) { Locale::ZhTw } else { Locale::ZhCn }
}

pub fn system_locale() -> Option<String> {
    #[cfg(windows)]
    {
        windows_ui_language()
    }
    #[cfg(target_os = "macos")]
    {
        // A GUI launch can inherit LC_ALL=C.UTF-8 even on a Chinese Mac.
        // Respect the user's macOS language order, including per-app overrides.
        objc2_foundation::NSLocale::preferredLanguages().firstObject().map(|tag| tag.to_string())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        ["LC_ALL", "LC_MESSAGES", "LANG"]
            .into_iter()
            .filter_map(|name| std::env::var(name).ok())
            .find(|tag| !tag.is_empty())
    }
}

#[cfg(windows)]
fn windows_ui_language() -> Option<String> {
    use windows_sys::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};

    const LOCALE_NAME_MAX_LENGTH: usize = 85;
    let mut name = [0u16; LOCALE_NAME_MAX_LENGTH];
    // SAFETY: the length passed is the buffer's own length.
    let written = unsafe {
        LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), name.as_mut_ptr(), name.len() as i32, 0)
    };
    // `written` counts the terminating NUL and is 0 on failure.
    if written <= 1 {
        return None;
    }
    Some(String::from_utf16_lossy(&name[..(written - 1) as usize]))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Messages {
    pub pause: String,
    pub resume: String,
    pub tone: String,
    pub volume: String,
    pub open_app_settings: String,
    pub update_to: String,
    pub quit: String,
    pub tray_tooltip: String,
    pub dev_permission_hint: String,
    pub macos_only: String,
    pub macos_settings_only: String,
    #[serde(flatten)]
    others: HashMap<String, String>,
}

static MESSAGES: LazyLock<HashMap<String, Messages>> =
    LazyLock::new(|| serde_json::from_str(CATALOG).expect("src/messages.json has every backend message"));

pub fn messages(locale: Locale) -> &'static Messages {
    &MESSAGES[locale.tag()]
}

impl Messages {
    #[cfg(target_os = "macos")]
    pub fn menu_label(&self, key: &str) -> &str {
        &self.others[key]
    }

    pub fn pack_name<'a>(&'a self, pack: &'a PackInfo) -> &'a str {
        self.others.get(&format!("packName.{}", pack.id)).map_or(&pack.name, String::as_str)
    }

    pub fn pack_line<'a>(&'a self, pack: &'a PackInfo) -> Option<&'a str> {
        self.others.get(&format!("pack.{}", pack.id)).or(pack.description.as_ref()).map(String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_uses_the_gui_language_even_with_a_shell_locale() {
        let preferred = objc2_foundation::NSLocale::preferredLanguages().firstObject().unwrap();
        assert_eq!(system_locale(), Some(preferred.to_string()));
    }

    #[test]
    fn chinese_system_tags_resolve_to_simplified_chinese() {
        for tag in ["zh", "zh-Hans-CN", "zh_CN", "zh-Hans", "zh_CN.UTF-8", "zh-SG", "zh-Hans-TW"] {
            assert_eq!(resolve(LocalePreference::System, Some(tag)), Locale::ZhCn, "{tag}");
        }
    }

    #[test]
    fn traditional_chinese_system_tags_resolve_to_traditional_chinese() {
        for tag in ["zh-TW", "zh_HK", "zh-MO", "zh-Hant", "zh-Hant-HK", "zh_TW.UTF-8"] {
            assert_eq!(resolve(LocalePreference::System, Some(tag)), Locale::ZhTw, "{tag}");
        }
    }

    #[test]
    fn other_system_tags_resolve_to_english() {
        for tag in [Some("en-US"), Some("fr"), Some(""), Some("C"), Some("zu"), None] {
            assert_eq!(resolve(LocalePreference::System, tag), Locale::En, "{tag:?}");
        }
    }

    #[test]
    fn a_fixed_preference_ignores_the_system() {
        assert_eq!(resolve(LocalePreference::Fixed(Locale::En), Some("zh_CN")), Locale::En);
        assert_eq!(resolve(LocalePreference::Fixed(Locale::ZhCn), Some("en-US")), Locale::ZhCn);
        assert_eq!(resolve(LocalePreference::Fixed(Locale::ZhTw), Some("zh-CN")), Locale::ZhTw);
    }

    #[test]
    fn preferences_round_trip_through_their_tags() {
        for (tag, preference) in [
            ("system", LocalePreference::System),
            ("zh-CN", LocalePreference::Fixed(Locale::ZhCn)),
            ("zh-TW", LocalePreference::Fixed(Locale::ZhTw)),
            ("en", LocalePreference::Fixed(Locale::En)),
        ] {
            assert_eq!(serde_json::to_value(preference).unwrap(), tag);
            assert_eq!(serde_json::from_value::<LocalePreference>(tag.into()).unwrap(), preference);
        }
        for other in [serde_json::json!(""), serde_json::json!("fr"), serde_json::json!(3), serde_json::Value::Null] {
            assert_eq!(serde_json::from_value::<LocalePreference>(other).unwrap(), LocalePreference::System);
        }
    }

    #[test]
    fn both_locales_have_the_same_ids() {
        let catalog: BTreeMap<String, BTreeMap<String, String>> = serde_json::from_str(CATALOG).unwrap();
        let tags: BTreeSet<&str> = catalog.keys().map(String::as_str).collect();
        assert_eq!(tags, Locale::ALL.map(Locale::tag).into());
        let zh: BTreeSet<_> = catalog["zh-CN"].keys().collect();
        for tag in Locale::ALL.map(Locale::tag) {
            let keys: BTreeSet<_> = catalog[tag].keys().collect();
            assert_eq!(keys, zh, "{tag}");
        }
    }

    #[test]
    fn every_backend_message_is_in_every_locale() {
        for locale in Locale::ALL {
            assert!(!messages(locale).pause.is_empty());
        }
    }

    #[test]
    fn every_bundled_pack_has_a_name_and_one_sound_family() {
        for id in [
            "mx-blue",
            "mx-brown",
            "mx-red",
            "mx-black",
            "hhkb-topre",
            "buckling-spring",
            "alps-orange",
            "typewriter",
        ] {
            for locale in Locale::ALL {
                let text = messages(locale);
                let name = text.others[&format!("packName.{id}")].as_str();
                let line = text.others[&format!("pack.{id}")].as_str();
                assert!(!name.is_empty(), "{} {id}", locale.tag());
                assert_eq!(line.matches(" · ").count(), 1, "{} {id}: {line}", locale.tag());
                assert!(!line.starts_with(name), "{} {id} repeats {name}", locale.tag());
            }
        }
    }
}
