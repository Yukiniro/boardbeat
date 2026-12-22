import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import {
  availableMonitors,
  getCurrentWindow,
  LogicalSize,
  PhysicalPosition,
  type Monitor,
} from "@tauri-apps/api/window";
import {
  AppWindow,
  Check,
  ChevronRight,
  CircleArrowUp,
  CirclePlay,
  CircleStop,
  Keyboard,
  Mic,
  Music,
  Power,
  Settings,
  Volume2,
  VolumeX,
} from "lucide-react";
import { auditionEdges, playAudition } from "@/components/keyboard-audition";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { autoPauseNotice, boardbeat, type Status } from "@/lib/boardbeat";
import { packName, packLine, t } from "@/lib/i18n";
import { cardsOf, setSurfaceCards, syncSurface } from "@/lib/surface";
import { applyTheme, startTheme } from "@/lib/theme";
import { keycap, orderedPacks } from "@/lib/tones";
import icon from "../src-tauri/icons/128x128.png";
import { trayPlacement } from "./tray-placement";
import "./index.css";
import "./tray.css";

type Point = { x: number; y: number };
const win = getCurrentWindow();
const root = createRoot(document.getElementById("root")!);
startTheme();

function close() {
  setSurfaceCards(null);
  syncSurface();
  root.render(null);
  void win.hide();
}

function Keycap({ id }: { id: string }) {
  const src = keycap(id);
  return src ? <img className="tray-key" src={src} alt="" draggable={false} /> : <Keyboard />;
}

