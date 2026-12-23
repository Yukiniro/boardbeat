const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { injectTauriMock } = require("./tauri-mock.cjs");

const url = process.env.BOARDBEAT_TEST_URL ?? "http://127.0.0.1:5391";
const shotDir = process.env.BOARDBEAT_ISLAND_SHOTS ?? path.join("out", "island-ui");

const generalRows = [
  "打字音效",
  "开机自动启动",
  "桌面组件",
  "桌面组件尺寸",
  "桌面组件样式",
  "外观",
  "语言",
];
const transparent = "rgba(0, 0, 0, 0)";
const solidLight = "rgb(251, 252, 255)";
const fillLight = "rgba(247, 249, 252, 0.92)";
const fillDark = "rgba(26, 30, 40, 0.9)";
const surfaceLight = "rgba(238, 241, 246, 0.88)";
const surfaceDark = "rgba(40, 46, 60, 0.88)";

async function open(browser, { viewport, theme, media, file = "", init, ...mock }) {
  const context = await browser.newContext({ viewport, colorScheme: "light" });
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  if (theme) {
    await page.addInitScript((value) => localStorage.setItem("boardbeat.theme", value), theme);
  }
  if (media?.transparency) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: media.transparency }],
    });
  }
  await injectTauriMock(page, { platform: "macos", ...mock });
  await page.goto(`${url}/${file}`);
  return page;
}

function calls(page, cmd) {
  return page.evaluate(
    (name) =>
      window.__boardbeatMock.calls.filter((call) => call.cmd === name).map(({ args }) => args),
    cmd,
  );
}

async function lastSurface(page) {
  return (await calls(page, "set_window_surface")).at(-1);
}

/** The window plugin wraps sizes and positions; find the numbers inside. */
function numbers(value, keys) {
  if (!value || typeof value !== "object") return null;
  if (keys.every((key) => typeof value[key] === "number")) {
    return Object.fromEntries(keys.map((key) => [key, value[key]]));
  }
  for (const child of Object.values(value)) {
    const found = numbers(child, keys);
    if (found) return found;
  }
  return null;
}

async function placement(page) {
  const size = (await calls(page, "plugin:window|set_size")).at(-1);
  const position = (await calls(page, "plugin:window|set_position")).at(-1);
  return { ...numbers(size, ["width", "height"]), ...numbers(position, ["x", "y"]) };
}

function style(locator, property) {
  return locator.evaluate((element, name) => getComputedStyle(element)[name], property);
}

async function shot(page, name, locator = page) {
  fs.mkdirSync(shotDir, { recursive: true });
  await locator.screenshot({ path: path.join(shotDir, name), omitBackground: true });
}

async function openSheet(page) {
  await page.getByRole("toolbar").waitFor();
  await page.locator(".settings-entry").click();
  const sheet = page.locator(".settings-sheet");
  await sheet.waitFor();
  await page.waitForTimeout(300);
  return sheet;
}

function sizeAt(sheet, size) {
  return sheet.locator(`[role="slider"][aria-valuenow="${size}"]`).waitFor();
}

function rowLabels(sheet) {
  return sheet
    .locator("section")
    .first()
    .evaluate((section) =>
      [...section.querySelector(":scope > div").children].map(
        (row) => row.firstElementChild.textContent,
      ),
    );
}

