import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

function run(command, args, { allowFailure = false, stdio = "pipe" } = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: stdio === "inherit" ? "inherit" : ["ignore", "pipe", "pipe"],
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0 && !allowFailure) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
  return result;
}

function packageVersion() {
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  if (typeof version !== "string" || version.length === 0) {
    console.error("package.json has no version");
    process.exit(1);
  }
  return version;
}

function changelogHas(version) {
  if (!existsSync("CHANGELOG.md")) return false;
  return readFileSync("CHANGELOG.md", "utf8").split("\n").includes(`## ${version}`);
}

function tagCommit(tag) {
  const result = run("git", ["rev-parse", "--verify", "--quiet", `${tag}^{commit}`], {
    allowFailure: true,
  });
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

function releaseIsCurrent(tag, version) {
  const commit = tagCommit(tag);
  if (!commit) return false;
  const ancestor = run("git", ["merge-base", "--is-ancestor", commit, "HEAD"], {
    allowFailure: true,
  });
  if (ancestor.status !== 0) return false;
  const changelog = run("git", ["show", `${tag}:CHANGELOG.md`], { allowFailure: true });
  if (changelog.status !== 0) return false;
  return changelog.stdout.split("\n").includes(`## ${version}`);
}

const version = packageVersion();
const tag = `v${version}`;

if (!changelogHas(version)) {
  console.log(`${version} has no changelog entry. Not tagging.`);
  process.exit(0);
}

const remote = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`]);
if (remote.stdout.trim()) {
  run("git", ["fetch", "origin", "tag", tag]);
}

if (tagCommit(tag)) {
  if (releaseIsCurrent(tag, version)) {
    console.log(`${tag} already releases this version.`);
    process.exit(0);
  }
  console.error(`${tag} exists and is not a release of ${version} on this history.`);
  process.exit(1);
}

run("changeset", ["git-tag"], { stdio: "inherit" });

if (!releaseIsCurrent(tag, version)) {
  console.error(`expected ${tag} to release ${version} at HEAD`);
  process.exit(1);
}

run("git", ["push", "origin", `refs/tags/${tag}`], { stdio: "inherit" });
