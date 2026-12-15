import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(file) {
  return readFileSync(path.join(root, file), "utf8");
}

function write(file, text) {
  writeFileSync(path.join(root, file), text);
}

function packageVersion() {
  const version = JSON.parse(read("package.json")).version;
  if (typeof version !== "string" || version.length === 0) {
    throw new Error("package.json has no version");
  }
  return version;
}

function memberDirs(cargoToml) {
  const match = cargoToml.match(/^members\s*=\s*\[([^\]]+)\]/m);
  if (!match) throw new Error("Cargo.toml has no workspace members");
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

function packageSection(manifest, file) {
  const header = "[package]";
  const start = manifest.indexOf(header);
  if (start < 0) throw new Error(`${file} has no [package]`);
  const next = manifest.indexOf("\n[", start + header.length);
  return manifest.slice(start, next === -1 ? manifest.length : next);
}

function inheritedPackageNames(cargoToml) {
  const names = [];
  for (const dir of memberDirs(cargoToml)) {
    const file = path.join(dir, "Cargo.toml");
    const section = packageSection(read(file), file);
    const name = section.match(/^name\s*=\s*"([^"]+)"/m);
    if (!name) throw new Error(`${file} has no package name`);
    if (/^version\.workspace\s*=\s*true/m.test(section)) names.push(name[1]);
  }
  if (names.length === 0) throw new Error("no workspace member inherits its version");
  return names;
}

function workspaceVersion(cargoToml) {
  const start = cargoToml.indexOf("[workspace.package]");
  if (start < 0) throw new Error("Cargo.toml has no [workspace.package]");
  const next = cargoToml.indexOf("\n[", start + "[workspace.package]".length);
  const section = cargoToml.slice(start, next === -1 ? cargoToml.length : next);
  const version = section.match(/^version\s*=\s*"([^"]+)"/m);
  if (!version) throw new Error("Cargo.toml workspace package has no version");
  return version[1];
}

function withWorkspaceVersion(cargoToml, version) {
  const start = cargoToml.indexOf("[workspace.package]");
  const next = cargoToml.indexOf("\n[", start + "[workspace.package]".length);
  const end = next === -1 ? cargoToml.length : next;
  const section = cargoToml.slice(start, end);
  const updated = section.replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`);
  return cargoToml.slice(0, start) + updated + cargoToml.slice(end);
}

function tauriVersion(text) {
  const version = text.match(/"version": "([^"]+)"/);
  if (!version) throw new Error("src-tauri/tauri.conf.json has no version");
  return version[1];
}

function withTauriVersion(text, version) {
  const current = tauriVersion(text);
  if (current === version) return text;
  return text.replace(`"version": "${current}"`, `"version": "${version}"`);
}

function lockVersions(text, names) {
  const versions = new Map();
  let name = null;
  for (const line of text.split("\n")) {
    if (line === "[[package]]") {
      name = null;
      continue;
    }
    const found = line.match(/^name = "([^"]+)"$/);
    if (found) {
      name = found[1];
      continue;
    }
    if (name && names.includes(name)) {
      const version = line.match(/^version = "([^"]+)"$/);
      if (version) {
        versions.set(name, version[1]);
        name = null;
      }
    }
  }
  return versions;
}

function withLockVersions(text, names, version) {
  const lines = text.split("\n");
  let name = null;
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index] === "[[package]]") {
      name = null;
      continue;
    }
    const found = lines[index].match(/^name = "([^"]+)"$/);
    if (found) {
      name = found[1];
      continue;
    }
    if (name && names.includes(name) && /^version = "[^"]+"$/.test(lines[index])) {
      lines[index] = `version = "${version}"`;
      name = null;
    }
  }
  return lines.join("\n");
}

function locations(version, names) {
  const cargoToml = read("Cargo.toml");
  const tauri = read("src-tauri/tauri.conf.json");
  const lock = read("Cargo.lock");
  const locked = lockVersions(lock, names);
  const rows = [
    ["Cargo.toml", workspaceVersion(cargoToml)],
    ["src-tauri/tauri.conf.json", tauriVersion(tauri)],
  ];
  for (const name of names) rows.push([`Cargo.lock ${name}`, locked.get(name)]);
  return rows.map(([file, found]) => ({ file, found, version }));
}

const command = process.argv[2] ?? "sync";
if (process.argv.length > 3 || (command !== "sync" && command !== "check")) {
  console.error("usage: node scripts/sync-app-version.mjs [sync|check]");
  process.exit(1);
}

const version = packageVersion();
const cargoToml = read("Cargo.toml");
const names = inheritedPackageNames(cargoToml);

if (command === "check") {
  const drifted = locations(version, names).filter((row) => row.found !== version);
  if (drifted.length === 0) process.exit(0);
  for (const row of drifted) {
    console.error(`${row.file} is ${row.found ?? "missing"}, package.json is ${version}`);
  }
  process.exit(1);
}

const nextCargo = withWorkspaceVersion(cargoToml, version);
if (nextCargo !== cargoToml) write("Cargo.toml", nextCargo);

const tauriFile = "src-tauri/tauri.conf.json";
const tauri = read(tauriFile);
const nextTauri = withTauriVersion(tauri, version);
if (nextTauri !== tauri) write(tauriFile, nextTauri);

const lockFile = "Cargo.lock";
const lock = read(lockFile);
const nextLock = withLockVersions(lock, names, version);
if (nextLock !== lock) write(lockFile, nextLock);

const missing = [...lockVersions(nextLock, names).entries()].filter(
  ([, found]) => found !== version,
);
if (missing.length > 0) {
  for (const [name] of missing) console.error(`Cargo.lock has no ${name} at ${version}`);
  process.exit(1);
}
