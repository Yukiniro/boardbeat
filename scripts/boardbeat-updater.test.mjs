import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertReleaseAllowed,
  assertSecrets,
  buildManifest,
  updaterOverlay,
  validateManifest,
} from "./boardbeat-updater.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tauri = path.join(repo, "node_modules", ".bin", "tauri");
const version = "1.2.3";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    cwd: options.cwd ?? repo,
    env: options.env ?? process.env,
  });
}

function makeKey(dir) {
  const key = path.join(dir, "boardbeat.key");
  const generated = run(tauri, ["signer", "generate", "--ci", "-p", "", "-w", key]);
  assert.equal(generated.status, 0, generated.stderr);
  return { key, pubkey: readFileSync(`${key}.pub`, "utf8").trim() };
}

function sign(file, key, signedVersion) {
  const signed = run(tauri, [
    "signer",
    "sign",
    "-f",
    key,
    "-p",
    "",
    "--app-version",
    signedVersion,
    file,
  ]);
  assert.equal(signed.status, 0, signed.stderr);
}

function writeRelease(dir, key, signedVersion = version) {
  const files = {
    [`BoardBeat_${version}_aarch64.app.tar.gz`]: "arm-package",
    [`BoardBeat_${version}_x64.app.tar.gz`]: "intel-package",
    [`BoardBeat_${version}_x64-setup.exe`]: "windows-package",
    [`BoardBeat_${version}_aarch64.dmg`]: "arm-dmg",
    [`BoardBeat_${version}_x64.dmg`]: "intel-dmg",
  };
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(dir, name);
    writeFileSync(file, body);
    if (!name.endsWith(".dmg")) sign(file, key, signedVersion);
  }
}

