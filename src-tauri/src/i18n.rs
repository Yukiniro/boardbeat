use std::collections::HashMap;
use std::sync::LazyLock;

use boardbeat_core::PackInfo;
use serde::{Deserialize, Serialize, Serializer};

/// Every user-facing string, shared with the settings window.
const CATALOG: &str = include_str!("../../src/messages.json");

/// The language the app is shown in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Locale {
    ZhCn,
    En,
}

impl Locale {
    pub const ALL: [Locale; 2] = [Locale::ZhCn, Locale::En];

    pub fn tag(self) -> &'static str {
        match self {
            Locale::ZhCn => "zh-CN",
            Locale::En => "en",
        }
    }
}

impl Serialize for Locale {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.tag())
    }
}

/// The saved choice. Anything other than a known locale tag reads as
/// `System`, so a bad value never discards the rest of the settings file.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "serde_json::Value", into = "&'static str")]
pub enum LocalePreference {
    #[default]
    System,
    Fixed(Locale),
}

impl From<serde_json::Value> for LocalePreference {
    fn from(value: serde_json::Value) -> Self {
        Locale::ALL.into_iter().find(|locale| value == locale.tag()).map_or(Self::System, Self::Fixed)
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

/// A system tag whose primary language is Chinese shows Simplified Chinese.
/// Every other tag, including an empty one, shows English.
pub fn resolve(preference: LocalePreference, system_locale: &str) -> Locale {
    match preference {
        LocalePreference::Fixed(locale) => locale,
        LocalePreference::System => {
            let language = system_locale.split(['-', '_', '.', '@']).next().unwrap_or_default();
            if language.eq_ignore_ascii_case("zh") { Locale::ZhCn } else { Locale::En }
        }
    }
}

/// The OS UI language tag, or an empty string when it is unknown.
pub fn system_locale() -> String {
    #[cfg(windows)]
    {
        windows_ui_language()
    }
    #[cfg(not(windows))]
    {
        let env = ["LC_ALL", "LC_MESSAGES", "LANG"]
            .into_iter()
            .filter_map(|name| std::env::var(name).ok())
            .find(|tag| !tag.is_empty());
        // An app opened from Finder gets no locale variables.
        #[cfg(target_os = "macos")]
        let env = env.or_else(|| {
            objc2_foundation::NSLocale::preferredLanguages().firstObject().map(|tag| tag.to_string())
        });
        env.unwrap_or_default()
    }
}

#[cfg(windows)]
fn windows_ui_language() -> String {
    use windows_sys::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};

    const LOCALE_NAME_MAX_LENGTH: usize = 85;
    let mut name = [0u16; LOCALE_NAME_MAX_LENGTH];
    // SAFETY: the length passed is the buffer's own length.
    let written = unsafe {
        LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), name.as_mut_ptr(), name.len() as i32, 0)
    };
    // `written` counts the terminating NUL and is 0 on failure.
    String::from_utf16_lossy(&name[..(written - 1).max(0) as usize])
}

/// The strings the backend shows. Loading fails when the catalog lacks one.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Messages {
    pub pause: String,
    pub resume: String,
    pub tone: String,
    pub open_app_settings: String,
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
    /// "kind · feel" for a bundled pack. A pack dropped into `sounds/` keeps
    /// its own description.
    pub fn pack_line<'a>(&'a self, pack: &'a PackInfo) -> Option<&'a str> {
        self.others.get(&format!("pack.{}", pack.id)).or(pack.description.as_ref()).map(String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;

    #[test]
    fn chinese_system_tags_resolve_to_simplified_chinese() {
        for tag in ["zh", "zh_CN", "zh-Hans", "zh_CN.UTF-8", "zh-TW"] {
            assert_eq!(resolve(LocalePreference::System, tag), Locale::ZhCn, "{tag}");
        }
    }

    #[test]
    fn other_system_tags_resolve_to_english() {
        for tag in ["en-US", "fr", "", "C", "zu"] {
            assert_eq!(resolve(LocalePreference::System, tag), Locale::En, "{tag:?}");
        }
    }

    #[test]
    fn a_fixed_preference_ignores_the_system() {
        assert_eq!(resolve(LocalePreference::Fixed(Locale::En), "zh_CN"), Locale::En);
        assert_eq!(resolve(LocalePreference::Fixed(Locale::ZhCn), "en-US"), Locale::ZhCn);
    }

    #[test]
    fn preferences_round_trip_through_their_tags() {
        for (tag, preference) in [
            ("system", LocalePreference::System),
            ("zh-CN", LocalePreference::Fixed(Locale::ZhCn)),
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
        let en: BTreeSet<_> = catalog["en"].keys().collect();
        assert_eq!(zh.difference(&en).collect::<Vec<_>>(), Vec::<&&String>::new(), "only in zh-CN");
        assert_eq!(en.difference(&zh).collect::<Vec<_>>(), Vec::<&&String>::new(), "only in en");
    }

    #[test]
    fn every_backend_message_is_in_every_locale() {
        for locale in Locale::ALL {
            assert!(!messages(locale).pause.is_empty());
        }
    }
}
