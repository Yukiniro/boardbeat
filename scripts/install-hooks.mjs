import { spawnSync } from "node:child_process";

const HOOKS = ".githooks";

function git(...args) {
  return spawnSync("git", args, { encoding: "utf8" });
}

// A source archive has no repository, and `pnpm install` must still succeed there.
if (git("rev-parse", "--is-inside-work-tree").status !== 0) process.exit(0);

const current = git("config", "--local", "core.hooksPath").stdout.trim();
if (current !== "" && current !== HOOKS) {
  console.warn(
    `core.hooksPath is already ${current}. The commit-msg hook in ${HOOKS} is not installed.`,
  );
  process.exit(0);
}

const set = git("config", "--local", "core.hooksPath", HOOKS);
if (set.status !== 0) {
  process.stderr.write(set.stderr);
  process.exit(1);
}
