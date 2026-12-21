use std::{fs, path::Path, time::Duration};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_updater::{Error as UpdaterError, UpdaterExt};

use super::{AppState, messages, update_label};

const RELEASES_PAGE: &str = "https://github.com/Yukiniro/boardbeat/releases";
const LATEST_RELEASE_API: &str = "https://api.github.com/repos/Yukiniro/boardbeat/releases/latest";
const CHECK_TIMEOUT: Duration = Duration::from_secs(8);
const PENDING: &str = "boardbeat-update-pending";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum UpdateState {
    Idle,
    Checking,
    Current,
    Available {
        version: String,
        notes: String,
        can_install: bool,
    },
    Downloading {
        version: String,
        downloaded: u64,
        total: Option<u64>,
    },
    Verifying {
        version: String,
    },
    Installing {
        version: String,
    },
    Failed {
        version: Option<String>,
        reason: Failure,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    Check,
    Manifest,
    Download,
    Signature,
    Install,
    Restore,
    Interrupted,
}

impl UpdateState {
    pub fn installing(&self) -> bool {
        matches!(self, Self::Installing { .. })
    }

    fn begin_check(&mut self, automatic: bool) -> bool {
        match self {
            Self::Idle
            | Self::Current
            | Self::Failed {
                reason: Failure::Check, ..
            } => (),
            Self::Available { .. } if automatic => return true,
            Self::Available { .. } | Self::Failed { .. } if !automatic => (),
            _ => return false,
        }
        *self = Self::Checking;
        true
    }

    fn finish_check(&mut self, previous: Self, automatic: bool, result: Result<Self, Failure>) {
        // An offer stays actionable during the scheduled refresh. A click wins the race.
        if !matches!(self, Self::Checking | Self::Available { .. }) {
            return;
        }
        *self = match result {
            Ok(next) => next,
            Err(_) if automatic => previous,
            Err(reason) => Self::Failed { version: None, reason },
        };
    }

    fn confirm(&mut self, requested: &str) -> bool {
        if let Self::Available {
            version,
            can_install: true,
            ..
        } = self
            && version == requested
        {
            *self = Self::Downloading {
                version: version.clone(),
                downloaded: 0,
                total: None,
            };
            return true;
        }
        false
    }

    fn page(&self) -> String {
        match self {
            Self::Available { version, .. }
            | Self::Failed {
                version: Some(version), ..
            } if stable(version) => format!("{RELEASES_PAGE}/tag/v{version}"),
            _ => format!("{RELEASES_PAGE}/latest"),
        }
    }
}

impl AppState {
    pub(super) fn refresh_update_menu(&self) {
        let locale = self.locale();
        let update = self.update.lock().unwrap().clone();
        let key = match update {
            UpdateState::Idle => "checkUpdate",
            UpdateState::Checking => "checkingUpdate",
            UpdateState::Current => "upToDate",
            UpdateState::Available { version, .. } => {
                let _ = self.tray.update.set_text(update_label(locale, &version));
                return;
            }
            UpdateState::Downloading { .. } => "downloadingUpdate",
            UpdateState::Verifying { .. } => "verifyingUpdate",
            UpdateState::Installing { .. } => "installingUpdate",
            UpdateState::Failed { .. } => "updateFailed",
        };
        let _ = self.tray.update.set_text(messages(locale).menu_label(key));
    }

    fn publish(&self, next: UpdateState) {
        *self.update.lock().unwrap() = next;
        self.notify_update();
    }

    fn notify_update(&self) {
        self.refresh_update_menu();
        let _ = self
            .tray
            .icon
            .app_handle()
            .emit_to("main", "boardbeat://update-changed", ());
    }
}

fn stable(version: &str) -> bool {
    version.split('.').count() == 3
        && version
            .split('.')
            .all(|part| part.parse::<u64>().is_ok_and(|n| n.to_string() == part))
}

fn recover(path: &Path, current: &str) -> UpdateState {
    if let Ok(version) = fs::read_to_string(path) {
        let _ = fs::remove_file(path);
        if stable(&version) && numbers(&version) > numbers(current) {
            return UpdateState::Failed {
                version: Some(version),
                reason: Failure::Interrupted,
            };
        }
    }
    UpdateState::Idle
}

pub(super) fn startup_state(app: &AppHandle, dir: &Path) -> (UpdateState, bool) {
    let path = dir.join(PENDING);
    let resuming = path.is_file();
    (recover(&path, &app.package_info().version.to_string()), resuming)
}

fn platform(os: &str, arch: &str) -> Option<(&'static str, &'static str)> {
    match (os, arch) {
        ("macos", "aarch64") => Some(("darwin-aarch64", "aarch64.app.tar.gz")),
        ("macos", "x86_64") => Some(("darwin-x86_64", "x64.app.tar.gz")),
        ("windows", "x86_64") => Some(("windows-x86_64", "x64-setup.exe")),
        _ => None,
    }
}

fn release_state(current: &str, body: &Value, enabled: bool) -> Result<UpdateState, Failure> {
    let tag = body["tag_name"].as_str().ok_or(Failure::Check)?;
    let version = tag.strip_prefix('v').ok_or(Failure::Check)?;
    if !stable(current) || !stable(version) || body["draft"] != false || body["prerelease"] != false {
        return Err(Failure::Check);
    }
    if numbers(version) <= numbers(current) {
        return Ok(UpdateState::Current);
    }
    if body["html_url"] != format!("{RELEASES_PAGE}/tag/{tag}") {
        return Err(Failure::Check);
    }
    let body = body["body"].as_str().unwrap_or_default();
    let notes = body
        .split("<!-- boardbeat-install -->")
        .next()
        .unwrap_or_default()
        .trim()
        .chars()
        .take(4000)
        .collect();
    Ok(UpdateState::Available {
        version: version.into(),
        notes,
        can_install: enabled,
    })
}

async fn latest(app: &AppHandle) -> Result<UpdateState, Failure> {
    let current = app.package_info().version.to_string();
    let body = reqwest::Client::builder()
        .user_agent(format!("BoardBeat/{current}"))
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(|_| Failure::Check)?
        .get(LATEST_RELEASE_API)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| Failure::Check)?
        .json()
        .await
        .map_err(|_| Failure::Check)?;
    let enabled = platform(std::env::consts::OS, std::env::consts::ARCH).is_some()
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|plugin| plugin["pubkey"].as_str())
            .is_some_and(|key| !key.trim().is_empty());
    release_state(&current, &body, enabled)
}

