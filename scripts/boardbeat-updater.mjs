import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO = "Yukiniro/boardbeat";
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const PLATFORMS = [
  {
    key: "darwin-aarch64",
    file: (version) => `BoardBeat_${version}_aarch64.app.tar.gz`,
  },
  {
    key: "darwin-x86_64",
    file: (version) => `BoardBeat_${version}_x64.app.tar.gz`,
  },
  {
    key: "windows-x86_64",
    file: (version) => `BoardBeat_${version}_x64-setup.exe`,
  },
];

export function manualPackages(version) {
  return [`BoardBeat_${version}_aarch64.dmg`, `BoardBeat_${version}_x64.dmg`];
}

function fail(message) {
  throw new Error(message);
}

function decodeBase64(value, label) {
  const text = value.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) {
    fail(`${label} is not base64`);
  }
  return Buffer.from(text, "base64");
}

function publicKeyBytes(pubkey) {
  const decoded = decodeBase64(pubkey, "public key").toString("utf8");
  const lines = decoded.trim().split(/\r?\n/);
  if (lines.length < 2 || !lines[0].startsWith("untrusted comment:")) {
    fail("public key is not a Tauri minisign public key");
  }
  const raw = Buffer.from(lines[1], "base64");
  if (raw.length !== 42) fail("public key has the wrong length");
  const algorithm = raw.subarray(0, 2).toString("utf8");
  if (algorithm !== "Ed" && algorithm !== "ED") fail("public key algorithm is unsupported");
  return { keyId: raw.subarray(2, 10), key: raw.subarray(10, 42) };
}

function signatureText(signature) {
  const text = signature.trim();
  if (text.length === 0) fail("signature is empty");
  if (
    text.endsWith(".sig") ||
    text.includes("\\") ||
    text.startsWith("./") ||
    text.startsWith("../")
  ) {
    fail("signature is a path");
  }
  const decoded = decodeBase64(text, "signature").toString("utf8");
  const lines = decoded.trim().split(/\r?\n/);
  if (lines.length < 4 || !lines[0].startsWith("untrusted comment:")) {
    fail("signature is not a Tauri minisign signature");
  }
  if (!lines[2].startsWith("trusted comment: ")) fail("signature is missing a trusted comment");
  return { text, lines };
}

function ed25519Key(raw) {
  return createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]),
    format: "der",
    type: "spki",
  });
}

export function verifySignature(bytes, signature, pubkey, version) {
  const publicKey = publicKeyBytes(pubkey);
  const parsed = signatureText(signature);
  const packet = Buffer.from(parsed.lines[1], "base64");
  const globalSignature = Buffer.from(parsed.lines[3], "base64");
  if (packet.length !== 74 || globalSignature.length !== 64) fail("signature has the wrong length");
  const algorithm = packet.subarray(0, 2).toString("utf8");
  if (algorithm !== "Ed" && algorithm !== "ED") fail("signature algorithm is unsupported");
  if (!packet.subarray(2, 10).equals(publicKey.keyId))
    fail("signature key does not match the public key");
  const signed = packet.subarray(10);
  const message = algorithm === "ED" ? createHash("blake2b512").update(bytes).digest() : bytes;
  const key = ed25519Key(publicKey.key);
  if (!verify(null, message, key, signed)) fail("signature does not match the package");
  const trusted = parsed.lines[2].slice("trusted comment: ".length);
  const globalMessage = Buffer.concat([signed, Buffer.from(trusted)]);
  if (!verify(null, globalMessage, key, globalSignature))
    fail("signature trusted comment is invalid");
  const signedVersion = trusted
    .split("\t")
    .find((field) => field.startsWith("version:"))
    ?.slice("version:".length);
  if (!signedVersion) fail("signature does not record a version");
  if (signedVersion.replace(/^v/, "") !== version) {
    fail(`signature version ${signedVersion} does not match ${version}`);
  }
  return parsed.text;
}

function walk(dir, found = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, found);
    else found.push(full);
  }
  return found;
}

function findNamed(files, name) {
  const matches = files.filter((file) => path.basename(file) === name);
  if (matches.length === 0) fail(`missing ${name}`);
  if (matches.length > 1) fail(`duplicate ${name}`);
  return matches[0];
}

export function releaseUrl(version, filename) {
  return `https://github.com/${REPO}/releases/download/v${version}/${filename}`;
}

export function buildManifest({
  version,
  dir,
  pubkey,
  notes = "",
  pubDate = new Date().toISOString(),
}) {
  if (!VERSION.test(version)) fail(`version ${version} is not X.Y.Z`);
  publicKeyBytes(pubkey);
  const files = walk(dir);
  for (const name of manualPackages(version)) {
    if (!statSync(findNamed(files, name)).size) fail(`empty ${name}`);
  }
  const platforms = {};
  for (const platform of PLATFORMS) {
    const filename = platform.file(version);
    const packagePath = findNamed(files, filename);
    const signaturePath = findNamed(files, `${filename}.sig`);
    const signature = verifySignature(
      readFileSync(packagePath),
      readFileSync(signaturePath, "utf8"),
      pubkey,
      version,
    );
    platforms[platform.key] = {
      signature,
      url: releaseUrl(version, filename),
    };
  }
  if (files.length !== 8) fail("unexpected BoardBeat release files");
  return { version, notes, pub_date: pubDate, platforms };
}

