import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardIcon, LoaderCircleIcon, ShieldAlertIcon, Volume1Icon, Volume2Icon, VolumeXIcon } from "lucide-react";

import { Keycap } from "@/components/keycap";
import { ThemeSetting } from "@/components/theme-setting";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { keysound, type PackInfo, type SoundGroup, type Status } from "@/lib/keysound";
import { cn } from "@/lib/utils";

const POLL_MS = 1000;

type Preview = { group: SoundGroup; label: string; hint: string; wide?: boolean };

function previews(platform: string): Preview[] {
  const mac = platform === "macos";
  return [
    { group: "default", label: "普通键", hint: "字母 · 数字 · 符号" },
    { group: "modifier", label: "修饰键", hint: mac ? "Shift · ⌘ · ⌥ · ⌃" : "Shift · Ctrl · Alt · Win" },
    { group: "backspace", label: "退格", hint: mac ? "Delete" : "Backspace" },
    { group: "enter", label: "回车", hint: mac ? "Return · 小键盘 Enter" : "Enter · 小键盘 Enter" },
    { group: "space", label: "空格", hint: "Space", wide: true },
  ];
}

function trayName(platform: string) {
  return platform === "windows" ? "系统托盘" : "菜单栏";
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolume] = useState<number | null>(null);
  const dragging = useRef(false);

  const apply = useCallback((next: Status) => {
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
    const tick = () => run(keysound.status);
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
              <p className="text-sm font-medium text-foreground">无法连接到 Keysound 后台</p>
              <p className="max-w-64 text-xs">请从 Keysound 应用中打开这个窗口。详细信息：{error}</p>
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
  const VolumeIcon = shownVolume === 0 ? VolumeXIcon : shownVolume < 0.5 ? Volume1Icon : Volume2Icon;

  return (
    <Shell>
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyboardIcon className="size-5" />
            <h1 className="text-lg font-semibold tracking-tight">Keysound</h1>
          </div>
          <StatusLine status={status} />
        </div>
        <label className="flex items-center gap-2 pt-1 text-sm">
          <span className="text-muted-foreground">{enabled ? "音效开" : "音效关"}</span>
          <Switch
            checked={enabled}
            onCheckedChange={(on) => run(() => keysound.setPaused(!on))}
            aria-label="音效开关"
          />
        </label>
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

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">音量</h2>
          <span className="text-sm tabular-nums text-muted-foreground">{Math.round(shownVolume * 100)}%</span>
        </div>
        <div className="flex items-center gap-3">
          <VolumeIcon className="size-4 shrink-0 text-muted-foreground" />
          <Slider
            value={[shownVolume * 100]}
            max={100}
            step={1}
            aria-label="音量"
            onValueChange={([v]) => {
              dragging.current = true;
              setVolume(v / 100);
              run(() => keysound.setVolume(v / 100));
            }}
            onValueCommit={() => {
              dragging.current = false;
            }}
          />
        </div>
        <label className="flex items-center justify-between gap-4 pt-1">
          <span className="space-y-0.5">
            <span className="block text-sm font-medium">开机自动启动</span>
            <span className="block text-xs text-muted-foreground">
              登录后在{trayName(status.platform)}静默运行，不弹出窗口
            </span>
          </span>
          <Switch
            checked={status.autostart}
            onCheckedChange={(on) => run(() => keysound.setAutostart(on))}
            aria-label="开机自动启动"
          />
        </label>
      </section>

      <Separator />

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">音色</h2>
          <span className="text-xs text-muted-foreground">选中后会先播放一声</span>
        </div>
        <RadioGroup
          value={status.pack.id}
          onValueChange={(id) =>
            run(async () => {
              const next = await keysound.setPack(id);
              await keysound.preview("default");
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
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">试听</h2>
          <span className="text-xs text-muted-foreground">点一下，听按下和回弹</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {previews(status.platform).map((p) => (
            <Keycap key={p.group} label={p.label} hint={p.hint} wide={p.wide} onPress={() => run(() => keysound.preview(p.group))} />
          ))}
        </div>
        {status.paused && <p className="text-xs text-muted-foreground">音效已关闭，但试听仍会发声。</p>}
      </section>


      <Separator />

      <ThemeSetting />

      <footer className="mt-auto space-y-1.5 pt-2 text-xs text-muted-foreground">
        <p className="tabular-nums">
          本次 {status.stats.presses.toLocaleString()} 次敲击 · {status.stats.releases.toLocaleString()} 次回弹
          {status.stats.repeatsIgnored > 0 && ` · 忽略 ${status.stats.repeatsIgnored.toLocaleString()} 次长按重复`}
        </p>
        <p>
          {listening
            ? `关闭窗口后 Keysound 会继续在${trayName(status.platform)}运行。`
            : `关闭窗口后可从${trayName(status.platform)}图标重新打开。`}
        </p>
        {status.audio.state === "ready" && (
          <p className="truncate opacity-70" title={status.audio.device ?? undefined}>
            输出{status.audio.device ? ` ${status.audio.device} ·` : ""} {(status.audio.sampleRate / 1000).toFixed(1)} kHz
            {status.audio.bufferFrames ? ` · ${status.audio.bufferFrames} 帧低延迟缓冲` : " · 系统默认缓冲"}
          </p>
        )}
      </footer>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-svh max-w-md flex-col gap-4 px-5 py-5 select-none">{children}</main>;
}

function StatusLine({ status }: { status: Status }) {
  const { tone, text } = (() => {
    switch (status.input.state) {
      case "running":
        return status.paused
          ? { tone: "bg-amber-500", text: "已暂停，按键不会发声" }
          : { tone: "bg-emerald-500", text: "正在为你在任何应用里的敲击配音" };
      case "needsPermission":
        return { tone: "bg-amber-500", text: "等待输入监控权限" };
      case "unsupported":
        return { tone: "bg-muted-foreground", text: "此系统暂不支持全局按键监听" };
      case "failed":
        return { tone: "bg-destructive", text: "按键监听没有启动" };
    }
  })();
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className={cn("size-2 rounded-full", tone)} />
      {text}
    </p>
  );
}

function InputNotice({ status, onAction }: { status: Status; onAction: (a: () => Promise<Status | void>) => void }) {
  switch (status.input.state) {
    case "running":
      return null;
    case "needsPermission":
      return (
        <Alert>
          <ShieldAlertIcon />
          <AlertTitle>需要「输入监控」权限</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Keysound 只读取哪个键被按下和松开，用来播放对应的声音。它不会记录、保存或上传你输入的内容。</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => onAction(keysound.requestPermission)}>
                请求权限
              </Button>
              <Button size="sm" variant="outline" onClick={() => onAction(keysound.openInputSettings)}>
                打开系统设置
              </Button>
            </div>
            <p className="text-xs">
              在「隐私与安全性 → 输入监控」中打开 Keysound。授权后会自动开始；如果没有反应，
              <button type="button" className="underline underline-offset-2" onClick={() => onAction(keysound.restart)}>
                重新启动 Keysound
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
          <AlertDescription>当前系统还不能监听其他应用中的按键。试听和音量设置仍然可以使用。</AlertDescription>
        </Alert>
      );
    case "failed":
      return (
        <Alert variant="destructive">
          <ShieldAlertIcon />
          <AlertTitle>按键监听启动失败</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{status.input.message}</p>
            <Button size="sm" variant="outline" onClick={() => onAction(keysound.restart)}>
              重新启动 Keysound
            </Button>
          </AlertDescription>
        </Alert>
      );
  }
}

/** Pack descriptions read "青轴 · 清脆的咔嗒声": the switch type, then how it sounds. */
function kind(pack: PackInfo): string | null {
  const [kind, ...rest] = (pack.description ?? "").split(" · ");
  return rest.length ? kind : null;
}
