import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  KeyboardIcon,
  LoaderCircleIcon,
  ShieldAlertIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";

import { AboutUpdate } from "@/components/about-update";
import { Keyboard } from "@/components/keyboard";
import { OutputDeviceSetting } from "@/components/output-device-setting";
import { PanelDialog } from "@/components/panel-dialog";
import {
  SelectSetting,
  SettingsGroup,
  SettingsRow,
  SettingsSheet,
} from "@/components/settings-sheet";
import { SoundPicker } from "@/components/sound-picker";
import { LanguageSetting, ThemeSetting } from "@/components/theme-setting";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ISLAND_WIDTH, islandStage } from "@/island-keys";
import { autoPauseNotice, boardbeat, type OutputDevice, type Status } from "@/lib/boardbeat";
import { initialLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const POLL_MS = 1000;
const inputIssue = {
  running: null,
  needsPermission: "permissionHint",
  unsupported: "unsupportedTitle",
  failed: "listenFailed",
} as const;

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolume] = useState<number | null>(null);
  const [islandDraft, setIslandDraft] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const dragging = useRef(false);
  const focusAbout = useRef(false);
  const locale = status?.locale ?? initialLocale(navigator.language);
  const loaded = status !== null;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!loaded) return;
    const openSettings = (event: KeyboardEvent) => {
      if (event.key !== "," || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setSettingsOpen(true);
    };
    window.addEventListener("keydown", openSettings);
    return () => window.removeEventListener("keydown", openSettings);
  }, [loaded]);

  const apply = useCallback((next: Status) => {
    if (next.paused || autoPauseNotice(next)) dragging.current = false;
    setStatus(next);
    setError(null);
    if (!dragging.current) setVolume(next.volume);
  }, []);

  const run = useCallback(
    (action: () => Promise<Status | void>) =>
      action()
        .then((next) => next && apply(next))
        .catch((e) => setError(String(e))),
    [apply],
  );

  useEffect(() => {
    const tick = () => run(boardbeat.status);
    tick();
    const id = window.setInterval(tick, POLL_MS);
    const stop = listen("boardbeat://update-changed", tick);
    return () => {
      window.clearInterval(id);
      void stop.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [run]);

  useEffect(() => {
    const stop = listen("boardbeat://updates", () => {
      focusAbout.current = true;
      setSettingsOpen(true);
      const about = document.getElementById("settings-about");
      if (!about) return;
      focusAbout.current = false;
      about.scrollIntoView({ block: "nearest" });
      about.focus();
    });
    return () => {
      void stop.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);

  if (!status) {
    return (
      <Shell>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
          {error ? (
            <>
              <ShieldAlertIcon className="size-6" />
              <p className="text-sm font-medium text-foreground">{t(locale, "connectionFailed")}</p>
              <p className="max-w-64 text-xs">
                {t(locale, "connectionFailedDetail")}
                {error}
              </p>
            </>
          ) : (
            <>
              <LoaderCircleIcon className="size-5 animate-spin" />
              <p className="text-sm">{t(locale, "loadingPacks")}</p>
            </>
          )}
        </div>
        <SettingsGroup>
          <ThemeSetting locale={locale} />
        </SettingsGroup>
      </Shell>
    );
  }

  const listening = status.input.state === "running";
  const enabled = !status.paused;
  const autoPaused = autoPauseNotice(status);
  const shownVolume = volume ?? status.volume;
  const islandSize = islandStage(islandDraft ?? status.islandWidth);

  const issue = status.audio.state === "unavailable" ? "noAudio" : inputIssue[status.input.state];

  const selectPack = (id: string) =>
    run(async () => {
      if (id !== status.pack.id) apply(await boardbeat.setPack(id));
      if (!autoPaused) await boardbeat.preview("KeyG", "tap");
    });

  const selectOutput = (device: OutputDevice | null) =>
    run(async () => {
      apply(await boardbeat.setOutputDevice(device));
      if (!autoPaused) await boardbeat.preview("KeyG", "tap");
    });

  return (
    <Shell>
      <div className="sound-controls">
        <div>
          <header>
            <p className="text-[15px] font-semibold">{t(locale, "sound")}</p>
          </header>
          {issue && (
            <PanelDialog
              locale={locale}
              title={t(locale, "details")}
              trigger={
                <button className="issue">
                  <span>{t(locale, issue)}</span>
                  <span className="shrink-0 font-medium text-blue-600 dark:text-blue-300">
                    {t(locale, "details")}
                  </span>
                </button>
              }
            >
              <InputNotice status={status} onAction={run} />

              {status.audio.state === "unavailable" && (
                <Alert variant="destructive">
                  <VolumeXIcon />
                  <AlertTitle>{t(locale, "noAudio")}</AlertTitle>
                  <AlertDescription>
                    {status.outputDevice
                      ? t(locale, "outputDeviceUnavailable").replace(
                          "{name}",
                          status.outputDevice.name,
                        )
                      : t(locale, "noAudioDetail")}
                    <span className="block text-xs opacity-80">{status.audio.message}</span>
                  </AlertDescription>
                </Alert>
              )}
            </PanelDialog>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
        <SoundPicker
          pack={status.pack}
          packs={status.packs}
          locale={locale}
          onSelect={selectPack}
        />
        <div className="volume-control">
          {enabled && !autoPaused ? (
            <>
              {shownVolume > 0 ? <Volume2Icon size={18} /> : <VolumeXIcon size={18} />}
              <Slider
                value={[shownVolume * 100]}
                max={100}
                step={1}
                aria-label={t(locale, "volume")}
                onValueChange={([v]) => {
                  dragging.current = true;
                  setVolume(v / 100);
                  run(() => boardbeat.setVolume(v / 100));
                }}
                onValueCommit={() => {
                  dragging.current = false;
                }}
              />
              <span className="w-9 shrink-0 text-right font-mono text-xs font-semibold tabular-nums">
                {Math.round(shownVolume * 100)}%
              </span>
            </>
          ) : (
            <span className="mx-auto text-xs text-muted-foreground">
              {t(locale, autoPaused ?? (shownVolume ? "previewOnly" : "volumeZero"))}
            </span>
          )}
        </div>
      </div>
      <section className="keyboard-preview">
        <Keyboard
          platform={status.platform}
          locale={locale}
          live={listening && enabled && !autoPaused}
          packId={status.pack.id}
          previewDisabled={autoPaused !== null}
          onError={setError}
        />
      </section>
      <SettingsSheet locale={locale} open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SettingsGroup title={t(locale, "settingsGeneral")}>
          <SettingsRow label={t(locale, "sound")}>
            <Switch
              checked={enabled}
              onCheckedChange={(on) => run(() => boardbeat.setPaused(!on))}
              aria-label={t(locale, "soundSwitch")}
            />
          </SettingsRow>
          <SettingsRow label={t(locale, "launchAtLogin")}>
            <Switch
              checked={status.autostart}
              onCheckedChange={(on) => run(() => boardbeat.setAutostart(on))}
              aria-label={t(locale, "launchAtLogin")}
            />
          </SettingsRow>
          <SettingsRow label={t(locale, "desktopIsland")}>
            <Switch
              checked={status.island}
              onCheckedChange={(on) => run(() => boardbeat.setIsland(on))}
              aria-label={t(locale, "desktopIsland")}
            />
          </SettingsRow>
          <SettingsRow label={t(locale, "islandSize")} disabled={!status.island}>
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <Slider
                value={[islandSize.width]}
                min={ISLAND_WIDTH.min}
                max={ISLAND_WIDTH.max}
                step={ISLAND_WIDTH.step}
                disabled={!status.island}
                aria-label={t(locale, "islandSize")}
                onValueChange={([width]) => {
                  setIslandDraft(width);
                  run(() => boardbeat.setIslandWidth(width));
                }}
                onValueCommit={() => setIslandDraft(null)}
              />
              <span
                className={cn(
                  "shrink-0 font-mono text-xs font-semibold tabular-nums",
                  !status.island && "text-muted-foreground",
                )}
              >
                {islandSize.width}×{islandSize.height}
              </span>
            </span>
          </SettingsRow>
          <SelectSetting
            label={t(locale, "islandStyle")}
            value={status.islandStyle}
            disabled={!status.island}
            options={[
              { value: "classic", label: t(locale, "islandStyleClassic") },
              { value: "frost", label: t(locale, "islandStyleFrost") },
            ]}
            onChange={(style) => {
              if (style === "classic" || style === "frost") {
                run(() => boardbeat.setIslandStyle(style));
              }
            }}
          />
          <ThemeSetting locale={locale} />
          <LanguageSetting
            locale={locale}
            preference={status.localePreference}
            onChange={(preference) => run(() => boardbeat.setLocale(preference))}
          />
        </SettingsGroup>
        <SettingsGroup title={t(locale, "settingsSound")}>
          {(status.platform === "macos" || status.platform === "windows") && (
            <>
              <SettingsRow label={t(locale, "pauseOnMic")}>
                <Switch
                  checked={status.pauseOnMic}
                  onCheckedChange={(on) => run(() => boardbeat.setPauseOnMic(on))}
                  aria-label={t(locale, "pauseOnMic")}
                />
              </SettingsRow>
              <SettingsRow
                label={t(locale, "pauseOnMedia")}
                hint={status.mediaAvailable ? undefined : t(locale, "mediaUnavailable")}
              >
                <Switch
                  checked={status.pauseOnMedia}
                  disabled={!status.mediaAvailable}
                  onCheckedChange={(on) => run(() => boardbeat.setPauseOnMedia(on))}
                  aria-label={t(locale, "pauseOnMedia")}
                  aria-description={
                    status.mediaAvailable ? undefined : t(locale, "mediaUnavailable")
                  }
                />
              </SettingsRow>
            </>
          )}
          <OutputDeviceSetting
            locale={locale}
            selected={status.outputDevice}
            onChange={selectOutput}
            onError={setError}
          />
        </SettingsGroup>
        <SettingsGroup title={t(locale, "settingsAbout")}>
          <AboutUpdate
            locale={locale}
            status={status}
            onStatus={apply}
            onLater={() => setSettingsOpen(false)}
            sectionRef={(node) => {
              if (!node || !focusAbout.current) return;
              focusAbout.current = false;
              node.scrollIntoView({ block: "nearest" });
              node.focus();
            }}
          />
        </SettingsGroup>
      </SettingsSheet>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="sound-window">{children}</main>;
}

function InputNotice({
  status,
  onAction,
}: {
  status: Status;
  onAction: (a: () => Promise<Status | void>) => void;
}) {
  const locale = status.locale;
  switch (status.input.state) {
    case "running":
      return null;
    case "needsPermission":
      return (
        <Alert>
          <ShieldAlertIcon />
          <AlertTitle>{t(locale, "permissionTitle")}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{t(locale, "permissionBody")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onAction(boardbeat.requestPermission)}>
                {t(locale, "requestPermission")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction(boardbeat.openInputSettings)}
              >
                {t(locale, "openSettings")}
              </Button>
            </div>
            <p className="text-xs">
              {t(locale, "permissionRetryBefore")}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => onAction(boardbeat.restart)}
              >
                {t(locale, "restart")}
              </button>
              {t(locale, "permissionRetryAfter")}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => onAction(boardbeat.revealApp)}
              >
                {t(locale, "revealApp")}
              </button>
              {t(locale, "permissionRetryEnd")}
            </p>
          </AlertDescription>
        </Alert>
      );
    case "unsupported":
      return (
        <Alert>
          <KeyboardIcon />
          <AlertTitle>{t(locale, "unsupportedTitle")}</AlertTitle>
          <AlertDescription>{t(locale, "unsupportedBody")}</AlertDescription>
        </Alert>
      );
    case "failed":
      return (
        <Alert variant="destructive">
          <ShieldAlertIcon />
          <AlertTitle>{t(locale, "listenFailed")}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{status.input.message}</p>
            <Button
              size="sm"
              variant="outline"
              className="capitalize"
              onClick={() => onAction(boardbeat.restart)}
            >
              {t(locale, "restart")}
            </Button>
          </AlertDescription>
        </Alert>
      );
  }
}
