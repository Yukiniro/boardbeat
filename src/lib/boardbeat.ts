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

export type Status = {
  platform: "macos" | "windows" | (string & {});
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
  update: { version: string; page: string } | null;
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
  preview: (key: string, edge: "down" | "up" | "tap", pack?: string) =>
    invoke<void>("preview", pack ? { key, edge, pack } : { key, edge }),
  openSettings: () => invoke<void>("open_settings"),
  quit: () => invoke<void>("quit_app"),
  requestPermission: () => invoke<Status>("request_input_permission"),
  revealApp: () => invoke<void>("reveal_running_app"),
  openInputSettings: () => invoke<void>("open_input_settings"),
  openUpdate: () => invoke<void>("open_update"),
  restart: () => invoke<void>("restart_app"),
};