function Tray({ cursor, monitor, initial }: { cursor: Point; monitor: Monitor; initial: Status }) {
  const [status, setStatus] = useState(initial);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const tone = useRef<HTMLButtonElement>(null);
  const { locale, pack, volume, update } = status;
  const updateLabel =
    update.state === "available"
      ? t(locale, "updateTo").replace("{version}", update.version)
      : t(
          locale,
          (
            {
              idle: "checkUpdate",
              checking: "checkingUpdate",
              current: "upToDate",
              downloading: "downloadingUpdate",
              verifying: "verifyingUpdate",
              installing: "installingUpdate",
              failed: "updateFailed",
            } as const
          )[update.state],
        );
  const pausedBy = autoPauseNotice(status);
  const blocked = pausedBy !== null;
  const percent = Math.round(volume * 100);
  const { workArea, scaleFactor } = monitor;
  const { left } = trayPlacement(cursor, workArea, scaleFactor, 0, expanded);
  const collapseTimer = useRef<number>(undefined);
  const notice = error || (pausedBy && t(locale, pausedBy));
  if (playing && blocked) setPlaying(null);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    const menu = panel.current!;
    let cancelled = false;
    async function place() {
      const bounds = trayPlacement(cursor, workArea, scaleFactor, menu.offsetHeight + 20, expanded);
      await win.setSize(new LogicalSize(bounds.width, bounds.height));
      if (cancelled) return;
      await win.setPosition(new PhysicalPosition(bounds.x, bounds.y));
      if (!(await win.isVisible()) && !cancelled) {
        await win.show();
        await win.setFocus();
        menu.focus({ preventScroll: true });
      }
      if (!cancelled) syncSurface();
    }
    let height = menu.offsetHeight;
    void place().catch(console.error);
    const observer = new ResizeObserver(() => {
      if (height === menu.offsetHeight) return;
      height = menu.offsetHeight;
      void place().catch(console.error);
    });
    observer.observe(menu);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [cursor, expanded, locale, scaleFactor, workArea]);

  useLayoutEffect(() => {
    setSurfaceCards(() => cardsOf("main.tray-panel, #packs"));
    window.addEventListener("resize", syncSurface);
    return () => {
      setSurfaceCards(null);
      window.removeEventListener("resize", syncSurface);
    };
  }, []);

  function run(action: Promise<Status>) {
    setError("");
    void action.then(setStatus).catch((e) => setError(String(e)));
  }

  useEffect(() => {
    const timer = setInterval(
      () =>
        void boardbeat
          .status()
          .then(setStatus)
          .catch((e) => setError(String(e))),
      1000,
    );
    return () => clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    if (!playing) return;
    return playAudition(
      auditionEdges,
      ({ key, edge }) => {
        void boardbeat.preview(key, edge, playing).catch((e) => {
          setError(String(e));
          setPlaying(null);
        });
      },
      () => setPlaying(null),
    );
  }, [playing]);

  const collapse = useCallback(() => {
    clearTimeout(collapseTimer.current);
    setExpanded(false);
    setPlaying(null);
  }, []);
  function leaveTones() {
    clearTimeout(collapseTimer.current);
    if (expanded) collapseTimer.current = window.setTimeout(collapse, 280);
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (!expanded) return close();
        collapse();
        tone.current?.focus();
      }
    }
    window.addEventListener("keydown", keydown);
    return () => {
      clearTimeout(collapseTimer.current);
      window.removeEventListener("keydown", keydown);
    };
  }, [collapse, expanded]);

  const toggles = [
    [Mic, "pauseOnMic", status.pauseOnMic, boardbeat.setPauseOnMic, null],
    [
      Music,
      "pauseOnMedia",
      status.pauseOnMedia,
      boardbeat.setPauseOnMedia,
      status.mediaAvailable ? null : "mediaUnavailable",
    ],
    [AppWindow, "desktopIsland", status.island, boardbeat.setIsland, null],
    [Power, "launchAtLogin", status.autostart, boardbeat.setAutostart, null],
  ] as const;

  return (
    <div
      className="tray-stage"
      data-left={left}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <main
        className="tray-panel"
        tabIndex={-1}
        style={{ maxHeight: workArea.size.height / scaleFactor - 20 }}
        ref={panel}
        aria-label="BoardBeat"
      >
        <header onMouseEnter={leaveTones} onPointerDown={collapse}>
          <img src={icon} alt="" draggable={false} />
          BoardBeat
          <Switch
            aria-label={t(locale, "soundSwitch")}
            checked={!status.paused}
            onCheckedChange={(on) => run(boardbeat.setPaused(!on))}
          />
        </header>
        <section className="tray-volume" onMouseEnter={leaveTones} onPointerDown={collapse}>
          <div>
            {t(locale, "volume")}
            <span>{percent}%</span>
          </div>
          <div>
            {percent ? <Volume2 /> : <VolumeX />}
            <Slider
              value={[percent]}
              aria-label={t(locale, "volume")}
              onValueChange={([value]) => {
                setStatus({ ...status, volume: value / 100 });
                run(boardbeat.setVolume(value / 100));
              }}
            />
          </div>
        </section>
        <div className="tray-tones" onMouseEnter={() => clearTimeout(collapseTimer.current)}>
          <button
            className="tone-trigger"
            aria-expanded={expanded}
            aria-controls="packs"
            ref={tone}
            onMouseEnter={() => setExpanded(true)}
            onClick={() => setExpanded(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                setExpanded(true);
                requestAnimationFrame(() =>
                  document.querySelector<HTMLButtonElement>("#packs [aria-pressed=true]")?.focus(),
                );
              }
            }}
          >
            {t(locale, "tone")}
            <Keycap id={pack.id} />
            <span>{packName(locale, pack)}</span>
            <ChevronRight />
          </button>
          {expanded && (
            <section
              id="packs"
              className="tray-panel"
              aria-label={t(locale, "tone")}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  collapse();
                  tone.current?.focus();
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const row = (e.target as HTMLElement).parentElement!;
                  const next =
                    e.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling;
                  next?.querySelector<HTMLButtonElement>("button")?.focus();
                }
              }}
            >
              {orderedPacks(status.packs).map((p) => {
                const selected = p.id === pack.id;
                const active = p.id === playing;
                const name = packName(locale, p);
                const label = t(locale, active ? "auditionStop" : "auditionPlay") + " · " + name;
                return (
                  <div className="tray-pack" key={p.id}>
                    <button
                      aria-pressed={selected}
                      title={packLine(locale, p) ?? name}
                      onClick={() => {
                        setPlaying(null);
                        if (!selected) run(boardbeat.setPack(p.id));
                      }}
                    >
                      <Check visibility={selected ? "visible" : "hidden"} />
                      <Keycap id={p.id} />
                      <span>{name}</span>
                    </button>
                    <button
                      className="tray-play"
                      title={label}
                      aria-label={label}
                      disabled={blocked}
                      onClick={() => setPlaying(active ? null : p.id)}
                    >
                      {active ? <CircleStop /> : <CirclePlay />}
                    </button>
                  </div>
                );
              })}
            </section>
          )}
        </div>
        <section className="tray-options" onMouseEnter={leaveTones} onPointerDown={collapse}>
          {toggles.map(([Icon, key, value, set, unavailable]) => {
            const why = unavailable ? t(locale, unavailable) : undefined;
            return (
              <label key={key} htmlFor={key} title={why}>
                <Icon />
                {t(locale, key)}
                <Switch
                  id={key}
                  checked={value}
                  disabled={!!why}
                  aria-description={why}
                  onCheckedChange={(on) => run(set(on))}
                />
              </label>
            );
          })}
        </section>
        {notice && (
          <div role="status" data-error={error ? "" : undefined}>
            {notice}
          </div>
        )}
        <footer onMouseEnter={leaveTones} onPointerDown={collapse}>
          <div className="tray-settings">
            <button
              onClick={() => {
                close();
                void boardbeat.openSettings();
              }}
            >
              <Settings />
              {t(locale, "openAppSettings")}
            </button>
            <button
              className="tray-update"
              title={updateLabel}
              onClick={() => {
                close();
                void boardbeat.openSettings(true);
              }}
            >
              <CircleArrowUp />
              {updateLabel}
            </button>
          </div>
          <button onClick={() => void boardbeat.quit()}>
            <Power />
            {t(locale, "quit")}
          </button>
        </footer>
      </main>
    </div>
  );
}

void listen("tray-close", () => root.render(null));
void listen<Point>("tray-open", async ({ payload: cursor }) => {
  applyTheme();
  const [monitors, initial] = await Promise.all([availableMonitors(), boardbeat.status()]);
  const monitor =
    monitors.find(
      ({ position, size }) =>
        cursor.x >= position.x &&
        cursor.x < position.x + size.width &&
        cursor.y >= position.y &&
        cursor.y < position.y + size.height,
    ) ?? monitors[0];
  root.render(<Tray cursor={cursor} monitor={monitor} initial={initial} />);
});
