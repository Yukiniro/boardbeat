export const TYPES = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
];
export const MAX_HEADER = 100;
const HEADER = /^(?<type>[^\s():!]+)(?:\((?<scope>[^()]*)\))?!?: (?<subject>.+)$/;
const SQUASH_SUFFIX = / \(#\d+\)$/;

const RULES = [
  [`type must be one of ${TYPES.join(", ")}`, ({ type }) => TYPES.includes(type)],
  [
    "scope must be lowercase letters and digits, with single hyphens between words",
    ({ scope }) => scope === undefined || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(scope),
  ],
  [
    "subject must start with a lowercase letter or a digit",
    ({ subject }) => /^[a-z0-9]/.test(subject),
  ],
  [
    "subject must not end with a period",
    ({ subject }) => !subject.trimEnd().replace(SQUASH_SUFFIX, "").endsWith("."),
  ],
  [
    `header must be at most ${MAX_HEADER} characters`,
    ({ header }) => [...header].length <= MAX_HEADER,
  ],
  [
    "body must start after one blank line",
    ({ rest }) => rest.length === 0 || rest[0].trim() === "",
  ],
];

export function checkMessage(message) {
  const [header, ...rest] = message.trimEnd().split(/\r?\n/);
  if (header.trim() === "") return ["commit message is empty"];

  const parts = HEADER.exec(header)?.groups;
  if (!parts) return ["header must be `type: subject` or `type(scope): subject`"];

  const commit = { header, rest, ...parts };
  return RULES.filter(([, holds]) => !holds(commit)).map(([problem]) => problem);
}
