import assert from "node:assert/strict";
import test from "node:test";
import {
  ISLAND_DEFAULT_SIZE,
  ISLAND_STAGE,
  islandCapWidth,
  islandLabel,
  islandPlateWidth,
  islandStage,
  islandWidth,
  spawnIslandBubble,
  stepIslandBubbles,
} from "../src/island-keys.ts";

const sizes = Array.from({ length: 101 }, (_, size) => size);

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

test("size 0, 50 and 100 are the smallest, the original and the largest stage", () => {
  assert.equal(ISLAND_DEFAULT_SIZE, 50);
  assert.deepEqual(islandStage(0), { width: 270, height: 48 });
  assert.deepEqual(islandStage(25), { width: 315, height: 56 });
  assert.deepEqual(islandStage(ISLAND_DEFAULT_SIZE), ISLAND_STAGE);
  assert.deepEqual(islandStage(75), { width: 450, height: 80 });
  assert.deepEqual(islandStage(100), { width: 540, height: 96 });
});

test("a bigger size never makes a smaller widget, and every stage is in whole pixels", () => {
  let previous = 0;
  for (const size of sizes) {
    const { width, height } = islandStage(size);
    assert.ok(width >= previous, `${size}`);
    assert.ok(Number.isInteger(width) && Number.isInteger(height), `${size}`);
    assert.ok(Math.abs(height - (width * 64) / 360) <= 0.5, `${size}`);
    previous = width;
  }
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
  for (const width of sizes.map(islandWidth)) {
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
  for (const width of sizes.map(islandWidth)) {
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
