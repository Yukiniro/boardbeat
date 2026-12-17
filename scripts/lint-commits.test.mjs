import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAX_HEADER, TYPES, checkMessage } from "./commit-message.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const emptyGlobalGitConfig = path.join(
  mkdtempSync(path.join(tmpdir(), "boardbeat-gitconfig-")),
  "config",
);
writeFileSync(emptyGlobalGitConfig, "");

const accepted = [
  "chore(release): v0.3.0",
  "feat(settings): prompt to open a newer GitHub release (#15)",
  "docs(readme): lead with what the app is and how to run it (#14)",
  "test: verify the strike policy on the real key tracker (#9)",
  "ci: check once on Ubuntu and cross-clippy the listeners (#8)",
  "ci(build): run release notes in bash on Windows",
  "build(pnpm): switch the package manager from npm to pnpm (#2)",
  "feat(i18n): add Traditional Chinese",
];

const rejected = [
  "Add a feature",
  "Feat: add a thing",
  "feat: Add a thing",
  "feat: add a thing.",
  "wip: save",
  "feat(): empty scope",
  "feat(Settings): bad scope",
  "",
  `feat: ${"a".repeat(95)}`,
];

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    cwd: options.cwd,
    input: options.input,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: emptyGlobalGitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
      ...options.env,
    },
  });
}

function git(dir, args) {
  const result = run("git", args, { cwd: dir });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function initRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-commits-"));
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "dev@example.com"]);
  git(dir, ["config", "user.name", "dev"]);
  return dir;
}

function commit(dir, message, extra = []) {
  return run("git", ["commit", "--allow-empty", "-m", message, ...extra], { cwd: dir });
}

function commitTree(dir, message) {
  const tree = git(dir, ["rev-parse", "HEAD^{tree}"]);
  const result = run("git", ["commit-tree", tree, "-p", "HEAD"], { cwd: dir, input: message });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function lintRange(dir, range) {
  return run("node", [path.join(repo, "scripts/lint-commits.mjs"), range], { cwd: dir });
}

function installHooks(dir, env) {
  return run("node", [path.join(dir, "scripts/install-hooks.mjs")], { cwd: dir, env });
}

function initRepoWithHook() {
  const dir = initRepo();
  cpSync(path.join(repo, ".githooks"), path.join(dir, ".githooks"), { recursive: true });
  mkdirSync(path.join(dir, "scripts"));
  for (const name of ["commit-message.mjs", "lint-commits.mjs", "install-hooks.mjs"]) {
    cpSync(path.join(repo, "scripts", name), path.join(dir, "scripts", name));
  }
  const installed = installHooks(dir);
  assert.equal(installed.status, 0, installed.stderr);
  return dir;
}

function subjects(dir) {
  return git(dir, ["log", "--reverse", "--format=%s"]).split("\n");
}

test("the check accepts headers that are already on main", () => {
  for (const message of accepted) assert.deepEqual(checkMessage(message), [], message);
});

test("the check rejects each message that breaks a rule", () => {
  for (const message of rejected) assert.notDeepEqual(checkMessage(message), [], message);
});

test("the check accepts every type of the convention", () => {
  for (const type of TYPES) {
    assert.deepEqual(checkMessage(`${type}: change a thing`), [], type);
  }
});

test("the documented types and header limit are the ones the check enforces", () => {
  const doc = readFileSync(path.join(repo, "docs/developing.md"), "utf8");
  const row = doc.split("\n").find((line) => line.startsWith("| `type` |"));
  const documented = [...row.matchAll(/`([a-z]+)`/g)]
    .map((match) => match[1])
    .filter((name) => name !== "type");
  assert.deepEqual(documented, [...TYPES]);
  const limit = doc.match(/不超过 (\d+) 个字符/);
  assert.equal(Number(limit[1]), MAX_HEADER);
});

test("the check allows a breaking mark, a hyphenated scope and a digit first", () => {
  for (const message of [
    "feat!: drop the legacy sound pack format",
    "feat(sound-packs)!: drop the legacy format",
    "fix(win32): 2 keys no longer share one voice",
  ]) {
    assert.deepEqual(checkMessage(message), [], message);
  }
});

test("the check rejects a scope that is not hyphen-joined lowercase words", () => {
  for (const message of [
    "feat(key_tracker): add a thing",
    "feat(key--tracker): add a thing",
    "feat(-tracker): add a thing",
    "feat(key tracker): add a thing",
  ]) {
    assert.notDeepEqual(checkMessage(message), [], message);
  }
});

test("the check counts the squash suffix in the header but not as the subject's end", () => {
  assert.deepEqual(checkMessage(`feat: ${"a".repeat(88)} (#12)`), []);
  assert.notDeepEqual(checkMessage(`feat: ${"a".repeat(89)} (#12)`), []);
  assert.notDeepEqual(checkMessage("feat: add a thing. (#12)"), []);
  assert.notDeepEqual(checkMessage("feat: (#12)"), []);
  assert.notDeepEqual(checkMessage("feat: add a thing. \n\nSome body"), []);
});

test("the check accepts a body after one blank line and leaves its lines alone", () => {
  const squash = [
    "feat(settings): add a keyboard preview (#11)",
    "",
    "* feat(settings): add a keyboard preview",
    "",
    `* ${"A long line that nobody wraps. ".repeat(8)}`,
    "",
    "---------",
    "",
    "Co-authored-by: Dev <dev@example.com>",
  ].join("\n");
  assert.deepEqual(checkMessage(squash), []);
  assert.deepEqual(checkMessage("fix: keep the tray icon\r\n\r\nWritten on Windows.\r\n"), []);
  assert.notDeepEqual(checkMessage("fix: keep the tray icon\nNo blank line above."), []);
});

test("the range command checks only the commits in the range", () => {
  const dir = initRepo();
  commit(dir, "Add a feature");
  const base = git(dir, ["rev-parse", "HEAD"]);
  for (const message of accepted) commit(dir, message);

  const clean = lintRange(dir, `${base}..HEAD`);
  assert.equal(clean.status, 0, clean.stderr);

  commit(dir, "wip: save");
  commit(dir, "fix: follow the rule again");
  const dirty = lintRange(dir, `${base}..HEAD`);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /wip: save/);
  assert.doesNotMatch(dirty.stderr, /Add a feature|follow the rule again/);

  const history = lintRange(dir, "HEAD");
  assert.equal(history.status, 2);
  assert.doesNotMatch(`${history.stdout}${history.stderr}`, /Add a feature/);
});

