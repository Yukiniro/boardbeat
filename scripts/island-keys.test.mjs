import assert from "node:assert/strict";
import test from "node:test";
import { islandLabel, spawnIslandBubble, stepIslandBubbles } from "../src/island-keys.ts";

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
