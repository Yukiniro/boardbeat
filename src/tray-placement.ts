type Point = { x: number; y: number };
type Area = { position: Point; size: { width: number; height: number } };

export function trayPlacement(
  cursor: Point,
  work: Area,
  scale: number,
  height: number,
  expanded: boolean,
) {
  const main = 340;
  const extra = 234;
  const available = work.size.width / scale;
  const x = (cursor.x - work.position.x) / scale;
  const y = (cursor.y - work.position.y) / scale;
  const bottom = work.size.height / scale;
  const left = x + main / 2 + extra > available && x > available / 2;
  const width = Math.min(available, main + (expanded ? extra : 0));
  const anchor = Math.min(Math.max(0, x - main / 2), available - main);
  const offset = Math.max(0, Math.min(anchor - (expanded && left ? extra : 0), available - width));
  const top = y < bottom / 2 ? Math.max(0, y) : Math.min(bottom, y) - height;
  return {
    left,
    width,
    height: Math.min(height, bottom),
    x: Math.round(work.position.x + offset * scale),
    y: Math.round(work.position.y + Math.max(0, Math.min(top, bottom - height)) * scale),
  };
}