test("the range command rejects each bad message and a body without a blank line", () => {
  const dir = initRepo();
  commit(dir, "chore: start");
  for (const message of rejected.filter(Boolean)) {
    commit(dir, message);
    const result = lintRange(dir, "HEAD~1..HEAD");
    assert.equal(result.status, 1, message);
  }

  const glued = commitTree(dir, "fix: keep the tray icon\nNo blank line above.\n");
  assert.equal(lintRange(dir, `HEAD..${glued}`).status, 1);
});

test("the range command reads a body of any size", () => {
  const dir = initRepo();
  commit(dir, "chore: start");
  const long = commitTree(dir, `fix: keep the tray icon\n\n${"x".repeat(2_000_000)}\n`);

  const result = lintRange(dir, `HEAD..${long}`);
  assert.equal(result.status, 0, result.stderr);
});

test("the range command skips merge commits", () => {
  const dir = initRepo();
  commit(dir, "chore: start");
  git(dir, ["switch", "-q", "-c", "topic"]);
  commit(dir, "feat: add a thing");
  git(dir, ["switch", "-q", "main"]);
  commit(dir, "fix: fix a thing");
  git(dir, ["merge", "-q", "--no-ff", "--no-edit", "topic"]);
  assert.match(git(dir, ["log", "-1", "--format=%s"]), /^Merge branch/);

  const merged = lintRange(dir, "HEAD~1..HEAD");
  assert.equal(merged.status, 0, merged.stderr);

  const tip = lintRange(dir, "0000000000000000000000000000000000000000..HEAD");
  assert.equal(tip.status, 0, tip.stderr);
  assert.match(tip.stdout, /HEAD is a merge commit. Skipped/);
});

