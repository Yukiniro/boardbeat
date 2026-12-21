export type AuditionEdge = {
  at: number;
  key: string;
  edge: "down" | "up";
};

const strokes: readonly (readonly [key: string, downMs: number, holdMs: number])[] = [
  ["KeyH", 0, 80],
  ["KeyI", 160, 72],
  ["Space", 340, 90],
  ["KeyT", 540, 74],
  ["KeyH", 700, 70],
  ["KeyE", 860, 76],
  ["KeyR", 1030, 72],
  ["KeyE", 1190, 74],
  ["Space", 1370, 88],
  ["KeyB", 1570, 74],
  ["KeyO", 1730, 72],
  ["KeyA", 1890, 76],
  ["KeyR", 2060, 72],
  ["KeyD", 2220, 80],
  ["Backspace", 2500, 100],
  ["Backspace", 2740, 96],
  ["KeyR", 2980, 72],
  ["KeyD", 3150, 80],
  ["Enter", 3440, 120],
  ["Space", 3720, 86],
  ["KeyO", 3940, 72],
  ["KeyK", 4110, 76],
  ["Enter", 4380, 120],
];

export const auditionEdges: readonly AuditionEdge[] = strokes.flatMap(([key, down, hold]) => [
  { at: down, key, edge: "down" as const },
  { at: down + hold, key, edge: "up" as const },
]);

export function playAudition(
  edges: readonly AuditionEdge[],
  onEdge: (edge: AuditionEdge) => void,
  onDone: () => void,
): () => void {
  let index = 0;
  function advance() {
    const edge = edges[index++];
    onEdge(edge);
    const next = edges[index];
    if (next) timer = window.setTimeout(advance, next.at - edge.at);
    else onDone();
  }
  let timer = window.setTimeout(advance, edges[0].at);
  return () => window.clearTimeout(timer);
}