test("builds one latest.json for the three signed targets", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-updater-"));
  try {
    const { key, pubkey } = makeKey(dir);
    const assets = path.join(dir, "assets");
    mkdirSync(assets);
    writeRelease(assets, key);
    const manifest = buildManifest({ version, dir: assets, pubkey, notes: "notes" });
    assert.equal(manifest.version, version);
    assert.deepEqual(Object.keys(manifest.platforms).toSorted(), [
      "darwin-aarch64",
      "darwin-x86_64",
      "windows-x86_64",
    ]);
    assert.equal(
      manifest.platforms["darwin-aarch64"].url,
      "https://github.com/Yukiniro/boardbeat/releases/download/v1.2.3/BoardBeat_1.2.3_aarch64.app.tar.gz",
    );
    assert.equal(
      manifest.platforms["darwin-x86_64"].url,
      "https://github.com/Yukiniro/boardbeat/releases/download/v1.2.3/BoardBeat_1.2.3_x64.app.tar.gz",
    );
    assert.equal(
      manifest.platforms["windows-x86_64"].url,
      "https://github.com/Yukiniro/boardbeat/releases/download/v1.2.3/BoardBeat_1.2.3_x64-setup.exe",
    );
    for (const platform of Object.values(manifest.platforms)) {
      assert.match(platform.signature, /^[A-Za-z0-9+/]+=*$/);
      assert.equal(platform.signature.endsWith(".sig"), false);
    }
    validateManifest(manifest, { version, dir: assets, pubkey });
    const other = mkdtempSync(path.join(dir, "other-"));
    assert.throws(
      () => buildManifest({ version, dir: assets, pubkey: makeKey(other).pubkey }),
      /signature key/,
    );
    writeFileSync(path.join(assets, "extra"), "unexpected");
    assert.throws(() => buildManifest({ version, dir: assets, pubkey }), /unexpected BoardBeat/);
    rmSync(path.join(assets, "extra"));
    writeFileSync(path.join(assets, `BoardBeat_${version}_x64-setup.exe`), "corrupted");
    assert.throws(
      () => buildManifest({ version, dir: assets, pubkey }),
      /signature does not match/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects a missing architecture, wrong version, bad signature, and signature path", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-updater-"));
  try {
    const { key, pubkey } = makeKey(dir);
    const assets = path.join(dir, "assets");
    mkdirSync(assets);
    writeRelease(assets, key);
    const manifest = buildManifest({ version, dir: assets, pubkey });

    rmSync(path.join(assets, `BoardBeat_${version}_x64.app.tar.gz`));
    assert.throws(
      () => buildManifest({ version, dir: assets, pubkey }),
      /missing BoardBeat_1\.2\.3_x64\.app\.tar\.gz/,
    );
    writeFileSync(path.join(assets, `BoardBeat_${version}_x64.app.tar.gz`), "intel-package");
    sign(path.join(assets, `BoardBeat_${version}_x64.app.tar.gz`), key, version);

    assert.throws(
      () => validateManifest({ ...manifest, version: "9.9.9" }, { version, dir: assets, pubkey }),
      /version 9\.9\.9 does not match 1\.2\.3/,
    );

    const swapped = structuredClone(manifest);
    swapped.platforms["darwin-aarch64"].url =
      "https://github.com/Yukiniro/boardbeat/releases/download/v1.2.3/BoardBeat_1.2.3_x64.app.tar.gz";
    assert.throws(
      () => validateManifest(swapped, { version, dir: assets, pubkey }),
      /darwin-aarch64 url does not match/,
    );

    const bad = structuredClone(manifest);
    bad.platforms["windows-x86_64"].signature = manifest.platforms["darwin-aarch64"].signature;
    assert.throws(
      () => validateManifest(bad, { version, dir: assets, pubkey }),
      /signature does not match the package/,
    );

    const pathSignature = structuredClone(manifest);
    pathSignature.platforms["darwin-x86_64"].signature = `BoardBeat_${version}_x64.app.tar.gz.sig`;
    assert.throws(
      () => validateManifest(pathSignature, { version, dir: assets, pubkey }),
      /signature is a path/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects a signature for another version", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-updater-"));
  try {
    const { key, pubkey } = makeKey(dir);
    const assets = path.join(dir, "assets");
    mkdirSync(assets);
    writeRelease(assets, key, "1.2.2");
    assert.throws(
      () => buildManifest({ version, dir: assets, pubkey }),
      /signature version 1\.2\.2/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses a missing key, a published release, and a repeated latest.json", () => {
  assert.throws(
    () => assertSecrets({ publicKey: "", privateKey: "secret" }),
    /PUBLIC_KEY is missing/,
  );
  assert.throws(
    () => assertSecrets({ publicKey: "abc", privateKey: "" }),
    /PRIVATE_KEY is missing/,
  );
  assert.throws(
    () =>
      assertReleaseAllowed({
        tag: "v1.2.3",
        version: "1.2.3",
        releases: [{ tag_name: "v1.2.3", draft: false, assets: [] }],
      }),
    /already published/,
  );
  assert.throws(
    () =>
      assertReleaseAllowed({
        tag: "v1.2.3",
        version: "1.2.3",
        releases: [{ tag_name: "v1.2.3", draft: true, assets: [{ name: "latest.json" }] }],
      }),
    /already has latest.json/,
  );
  assert.throws(() =>
    assertReleaseAllowed({
      tag: "v1.2.3",
      version: "1.2.3",
      releases: [
        { tag_name: "v1.2.3", draft: true, assets: [{ name: "BoardBeat_1.2.3_x64.dmg" }] },
      ],
    }),
  );
});

test("release overlay enables signed updater artifacts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-updater-"));
  try {
    const { pubkey } = makeKey(dir);
    assert.deepEqual(updaterOverlay(pubkey), {
      bundle: { createUpdaterArtifacts: true },
      plugins: { updater: { pubkey } },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("preflight writes the release overlay and the gate refuses a published tag", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-updater-"));
  try {
    const { pubkey } = makeKey(dir);
    assert.throws(
      () => assertSecrets({ publicKey: pubkey, privateKey: "present" }),
      /PASSWORD is missing/,
    );
    const releases = path.join(dir, "releases.json");
    const overlay = path.join(dir, "overlay.json");

    const version = JSON.parse(
      readFileSync(path.join(repo, "src-tauri", "tauri.conf.json"), "utf8"),
    ).version;
    const env = {
      ...process.env,
      BOARDBEAT_UPDATER_PUBLIC_KEY: pubkey,
      TAURI_SIGNING_PRIVATE_KEY: "present",
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "present",
    };
    const ok = run(
      process.execPath,
      ["scripts/boardbeat-updater.mjs", "preflight", "--tag", `v${version}`, "--overlay", overlay],
      { env },
    );
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(JSON.parse(readFileSync(overlay, "utf8")), {
      bundle: { createUpdaterArtifacts: true },
      plugins: { updater: { pubkey } },
    });

    writeFileSync(
      releases,
      JSON.stringify([{ tag_name: `v${version}`, draft: false, assets: [] }]),
    );
    const blocked = run(
      process.execPath,
      [
        "scripts/boardbeat-updater.mjs",
        "gate",
        "--tag",
        `v${version}`,
        "--releases",
        releases,
        "--overlay",
        overlay,
      ],
      { env },
    );
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /already published/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "a signed Intel executable cannot be staged as an Apple Silicon archive",
  { skip: process.platform === "win32" },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), "boardbeat-cpu-"));
    try {
      const binary = "BoardBeat.app/Contents/MacOS/boardbeat";
      mkdirSync(path.dirname(path.join(dir, binary)), { recursive: true });
      // A thin x86_64 Mach-O header is enough for file(1).
      writeFileSync(
        path.join(dir, binary),
        Buffer.from("cffaedfe07000001030000000200000000000000000000000000000000000000", "hex"),
      );
      const file = path.join(dir, `BoardBeat_${version}_aarch64.app.tar.gz`);
      const tar = run("tar", ["-czf", file, "-C", dir, binary]);
      assert.equal(tar.status, 0, tar.stderr);
      const { key } = makeKey(dir);
      sign(file, key, version);
      const result = run("bash", ["-x", "scripts/check-packages.sh", dir, version]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /arm64/);
      assert.doesNotMatch(result.stderr, /BoardBeat_1.2.3_x64/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
