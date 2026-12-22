import { memo, useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, PlayIcon, SquareIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { boardbeat } from "@/lib/boardbeat";
import { t, type Locale, type MessageId } from "@/lib/i18n";
import { keyboardLayout, type LayoutId } from "./keyboard-layout";
import { auditionEdges, playAudition } from "./keyboard-audition";
import "./keyboard.css";

type Option<Id extends string> = { id: Id; name: string; detail?: string };
const layoutNames = [
  ["68", "layoutCompact"],
  ["standard", "layoutStandard"],
  ["87", "layoutTkl"],
  ["104", "layoutFull"],
] as const satisfies readonly [LayoutId, MessageId][];

function useChoice<Id extends string>(
  key: string,
  options: Option<Id>[],
  fallback: Id,
  onSaveError: () => void,
) {
  const [value, setValue] = useState<Id>(() => {
    try {
      const saved = localStorage.getItem(key);
      return options.find((option) => option.id === saved)?.id ?? fallback;
    } catch {
      return fallback;
    }
  });

  function select(id: Id) {
    setValue(id);
    try {
      localStorage.setItem(key, id);
    } catch {
      onSaveError();
    }
  }

  return { options, value, select };
}

function KeyboardMenu<Id extends string>({
  label,
  options,
  value,
  select,
  showSample = false,
}: {
  label: string;
  options: Option<Id>[];
  value: Id;
  select: (id: Id) => void;
  showSample?: boolean;
}) {
  // After a mouse choice, Space and ArrowDown should test keys, not reopen the menu.
  const pointer = useRef(false);
  const current = options.find((option) => option.id === value)!;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="keyboard-style tabular-nums"
        title={label}
        onPointerDown={() => {
          pointer.current = true;
        }}
        onKeyDown={() => {
          pointer.current = false;
        }}
      >
        <span className="sr-only">{label} </span>
        {showSample && <span className="style-sample" data-design={value} aria-hidden="true" />}
        {current.name}
        <ChevronDownIcon size={14} className="text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={5}
          collisionPadding={8}
          className="z-50 min-w-32 frost-raised rounded-xl border border-(--frost-stroke) p-1 text-popover-foreground shadow-lg select-none"
          onPointerDownCapture={() => {
            pointer.current = true;
          }}
          onKeyDownCapture={() => {
            pointer.current = false;
          }}
          onPointerDownOutside={() => {
            pointer.current = true;
          }}
          onCloseAutoFocus={(event) => {
            if (pointer.current) event.preventDefault();
          }}
        >
          <DropdownMenu.RadioGroup value={value}>
            {options.map(({ id, name, detail }) => (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                onSelect={() => select(id)}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-accent"
              >
                {showSample && (
                  <span className="style-sample" data-design={id} aria-hidden="true" />
                )}
                {name}
                {detail && <span className="text-muted-foreground">{detail}</span>}
                <DropdownMenu.ItemIndicator className="ml-auto text-blue-600 dark:text-blue-400">
                  <CheckIcon size={15} strokeWidth={2.5} />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type Props = {
  platform: string;
  locale: Locale;
  live: boolean;
  onError: (error: string) => void;
  packId: string;
  previewDisabled: boolean;
};

export const Keyboard = memo(function Keyboard({
  platform,
  locale,
  live,
  onError,
  packId,
  previewDisabled,
}: Props) {
  const mac = platform === "macos";
  const design = useChoice(
    "keyboard-design",
    [
      { id: "classic", name: t(locale, "designClassic") },
      { id: "slim", name: t(locale, "designSlim") },
    ],
    "classic",
    () => onError(t(locale, "designSaveFailed")),
  );
  const layout = useChoice<LayoutId>(
    "keyboard-layout",
    layoutNames.map(([id, detail]) => ({
      id,
      name: `${id === "standard" ? (mac ? 80 : 79) : id} ${t(locale, "keyCountUnit")}`,
      detail: t(locale, detail),
    })),
    "standard",
    () => onError(t(locale, "layoutSaveFailed")),
  );
  const [session, setSession] = useState<{ packId: string; layout: LayoutId } | null>(null);
  const stopAudition = useCallback(() => setSession(null), []);
  if (
    session &&
    (session.packId !== packId || session.layout !== layout.value || previewDisabled)
  ) {
    setSession(null);
  }
  const playing = session !== null;
  return (
    <>
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="shrink-0 text-sm font-medium">{t(locale, "tryKeyboard")}</h2>
          <button
            type="button"
            className="keyboard-audition"
            aria-pressed={playing}
            aria-label={t(locale, playing ? "auditionStop" : "auditionPlay")}
            title={t(locale, playing ? "auditionStop" : "auditionPlay")}
            disabled={previewDisabled}
            onClick={(event) => {
              if (event.detail) event.currentTarget.blur();
              setSession(playing ? null : { packId, layout: layout.value });
            }}
          >
            {playing ? <SquareIcon size={13} /> : <PlayIcon size={13} />}
            <span>{t(locale, playing ? "auditionStop" : "auditionPlay")}</span>
          </button>
        </div>
        <div className="flex shrink-0 gap-2">
          <KeyboardMenu label={t(locale, "keyboardLayout")} {...layout} />
          <KeyboardMenu label={t(locale, "keyboardStyle")} {...design} showSample />
        </div>
      </div>
      <div className="keyboard-stage">
        <Keybed
          key={layout.value}
          layout={layout.value}
          design={design.value}
          mac={mac}
          locale={locale}
          live={live}
          onError={onError}
          audition={playing && !previewDisabled}
          previewDisabled={previewDisabled}
          onAuditionEnd={stopAudition}
        />
      </div>
    </>
  );
});

function Keybed({
  layout,
  design,
  mac,
  locale,
  live,
  onError,
  audition,
  previewDisabled,
  onAuditionEnd,
}: Omit<Props, "platform" | "packId"> & {
  layout: LayoutId;
  design: string;
  mac: boolean;
  audition: boolean;
  onAuditionEnd: () => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const geometry = keyboardLayout(layout, mac);
  useEffect(() => {
    const root = board.current!;
    const caps = Array.from(root.querySelectorAll("button"));
    const keys = new Map(caps.map((cap) => [cap.value, cap]));
    const preview = (cap: HTMLButtonElement, edge: "down" | "up" | "tap") => {
      if (previewDisabled) return;
      boardbeat.preview(cap.value, edge).catch((error) => onError(String(error)));
    };

    let capsTimer: number;
    let tapTimer: number;
    function clear() {
      window.clearTimeout(capsTimer);
      window.clearTimeout(tapTimer);
      for (const cap of caps) {
        cap.removeAttribute("data-held");
        cap.removeAttribute("data-pointer");
        cap.removeAttribute("data-tap");
      }
    }

    function physical(event: KeyboardEvent) {
      if (event.repeat || document.hidden || !document.hasFocus()) return;
      const down = event.type === "keydown";
      const cap = keys.get(event.code);
      if (cap) {
        if (!down) cap.removeAttribute("data-held");
        else cap.dataset.held = mac && event.metaKey ? "shortcut" : "";
      }
      if (mac && event.code === "CapsLock" && down) {
        window.clearTimeout(capsTimer);
        capsTimer = window.setTimeout(() => cap?.removeAttribute("data-held"), 100);
      }
      // WebKit may omit keyup for shortcuts while Command is held.
      if (mac && !down && event.code.startsWith("Meta") && !event.metaKey) {
        for (const key of caps) {
          if (key.dataset.held === "shortcut" && !/^(Shift|Control|Alt)/.test(key.value)) {
            key.removeAttribute("data-held");
          }
        }
      }
    }

    function pointer(event: PointerEvent) {
      const cap = event.target;
      if (!(cap instanceof HTMLButtonElement)) return;
      if (event.type === "pointerdown") {
        if (event.button !== 0 || !event.isPrimary) return;
        cap.setPointerCapture(event.pointerId);
        cap.dataset.pointer = String(event.pointerId);
        preview(cap, "down");
      } else if (cap.dataset.pointer === String(event.pointerId)) {
        cap.removeAttribute("data-pointer");
        if (event.type === "pointerup") preview(cap, "up");
      }
    }

    function activate(event: MouseEvent) {
      const cap = event.target;
      if (event.detail !== 0 || !(cap instanceof HTMLButtonElement)) return;
      root.querySelector("[data-tap]")?.removeAttribute("data-tap");
      window.clearTimeout(tapTimer);
      cap.toggleAttribute("data-tap", true);
      tapTimer = window.setTimeout(() => cap.removeAttribute("data-tap"), 95);
      preview(cap, "tap");
    }

    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener("keydown", physical, { signal, capture: true });
    window.addEventListener("keyup", physical, { signal, capture: true });
    window.addEventListener("blur", clear, { signal });
    window.addEventListener("pagehide", clear, { signal });
    document.addEventListener("visibilitychange", clear, { signal });
    root.addEventListener("pointerdown", pointer, { signal });
    root.addEventListener("pointerup", pointer, { signal });
    root.addEventListener("pointercancel", pointer, { signal });
    root.addEventListener("lostpointercapture", pointer, { signal });
    root.addEventListener("click", activate, { signal });
    return () => {
      controller.abort();
      clear();
    };
  }, [mac, onError, previewDisabled]);

  useEffect(() => {
    if (!audition) return;
    const root = board.current!;
    const stop = playAudition(
      auditionEdges,
      ({ key, edge }) => {
        root
          .querySelector(`button[value="${key}"]`)
          ?.toggleAttribute("data-audition", edge === "down");
        boardbeat.preview(key, edge).catch((error) => {
          onError(String(error));
          onAuditionEnd();
        });
      },
      onAuditionEnd,
    );
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener("blur", onAuditionEnd, { signal });
    window.addEventListener("pagehide", onAuditionEnd, { signal });
    document.addEventListener("visibilitychange", onAuditionEnd, { signal });
    return () => {
      controller.abort();
      stop();
      root
        .querySelectorAll("[data-audition]")
        .forEach((cap) => cap.removeAttribute("data-audition"));
    };
  }, [audition, onAuditionEnd, onError]);

  return (
    <div
      ref={board}
      role="toolbar"
      aria-label={t(locale, "tryKeyboard")}
      aria-description={t(locale, "tryKeyboardHint")}
      className="keyboard"
      data-design={design}
      data-layout={layout}
      style={{
        // Quarter-key columns allow staggered rows, half-key rows leave the function gap.
        gridTemplateColumns: `repeat(${geometry.width * 4}, minmax(0, 1fr))`,
        gridTemplateRows:
          layout === "standard"
            ? "repeat(2, minmax(0, 0.433fr)) repeat(10, minmax(0, 0.5fr))"
            : `repeat(${geometry.height * 2}, minmax(0, 1fr))`,
      }}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          if (live || event.repeat) event.preventDefault();
          return;
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const caps = Array.from(event.currentTarget.querySelectorAll("button"));
        const current = event.target as HTMLButtonElement;
        const step = event.key === "ArrowRight" ? 1 : -1;
        const next = caps[(caps.indexOf(current) + step + caps.length) % caps.length];
        current.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }}
    >
      {geometry.keys.map(({ code, label, x, y, width, height }) => (
        <button
          key={code}
          value={code}
          type="button"
          tabIndex={code === "Escape" ? 0 : -1}
          aria-label={code}
          data-small={label.length > 1 || undefined}
          style={{
            gridColumn: `${x * 4 + 1} / span ${width * 4}`,
            gridRow: `${y * 2 + 1} / span ${height * 2}`,
          }}
        >
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
