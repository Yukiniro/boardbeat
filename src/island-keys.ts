const ISLAND_LIMIT = 6;
export const ISLAND_LIFE = 0.94;
/** The stage at the default size. Every length here is drawn at this size times `scale`. */
export const ISLAND_STAGE = { width: 360, height: 64 };
export const ISLAND_DEFAULT_SIZE = 50;
const SMALLEST_WIDTH = 270;
const LARGEST_WIDTH = 540;
const GAP = 5;
const ANCHOR_Y = 30;
const RISE = 10;
const PLATE_PADDING = 10;

/** Size 0 to 100 as a stage width: 0 is 270, the default 50 is 360 and 100 is 540. */
export function islandWidth(size: number) {
  const width =
    size <= ISLAND_DEFAULT_SIZE
      ? SMALLEST_WIDTH + ((ISLAND_STAGE.width - SMALLEST_WIDTH) * size) / ISLAND_DEFAULT_SIZE
      : ISLAND_STAGE.width +
        ((LARGEST_WIDTH - ISLAND_STAGE.width) * (size - ISLAND_DEFAULT_SIZE)) /
          (100 - ISLAND_DEFAULT_SIZE);
  return Math.round(width);
}

/** The window for a size, in whole pixels and the 360:64 shape. */
export function islandStage(size: number) {
  const width = islandWidth(size);
  return { width, height: Math.round((width * ISLAND_STAGE.height) / ISLAND_STAGE.width) };
}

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

export function islandCapWidth(label: string, scale = 1) {
  return Math.max(26, label.length * 9 + 14) * scale;
}

function rowWidth(bubbles: IslandBubble[], scale: number) {
  const caps = bubbles.reduce((sum, bubble) => sum + islandCapWidth(bubble.label, scale), 0);
  return caps + GAP * scale * Math.max(0, bubbles.length - 1);
}

/** The frosted plate spans the packed row, but never past the stage. */
export function islandPlateWidth(bubbles: IslandBubble[], scale = 1) {
  return Math.min(ISLAND_STAGE.width, rowWidth(bubbles, 1) + 2 * PLATE_PADDING) * scale;
}

export function spawnIslandBubble(
  bubbles: IslandBubble[],
  label: string,
  now: number,
  id: number,
  rot: number,
  scale = 1,
) {
  const next = bubbles.length >= ISLAND_LIMIT ? bubbles.slice(1) : bubbles.slice();
  const centerX = (ISLAND_STAGE.width * scale) / 2;
  const centerY = ANCHOR_Y * scale;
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
  packIslandBubbles(next, scale);
  next[next.length - 1].x = next[next.length - 1].targetX;
  return next;
}

export function packIslandBubbles(bubbles: IslandBubble[], scale = 1) {
  const gap = GAP * scale;
  let left = (ISLAND_STAGE.width * scale) / 2 - rowWidth(bubbles, scale) / 2;
  for (const bubble of bubbles) {
    const width = islandCapWidth(bubble.label, scale);
    bubble.targetX = left + width / 2;
    bubble.targetY = ANCHOR_Y * scale;
    left += width + gap;
  }
}

export function stepIslandBubbles(bubbles: IslandBubble[], now: number, dt: number, scale = 1) {
  const live = bubbles.filter((bubble) => now - bubble.born < ISLAND_LIFE);
  if (live.length !== bubbles.length) packIslandBubbles(live, scale);
  const xEase = 1 - Math.exp(-18 * dt);
  const yEase = 1 - Math.exp(-16 * dt);
  for (const bubble of live) {
    const age = (now - bubble.born) / ISLAND_LIFE;
    bubble.x += (bubble.targetX - bubble.x) * xEase;
    const desired = bubble.targetY - age * RISE * scale;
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
