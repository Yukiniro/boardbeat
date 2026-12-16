export type LayoutId = "standard" | "68" | "87" | "104";

type Cap = [code: string, label: string, width?: number, height?: number];
type Row = (Cap | number)[];
type Key = {
  code: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

const letters = (row: string) => [...row].map<Cap>((letter) => ["Key" + letter, letter]);
const functionKeys = Array.from({ length: 12 }, (_, i): Cap => [`F${i + 1}`, `F${i + 1}`]);
const numbers: Cap[] = [
  ...[..."1234567890"].map<Cap>((n) => ["Digit" + n, n]),
  ["Minus", "-"],
  ["Equal", "="],
  ["Backspace", "⌫", 2],
];
const tabRow: Cap[] = [
  ["Tab", "Tab", 1.5],
  ...letters("QWERTYUIOP"),
  ["BracketLeft", "["],
  ["BracketRight", "]"],
  ["Backslash", "\\", 1.5],
];
const bottomLetters: Cap[] = [
  ...letters("ZXCVBNM"),
  ["Comma", ","],
  ["Period", "."],
  ["Slash", "/"],
];
const arrows: Cap[] = [
  ["ArrowLeft", "←"],
  ["ArrowDown", "↓"],
  ["ArrowRight", "→"],
];
const numpad: Cap[][] = [
  [
    ["NumLock", "Num"],
    ["NumpadDivide", "/"],
    ["NumpadMultiply", "*"],
    ["NumpadSubtract", "-"],
  ],
  [
    ["Numpad7", "7"],
    ["Numpad8", "8"],
    ["Numpad9", "9"],
    ["NumpadAdd", "+", 1, 2],
  ],
  [
    ["Numpad4", "4"],
    ["Numpad5", "5"],
    ["Numpad6", "6"],
  ],
  [
    ["Numpad1", "1"],
    ["Numpad2", "2"],
    ["Numpad3", "3"],
    ["NumpadEnter", "Ent", 1, 2],
  ],
  [
    ["Numpad0", "0", 2],
    ["NumpadDecimal", "."],
  ],
];

function standardModifiers(mac: boolean): Cap[] {
  return mac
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
}

function ansiModifiers(mac: boolean, compact: boolean): Cap[] {
  const rightWidth = compact ? 1 : 1.25;
  const left: Cap[] = mac
    ? [
        ["AltLeft", "⌥", 1.25],
        ["MetaLeft", "⌘", 1.25],
      ]
    : [
        ["MetaLeft", "Win", 1.25],
        ["AltLeft", "Alt", 1.25],
      ];
  const right: Cap[] = mac
    ? [
        ["MetaRight", "⌘", rightWidth],
        ["AltRight", "⌥", rightWidth],
      ]
    : [
        ["AltRight", "Alt", rightWidth],
        ["MetaRight", "Win", rightWidth],
      ];
  const menu: Cap[] = compact ? [] : [["ContextMenu", "Menu", 1.25]];
  return [
    ["ControlLeft", mac ? "⌃" : "Ctrl", 1.25],
    ...left,
    ["Space", "", 6.25],
    ...right,
    ...menu,
    ["ControlRight", mac ? "⌃" : compact ? "Ctl" : "Ctrl", rightWidth],
  ];
}

export function keyboardLayout(id: LayoutId, mac: boolean) {
  const keys: Key[] = [];
  function placeRow(y: number, row: Row, x = 0) {
    for (const item of row) {
      if (typeof item === "number") {
        x += item;
        continue;
      }
      const [code, label, width = 1, height = 1] = item;
      keys.push({ code, label, x, y, width, height });
      x += width;
    }
  }

  const homeRow: Cap[] = [
    ["CapsLock", "⇪", 1.75],
    ...letters("ASDFGHJKL"),
    ["Semicolon", ";"],
    ["Quote", "'"],
    ["Enter", mac ? "↩" : "Enter", 2.25],
  ];
  if (id === "standard") {
    placeRow(0, [["Escape", "Esc", 1.5], ...functionKeys, ["Delete", "Del", 1.5]]);
    placeRow(1, [["Backquote", "`"], ...numbers]);
    placeRow(2, tabRow);
    placeRow(3, homeRow);
    placeRow(4, [
      ["ShiftLeft", "Shift", 2],
      ...bottomLetters,
      ["ShiftRight", "⇧"],
      ["ArrowUp", "↑"],
      ["End", "End"],
    ]);
    placeRow(5, [...standardModifiers(mac), ...arrows]);
    return { width: 15, height: 6, keys };
  }

  const modifiers = ansiModifiers(mac, id === "68");
  const shiftRow: Cap[] = [
    ["ShiftLeft", "Shift", 2.25],
    ...bottomLetters,
    ["ShiftRight", "Shift", id === "68" ? 1.75 : 2.75],
  ];
  if (id === "68") {
    placeRow(0, [["Escape", "Esc"], ...numbers, ["Delete", "Del"]]);
    placeRow(1, [...tabRow, ["PageUp", "Pg↑"]]);
    placeRow(2, [...homeRow, ["PageDown", "Pg↓"]]);
    placeRow(3, [...shiftRow, ["ArrowUp", "↑"], ["End", "End"]]);
    placeRow(4, [...modifiers, ...arrows]);
    return { width: 16, height: 5, keys };
  }

  placeRow(0, [
    ["Escape", "Esc"],
    1,
    ...functionKeys.slice(0, 4),
    0.5,
    ...functionKeys.slice(4, 8),
    0.5,
    ...functionKeys.slice(8),
    0.25,
    ["PrintScreen", "Prt"],
    ["ScrollLock", "Scr"],
    ["Pause", "Pau"],
  ]);
  const rows: Row[] = [
    [["Backquote", "`"], ...numbers, 0.25, ["Insert", "Ins"], ["Home", "Hom"], ["PageUp", "Pg↑"]],
    [...tabRow, 0.25, ["Delete", "Del"], ["End", "End"], ["PageDown", "Pg↓"]],
    homeRow,
    [...shiftRow, 1.25, ["ArrowUp", "↑"]],
    [...modifiers, 0.25, ...arrows],
  ];
  rows.forEach((row, i) => {
    placeRow(i + 1.5, row);
    if (id === "104") placeRow(i + 1.5, numpad[i], 18.5);
  });
  return { width: id === "104" ? 22.5 : 18.25, height: 6.5, keys };
}