fn check(app: &AppHandle, automatic: bool) {
    let state = app.state::<AppState>();
    let previous = {
        let mut update = state.update.lock().unwrap();
        let previous = update.clone();
        if !update.begin_check(automatic) {
            return;
        }
        previous
    };
    state.notify_update();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = latest(&app).await;
        let state = app.state::<AppState>();
        state.update.lock().unwrap().finish_check(previous, automatic, result);
        state.notify_update();
    });
}

pub(super) fn schedule_checks(app: &AppHandle) {
    check(app, true);
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_secs(12 * 3600));
            check(&app, true);
        }
    });
}

fn valid_manifest(raw: &Value, version: &str, target: &str, suffix: &str) -> bool {
    let entry = &raw["platforms"][target];
    raw["version"]
        .as_str()
        .is_some_and(|v| v.strip_prefix('v').unwrap_or(v) == version)
        && entry["url"] == format!("{RELEASES_PAGE}/download/v{version}/BoardBeat_{version}_{suffix}")
        && entry["signature"].as_str().is_some_and(|s| !s.trim().is_empty())
}

async fn install(app: &AppHandle, version: &str) -> Result<(), Failure> {
    let (target, suffix) = platform(std::env::consts::OS, std::env::consts::ARCH).ok_or(Failure::Manifest)?;
    let endpoint = format!("{RELEASES_PAGE}/download/v{version}/latest.json");
    let mut update = app
        .updater_builder()
        // The default Windows hook removes the tray before ShellExecuteW can fail.
        // Keep it and the instance lock until the plugin exits on successful launch.
        .on_before_exit(|| {})
        .target(target)
        .timeout(CHECK_TIMEOUT)
        .endpoints(vec![endpoint.parse().map_err(|_| Failure::Manifest)?])
        .and_then(|builder| builder.build())
        .map_err(|_| Failure::Manifest)?
        .check()
        .await
        .map_err(|error| match error {
            UpdaterError::Reqwest(_) | UpdaterError::Network(_) | UpdaterError::ReleaseNotFound => Failure::Download,
            _ => Failure::Manifest,
        })?
        .ok_or(Failure::Manifest)?;
    if update.version != version
        || !valid_manifest(&update.raw_json, version, target, suffix)
        || update.raw_json["platforms"][target]["url"] != update.download_url.as_str()
        || update.raw_json["platforms"][target]["signature"] != update.signature
    {
        return Err(Failure::Manifest);
    }

    let state = app.state::<AppState>();
    update.timeout = Some(Duration::from_secs(180));
    let bytes = update
        .download(
            |chunk, length| {
                if let UpdateState::Downloading { downloaded, total, .. } = &mut *state.update.lock().unwrap() {
                    *downloaded += chunk as u64;
                    *total = length.filter(|n| *n > 0);
                }
            },
            || {
                state.publish(UpdateState::Verifying {
                    version: version.into(),
                })
            },
        )
        .await
        .map_err(|_| {
            if matches!(*state.update.lock().unwrap(), UpdateState::Verifying { .. }) {
                Failure::Signature
            } else {
                Failure::Download
            }
        })?;

    state.publish(UpdateState::Installing {
        version: version.into(),
    });
    state.flush_for_update().map_err(|_| Failure::Install)?;
    let dir = app.path().app_config_dir().map_err(|_| Failure::Install)?;
    fs::create_dir_all(&dir).map_err(|_| Failure::Install)?;
    let pending = dir.join(PENDING);
    fs::write(&pending, version).map_err(|_| Failure::Install)?;
    if let Err(error) = update.install(bytes) {
        eprintln!("BoardBeat installation failed: {error}");
        let _ = fs::remove_file(pending);
        return Err(match error {
            UpdaterError::PreviousAppNotRestored(_) => Failure::Restore,
            _ => Failure::Install,
        });
    }
    app.request_restart();
    Ok(())
}

