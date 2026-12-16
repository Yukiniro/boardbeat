import type { CSSProperties } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  KeyboardIcon,
} from "lucide-react";
import { Dialog, RadioGroup } from "radix-ui";

import { PanelDialog } from "@/components/panel-dialog";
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

function packType(locale: Locale, pack: PackInfo) {
  const line = packLine(locale, pack);
  return line?.includes(" · ") ? line.split(" · ")[0] : null;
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
      <PanelDialog
        locale={locale}
        title={t(locale, "tone")}
        trigger={
          <button className="tone-name" title={t(locale, "tone")}>
            <span className="truncate">{name}</span>
            <ChevronDownIcon size={19} className="shrink-0 text-muted-foreground" />
          </button>
        }
      >
        <div className="divide-y">
          {options.map((option) => (
            <Dialog.Close key={option.id} asChild>
              <button
                className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-muted"
                aria-pressed={option.id === pack.id}
                onClick={() => onSelect(option.id)}
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: toneColor(option.id) }}
                />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {packName(locale, option)}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {packType(locale, option)}
                </span>
                <CheckIcon
                  size={16}
                  className={option.id === pack.id ? "text-blue-500" : "invisible"}
                />
              </button>
            </Dialog.Close>
          ))}
        </div>
      </PanelDialog>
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
