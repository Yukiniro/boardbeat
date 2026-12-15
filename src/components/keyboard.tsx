import { memo, useEffect, useRef, useState } from "react";
import { boardbeat } from "@/lib/boardbeat";
import { t, type Locale, type MessageId } from "@/lib/i18n";
import "./keyboard.css";

type Cap = [code: string, label: string, units?: number];

const designs: Record<string, MessageId> = { classic: "designClassic", slim: "designSlim" };
const designKey = "keyboard-design";

function savedDesign() {
  try {
    const saved = localStorage.getItem(designKey);
    if (saved && Object.keys(designs).includes(saved)) return saved;
  } catch {
    // WebView storage can be unavailable. Selection still works for this window.
  }
  return "classic";
}

const letters = (row: string) => [...row].map<Cap>((letter) => ["Key" + letter, letter]);

function layout(mac: boolean): Cap[][] {
  const modifiers: Cap[] = mac
    ? [
        ["Fn", "fn"],
        ["ControlLeft", "⌃"],
        ["AltLeft", "⌥"],
        ["MetaLeft", "⌘", 1.25],
        ["Space", "", 4.5],
        ["MetaRight", "⌘", 1.25],
        ["AltRight", "⌥"],
        ["ControlRight", "⌃"],
      ]
    : [
        ["ControlLeft", "Ctrl", 1.25],
        ["MetaLeft", "Win", 1.25],
        ["AltLeft", "Alt", 1.25],
        ["Space", "", 5],
        ["AltRight", "Alt"],
        ["MetaRight", "Win"],
        ["ControlRight", "Ctrl", 1.25],
      ];
  return [
    [
      ["Escape", "Esc", 1.5],
      ...Array.from({ length: 12 }, (_, i): Cap => [`F${i + 1}`, `F${i + 1}`]),
      ["Delete", "Del", 1.5],
    ],
    [
      ["Backquote", "`"],
      ...[..."1234567890"].map<Cap>((n) => ["Digit" + n, n]),
      ["Minus", "-"],
      ["Equal", "="],
      ["Backspace", "⌫", 2],
    ],
    [
      ["Tab", "Tab", 1.5],
      ...letters("QWERTYUIOP"),
      ["BracketLeft", "["],
      ["BracketRight", "]"],
      ["Backslash", "\\", 1.5],
    ],
    [
      ["CapsLock", "⇪", 1.75],
      ...letters("ASDFGHJKL"),
      ["Semicolon", ";"],
      ["Quote", "'"],
      ["Enter", mac ? "↩" : "Enter", 2.25],
    ],
    [
      ["ShiftLeft", "Shift", 2],
      ...letters("ZXCVBNM"),
      ["Comma", ","],
      ["Period", "."],
      ["Slash", "/"],
      ["ShiftRight", "⇧"],
      ["ArrowUp", "↑"],
      ["End", "End"],
    ],
    [...modifiers, ["ArrowLeft", "←"], ["ArrowDown", "↓"], ["ArrowRight", "→"]],
  ];
}

type Props = {
  platform: string;
  locale: Locale;
  live: boolean;
  onError: (error: string) => void;
};

export const Keyboard = memo(function Keyboard({ platform, locale, live, onError }: Props) {
  const board = useRef<HTMLDivElement>(null);
  const mac = platform === "macos";
  const [design, setDesign] = useState(savedDesign);

  function selectDesign(id: string) {
    setDesign(id);
    try {
      localStorage.setItem(designKey, id);
    } catch {
      onError(t(locale, "designSaveFailed"));
    }
  }

  useEffect(() => {
    const root = board.current!;
    const caps = Array.from(root.querySelectorAll("button"));
    const keys = new Map(caps.map((cap) => [cap.value, cap]));
    const preview = (cap: HTMLButtonElement, edge: "down" | "up" | "tap") =>
      boardbeat.preview(cap.value, edge).catch((error) => onError(String(error)));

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
  }, [mac, onError]);

  return (
    <>
      <div className="flex items-center justify-between gap-1">
        <h2 className="text-sm font-medium">{t(locale, "tryKeyboard")}</h2>
        <div className="keyboard-designs" role="radiogroup" aria-label={t(locale, "keyboardStyle")}>
          {Object.entries(designs).map(([id, name]) => (
            <label key={id} data-design={id}>
              <input
                type="radio"
                name="keyboard-design"
                checked={design === id}
                onChange={() => selectDesign(id)}
                onClick={({ currentTarget }) => {
                  if (!currentTarget.matches(":focus-visible")) currentTarget.blur();
                }}
              />
              {t(locale, name)}
            </label>
          ))}
        </div>
      </div>
      <div
        ref={board}
        role="toolbar"
        aria-label={t(locale, "tryKeyboard")}
        aria-description={t(locale, "tryKeyboardHint")}
        className="keyboard"
        data-design={design}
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
        {layout(mac).map((row) => (
          <div key={row[0][0]} className="keyboard-row">
            {row.map(([code, label, units = 1]) => (
              <button
                key={code}
                value={code}
                type="button"
                tabIndex={code === "Escape" ? 0 : -1}
                aria-label={code}
                style={{ flexGrow: units }}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
});
