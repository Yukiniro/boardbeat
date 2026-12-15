import { invoke } from "@tauri-apps/api/core";

export type InputStatus =
  | { state: "running" }
  | { state: "needsPermission" }
  | { state: "unsupported" }
  | { state: "failed"; message: string };

export type AudioStatus =
  | { state: "starting" }
  | { state: "ready"; device: string | null; sampleRate: number; bufferFrames: number | null }
  | { state: "unavailable"; message: string };

export type SoundGroup = "default" | "space" | "enter" | "backspace" | "modifier";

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
  volume: number;
  autostart: boolean;
  pack: PackInfo;
  packs: PackInfo[];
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
  setAutostart: (enabled: boolean) => invoke<Status>("set_autostart", { enabled }),
  setPack: (id: string) => invoke<Status>("set_pack", { id }),
  preview: (group: SoundGroup) => invoke<void>("preview", { group }),
  requestPermission: () => invoke<Status>("request_input_permission"),
  revealApp: () => invoke<void>("reveal_running_app"),
  openInputSettings: () => invoke<void>("open_input_settings"),
  restart: () => invoke<void>("restart_app"),
};
