const fs = require("node:fs");
const path = require("node:path");

const mockScriptPath = path.join(__dirname, "tauri-mock.js");
const soundsDir = path.join(__dirname, "..", "sounds");

function loadPacks() {
  return fs
    .readdirSync(soundsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const pack = JSON.parse(
        fs.readFileSync(path.join(soundsDir, entry.name, "pack.json"), "utf8"),
      );
      return {
        id: pack.id,
        name: pack.name,
        description: pack.description ?? null,
        author: pack.author,
        license: pack.license,
        source: pack.source ?? null,
      };
    })
    .toSorted((a, b) => {
      if (a.id === "mx-blue") return -1;
      if (b.id === "mx-blue") return 1;
      return a.name.localeCompare(b.name);
    });
}

function mockOptions(overrides = {}) {
  const packs = overrides.packs ?? loadPacks();
  return {
    platform: "linux",
    pack: packs[0]?.id ?? "mx-blue",
    paused: false,
    island: true,
    islandWidth: 360,
    islandStyle: "classic",
    volume: 0.6,
    autostart: false,
    locale: "zh-CN",
    localePreference: "zh-CN",
    windowLabel: "main",
    ...overrides,
    packs,
  };
}

async function injectTauriMock(page, overrides = {}) {
  const options = mockOptions(overrides);
  await page.addInitScript((mock) => {
    window.__BOARDBEAT_TAURI_MOCK__ = mock;
  }, options);
  await page.addInitScript({ path: mockScriptPath });
  return options;
}

module.exports = {
  injectTauriMock,
  loadPacks,
  mockOptions,
  mockScriptPath,
};
