import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardIcon, LoaderCircleIcon, ShieldAlertIcon, VolumeXIcon } from "lucide-react";

import { Keyboard } from "@/components/keyboard";
import { ThemeSetting } from "@/components/theme-setting";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { boardbeat, type PackInfo, type Status } from "@/lib/boardbeat";
import { cn } from "@/lib/utils";

const POLL_MS = 1000;

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolume] = useState<number | null>(null);
  const dragging = useRef(false);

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
              <p className="text-sm font-medium text-foreground">无法连接到 BoardBeat 后台</p>
              <p className="max-w-64 text-xs">
                请从 BoardBeat 应用中打开这个窗口。详细信息：{error}
              </p>
            </>
          ) : (
            <>
              <LoaderCircleIcon className="size-5 animate-spin" />
              <p className="text-sm">正在载入音色…</p>
            </>
          )}
        </div>
        <ThemeSetting />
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
          音效
        </label>
        {enabled && (
          <>
            <Slider
              value={[shownVolume * 100]}
              max={100}
              step={1}
              aria-label="音量"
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
          aria-label="音效开关"
        />
      </header>

      <InputNotice status={status} onAction={run} />

      {status.audio.state === "unavailable" && (
        <Alert variant="destructive">
          <VolumeXIcon />
          <AlertTitle>找不到可用的音频输出</AlertTitle>
          <AlertDescription>
            请检查耳机或扬声器的连接。下次敲击时会自动重试。
            <span className="block text-xs opacity-80">{status.audio.message}</span>
          </AlertDescription>
        </Alert>
      )}

      <label className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium">开机自动启动</span>
        <Switch
          checked={status.autostart}
          onCheckedChange={(on) => run(() => boardbeat.setAutostart(on))}
          aria-label="开机自动启动"
        />
      </label>

      <Separator />

      <section className="space-y-3">
        <h2 className="text-sm font-medium">音色</h2>
        <RadioGroup
          value={status.pack.id}
          onValueChange={(id) =>
            run(async () => {
              const next = await boardbeat.setPack(id);
              await boardbeat.preview("KeyG", "tap");
              return next;
            })
          }
          className="grid-cols-2 gap-2.5"
          aria-label="音色"
        >
          {status.packs.map((pack) => (
            <label
              key={pack.id}
              title={[pack.name, kind(pack)].filter(Boolean).join(" · ")}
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
                <span className="whitespace-nowrap">{kind(pack)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </section>

      <Separator />

      <section className="space-y-3">
        <Keyboard platform={status.platform} live={listening && enabled} onError={setError} />
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </section>

      <Separator />

      <ThemeSetting />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-between gap-3 px-5 py-5 select-none">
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
  switch (status.input.state) {
    case "running":
      return null;
    case "needsPermission":
      return (
        <Alert>
          <ShieldAlertIcon />
          <AlertTitle>当前版本尚未获得输入监控权限</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>BoardBeat 需要读取按键来播放音效，不记录或上传输入内容。</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onAction(boardbeat.requestPermission)}>
                请求权限
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction(boardbeat.openInputSettings)}
              >
                打开系统设置
              </Button>
            </div>
            <p className="text-xs">
              如果开关已打开，请先
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => onAction(boardbeat.restart)}
              >
                重新启动 BoardBeat
              </button>
              。仍无效时，请在「输入监控」中移除旧条目，再添加
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => onAction(boardbeat.revealApp)}
              >
                当前运行的应用
              </button>
              。
            </p>
          </AlertDescription>
        </Alert>
      );
    case "unsupported":
      return (
        <Alert>
          <KeyboardIcon />
          <AlertTitle>目前只支持 macOS 和 Windows</AlertTitle>
          <AlertDescription>
            当前系统还不能监听其他应用中的按键。试听和音量设置仍然可以使用。
          </AlertDescription>
        </Alert>
      );
    case "failed":
      return (
        <Alert variant="destructive">
          <ShieldAlertIcon />
          <AlertTitle>按键监听启动失败</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{status.input.message}</p>
            <Button size="sm" variant="outline" onClick={() => onAction(boardbeat.restart)}>
              重新启动 BoardBeat
            </Button>
          </AlertDescription>
        </Alert>
      );
  }
}
/** Pack descriptions read "青轴 · 清脆的咔嗒声": the switch type, then how it sounds. */
function kind(pack: PackInfo): string | null {
  const [type, ...rest] = (pack.description ?? "").split(" · ");
  return rest.length ? type : null;
}
