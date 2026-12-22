import type { CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, KeyboardIcon } from "lucide-react";
import { RadioGroup } from "radix-ui";

import type { PackInfo } from "@/lib/boardbeat";
import { packLine, packName, t, type Locale } from "@/lib/i18n";
import { keycap, orderedPacks, toneColor } from "@/lib/tones";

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
  const options = orderedPacks(packs);
  const index = options.findIndex((p) => p.id === pack.id);
  const name = packName(locale, pack);
  const image = keycap(pack.id);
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
