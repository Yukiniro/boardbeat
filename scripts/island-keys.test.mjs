import assert from "node:assert/strict";
import test from "node:test";
import {
  ISLAND_STAGE,
  ISLAND_WIDTH,
  islandCapWidth,
  islandLabel,
  islandPlateWidth,
  islandStage,
  spawnIslandBubble,
  stepIslandBubbles,
} from "../src/island-keys.ts";

test("letters and digits use the character, and space stays blank", () => {
  assert.equal(islandLabel("KeyA", true), "A");
  assert.equal(islandLabel("Digit7", false), "7");
  assert.equal(islandLabel("Numpad0", true), "0");
  assert.equal(islandLabel("Space", true), "");
});

test("the seventh key drops the oldest, and a key leaves after its own life", () => {
  let bubbles = [];
  for (const [index, label] of ["A", "B", "C", "D", "E", "F", "G"].entries()) {
    bubbles = spawnIslandBubble(bubbles, label, index * 0.05, index, 0);
  }
  assert.deepEqual(
    bubbles.map((bubble) => bubble.label),
    ["B", "C", "D", "E", "F", "G"],
  );
  bubbles = stepIslandBubbles(bubbles, 0.05 + 0.94, 0.016);
  assert.deepEqual(
    bubbles.map((bubble) => bubble.label),
    ["C", "D", "E", "F", "G"],
  );
});

test("every size step keeps the 360:64 stage in whole pixels", () => {
  const sizes = [];
  for (let width = ISLAND_WIDTH.min; width <= ISLAND_WIDTH.max; width += ISLAND_WIDTH.step) {
    const { height } = islandStage(width);
    sizes.push(`${width}x${height}`);
  }
  assert.deepEqual(sizes, ["270x48", "315x56", "360x64", "405x72", "450x80", "495x88", "540x96"]);
  assert.deepEqual(islandStage(ISLAND_STAGE.width), ISLAND_STAGE);
});

test("the default size lays keys out as before", () => {
  let bubbles = [];
  for (const [index, label] of ["A", "Shift", "", "↵"].entries()) {
    bubbles = spawnIslandBubble(bubbles, label, index * 0.05, index, 0);
  }
  assert.deepEqual(
    bubbles.map((bubble) => [bubble.targetX, bubble.targetY]),
    [
      [117, 30],
      [164.5, 30],
      [212, 30],
      [243, 30],
    ],
  );
  assert.equal(islandCapWidth("Shift"), 59);
});

test("every length scales with the stage, so the row looks the same at any size", () => {
  const keys = ["Shift", "A", "", "Esc", "7", "⌫", "Tab"];
  const run = (scale) => {
    let bubbles = [];
    const frames = [];
    keys.forEach((label, index) => {
      bubbles = spawnIslandBubble(bubbles, label, index * 0.04, index, 0, scale);
      bubbles = stepIslandBubbles(bubbles, index * 0.04 + 0.016, 0.016, scale);
      frames.push(bubbles.map(({ x, y, targetX, targetY }) => [x, y, targetX, targetY]));
    });
    for (let t = 0.3; t < 1.3; t += 0.1) {
      bubbles = stepIslandBubbles(bubbles, t, 0.05, scale);
      frames.push(bubbles.map(({ x, y, targetX, targetY }) => [x, y, targetX, targetY]));
    }
    return frames;
  };
  const base = run(1);
  for (let width = ISLAND_WIDTH.min; width <= ISLAND_WIDTH.max; width += ISLAND_WIDTH.step) {
    const scale = width / ISLAND_STAGE.width;
    const scaled = run(scale);
    assert.equal(scaled.length, base.length, `${width}`);
    scaled.forEach((frame, index) => {
      assert.equal(frame.length, base[index].length, `${width} frame ${index}`);
      frame.flat().forEach((value, at) => {
        const expected = base[index].flat()[at] * scale;
        assert.ok(
          Math.abs(value - expected) < 1e-9,
          `${width} frame ${index}: ${value} ≠ ${expected}`,
        );
      });
    });
  }
});

test("the row stays centered on the stage at every size", () => {
  for (let width = ISLAND_WIDTH.min; width <= ISLAND_WIDTH.max; width += ISLAND_WIDTH.step) {
    const scale = width / ISLAND_STAGE.width;
    let bubbles = [];
    for (const [index, label] of ["Q", "W", "Enter"].entries()) {
      bubbles = spawnIslandBubble(bubbles, label, index * 0.05, index, 0, scale);
    }
    const left = bubbles[0].targetX - islandCapWidth("Q", scale) / 2;
    const right = bubbles[2].targetX + islandCapWidth("Enter", scale) / 2;
    assert.ok(Math.abs((left + right) / 2 - width / 2) < 1e-9, `${width}`);
    assert.ok(Math.abs(bubbles[0].targetY - 30 * scale) < 1e-9, `${width}`);
  }
});

function spawn(labels, scale) {
  return labels.reduce(
    (bubbles, label, index) => spawnIslandBubble(bubbles, label, index * 0.05, index, 0, scale),
    [],
  );
}

test("the frosted plate wraps the row and stops at the stage edges", () => {
  assert.equal(islandPlateWidth(spawn(["A"], 1)), 46);
  assert.equal(islandPlateWidth(spawn(["A", "B", "C"], 1)), 108);
  assert.equal(islandPlateWidth(spawn(["A", "B", "C"], 1.5), 1.5), 162);
  assert.equal(islandPlateWidth(spawn(Array(6).fill("Shift"), 1)), 360);
  assert.equal(islandPlateWidth(spawn(Array(6).fill("Shift"), 0.75), 0.75), 270);
});