async function checkSettings(browser) {
  const page = await open(browser, { viewport: { width: 1024, height: 560 } });
  let sheet = await openSheet(page);
  assert.deepEqual(await rowLabels(sheet), generalRows);
  const slider = sheet.getByRole("slider", { name: "桌面组件尺寸" });
  const select = sheet.getByRole("combobox", { name: "桌面组件样式" });
  assert.equal(await slider.getAttribute("aria-valuemin"), "0");
  assert.equal(await slider.getAttribute("aria-valuemax"), "100");
  assert.equal(await slider.getAttribute("aria-valuenow"), "50");
  // Only the slider: no pixel size next to it.
  const sizeRow = slider.locator("xpath=ancestor::label");
  assert.equal(await sizeRow.textContent(), "桌面组件尺寸");
  assert.equal(await select.inputValue(), "classic");
  assert.deepEqual(await select.locator("option").allTextContents(), ["经典", "毛玻璃"]);
  await shot(page, "settings-light.png", sheet);

  await slider.focus();
  await page.keyboard.press("Home");
  await sizeAt(sheet, 0);
  for (const size of [1, 2, 3]) {
    await page.keyboard.press("ArrowRight");
    await sizeAt(sheet, size);
  }
  await page.keyboard.press("End");
  await sizeAt(sheet, 100);
  await page.keyboard.press("PageDown");
  await sizeAt(sheet, 90);
  assert.deepEqual(
    (await calls(page, "set_island_size")).map(({ size }) => size),
    [0, 1, 2, 3, 100, 90],
  );

  const track = await sheet.locator('[data-slot="slider-track"]').boundingBox();
  const thumb = await slider.boundingBox();
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.4, track.y + track.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const dragged = Number(await slider.getAttribute("aria-valuenow"));
  assert.ok(dragged >= 35 && dragged <= 45, `dragged to ${dragged}`);
  assert.equal((await calls(page, "set_island_size")).at(-1).size, dragged);

  await select.selectOption("frost");
  assert.deepEqual(await calls(page, "set_island_style"), [{ style: "frost" }]);
  assert.equal(await select.inputValue(), "frost");

  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  sheet = await openSheet(page);
  await sizeAt(sheet, dragged);
  assert.equal(await sheet.getByRole("combobox", { name: "桌面组件样式" }).inputValue(), "frost");

  await sheet.getByRole("switch", { name: "桌面组件" }).click();
  await sheet.locator('[data-slot="slider"][data-disabled]').waitFor();
  assert.equal(await select.isDisabled(), true);
  assert.deepEqual(await rowLabels(sheet), generalRows);
  const label = (text) => sheet.getByText(text, { exact: true });
  const muted = await style(label("桌面组件尺寸"), "color");
  assert.notEqual(muted, await style(label("桌面组件"), "color"));
  assert.equal(await style(label("桌面组件样式"), "color"), muted);
  await shot(page, "settings-widget-off.png", sheet);
  await sheet.getByRole("switch", { name: "桌面组件" }).click();
  await sheet.locator('[data-slot="slider"]:not([data-disabled])').waitFor();
  await page.context().close();

  const saved = await open(browser, {
    viewport: { width: 1024, height: 560 },
    islandSize: 83,
    islandStyle: "frost",
    theme: "dark",
  });
  sheet = await openSheet(saved);
  await sizeAt(sheet, 83);
  await shot(saved, "settings-dark.png", sheet);
  await saved.context().close();

  for (const [locale, name] of [
    ["en", "Widget size"],
    ["zh-TW", "桌面組件尺寸"],
  ]) {
    const narrow = await open(browser, {
      viewport: { width: 380, height: 560 },
      locale,
      localePreference: locale,
    });
    sheet = await openSheet(narrow);
    const row = sheet.getByRole("slider", { name }).locator("xpath=ancestor::label");
    const fits = await row.evaluate((element) => element.scrollWidth <= element.clientWidth);
    assert.equal(fits, true, `${locale} size row overflows`);
    await shot(narrow, `settings-${locale}-380.png`, sheet);
    await narrow.context().close();
  }
}

async function openIsland(browser, options = {}) {
  const page = await open(browser, {
    viewport: { width: 600, height: 140 },
    file: "island.html",
    windowLabel: "island",
    ...options,
  });
  await page.waitForFunction(() =>
    window.__boardbeatMock.calls.some(({ cmd }) => cmd === "get_status"),
  );
  return page;
}

function strike(page, ...codes) {
  return page.evaluate((list) => {
    for (const code of list) window.__boardbeatMock.emit("key-strike", code);
  }, codes);
}

function invoke(page, cmd, args) {
  return page.evaluate(
    ([name, values]) => window.__TAURI_INTERNALS__.invoke(name, values),
    [cmd, args],
  );
}

async function rowCenter(page) {
  return page.locator(".cap").evaluateAll((caps) => {
    const boxes = caps.map((cap) => cap.getBoundingClientRect());
    return (
      (Math.min(...boxes.map((box) => box.left)) + Math.max(...boxes.map((box) => box.right))) / 2
    );
  });
}

