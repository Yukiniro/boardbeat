const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { injectTauriMock } = require("./tauri-mock.cjs");

const url = process.env.BOARDBEAT_TEST_URL ?? "http://127.0.0.1:5391";
const shotDir = process.env.BOARDBEAT_FROST_SHOTS ?? path.join("out", "frost-ui");

const solidLight = "rgb(251, 252, 255)";
const solidDark = "rgb(20, 23, 31)";
const fillLight = "rgba(247, 249, 252, 0.92)";
const raisedLight = "rgba(247, 249, 252, 0.96)";
const fillDark = "rgba(26, 30, 40, 0.9)";
const raisedDark = "rgba(26, 30, 40, 0.95)";

async function open(browser, { viewport, theme, media, file = "", ...mock }) {
  const context = await browser.newContext({ viewport, colorScheme: "light" });
  const page = await context.newPage();
  if (theme) {
    await page.addInitScript((value) => localStorage.setItem("boardbeat.theme", value), theme);
  }
  if (media?.contrast) await page.emulateMedia({ contrast: media.contrast });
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

async function openTray(browser, options) {
  const page = await open(browser, {
    viewport: { width: 574, height: 480 },
    file: "tray.html",
    windowLabel: "tray",
    ...options,
  });
  await page.evaluate(() => window.__boardbeatMock.emit("tray-open", { x: 200, y: 20 }));
  await page.locator("main.tray-panel").waitFor();
  return page;
}

function surfaceCalls(page) {
  return page.evaluate(() =>
    window.__boardbeatMock.calls
      .filter(({ cmd }) => cmd === "set_window_surface")
      .map(({ args }) => args),
  );
}

async function lastSurface(page) {
  return (await surfaceCalls(page)).at(-1);
}

function style(locator, property) {
  return locator.evaluate((element, name) => getComputedStyle(element)[name], property);
}

function frosted(page) {
  return page.evaluate(() => document.documentElement.dataset.surface === "frost");
}

async function shot(page, name, locator = page) {
  fs.mkdirSync(shotDir, { recursive: true });
  await locator.screenshot({ path: path.join(shotDir, name), omitBackground: true });
}

async function checkMain(browser) {
  const wide = { width: 1024, height: 448 };
  const narrow = { width: 380, height: 448 };

  const solid = await open(browser, { viewport: wide });
  await solid.getByRole("toolbar").waitFor();
  assert.deepEqual(await lastSurface(solid), { dark: false, reduced: false, cards: [] });
  assert.equal(await frosted(solid), false);
  assert.equal(await style(solid.locator("body"), "backgroundColor"), solidLight);
  await solid.getByRole("button", { name: "设置", exact: true }).click();
  const solidSheet = solid.locator(".settings-sheet");
  await solidSheet.waitFor();
  assert.equal(await style(solidSheet, "backgroundColor"), solidLight);
  assert.equal(await style(solidSheet, "backdropFilter"), "none");
  await shot(solid, "main-solid-sheet-1024.png");
  await solid.context().close();

  const frost = await open(browser, { viewport: wide, frost: true });
  await frost.getByRole("toolbar").waitFor();
  await frost.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  assert.equal(await style(frost.locator("body"), "backgroundColor"), fillLight);
  assert.equal(
    await style(frost.locator(".volume-control"), "backgroundColor"),
    "rgba(238, 241, 246, 0.88)",
  );
  await shot(frost, "main-frost-light-1024.png");
  await frost.getByRole("button", { name: /键盘配列/ }).click();
  const menu = frost.getByRole("menu");
  await menu.waitFor();
  assert.equal(await style(menu, "backgroundColor"), raisedLight);
  assert.equal(await style(menu, "backdropFilter"), "blur(20px)");
  await shot(frost, "main-frost-menu-1024.png");
  await frost.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  await frost.getByRole("button", { name: "设置", exact: true }).click();
  const sheet = frost.locator(".settings-sheet");
  await sheet.waitFor();
  assert.equal(await style(sheet, "backgroundColor"), raisedLight);
  assert.equal(await style(sheet, "backdropFilter"), "blur(20px)");
  await frost.waitForTimeout(300);
  await shot(frost, "main-frost-sheet-1024.png");
  await frost.context().close();

  const narrowFrost = await open(browser, { viewport: narrow, frost: true });
  await narrowFrost.getByRole("toolbar").waitFor();
  await narrowFrost.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  await narrowFrost.getByRole("button", { name: "设置", exact: true }).click();
  const narrowSheet = narrowFrost.locator(".settings-sheet");
  await narrowSheet.waitFor();
  assert.equal(await style(narrowSheet, "backgroundColor"), solidLight);
  await narrowFrost.waitForTimeout(300);
  await shot(narrowFrost, "main-frost-sheet-380.png");
  await narrowFrost.context().close();

  const details = await open(browser, {
    viewport: wide,
    frost: true,
    input: { state: "needsPermission" },
  });
  await details.getByRole("button", { name: /查看详情/ }).click();
  const dialog = details.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(await style(dialog, "backgroundColor"), raisedLight);
  const alert = dialog.locator('[data-slot="alert"]').first();
  assert.equal(await style(alert, "backgroundColor"), solidLight);
  await details.waitForTimeout(300);
  await shot(details, "main-frost-details-1024.png");
  await details.context().close();

  const dark = await open(browser, { viewport: wide, frost: true, theme: "dark" });
  await dark.getByRole("toolbar").waitFor();
  await dark.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  assert.equal((await lastSurface(dark)).dark, true);
  assert.equal(await style(dark.locator("body"), "backgroundColor"), fillDark);
  await shot(dark, "main-frost-dark-1024.png");
  await dark.context().close();

  for (const media of [{ contrast: "more" }, { transparency: "reduce" }]) {
    const reduced = await open(browser, { viewport: wide, frost: true, media });
    await reduced.getByRole("toolbar").waitFor();
    assert.equal((await lastSurface(reduced)).reduced, true);
    assert.equal(await frosted(reduced), false);
    assert.equal(await style(reduced.locator("body"), "backgroundColor"), solidLight);
    await reduced.context().close();
  }
}

async function checkTray(browser) {
  const frost = await openTray(browser, { frost: true });
  const panel = frost.locator("main.tray-panel");
  await frost.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  let surface = await lastSurface(frost);
  assert.equal(surface.cards.length, 1);
  const box = await panel.boundingBox();
  assert.deepEqual(surface.cards[0], { ...box, radius: 17 });
  assert.equal(await style(panel, "backgroundColor"), fillLight);
  assert.equal(
    await style(panel, "fontFamily").then((font) => font.startsWith('"Geist Variable"')),
    true,
  );

  await frost.getByRole("button", { name: /音色/ }).hover();
  const packs = frost.locator("#packs");
  await packs.waitFor();
  await frost.waitForFunction(() =>
    window.__boardbeatMock.calls.some(
      ({ cmd, args }) => cmd === "set_window_surface" && args.cards?.length === 2,
    ),
  );
  surface = await lastSurface(frost);
  assert.equal(surface.cards[1].radius, 15);
  assert.deepEqual(surface.cards[1], { ...(await packs.boundingBox()), radius: 15 });
  assert.equal(await style(packs, "backgroundColor"), raisedLight);
  await shot(frost, "tray-frost-light.png");

  await frost.keyboard.press("Escape");
  await packs.waitFor({ state: "detached" });
  await frost.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  assert.deepEqual((await lastSurface(frost)).cards, []);
  await frost.context().close();

  for (const media of [{ contrast: "more" }, { transparency: "reduce" }]) {
    const reduced = await openTray(browser, { frost: true, media });
    await reduced.getByRole("button", { name: /音色/ }).hover();
    await reduced.locator("#packs").waitFor();
    assert.equal(await frosted(reduced), false);
    assert.equal((await lastSurface(reduced)).reduced, true);
    assert.equal(await style(reduced.locator("main.tray-panel"), "backgroundColor"), solidLight);
    assert.equal(await style(reduced.locator("#packs"), "backgroundColor"), solidLight);
    if (media.transparency) await shot(reduced, "tray-reduced-light.png");
    await reduced.context().close();
  }

  const dark = await openTray(browser, { frost: true, theme: "dark" });
  await dark.waitForFunction(() => document.documentElement.dataset.surface === "frost");
  assert.equal((await lastSurface(dark)).dark, true);
  await dark.getByRole("button", { name: /音色/ }).hover();
  await dark.locator("#packs").waitFor();
  assert.equal(await style(dark.locator("main.tray-panel"), "backgroundColor"), fillDark);
  assert.equal(await style(dark.locator("#packs"), "backgroundColor"), raisedDark);
  await shot(dark, "tray-frost-dark.png");
  await dark.context().close();

  const solid = await openTray(browser, { theme: "dark" });
  assert.equal(await style(solid.locator("main.tray-panel"), "backgroundColor"), solidDark);
  await solid.context().close();
}

async function checkThemeSync(browser) {
  const context = await browser.newContext({ viewport: { width: 574, height: 480 } });
  const tray = await context.newPage();
  await injectTauriMock(tray, { platform: "macos", windowLabel: "tray", frost: true });
  await tray.goto(`${url}/tray.html`);
  await tray.evaluate(() => window.__boardbeatMock.emit("tray-open", { x: 200, y: 20 }));
  await tray.locator("main.tray-panel").waitFor();
  assert.equal(
    await tray.evaluate(() => document.documentElement.classList.contains("dark")),
    false,
  );

  const main = await context.newPage();
  await injectTauriMock(main, { platform: "macos", frost: true });
  await main.goto(url);
  await main.getByRole("toolbar").waitFor();
  await main.evaluate(() => localStorage.setItem("boardbeat.theme", "dark"));
  await tray.waitForFunction(() => document.documentElement.classList.contains("dark"));
  assert.equal((await lastSurface(tray)).dark, true);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await checkMain(browser);
    await checkTray(browser);
    await checkThemeSync(browser);
    console.log("frost UI OK");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
