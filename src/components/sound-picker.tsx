import type { CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, KeyboardIcon } from "lucide-react";
import { RadioGroup } from "radix-ui";

import type { PackInfo } from "@/lib/boardbeat";
import { packLine, packName, t, type Locale } from "@/lib/i18n";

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

function toneColor(id: string) {
  return colors.get(id) ?? "#758094";
}

export function SoundPicker({
  pack,
  packs,
  locale,
  onSelect,
}: {
  pack: PackInfo;
  packs: PackInfo[];
  locale: Locale;
  onSelect: (id: string) => void;
}) {
  // Keep the built-in swatches in a fixed order, then include any extra sound packs.
  const options = orderedIds
    .flatMap((id) => packs.filter((p) => p.id === id))
    .concat(packs.filter((p) => !colors.has(p.id)));
  const index = options.findIndex((p) => p.id === pack.id);
  const name = packName(locale, pack);
  const image = images[`../assets/keycaps/${pack.id}.webp`];
  function step(delta: number) {
    onSelect(options[(index + delta + options.length) % options.length].id);
  }
  return (
    <section
      className="sound-picker"
      onClick={(event) => {
        // After a pointer selection, typing Space or arrows should only test those keys.
        if (event.detail && event.target instanceof Element) {
          event.target.closest("button")?.blur();
        }
      }}
      aria-label={t(locale, "tone")}
      style={{ "--tone": toneColor(pack.id) } as CSSProperties}
    >
      <div className="flex items-center justify-around">
        <button
          className="step"
          disabled={options.length < 2}
          aria-label={t(locale, "previousTone")}
          onClick={() => step(-1)}
        >
          <ChevronLeftIcon size={20} />
        </button>
        <button
          className="keycap"
          aria-label={t(locale, "previewTone")}
          title={t(locale, "previewTone")}
          onClick={() => onSelect(pack.id)}
        >
          {image ? (
            <img src={image} draggable={false} alt="" />
          ) : (
            <KeyboardIcon className="size-2/3 text-muted-foreground" />
          )}
        </button>
        <button
          className="step"
          disabled={options.length < 2}
          aria-label={t(locale, "nextTone")}
          onClick={() => step(1)}
        >
          <ChevronRightIcon size={20} />
        </button>
      </div>
      <h2 className="tone-name truncate">{name}</h2>
      <p className="tone-description" aria-live="polite" aria-atomic="true">
        <span className="sr-only">{name} </span>
        {packLine(locale, pack)}
      </p>
      <RadioGroup.Root
        className="swatches"
        aria-label={t(locale, "tone")}
        value={pack.id}
        onValueChange={onSelect}
      >
        {options.map((option) => (
          <RadioGroup.Item
            key={option.id}
            value={option.id}
            aria-label={packName(locale, option)}
            title={[packName(locale, option), packLine(locale, option)].filter(Boolean).join(" — ")}
            style={{ color: toneColor(option.id) }}
          />
        ))}
      </RadioGroup.Root>
    </section>
  );
}
