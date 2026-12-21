import assert from "node:assert/strict";
import test from "node:test";
import { auditionEdges, playAudition } from "../src/components/keyboard-audition.ts";

globalThis.window = globalThis;

test("the audition phrase lasts about 4 to 5 seconds and uses space, backspace, and enter", () => {
  const keys = new Set(auditionEdges.map((edge) => edge.key));
  assert(keys.has("Space") && keys.has("Backspace") && keys.has("Enter"));
  const end = auditionEdges.at(-1).at;
  assert(end >= 4000 && end <= 5000, `audition ended at ${end}ms`);

  const held = new Set();
  let previous = -1;
  for (const edge of auditionEdges) {
    assert(edge.at >= previous);
    previous = edge.at;
    if (edge.edge === "down") {
      assert(!held.has(edge.key), `${edge.key} pressed twice`);
      held.add(edge.key);
    } else {
      assert(held.delete(edge.key), `${edge.key} released while up`);
    }
  }
  assert.equal(held.size, 0);
});

test("cancel stops later edges and does not report completion", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const edges = [
    { at: 0, key: "KeyA", edge: "down" },
    { at: 30, key: "KeyA", edge: "up" },
    { at: 60, key: "Enter", edge: "down" },
  ];
  const seen = [];
  let finished = 0;
  const stop = playAudition(
    edges,
    (edge) => seen.push(edge.key + edge.edge),
    () => {
      finished += 1;
    },
  );
  t.mock.timers.tick(0);
  stop();
  stop();
  t.mock.timers.tick(90);
  assert.deepEqual(seen, ["KeyAdown"]);
  assert.equal(finished, 0);

  const replay = [];
  playAudition(
    edges,
    (edge) => replay.push(edge.edge),
    () => {
      finished += 1;
    },
  );
  t.mock.timers.tick(0);
  t.mock.timers.tick(30);
  t.mock.timers.tick(30);
  assert.deepEqual(replay, ["down", "up", "down"]);
  assert.equal(finished, 1);
});