async function checkClassic(browser) {
  const page = await openIsland(browser);
  await strike(page, "ShiftLeft", "KeyB", "KeyE", "KeyA", "KeyT");
  const island = page.locator(".island");
  await island.waitFor();
  await page.waitForFunction(() =>
    window.__boardbeatMock.calls.some(({ cmd }) => cmd === "plugin:window|show"),
  );
  assert.deepEqual(await placement(page), { width: 360, height: 64, x: 780, y: 4 });
  assert.deepEqual(await island.boundingBox(), { x: 0, y: 0, width: 360, height: 64 });
  assert.equal(await page.locator(".island-plate").count(), 0);
  assert.equal(await style(page.locator(".cap").first(), "fontSize"), "13px");
  assert.equal(await style(page.locator("body"), "backgroundColor"), transparent);

  // The backend tells a widget that is up about a new size right away.
  await invoke(page, "set_island_size", { size: 100 });
  await page.waitForFunction(
    () => document.querySelector(".island")?.getBoundingClientRect().width === 540,
  );
  await page.waitForFunction(() =>
    window.__boardbeatMock.calls.some(
      ({ cmd, args }) =>
        cmd === "plugin:window|set_position" && JSON.stringify(args).includes("690"),
    ),
  );
  assert.deepEqual(await placement(page), { width: 540, height: 96, x: 690, y: 4 });
  assert.equal(await style(page.locator(".cap").first(), "fontSize"), "19.5px");
  assert.equal(await style(page.locator(".cap").first(), "height"), "36px");
  await page.waitForTimeout(250);
  assert.ok(Math.abs((await rowCenter(page)) - 270) < 3);
  assert.equal((await calls(page, "plugin:window|show")).length, 1);

  await invoke(page, "set_island_size", { size: 0 });
  await page.waitForFunction(
    () => document.querySelector(".island")?.getBoundingClientRect().width === 270,
  );
  assert.equal(await style(page.locator(".cap").first(), "fontSize"), "9.75px");
  await island.waitFor({ state: "detached", timeout: 3000 });
  assert.ok((await calls(page, "plugin:window|hide")).length > 0);
  assert.equal((await calls(page, "set_window_surface")).length, 0, "classic asked for a material");
  await page.context().close();

  const dark = await openIsland(browser, { theme: "dark" });
  await strike(dark, "KeyA");
  const cap = dark.locator(".cap");
  await cap.waitFor();
  await dark.waitForFunction(() => document.documentElement.classList.contains("dark"));
  assert.equal(await style(cap, "backgroundColor"), "rgb(255, 255, 255)");
  assert.equal(await style(cap, "color"), "rgb(30, 32, 37)");
  assert.equal(await style(dark.locator("body"), "backgroundColor"), transparent);
  assert.equal((await calls(dark, "set_window_surface")).length, 0);
  await dark.context().close();
}

