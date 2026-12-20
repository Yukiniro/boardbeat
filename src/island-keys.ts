const ISLAND_LIMIT = 6;
export const ISLAND_LIFE = 0.94;
export const ISLAND_STAGE = { width: 360, height: 64 };

export type IslandBubble = {
  id: number;
  label: string;
  born: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  rot: number;
};

const NAMED: Record<string, string> = {
  Escape: "Esc",
  Backspace: "⌫",
  Tab: "Tab",
  Enter: "↵",
  NumpadEnter: "↵",
  Space: "",
  CapsLock: "⇪",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  IntlBackslash: "\\",
  IntlRo: "\\",
  IntlYen: "¥",
  Delete: "⌦",
  Insert: "Ins",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  PrintScreen: "Prt",
  ScrollLock: "Scr",
  Pause: "Pause",
  NumLock: "Num",
  NumpadDivide: "/",
  NumpadMultiply: "*",
  NumpadSubtract: "-",
  NumpadAdd: "+",
  NumpadDecimal: ".",
  NumpadComma: ",",
  NumpadEqual: "=",
  ContextMenu: "☰",
  Fn: "fn",
  Lang1: "한",
  Lang2: "英",
  AudioVolumeUp: "Vol+",
  AudioVolumeDown: "Vol-",
  AudioVolumeMute: "Mute",
};

export function islandLabel(code: string, mac: boolean) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  if (/^F(?:[1-9]|1[0-9]|20)$/.test(code)) return code;
  if (code === "ShiftLeft" || code === "ShiftRight") return mac ? "⇧" : "Shift";
  if (code === "ControlLeft" || code === "ControlRight") return mac ? "⌃" : "Ctrl";
  if (code === "AltLeft" || code === "AltRight") return mac ? "⌥" : "Alt";
  if (code === "MetaLeft" || code === "MetaRight") return mac ? "⌘" : "Win";
  return NAMED[code] ?? code;
}

export function islandCapWidth(label: string) {
  return Math.max(26, label.length * 9 + 14);
}

export function spawnIslandBubble(
  bubbles: IslandBubble[],
  label: string,
  now: number,
  id: number,
  rot: number,
) {
  const next = bubbles.length >= ISLAND_LIMIT ? bubbles.slice(1) : bubbles.slice();
  const centerX = ISLAND_STAGE.width / 2;
  const centerY = 30;
  next.push({
    id,
    label,
    born: now,
    x: centerX,
    y: centerY,
    targetX: centerX,
    targetY: centerY,
    rot,
  });
  packIslandBubbles(next);
  next[next.length - 1].x = next[next.length - 1].targetX;
  return next;
}

export function packIslandBubbles(bubbles: IslandBubble[]) {
  const widths = bubbles.map((bubble) => islandCapWidth(bubble.label));
  const gap = 5;
  const total =
    widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, bubbles.length - 1);
  let left = ISLAND_STAGE.width / 2 - total / 2;
  bubbles.forEach((bubble, index) => {
    bubble.targetX = left + widths[index] / 2;
    bubble.targetY = 30;
    left += widths[index] + gap;
  });
}

export function stepIslandBubbles(bubbles: IslandBubble[], now: number, dt: number) {
  const live = bubbles.filter((bubble) => now - bubble.born < ISLAND_LIFE);
  if (live.length !== bubbles.length) packIslandBubbles(live);
  const xEase = 1 - Math.exp(-18 * dt);
  const yEase = 1 - Math.exp(-16 * dt);
  for (const bubble of live) {
    const age = (now - bubble.born) / ISLAND_LIFE;
    bubble.x += (bubble.targetX - bubble.x) * xEase;
    const desired = bubble.targetY - age * 10;
    bubble.y += (desired - bubble.y) * yEase;
  }
  return live;
}

export function islandBubblePose(bubble: IslandBubble, now: number) {
  const t = Math.min(1, Math.max(0, (now - bubble.born) / ISLAND_LIFE));
  let scale = 1;
  if (t < 0.11) scale = 0.62 + Math.sin((t / 0.11) * Math.PI * 0.65) * 0.44;
  else if (t > 0.76) scale = 1 - ((t - 0.76) / 0.24) * 0.1;
  const alpha = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
  return { scale, alpha };
}
