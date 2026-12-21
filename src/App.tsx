import { useCallback, useEffect, useRef, useState } from "react";
import {
  CircleArrowUpIcon,
  KeyboardIcon,
  LoaderCircleIcon,
  ShieldAlertIcon,
  SlidersHorizontalIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";

import { Keyboard } from "@/components/keyboard";
import { PanelDialog } from "@/components/panel-dialog";
import { SoundPicker } from "@/components/sound-picker";
import { LanguageSetting, ThemeSetting } from "@/components/theme-setting";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { boardbeat, type Status } from "@/lib/boardbeat";
import { initialLocale, t } from "@/lib/i18n";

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
  const dragging = useRef(false);
  const locale = status?.locale ?? initialLocale(navigator.language);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const apply = useCallback((next: Status) => {
    if (next.paused || (next.pauseOnMic && next.micActive !== false)) dragging.current = false;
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
    return () => window.clearInterval(id);
  }, [run]);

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
        <ThemeSetting locale={locale} />
      </Shell>
    );
  }

  const listening = status.input.state === "running";
  const enabled = !status.paused;
  const micPaused = status.pauseOnMic && status.micActive !== false;
  const shownVolume = volume ?? status.volume;

  const issue = status.audio.state === "unavailable" ? "noAudio" : inputIssue[status.input.state];

  const selectPack = (id: string) =>
    run(async () => {
      if (id !== status.pack.id) apply(await boardbeat.setPack(id));
      if (!micPaused) await boardbeat.preview("KeyG", "tap");
    });

  return (
    <Shell>
      <div className="sound-controls">
        <div>
          <header className="flex items-center gap-4">
            <label htmlFor="sound-enabled" className="mr-auto text-[15px] font-semibold">
              {t(locale, "sound")}
            </label>
            <PanelDialog
              locale={locale}
              title={t(locale, "preferences")}
              trigger={
                <Button
                  variant="ghost"
                  size="icon"
                  title={t(locale, "preferences")}
                  aria-label={t(locale, "preferences")}
                  className="text-muted-foreground"
                >
                  <SlidersHorizontalIcon className="size-[18px]" />
                </Button>
              }
            >
              {status.update && (
                <Button onClick={() => run(boardbeat.openUpdate)}>
                  <CircleArrowUpIcon data-icon="inline-start" />
                  {t(locale, "updateTo").replace("{version}", status.update.version)}
                </Button>
              )}
              <label className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">{t(locale, "launchAtLogin")}</span>
                <Switch
                  checked={status.autostart}
                  onCheckedChange={(on) => run(() => boardbeat.setAutostart(on))}
                  aria-label={t(locale, "launchAtLogin")}
                />
              </label>

              <label className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">{t(locale, "desktopIsland")}</span>
                <Switch
                  checked={status.island}
                  onCheckedChange={(on) => run(() => boardbeat.setIsland(on))}
                  aria-label={t(locale, "desktopIsland")}
                />
              </label>

              {(status.platform === "macos" || status.platform === "windows") && (
                <label className="flex items-center justify-between gap-4">
                  <span className="text-sm font-medium">{t(locale, "pauseOnMic")}</span>
                  <Switch
                    checked={status.pauseOnMic}
                    onCheckedChange={(on) => run(() => boardbeat.setPauseOnMic(on))}
                    aria-label={t(locale, "pauseOnMic")}
                  />
                </label>
              )}
              <ThemeSetting locale={locale} />
              <LanguageSetting
                locale={locale}
                preference={status.localePreference}
                onChange={(preference) => run(() => boardbeat.setLocale(preference))}
              />
            </PanelDialog>
            <Switch
              id="sound-enabled"
              checked={enabled}
              onCheckedChange={(on) => run(() => boardbeat.setPaused(!on))}
              aria-label={t(locale, "soundSwitch")}
            />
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
                    {t(locale, "noAudioDetail")}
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
          {enabled && !micPaused ? (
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
              {micPaused
                ? t(locale, status.micActive ? "micPaused" : "micUnknown")
                : t(locale, shownVolume ? "previewOnly" : "volumeZero")}
            </span>
          )}
        </div>
      </div>
      <section className="keyboard-preview">
        <Keyboard
          platform={status.platform}
          locale={locale}
          live={listening && enabled && !micPaused}
          packId={status.pack.id}
          previewDisabled={micPaused}
          onError={setError}
        />
      </section>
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
