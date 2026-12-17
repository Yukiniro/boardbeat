use serde::Serialize;

const RELEASES_PAGE: &str = "https://github.com/Yukiniro/boardbeat/releases";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct UpdateNotice {
    pub version: String,
    pub page: String,
}

/// The notice for a GitHub "latest release" response, or `None` unless it is
/// a published release newer than `current` with a page under this
/// repository's releases.
pub fn notice_from_release(current: &str, body: &serde_json::Value) -> Option<UpdateNotice> {
    if body["draft"].as_bool() != Some(false) || body["prerelease"].as_bool() != Some(false) {
        return None;
    }
    let tag = body["tag_name"].as_str()?;
    let version = tag.strip_prefix('v').unwrap_or(tag);
    if numbers(version)? <= numbers(current)? {
        return None;
    }
    let page = body["html_url"].as_str()?;
    let path = page.strip_prefix(RELEASES_PAGE)?;
    let url_safe = |c: char| c.is_ascii_alphanumeric() || "/-._~".contains(c);
    if !(path.is_empty() || path.starts_with('/'))
        || !path.chars().all(url_safe)
        || path.split('/').any(|segment| segment == "..")
    {
        return None;
    }
    Some(UpdateNotice { version: version.to_owned(), page: page.to_owned() })
}

/// Dotted numeric components with trailing zeros dropped, so `0.4` equals `0.4.0`.
fn numbers(version: &str) -> Option<Vec<u64>> {
    let mut numbers = version
        .split('.')
        .map(|part| if part.bytes().all(|b| b.is_ascii_digit()) { part.parse().ok() } else { None })
        .collect::<Option<Vec<u64>>>()?;
    while numbers.last() == Some(&0) {
        numbers.pop();
    }
    Some(numbers)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    const PAGE: &str = "https://github.com/Yukiniro/boardbeat/releases/tag/v0.4.0";

    fn release(tag: &str, page: &str) -> Value {
        json!({ "tag_name": tag, "html_url": page, "draft": false, "prerelease": false })
    }

    #[test]
    fn a_newer_release_gives_its_version_and_page() {
        assert_eq!(
            notice_from_release("0.3.0", &release("v0.4.0", PAGE)),
            Some(UpdateNotice { version: "0.4.0".to_owned(), page: PAGE.to_owned() }),
        );
        let without_v = notice_from_release("0.3.0", &release("0.3.1", PAGE)).unwrap();
        assert_eq!(without_v.version, "0.3.1");
    }

    #[test]
    fn the_same_version_gives_no_notice() {
        for tag in ["v0.3.0", "0.3.0", "v0.3"] {
            assert_eq!(notice_from_release("0.3.0", &release(tag, PAGE)), None, "{tag}");
        }
    }

    #[test]
    fn an_older_release_gives_no_notice() {
        for tag in ["v0.2.9", "v0.2.10", "v0.0.1"] {
            assert_eq!(notice_from_release("0.3.0", &release(tag, PAGE)), None, "{tag}");
        }
    }

    #[test]
    fn versions_compare_as_numbers() {
        let page = "https://github.com/Yukiniro/boardbeat/releases/tag/v0.10.0";
        let notice = notice_from_release("0.9.0", &release("v0.10.0", page)).unwrap();
        assert_eq!(notice.version, "0.10.0");
        assert_eq!(notice_from_release("0.10.0", &release("v0.9.0", PAGE)), None);
    }

    #[test]
    fn a_draft_gives_no_notice() {
        let mut body = release("v0.4.0", PAGE);
        body["draft"] = json!(true);
        assert_eq!(notice_from_release("0.3.0", &body), None);
    }

    #[test]
    fn a_prerelease_gives_no_notice() {
        let mut body = release("v0.4.0", PAGE);
        body["prerelease"] = json!(true);
        assert_eq!(notice_from_release("0.3.0", &body), None);
    }

    #[test]
    fn a_page_outside_the_releases_gives_no_notice() {
        for page in [
            "https://evil.example/Yukiniro/boardbeat/releases/tag/v0.4.0",
            "https://github.com.evil.example/Yukiniro/boardbeat/releases/tag/v0.4.0",
            "http://github.com/Yukiniro/boardbeat/releases/tag/v0.4.0",
            "https://github.com/someone/boardbeat/releases/tag/v0.4.0",
            "https://github.com/Yukiniro/boardbeat/releases-evil/tag/v0.4.0",
            "https://github.com/Yukiniro/boardbeat/releases/../../other/releases",
            "https://github.com/Yukiniro/boardbeat/releases/tag/v0.4.0?x=1&y=2",
            "https://github.com/Yukiniro/boardbeat/releases/tag/v0.4.0 --flag",
        ] {
            assert_eq!(notice_from_release("0.3.0", &release("v0.4.0", page)), None, "{page}");
        }
        let mut body = release("v0.4.0", PAGE);
        body["html_url"] = Value::Null;
        assert_eq!(notice_from_release("0.3.0", &body), None);
    }

    #[test]
    fn an_unparsable_version_gives_no_notice() {
        for tag in ["", "v", "nightly", "v0.4.0-rc.1", "v0..4", "v0.4.x", "v+1.0.0", "vv0.4.0"] {
            assert_eq!(notice_from_release("0.3.0", &release(tag, PAGE)), None, "{tag:?}");
        }
        let mut body = release("v0.4.0", PAGE);
        body["tag_name"] = Value::Null;
        assert_eq!(notice_from_release("0.3.0", &body), None);
        assert_eq!(notice_from_release("0.3.0-beta.1", &release("v0.4.0", PAGE)), None);
    }
}
