import assert from "node:assert/strict";
import test from "node:test";
import { trayPlacement } from "../src/tray-placement.ts";

test("the menu stays under the icon and flips at the edge of a Retina display", () => {
  const work = { position: { x: -2880, y: 60 }, size: { width: 2880, height: 1740 } };
  for (const x of [-2850, -1440, -60]) {
    const anchor = { x, y: 32 };
    const closed = trayPlacement(anchor, work, 2, 456, false);
    const open = trayPlacement(anchor, work, 2, 456, true);
    assert.equal(open.y, 60);
    assert.equal(open.left, x === -60);
    assert.equal(open.x + (open.left ? (open.width - closed.width) * 2 : 0), closed.x);
    assert(open.x >= -2880 && open.x + open.width * 2 <= 0);
  }
});

test("a bottom taskbar and short work area keep both panels on screen", () => {
  const work = { position: { x: 1920, y: 0 }, size: { width: 1200, height: 800 } };
  const open = trayPlacement({ x: 3100, y: 825 }, work, 1.25, 456, true);
  assert.equal(open.y + open.height * 1.25, 800);
  assert(open.left);
  const small = trayPlacement(
    { x: 310, y: 0 },
    { position: { x: 0, y: 0 }, size: { width: 500, height: 400 } },
    1,
    456,
    true,
  );
  assert.deepEqual([small.width, small.height, small.x, small.y], [500, 400, 0, 0]);
});
