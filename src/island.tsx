import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import {
  cursorPosition,
  getCurrentWindow,
  LogicalPosition,
  LogicalSize,
  monitorFromPoint,
  primaryMonitor,
} from "@tauri-apps/api/window";
import { boardbeat, type IslandLook, type Status } from "@/lib/boardbeat";
import { cardsOf, pauseSurface, setSurfaceCards, syncSurface } from "@/lib/surface";
import { startTheme } from "@/lib/theme";
import {
  ISLAND_DEFAULT_SIZE,
  ISLAND_STAGE,
  islandBubblePose,
  islandLabel,
  islandPlateWidth,
  islandStage,
  islandWidth,
  packIslandBubbles,
  spawnIslandBubble,
  stepIslandBubbles,
  type IslandBubble,
} from "./island-keys";
import "./index.css";
import "./island.css";

// Only the frosted style asks for a system material.
pauseSurface(true);
startTheme();

/** Where the widget is shown, in logical pixels of its screen. */
type Spot = { left: number; width: number; top: number };

async function cursorSpot(): Promise<Spot | null> {
  const cursor = await cursorPosition();
  const monitor = (await monitorFromPoint(cursor.x, cursor.y)) ?? (await primaryMonitor());
  if (!monitor) return null;
  const scale = monitor.scaleFactor;
  const origin = monitor.position.toLogical(scale);
  const size = monitor.size.toLogical(scale);
  const work = monitor.workArea.position.toLogical(scale);
  return { left: origin.x, width: size.width, top: work.y + 4 };
}

const lookOf = (status: Status): IslandLook => ({
  size: status.islandSize,
  style: status.islandStyle,
});

const scaleOf = (look: IslandLook) => islandWidth(look.size) / ISLAND_STAGE.width;

/** The material follows the plate as keys come and go. */
function followPlate(plate: HTMLDivElement | null) {
  if (!plate) return;
  const observer = new ResizeObserver(syncSurface);
  observer.observe(plate);
  return () => observer.disconnect();
}

function Island() {
  const [bubbles, setBubbles] = useState<IslandBubble[]>([]);
  const [now, setNow] = useState(0);
  const [look, setLook] = useState<IslandLook>({
    size: ISLAND_DEFAULT_SIZE,
    style: "classic",
  });
  const bubblesRef = useRef<IslandBubble[]>([]);
  const lookRef = useRef(look);
  const nextId = useRef(0);
  const frame = useRef(0);
  const last = useRef(0);
  const spot = useRef<Spot | null>(null);
  const shown = useRef(false);
  const scale = scaleOf(look);
  const frost = look.style === "frost";
  const visible = bubbles.length > 0;
  const plateWidth = frost && visible ? islandPlateWidth(bubbles, scale) : 0;

  useEffect(() => {
    void boardbeat.armIsland().catch(() => undefined);
    let stopped = false;
    let pending = Promise.resolve();
    const restyle = (next: IslandLook) => {
      if (stopped) return;
      const current = lookRef.current;
      if (next.size === current.size && next.style === current.style) return;
      lookRef.current = next;
      setLook(next);
    };
    void boardbeat
      .status()
      .then((status) => restyle(lookOf(status)))
      .catch(() => undefined);
    const stopLook = listen<IslandLook>("boardbeat://island-changed", ({ payload }) =>
      restyle(payload),
    );
    const stop = listen<string>("key-strike", ({ payload }) => {
      pending = pending
        .then(async () => {
          if (stopped) return;
          const status = await boardbeat.status();
          if (stopped) return;
          if (!status.island) {
            bubblesRef.current = [];
            setBubbles([]);
            return;
          }
          restyle(lookOf(status));
          bubblesRef.current = spawnIslandBubble(
            bubblesRef.current,
            islandLabel(payload, status.platform === "macos"),
            performance.now() / 1000,
            nextId.current++,
            (Math.random() - 0.5) * 0.16,
            scaleOf(lookRef.current),
          );
          setNow(performance.now() / 1000);
          setBubbles(bubblesRef.current.map((bubble) => ({ ...bubble })));
        })
        .catch(() => undefined);
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame.current);
      void stop.then((unlisten) => unlisten()).catch(() => undefined);
      void stopLook.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!bubbles.length) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      return;
    }
    if (frame.current) return;
    last.current = performance.now() / 1000;
    const tick = (stamp: number) => {
      const stampNow = stamp / 1000;
      const dt = Math.min(0.05, Math.max(0.001, stampNow - last.current));
      last.current = stampNow;
      bubblesRef.current = stepIslandBubbles(
        bubblesRef.current,
        stampNow,
        dt,
        scaleOf(lookRef.current),
      );
      setNow(stampNow);
      setBubbles(bubblesRef.current.map((bubble) => ({ ...bubble })));
      frame.current = bubblesRef.current.length ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, [bubbles.length]);

  // Keys already on screen move to the new stage instead of waiting to leave.
  useLayoutEffect(() => {
    if (!bubblesRef.current.length) return;
    packIslandBubbles(bubblesRef.current, scale);
    setBubbles(bubblesRef.current.map((bubble) => ({ ...bubble })));
  }, [scale]);

  useLayoutEffect(() => {
    if (!frost) return;
    pauseSurface(false);
    setSurfaceCards(() => cardsOf(".island-plate"));
    return () => {
      setSurfaceCards(() => []);
      pauseSurface(true);
    };
  }, [frost]);

  useLayoutEffect(() => {
    const win = getCurrentWindow();
    if (!visible) {
      spot.current = null;
      shown.current = false;
      syncSurface();
      void win.hide().catch(() => undefined);
      return;
    }
    // A new size while the widget is up keeps it centered on the same screen.
    let cancelled = false;
    void (async () => {
      try {
        const target = spot.current ?? (await cursorSpot());
        if (cancelled || !target) return;
        spot.current = target;
        const stage = islandStage(look.size);
        await win.setSize(new LogicalSize(stage.width, stage.height));
        await win.setPosition(
          new LogicalPosition(
            Math.round(target.left + (target.width - stage.width) / 2),
            Math.round(target.top),
          ),
        );
        if (cancelled) return;
        if (!shown.current) {
          shown.current = true;
          await win.show();
          await boardbeat.armIsland();
        }
        syncSurface();
      } catch {
        // The island page only drives a window inside the desktop app.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, look.size]);

  if (!visible) return null;
  return (
    <div
      className="island"
      data-island-style={look.style}
      style={{ "--island-scale": scale } as React.CSSProperties}
    >
      {frost && <div className="island-plate" ref={followPlate} style={{ width: plateWidth }} />}
      {bubbles.map((bubble) => {
        const pose = islandBubblePose(bubble, now);
        return (
          <span
            key={bubble.id}
            className="cap"
            style={{
              opacity: pose.alpha,
              transform: `translate(${bubble.x}px, ${bubble.y}px) translate(-50%, -50%) rotate(${bubble.rot}rad) scale(${pose.scale})`,
            }}
          >
            {bubble.label}
          </span>
        );
      })}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Island />
  </React.StrictMode>,
);