async function checkFrost(browser) {
  const page = await openIsland(browser, { frost: true, islandStyle: "frost" });
  await strike(page, "KeyA");
  const plate = page.locator(".island-plate");
  await plate.waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  let surface = await lastSurface(page);
  assert.equal(surface.dark, false);
  assert.equal(surface.reduced, false);
  assert.deepEqual(surface.cards, [{ x: 157, y: 4, width: 46, height: 44, radius: 14 }]);
  assert.deepEqual(await plate.boundingBox(), { x: 157, y: 4, width: 46, height: 44 });
  assert.equal(await style(plate, "backgroundColor"), fillLight);
  assert.equal(await style(page.locator(".cap"), "backgroundColor"), surfaceLight);
  assert.equal(await style(page.locator("body"), "backgroundColor"), transparent);

  // The material grows with the plate as keys arrive.
  await strike(page, "KeyB", "KeyC");
  await page.waitForFunction(
    () =>
      window.__boardbeatMock.calls.filter(({ cmd }) => cmd === "set_window_surface").at(-1)?.args
        .cards[0]?.width === 108,
  );

  await invoke(page, "set_island_size", { size: 75 });
  await page.waitForFunction(
    () =>
      window.__boardbeatMock.calls.filter(({ cmd }) => cmd === "set_window_surface").at(-1)?.args
        .cards[0]?.radius === 17.5,
  );
  surface = await lastSurface(page);
  assert.deepEqual(surface.cards, [{ ...(await plate.boundingBox()), radius: 17.5 }]);
  assert.equal(surface.cards[0].y, 5);
  assert.equal(surface.cards[0].height, 55);
  assert.equal(surface.cards[0].x + surface.cards[0].width / 2, 225);
  assert.deepEqual(await placement(page), { width: 450, height: 80, x: 735, y: 4 });

  // Back to classic clears the material and stops asking for one.
  await invoke(page, "set_island_style", { style: "classic" });
  await plate.waitFor({ state: "detached" });
  assert.deepEqual((await lastSurface(page)).cards, []);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.surface), undefined);
  const asked = (await calls(page, "set_window_surface")).length;
  await strike(page, "KeyD");
  await page.waitForTimeout(150);
  assert.equal((await calls(page, "set_window_surface")).length, asked);
  assert.equal(await style(page.locator(".cap").first(), "backgroundColor"), "rgb(255, 255, 255)");

  await invoke(page, "set_island_style", { style: "frost" });
  await plate.waitFor();
  await page.waitForFunction(
    () =>
      window.__boardbeatMock.calls.filter(({ cmd }) => cmd === "set_window_surface").at(-1)?.args
        .cards.length === 1,
  );
  await page.locator(".island").waitFor({ state: "detached", timeout: 3000 });
  assert.deepEqual((await lastSurface(page)).cards, []);
  await page.context().close();

  const dark = await openIsland(browser, { frost: true, islandStyle: "frost", theme: "dark" });
  await strike(dark, "KeyA");
  await dark.locator(".island-plate").waitFor();
  await dark.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  assert.equal((await lastSurface(dark)).dark, true);
  assert.equal(await style(dark.locator(".island-plate"), "backgroundColor"), fillDark);
  assert.equal(await style(dark.locator(".cap"), "backgroundColor"), surfaceDark);
  await dark.context().close();

  // Reduced transparency, or no system material at all, falls back to solid.
  for (const options of [{ frost: true, media: { transparency: "reduce" } }, { frost: false }]) {
    const solid = await openIsland(browser, { islandStyle: "frost", ...options });
    await strike(solid, "KeyA");
    await solid.locator(".island-plate").waitFor();
    await solid.waitForFunction(() =>
      window.__boardbeatMock.calls.some(({ cmd }) => cmd === "set_window_surface"),
    );
    assert.equal((await lastSurface(solid)).reduced, Boolean(options.media));
    assert.equal(await solid.evaluate(() => document.documentElement.dataset.surface), undefined);
    assert.equal(await style(solid.locator(".island-plate"), "backgroundColor"), solidLight);
    assert.match(await style(solid.locator(".cap"), "backgroundColor"), /^rgb\(/);
    await solid.context().close();
  }
}

/** Animation frames on a fixed clock, so every shot catches the same moment. */
function fixedClock() {
  window.__t = 0;
  window.__frames = [];
  performance.now = () => window.__t;
  window.requestAnimationFrame = (frame) => window.__frames.push(frame);
  window.cancelAnimationFrame = () => {};
  Math.random = () => 0.5;
}

function runFrames(page, until) {
  return page.evaluate(async (end) => {
    while (window.__t < end) {
      window.__t += 16;
      for (const frame of window.__frames.splice(0)) frame(window.__t);
      await new Promise((resolve) => setTimeout(resolve));
    }
  }, until);
}

async function islandShot(browser, name, { size, width, keys, ...options }) {
  const page = await openIsland(browser, { islandSize: size, init: fixedClock, ...options });
  for (const [index, key] of keys.entries()) {
    await runFrames(page, index * 60);
    await strike(page, key);
    await page.waitForFunction(
      (count) => document.querySelectorAll(".cap").length === count,
      index + 1,
    );
  }
  await runFrames(page, keys.length * 60 + 250);
  const island = page.locator(".island");
  await page.waitForFunction(
    (target) => document.querySelector(".island")?.getBoundingClientRect().width === target,
    width,
  );
  await shot(page, name, island);
  await page.context().close();
}

async function shots(browser) {
  const keys = ["ShiftLeft", "KeyB", "KeyE", "KeyA", "KeyT", "Space"];
  for (const [size, width] of [
    [0, 270],
    [50, 360],
    [100, 540],
  ]) {
    await islandShot(browser, `island-classic-size-${size}.png`, { size, width, keys });
    await islandShot(browser, `island-frost-light-size-${size}.png`, {
      size,
      width,
      keys,
      frost: true,
      islandStyle: "frost",
    });
  }
  await islandShot(browser, "island-frost-dark-size-50.png", {
    size: 50,
    width: 360,
    keys,
    frost: true,
    islandStyle: "frost",
    theme: "dark",
  });
  await islandShot(browser, "island-frost-solid-size-50.png", {
    size: 50,
    width: 360,
    keys,
    islandStyle: "frost",
  });
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await checkSettings(browser);
    await checkClassic(browser);
    await checkFrost(browser);
    await shots(browser);
    console.log("island UI OK");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
