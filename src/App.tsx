import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardIcon, LoaderCircleIcon, ShieldAlertIcon, VolumeXIcon } from "lucide-react";

import { Keyboard } from "@/components/keyboard";
import { LanguageSetting, ThemeSetting } from "@/components/theme-setting";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { boardbeat, type PackInfo, type Status } from "@/lib/boardbeat";
import { packLine, t, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const POLL_MS = 1000;

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolume] = useState<number | null>(null);
  const dragging = useRef(false);
  const locale = status?.locale ?? "zh-CN";

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const apply = useCallback((next: Status) => {
    if (next.paused) dragging.current = false;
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
  const shownVolume = volume ?? status.volume;

  return (
    <Shell>
      <header className="flex items-center gap-3 text-sm font-medium">
        <label htmlFor="sound-enabled" className="shrink-0">
          {t(locale, "sound")}
        </label>
        {enabled && (
          <>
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
            <span className="w-10 shrink-0 text-right font-normal tabular-nums text-muted-foreground">
              {Math.round(shownVolume * 100)}%
            </span>
          </>
        )}
        <Switch
          id="sound-enabled"
          className="ml-auto"
          checked={enabled}
          onCheckedChange={(on) => run(() => boardbeat.setPaused(!on))}
          aria-label={t(locale, "soundSwitch")}
        />
      </header>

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

      <label className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium">{t(locale, "launchAtLogin")}</span>
        <Switch
          checked={status.autostart}
          onCheckedChange={(on) => run(() => boardbeat.setAutostart(on))}
          aria-label={t(locale, "launchAtLogin")}
        />
      </label>

      <Separator />

      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t(locale, "tone")}</h2>
        <RadioGroup
          value={status.pack.id}
          onValueChange={(id) =>
            run(async () => {
              const next = await boardbeat.setPack(id);
              await boardbeat.preview("KeyG", "tap");
              return next;
            })
          }
          className="grid-cols-2 gap-2"
          aria-label={t(locale, "tone")}
        >
          {status.packs.map((pack) => (
            <label
              key={pack.id}
              title={[pack.name, packLine(locale, pack)].filter(Boolean).join(" — ")}
              className={cn(
                "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors hover:bg-muted/50",
                pack.id === status.pack.id && "border-primary bg-muted/60",
              )}
            >
              <RadioGroupItem value={pack.id} />
              <span className="min-w-0 truncate text-sm font-medium">{pack.name}</span>
              {/* A type that does not fit beside the name wraps onto a clipped second line. */}
              <span className="flex h-4 min-w-0 flex-1 basis-0 flex-wrap justify-end overflow-hidden text-xs text-muted-foreground">
                <span className="h-4 w-0" />
                <span className="whitespace-nowrap">{kind(locale, pack)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </section>

      <Separator />

      <section className="space-y-2">
        <Keyboard
          platform={status.platform}
          locale={locale}
          live={listening && enabled}
          onError={setError}
        />
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </section>

      <Separator />

      <ThemeSetting locale={locale} />
      <LanguageSetting
        locale={locale}
        preference={status.localePreference}
        onChange={(preference) => run(() => boardbeat.setLocale(preference))}
      />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-between gap-2 px-5 py-3.5 select-none">
      {children}
    </main>
  );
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

/** The switch type, the part of the pack line before " · ". */
function kind(locale: Locale, pack: PackInfo): string | null {
  const [type, ...rest] = (packLine(locale, pack) ?? "").split(" · ");
  return rest.length ? type : null;
}
