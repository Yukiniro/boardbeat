import { invoke } from "@tauri-apps/api/core";

import type { Locale, LocalePreference } from "@/lib/i18n";

export type InputStatus =
  | { state: "running" }
  | { state: "needsPermission" }
  | { state: "unsupported" }
  | { state: "failed"; message: string };

export type AudioStatus =
  | { state: "starting" }
  | { state: "ready"; device: string | null; sampleRate: number; bufferFrames: number | null }
  | { state: "unavailable"; message: string };

export type PackInfo = {
  id: string;
  name: string;
  description: string | null;
  author: string;
  license: string;
  source: string | null;
};

export type OutputDevice = { id: string; name: string };

export type Status = {
  platform: "macos" | "windows" | (string & {});
  version: string;
  input: InputStatus;
  audio: AudioStatus;
  paused: boolean;
  pauseOnMic: boolean;
  micActive: boolean | null;
  island: boolean;
  volume: number;
  autostart: boolean;
  pack: PackInfo;
  packs: PackInfo[];
  locale: Locale;
  localePreference: LocalePreference;
  /** `null` follows the system default output. */
  outputDevice: OutputDevice | null;
  update: UpdateState;
  stats: {
    presses: number;
    releases: number;
    repeatsIgnored: number;
    missedReleases: number;
    orphanReleases: number;
    repairedReleases: number;
    resets: number;
  };
  voicesPlayed: number;
};

export type UpdateState =
  | { state: "idle" | "checking" | "current" }
  | { state: "available"; version: string; notes: string; canInstall: boolean }
  | { state: "downloading"; version: string; downloaded: number; total: number | null }
  | { state: "verifying" | "installing"; version: string }
  | {
      state: "failed";
      reason:
        | "check"
        | "manifest"
        | "download"
        | "signature"
        | "install"
        | "restore"
        | "interrupted";
      version: string | null;
    };

export const boardbeat = {
  status: () => invoke<Status>("get_status"),
  setVolume: (volume: number) => invoke<Status>("set_volume", { volume }),
  setPaused: (paused: boolean) => invoke<Status>("set_paused", { paused }),
  setPauseOnMic: (enabled: boolean) => invoke<Status>("set_pause_on_mic", { enabled }),
  setIsland: (island: boolean) => invoke<Status>("set_island", { island }),
  armIsland: () => invoke<void>("arm_island"),
  setAutostart: (enabled: boolean) => invoke<Status>("set_autostart", { enabled }),
  setPack: (id: string) => invoke<Status>("set_pack", { id }),
  setLocale: (preference: LocalePreference) => invoke<Status>("set_locale", { preference }),
  outputDevices: () => invoke<OutputDevice[]>("list_output_devices"),
  setOutputDevice: (device: OutputDevice | null) => invoke<Status>("set_output_device", { device }),
  preview: (key: string, edge: "down" | "up" | "tap", pack?: string) =>
    invoke<void>("preview", pack ? { key, edge, pack } : { key, edge }),
  openSettings: (updates = false) => invoke<void>("open_settings", { updates }),
  quit: () => invoke<void>("quit_app"),
  requestPermission: () => invoke<Status>("request_input_permission"),
  revealApp: () => invoke<void>("reveal_running_app"),
  openInputSettings: () => invoke<void>("open_input_settings"),
  openUpdate: () => invoke<void>("open_update"),
  checkUpdate: () => invoke<void>("check_update"),
  installUpdate: (version: string) => invoke<void>("install_update", { version }),
  restart: () => invoke<void>("restart_app"),
};
