import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkMessage } from "./commit-message.mjs";

function git(args, input) {
  return spawnSync("git", args, { encoding: "utf8", input, maxBuffer: Infinity });
}

function gitOutput(args, input) {
  const result = git(args, input);
  if (result.status !== 0) {
    console.error(result.error?.message ?? result.stderr.trim());
    process.exit(2);
  }
  return result.stdout;
}

function report(title, problems) {
  console.error(title);
  for (const problem of problems) console.error(`  ${problem}`);
}

// The file is what git hands to commit-msg, before git removes comment lines
// and, for `git commit -v`, the diff below the scissors line.
function lintMessageFile(file) {
  if (git(["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]).status === 0) return 0;

  const text = readFileSync(file, "utf8").split(/^\S+ -{24} >8 -{24}$/m)[0];
  const message = gitOutput(["stripspace", "--strip-comments"], text);
  const problems = checkMessage(message);
  if (problems.length === 0) return 0;

  report("commit message rejected", problems);
  console.error("The convention is in docs/developing.md.");
  return 1;
}

function hasCommit(rev) {
  return git(["cat-file", "-e", `${rev}^{commit}`]).status === 0;
}

function splitRange(spec) {
  const dots = spec.indexOf("..");
  if (dots <= 0 || spec.charAt(dots + 2) === "." || spec.includes("..", dots + 2)) return null;
  const base = spec.slice(0, dots);
  const head = spec.slice(dots + 2);
  if (head === "") return null;
  return [base, head];
}

function lintLog(logArgs, label) {
  const commits = gitOutput(["log", "--no-merges", "-z", "--format=%H%n%B", ...logArgs])
    .split("\0")
    .filter(Boolean);

  let rejected = 0;
  for (const commit of commits) {
    const hash = commit.slice(0, commit.indexOf("\n"));
    const message = commit.slice(hash.length + 1);
    const problems = checkMessage(message);
    if (problems.length === 0) continue;
    rejected += 1;
    report(`${hash.slice(0, 7)} ${message.split("\n")[0]}`, problems);
  }

  if (rejected === 0) {
    console.log(`${commits.length} commit messages in ${label} follow the convention.`);
    return 0;
  }
  console.error(
    `${rejected} of ${commits.length} commit messages in ${label} break the convention.`,
  );
  console.error("The convention is in docs/developing.md.");
  return 1;
}

function lintRange(spec) {
  const parts = splitRange(spec);
  if (!parts) {
    console.error("usage: lint-commits.mjs <base>..<head> | --edit <message-file>");
    return 2;
  }
  const [base, head] = parts;
  if (!hasCommit(head)) {
    console.error(`${head} is not a commit in this clone.`);
    return 2;
  }
  if (!hasCommit(base)) {
    console.error(`${base} is not in this clone. Checked ${head} only.`);
    if (git(["rev-parse", "--verify", "--quiet", `${head}^2`]).status === 0) {
      console.log(`${head} is a merge commit. Skipped.`);
      return 0;
    }
    return lintLog(["-1", head], head);
  }
  return lintLog([`${base}..${head}`], spec);
}

function main(args) {
  if (args.length === 2 && args[0] === "--edit") return lintMessageFile(args[1]);
  if (args.length === 1 && !args[0].startsWith("-")) return lintRange(args[0]);
  console.error("usage: lint-commits.mjs <base>..<head> | --edit <message-file>");
  return 2;
}

process.exit(main(process.argv.slice(2)));
