import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const syncScript = fileURLToPath(new URL("./sync-app-version.mjs", import.meta.url));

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

function baseBranch() {
  const config = JSON.parse(readFileSync(".changeset/config.json", "utf8"));
  if (typeof config.baseBranch !== "string" || config.baseBranch.length === 0) return "main";
  return config.baseBranch;
}

function pendingChangesets() {
  return readdirSync(".changeset").filter(
    (name) => name.endsWith(".md") && name.toLowerCase() !== "readme.md",
  );
}

function changelogHas(version) {
  if (!existsSync("CHANGELOG.md")) return false;
  return readFileSync("CHANGELOG.md", "utf8").split("\n").includes(`## ${version}`);
}

function head() {
  return run("git", ["rev-parse", "HEAD"]).stdout.trim();
}

function originHead(branch) {
  const result = run("git", ["rev-parse", "--verify", "--quiet", `origin/${branch}`], {
    allowFailure: true,
  });
  if (result.status !== 0) return null;
  return result.stdout.trim();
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

function noteReleasedTag(tag) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  appendFileSync(output, `tag=${tag}\n`);
}

function assertReady(branch) {
  const status = run("git", ["status", "--porcelain"]).stdout.trim();
  if (status.length > 0) {
    console.error("working tree is not clean");
    process.exit(1);
  }
  const current = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
  if (current !== branch) {
    console.error(`release runs on ${branch}, current branch is ${current}`);
    process.exit(1);
  }
  run("git", ["fetch", "origin", branch]);
}

function unpushedReleaseCommit(branch, version) {
  const remote = originHead(branch);
  if (!remote || remote === head()) return false;
  const subjects = run("git", ["log", "--format=%s", `origin/${branch}..HEAD`])
    .stdout.split("\n")
    .filter(Boolean);
  return subjects.length === 1 && subjects[0] === `chore(release): v${version}`;
}

function publishTag(tag, version) {
  const remote = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`]);
  if (remote.stdout.trim()) {
    run("git", ["fetch", "origin", "tag", tag]);
    if (releaseIsCurrent(tag, version)) {
      console.log(`${tag} already releases this version.`);
      noteReleasedTag(tag);
      return;
    }
    console.error(`${tag} exists and is not a release of ${version} on this history.`);
    process.exit(1);
  }

  if (!releaseIsCurrent(tag, version)) {
    if (tagCommit(tag)) {
      console.error(`${tag} exists and is not a release of ${version} on this history.`);
      process.exit(1);
    }
    run("changeset", ["git-tag"], { stdio: "inherit" });
  }
  if (!releaseIsCurrent(tag, version)) {
    console.error(`expected ${tag} to release ${version} at HEAD`);
    process.exit(1);
  }
  run("git", ["push", "origin", `refs/tags/${tag}`], { stdio: "inherit" });
  console.log(`released ${tag}`);
  noteReleasedTag(tag);
}

const branch = baseBranch();
assertReady(branch);

if (pendingChangesets().length > 0) {
  if (originHead(branch) !== head()) {
    console.error(`${branch} is not in sync with origin/${branch}`);
    process.exit(1);
  }
  run("changeset", ["version"], { stdio: "inherit" });
  run(process.execPath, [syncScript], { stdio: "inherit" });
  const version = packageVersion();
  if (!changelogHas(version)) {
    console.error(`changeset version did not write a changelog entry for ${version}`);
    process.exit(1);
  }
  run("git", [
    "add",
    "-A",
    "--",
    "package.json",
    "CHANGELOG.md",
    ".changeset",
    "Cargo.toml",
    "Cargo.lock",
    "src-tauri/tauri.conf.json",
  ]);
  run("git", ["commit", "-m", `chore(release): v${version}`]);
  run("git", ["push", "origin", `HEAD:${branch}`], { stdio: "inherit" });
  publishTag(`v${version}`, version);
  process.exit(0);
}

const version = packageVersion();
if (!changelogHas(version)) {
  console.log(`${version} has no changelog entry. Not releasing.`);
  process.exit(0);
}

const remoteHead = originHead(branch);
if (remoteHead !== head() && !unpushedReleaseCommit(branch, version)) {
  const listed = run("git", ["ls-remote", "--tags", "origin", `refs/tags/v${version}`]);
  if (listed.stdout.trim()) {
    run("git", ["fetch", "origin", "tag", `v${version}`]);
    if (releaseIsCurrent(`v${version}`, version)) {
      console.log(`v${version} already releases this version.`);
      noteReleasedTag(`v${version}`);
      process.exit(0);
    }
  }
  console.error(`${branch} is not in sync with origin/${branch}`);
  process.exit(1);
}

if (remoteHead !== head()) {
  run("git", ["push", "origin", `HEAD:${branch}`], { stdio: "inherit" });
}
publishTag(`v${version}`, version);