#[tauri::command]
pub(super) fn check_update(window: WebviewWindow) {
    if window.label() == "main" {
        check(window.app_handle(), false);
    }
}

#[tauri::command]
pub(super) fn install_update(window: WebviewWindow, version: String) {
    let app = window.app_handle().clone();
    if window.label() != "main" || !app.state::<AppState>().update.lock().unwrap().confirm(&version) {
        return;
    }
    app.state::<AppState>().refresh_update_menu();
    tauri::async_runtime::spawn(async move {
        if let Err(reason) = install(&app, &version).await {
            app.state::<AppState>().publish(UpdateState::Failed {
                version: Some(version),
                reason,
            });
        }
    });
}

#[tauri::command]
pub(super) fn open_update(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Unsupported window".into());
    }
    let page = window.state::<AppState>().update.lock().unwrap().page();
    let program = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(program)
        .arg(page)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Dotted numeric components with trailing zeros dropped, so `0.4` equals `0.4.0`.
fn numbers(version: &str) -> Option<Vec<u64>> {
    let mut numbers = version
        .split('.')
        .map(|part| {
            if part.bytes().all(|b| b.is_ascii_digit()) {
                part.parse().ok()
            } else {
                None
            }
        })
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
    fn offers_only_newer_stable_releases() {
        let mut body = release("v0.4.0", PAGE);
        body["body"] = json!("Changes\n\n<!-- boardbeat-install -->\nInstructions");
        let available = release_state("0.3.0", &body, true).unwrap();
        assert_eq!(available.page(), PAGE);
        assert_eq!(
            available,
            UpdateState::Available {
                version: "0.4.0".into(),
                notes: "Changes".into(),
                can_install: true
            }
        );
        assert_eq!(release_state("0.4.0", &body, true), Ok(UpdateState::Current));
        assert_eq!(release_state("0.10.0", &body, true), Ok(UpdateState::Current));
        for key in ["draft", "prerelease"] {
            let mut invalid = body.clone();
            invalid[key] = json!(true);
            assert_eq!(release_state("0.3.0", &invalid, true), Err(Failure::Check));
        }
        let page = format!("{RELEASES_PAGE}/tag/v0.10.0");
        let newer = release_state("0.9.0", &release("v0.10.0", &page), true).unwrap();
        assert!(matches!(newer, UpdateState::Available { .. }));
        let mut manual = release_state("0.3.0", &body, false).unwrap();
        assert!(!manual.confirm("0.4.0"));
        assert_eq!(manual.page(), PAGE);
        assert_eq!(
            release_state("0.3.0", &release("v0.4.1", PAGE), true),
            Err(Failure::Check)
        );
    }

    #[test]
    fn background_failure_is_quiet_and_a_refresh_cannot_replace_an_active_download() {
        let offered = release_state("0.3.0", &release("v0.4.0", PAGE), true).unwrap();
        for before in [UpdateState::Idle, UpdateState::Current, offered.clone()] {
            let mut state = before.clone();
            assert!(state.begin_check(true));
            state.finish_check(before.clone(), true, Err(Failure::Check));
            assert_eq!(state, before);
        }
        let mut state = offered.clone();
        assert!(state.begin_check(true));
        assert!(state.confirm("0.4.0"));
        state.finish_check(offered, true, Ok(UpdateState::Current));
        assert!(matches!(state, UpdateState::Downloading { .. }));
        let mut manual = UpdateState::Idle;
        assert!(manual.begin_check(false));
        manual.finish_check(UpdateState::Idle, false, Err(Failure::Check));
        assert!(matches!(
            manual,
            UpdateState::Failed {
                reason: Failure::Check,
                ..
            }
        ));
    }

    #[test]
    fn only_one_confirmation_can_claim_the_offered_version() {
        let mut state = UpdateState::Idle;
        assert!(state.begin_check(true));
        assert!(!state.begin_check(false));
        assert!(!state.confirm("0.4.0"));
        state = release_state("0.3.0", &release("v0.4.0", PAGE), true).unwrap();
        assert!(!state.confirm("0.4.1"));
        let state = std::sync::Mutex::new(state);
        std::thread::scope(|scope| {
            let clicks: Vec<_> = (0..12)
                .map(|_| scope.spawn(|| state.lock().unwrap().confirm("0.4.0")))
                .collect();
            assert_eq!(
                clicks
                    .into_iter()
                    .filter_map(|c| c.join().unwrap().then_some(()))
                    .count(),
                1
            );
        });
        assert!(!state.lock().unwrap().begin_check(false));
        for reason in [
            Failure::Manifest,
            Failure::Download,
            Failure::Signature,
            Failure::Install,
            Failure::Interrupted,
        ] {
            let mut failed = UpdateState::Failed {
                reason,
                version: Some("0.4.0".into()),
            };
            assert!(!failed.confirm("0.4.0"));
            assert!(!failed.begin_check(true));
            assert!(failed.begin_check(false));
        }
    }

    #[test]
    fn interrupted_install_surfaces_once_and_success_clears_the_marker() {
        let path = std::env::temp_dir().join(format!("boardbeat-pending-{}", std::process::id()));
        fs::write(&path, "0.4.0").unwrap();
        assert!(matches!(
            recover(&path, "0.3.1"),
            UpdateState::Failed {
                reason: Failure::Interrupted,
                ..
            }
        ));
        assert_eq!(recover(&path, "0.3.1"), UpdateState::Idle);
        fs::write(&path, "0.4.0").unwrap();
        assert_eq!(recover(&path, "0.4.0"), UpdateState::Idle);
        assert!(!path.exists());
    }

    #[test]
    fn manifests_are_bound_to_the_selected_version_platform_and_repository() {
        for (os, arch, expected) in [
            ("macos", "aarch64", "darwin-aarch64"),
            ("macos", "x86_64", "darwin-x86_64"),
            ("windows", "x86_64", "windows-x86_64"),
        ] {
            let (target, suffix) = platform(os, arch).unwrap();
            assert_eq!(target, expected);
            let url = format!("{RELEASES_PAGE}/download/v0.4.0/BoardBeat_0.4.0_{suffix}");
            let mut manifest = json!({"version":"0.4.0","platforms":{(target):{"signature":"fixture","url":url}}});
            assert!(valid_manifest(&manifest, "0.4.0", target, suffix));
            assert!(!valid_manifest(&manifest, "0.4.1", target, suffix));
            assert!(!valid_manifest(&manifest, "0.4.0", "other", suffix));
            assert!(!valid_manifest(&manifest, "0.4.0", target, "wrong.exe"));
            manifest["platforms"][target]["signature"] = json!("");
            assert!(!valid_manifest(&manifest, "0.4.0", target, suffix));
            manifest["platforms"][target]["signature"] = json!("fixture");
            manifest["platforms"][target]["url"] = json!(url.replace("github.com", "github.com.example"));
            assert!(!valid_manifest(&manifest, "0.4.0", target, suffix));
        }
        assert_eq!(platform("windows", "aarch64"), None);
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
            assert_eq!(
                release_state("0.3.0", &release("v0.4.0", page), true),
                Err(Failure::Check),
                "{page}"
            );
        }
        let mut body = release("v0.4.0", PAGE);
        body["html_url"] = Value::Null;
        assert_eq!(release_state("0.3.0", &body, true), Err(Failure::Check));
    }

    #[test]
    fn an_unparsable_version_gives_no_notice() {
        for tag in [
            "",
            "v",
            "nightly",
            "0.4.0",
            "v0.04.0",
            "v0.4.0-rc.1",
            "v0..4",
            "v0.4.x",
            "v+1.0.0",
            "vv0.4.0",
        ] {
            assert_eq!(
                release_state("0.3.0", &release(tag, PAGE), true),
                Err(Failure::Check),
                "{tag:?}"
            );
        }
        let mut body = release("v0.4.0", PAGE);
        body["tag_name"] = Value::Null;
        assert_eq!(release_state("0.3.0", &body, true), Err(Failure::Check));
        assert_eq!(
            release_state("0.3.0-beta.1", &release("v0.4.0", PAGE), true),
            Err(Failure::Check)
        );
    }
}