test("a missing base checks the tip and leaves older commits alone", () => {
  const dir = initRepo();
  commit(dir, "Add a feature");
  commit(dir, "feat: add a thing");

  const zeros = lintRange(dir, "0000000000000000000000000000000000000000..HEAD");
  assert.equal(zeros.status, 0, zeros.stderr);
  assert.match(zeros.stderr, /Checked HEAD only/);
  assert.doesNotMatch(`${zeros.stdout}${zeros.stderr}`, /Add a feature/);

  commit(dir, "wip: save");
  const missing = lintRange(dir, "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef..HEAD");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /wip: save/);
  assert.doesNotMatch(missing.stderr, /Add a feature/);

  assert.equal(lintRange(dir, "..HEAD").status, 2);
  assert.equal(lintRange(dir, "HEAD..").status, 2);
  const missingHead = lintRange(dir, "HEAD..deadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
  assert.equal(missingHead.status, 2);
  assert.match(missingHead.stderr, /is not a commit in this clone/);
});

test("git commit keeps good messages and refuses bad ones once the hook is installed", () => {
  const dir = initRepoWithHook();

  for (const message of accepted) {
    const result = commit(dir, message);
    assert.equal(result.status, 0, result.stderr);
  }
  for (const message of rejected) {
    const result = commit(dir, message);
    assert.notEqual(result.status, 0, message);
  }
  const glued = commit(dir, "fix: keep the tray icon\nNo blank line above.", [
    "--cleanup=verbatim",
  ]);
  assert.notEqual(glued.status, 0);

  assert.deepEqual(subjects(dir), accepted);
});

test("the hook reads the message the way git does after an editor session", () => {
  const dir = initRepoWithHook();
  writeFileSync(
    path.join(dir, "editor.mjs"),
    `import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
writeFileSync(file, process.env.MESSAGE + readFileSync(file, "utf8"));
`,
  );
  git(dir, ["add", "editor.mjs"]);
  const edit = (message) =>
    run("git", ["commit", "--allow-empty", "-v"], {
      cwd: dir,
      env: { GIT_EDITOR: "node editor.mjs", MESSAGE: message },
    });

  const bad = edit("Add an editor");
  assert.notEqual(bad.status, 0);

  const good = edit("test: add an editor");
  assert.equal(good.status, 0, good.stderr);
  assert.equal(git(dir, ["log", "-1", "--format=%B"]), "test: add an editor");
});

test("the hook lets git merge write its own message", () => {
  const dir = initRepoWithHook();
  commit(dir, "chore: start");
  git(dir, ["switch", "-q", "-c", "topic"]);
  commit(dir, "feat: add a thing");
  git(dir, ["switch", "-q", "main"]);
  commit(dir, "fix: fix a thing");

  const merged = run("git", ["merge", "--no-ff", "--no-edit", "topic"], { cwd: dir });
  assert.equal(merged.status, 0, merged.stderr);
  assert.match(git(dir, ["log", "-1", "--format=%s"]), /^Merge branch/);
});

test("installing hooks keeps a hooks path that is already set", () => {
  const dir = initRepoWithHook();
  git(dir, ["config", "core.hooksPath", "my-hooks"]);

  const result = installHooks(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git(dir, ["config", "core.hooksPath"]), "my-hooks");
});

test("commit lint does not run in a workflow that cancels itself", () => {
  const dir = path.join(repo, ".github/workflows");
  const linting = readdirSync(dir).flatMap((name) => {
    if (!name.endsWith(".yml")) return [];
    const text = readFileSync(path.join(dir, name), "utf8");
    if (!text.includes("lint-commits.mjs")) return [];
    assert.doesNotMatch(text, /^concurrency:/m, name);
    return [name];
  });
  assert.deepEqual(linting, ["commits.yml"]);
});

test("installing hooks succeeds where there is no repository", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-archive-"));
  mkdirSync(path.join(dir, "scripts"));
  cpSync(path.join(repo, "scripts/install-hooks.mjs"), path.join(dir, "scripts/install-hooks.mjs"));

  const result = installHooks(dir, { GIT_CEILING_DIRECTORIES: path.dirname(dir) });
  assert.equal(result.status, 0, result.stderr);
});
