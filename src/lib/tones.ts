import type { PackInfo } from "@/lib/boardbeat";

const colors = new Map([
  ["mx-blue", "#3879d6"],
  ["mx-brown", "#9c6444"],
  ["mx-red", "#dc4551"],
  ["mx-black", "#31333d"],
  ["hhkb-topre", "#8262b1"],
  ["alps-orange", "#e48b3e"],
  ["buckling-spring", "#5c7e8d"],
  ["typewriter", "#218475"],
]);
const orderedIds = [...colors.keys()];
const images = import.meta.glob<string>("../assets/keycaps/*.webp", {
  eager: true,
  import: "default",
});

export function toneColor(id: string) {
  return colors.get(id) ?? "#758094";
}

export function orderedPacks(packs: PackInfo[]) {
  return orderedIds
    .flatMap((id) => packs.filter((p) => p.id === id))
    .concat(packs.filter((p) => !colors.has(p.id)));
}

export function keycap(id: string) {
  return images[`../assets/keycaps/${id}.webp`];
}
