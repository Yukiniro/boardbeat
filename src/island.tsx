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
import { boardbeat } from "@/lib/boardbeat";
import {
  ISLAND_STAGE,
  islandBubblePose,
  islandLabel,
  spawnIslandBubble,
  stepIslandBubbles,
  type IslandBubble,
} from "./island-keys";
import "./island.css";

function Island() {
  const [bubbles, setBubbles] = useState<IslandBubble[]>([]);
  const [now, setNow] = useState(0);
  const bubblesRef = useRef<IslandBubble[]>([]);
  const nextId = useRef(0);
  const frame = useRef(0);
  const last = useRef(0);
  const placed = useRef(false);

  useEffect(() => {
    void boardbeat.armIsland().catch(() => undefined);
    let stopped = false;
    let pending = Promise.resolve();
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
          bubblesRef.current = spawnIslandBubble(
            bubblesRef.current,
            islandLabel(payload, status.platform === "macos"),
            performance.now() / 1000,
            nextId.current++,
            (Math.random() - 0.5) * 0.16,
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
      bubblesRef.current = stepIslandBubbles(bubblesRef.current, stampNow, dt);
      setNow(stampNow);
      setBubbles(bubblesRef.current.map((bubble) => ({ ...bubble })));
      frame.current = bubblesRef.current.length ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, [bubbles.length]);

  useLayoutEffect(() => {
    const win = getCurrentWindow();
    if (!bubbles.length) {
      placed.current = false;
      void win.hide().catch(() => undefined);
      return;
    }
    if (placed.current) return;
    void (async () => {
      try {
        const cursor = await cursorPosition();
        const monitor = (await monitorFromPoint(cursor.x, cursor.y)) ?? (await primaryMonitor());
        if (!monitor) return;
        const scale = monitor.scaleFactor;
        const origin = monitor.position.toLogical(scale);
        const size = monitor.size.toLogical(scale);
        const work = monitor.workArea.position.toLogical(scale);
        await win.setSize(new LogicalSize(ISLAND_STAGE.width, ISLAND_STAGE.height));
        await win.setPosition(
          new LogicalPosition(
            Math.round(origin.x + (size.width - ISLAND_STAGE.width) / 2),
            Math.round(work.y + 4),
          ),
        );
        placed.current = true;
        await win.show();
        await boardbeat.armIsland();
      } catch {
        // The island page only drives a window inside the desktop app.
      }
    })();
  }, [bubbles.length]);

  if (!bubbles.length) return null;
  return (
    <div className="island">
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