export function validateManifest(manifest, { version, dir, pubkey }) {
  if (!manifest || typeof manifest !== "object") fail("latest.json is not an object");
  if (manifest.version !== version)
    fail(`latest.json version ${manifest.version} does not match ${version}`);
  if (!manifest.platforms || typeof manifest.platforms !== "object")
    fail("latest.json is missing platforms");
  const keys = Object.keys(manifest.platforms).toSorted();
  const expected = PLATFORMS.map((platform) => platform.key).toSorted();
  if (keys.join(",") !== expected.join(","))
    fail("latest.json platforms are incomplete or unexpected");
  const files = walk(dir);
  for (const platform of PLATFORMS) {
    const filename = platform.file(version);
    const entry = manifest.platforms[platform.key];
    if (!entry || typeof entry.url !== "string" || typeof entry.signature !== "string") {
      fail(`${platform.key} is missing a url or signature`);
    }
    if (entry.url !== releaseUrl(version, filename)) {
      fail(`${platform.key} url does not match ${filename}`);
    }
    verifySignature(readFileSync(findNamed(files, filename)), entry.signature, pubkey, version);
  }
}

export function updaterOverlay(pubkey) {
  publicKeyBytes(pubkey);
  return {
    bundle: { createUpdaterArtifacts: true },
    plugins: { updater: { pubkey: pubkey.trim() } },
  };
}

export function assertReleaseAllowed({ tag, version, releases }) {
  if (tag !== `v${version}`) fail(`tag ${tag} does not match version ${version}`);
  if (!Array.isArray(releases)) fail("release list is missing");
  for (const release of releases) {
    if (release?.tag_name !== tag) continue;
    if (release.draft !== true) fail(`release ${tag} is already published`);
    const assets = Array.isArray(release.assets) ? release.assets : [];
    if (assets.some((asset) => asset?.name === "latest.json"))
      fail(`release ${tag} already has latest.json`);
    fail(`release ${tag} already has a draft; inspect it before retrying`);
  }
}

export function assertSecrets({ publicKey, privateKey, password }) {
  if (!publicKey || publicKey.trim() === "") fail("BOARDBEAT_UPDATER_PUBLIC_KEY is missing");
  if (!privateKey || privateKey.trim() === "") fail("BOARDBEAT_UPDATER_PRIVATE_KEY is missing");
  if (!password) fail("BOARDBEAT_UPDATER_PRIVATE_KEY_PASSWORD is missing");
  publicKeyBytes(publicKey);
}

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) fail(`${name} needs a value`);
  return value;
}

function readVersion() {
  const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  if (typeof config.version !== "string" || !VERSION.test(config.version)) {
    fail("tauri.conf.json version is not X.Y.Z");
  }
  return config.version;
}

function readReleases(file) {
  const releases = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(releases)) fail("release list is missing");
  return releases.flat();
}

function main() {
  const command = process.argv[2];
  if (command === "preflight") {
    const version = readVersion();
    const tag = arg("--tag");
    assertSecrets({
      publicKey: process.env.BOARDBEAT_UPDATER_PUBLIC_KEY ?? "",
      privateKey: process.env.TAURI_SIGNING_PRIVATE_KEY ?? "",
      password: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD,
    });
    assertReleaseAllowed({ tag, version, releases: [] });
    const overlayPath = arg("--overlay");
    mkdirSync(path.dirname(overlayPath), { recursive: true });
    writeFileSync(
      overlayPath,
      `${JSON.stringify(updaterOverlay(process.env.BOARDBEAT_UPDATER_PUBLIC_KEY))}\n`,
    );
    process.stdout.write(`${version}\n`);
    return;
  }
  if (command === "manifest") {
    const version = arg("--version", readVersion());
    const notesFile = arg("--notes-file", "");
    const manifest = buildManifest({
      version,
      dir: arg("--dir"),
      pubkey: process.env.BOARDBEAT_UPDATER_PUBLIC_KEY ?? "",
      notes: notesFile ? readFileSync(notesFile, "utf8") : arg("--notes", ""),
    });
    const out = arg("--out");
    writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
    validateManifest(JSON.parse(readFileSync(out, "utf8")), {
      version,
      dir: arg("--dir"),
      pubkey: process.env.BOARDBEAT_UPDATER_PUBLIC_KEY,
    });
    return;
  }
  if (command === "gate") {
    const version = readVersion();
    assertReleaseAllowed({
      tag: arg("--tag"),
      version,
      releases: readReleases(arg("--releases")),
    });
    return;
  }
  fail("usage: boardbeat-updater.mjs preflight|manifest|gate");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "updater check failed");
    process.exit(1);
  }
}
