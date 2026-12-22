const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { injectTauriMock } = require("./tauri-mock.cjs");

const url = process.env.BOARDBEAT_TEST_URL ?? "http://127.0.0.1:5391";
const shotDir = process.env.BOARDBEAT_UPDATE_SHOTS ?? path.join("out", "update-ui");

const notes = "修复按键声音。\n改进桌面键帽显示。";

async function openApp(browser, viewport, overrides = {}) {
  const page = await browser.newPage({ viewport, colorScheme: "light" });
  await injectTauriMock(page, {
    platform: "macos",
    locale: "zh-CN",
    localePreference: "zh-CN",
    version: "0.3.1",
    update: { state: "idle" },
    ...overrides,
  });
  await page.goto(url);
  await page.getByRole("toolbar").waitFor();
  return page;
}

async function openSettings(page, name = "设置") {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: /关于|About|關於/ }).waitFor();
  return dialog;
}

async function shot(page, name) {
  fs.mkdirSync(shotDir, { recursive: true });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#settings-about").scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: path.join(shotDir, name) });
}

async function calls(page, cmd) {
  return page.evaluate(
    (name) => window.__boardbeatMock.calls.filter((call) => call.cmd === name),
    cmd,
  );
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const narrow = { width: 380, height: 448 };
    const wide = { width: 1024, height: 448 };

    const idle = await openApp(browser, narrow);
    let dialog = await openSettings(idle);
    await dialog.getByText("BoardBeat 0.3.1").waitFor();
    await dialog.getByRole("button", { name: "检查更新" }).waitFor();
    await shot(idle, "idle-zh-380.png");
    await idle.evaluate(() => {
      window.__boardbeatMock.status.update = { state: "checking" };
      window.__boardbeatMock.emit("boardbeat://update-changed");
    });
    await dialog.getByRole("status").getByText("正在检查更新").waitFor({ timeout: 500 });
    await idle.evaluate(() => {
      window.__boardbeatMock.status.update = { state: "idle" };
      window.__boardbeatMock.emit("boardbeat://update-changed");
    });
    await dialog.getByRole("button", { name: "检查更新" }).waitFor({ timeout: 500 });
    await dialog.getByRole("button", { name: "检查更新" }).click();
    await dialog.getByText("已是最新版本").waitFor();
    assert.equal((await calls(idle, "check_update")).length, 1);
    assert.equal((await calls(idle, "install_update")).length, 0);
    await idle.close();

    const available = await openApp(browser, narrow, {
      update: { state: "available", version: "0.4.0", notes, canInstall: true },
      afterCheck: { state: "available", version: "0.4.1", notes: "更新说明", canInstall: true },
    });
    dialog = await openSettings(available);
    await dialog.getByText("新版本 0.4.0").waitFor();
    assert.equal(await dialog.getByText("修复按键声音。").count(), 0);
    await shot(available, "available-zh-380.png");
    await dialog.getByRole("button", { name: "稍后" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await calls(available, "install_update")).length, 0);
    dialog = await openSettings(available);
    await dialog.getByRole("button", { name: "查看更新内容" }).click();
    const details = available.getByRole("dialog", { name: "更新内容" });
    await details.getByText("修复按键声音。").waitFor();
    await details.getByText("更新后音效会短暂停止。").waitFor();
    await details.screenshot({ path: path.join(shotDir, "notes-zh-380.png") });
    assert.equal((await calls(available, "open_update")).length, 0);
    assert.equal((await calls(available, "install_update")).length, 0);
    await available.keyboard.press("Escape");
    await details.waitFor({ state: "hidden" });
    await dialog.getByRole("button", { name: "查看更新内容" }).click();
    await details.getByRole("button", { name: "打开发布页" }).click();
    assert.equal((await calls(available, "open_update")).length, 1);
    await dialog.getByRole("button", { name: "更新并重启" }).click();
    await dialog.getByRole("progressbar", { name: "正在下载更新" }).waitFor();
    assert.deepEqual(
      (await calls(available, "install_update")).map((call) => call.args),
      [{ version: "0.4.0" }],
    );
    await available.evaluate(() => {
      window.__boardbeatMock.setUpdate({
        state: "downloading",
        version: "0.4.0",
        downloaded: 1_680_000,
        total: 4_000_000,
      });
    });
    await dialog.getByText("已下载 42%").waitFor();
    assert.equal(await dialog.getByRole("progressbar").getAttribute("aria-valuenow"), "42");
    await shot(available, "downloading-zh-380.png");
    await available.evaluate(() => {
      window.__boardbeatMock.setUpdate({
        state: "downloading",
        version: "0.4.0",
        downloaded: 1536,
        total: null,
      });
    });
    await dialog.getByText("已下载 2 KB").waitFor();
    assert.equal(await dialog.getByRole("progressbar").getAttribute("aria-valuenow"), null);
    await available.evaluate(() => {
      window.__boardbeatMock.setUpdate({ state: "verifying", version: "0.4.0" });
    });
    await dialog.getByText("正在验证更新").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "更新并重启" }).count(), 0);
    await available.evaluate(() => {
      window.__boardbeatMock.setUpdate({ state: "installing", version: "0.4.0" });
    });
    await dialog.getByText("正在安装更新").waitFor();
    await dialog.getByText("正在安装，请稍候。完成后 BoardBeat 会重新启动。").waitFor();
    assert.equal(await dialog.getByText("可以继续打字。关闭设置不会中断更新。").count(), 0);
    await shot(available, "installing-zh-380.png");
    await available.close();

    const failed = await openApp(browser, narrow, {
      update: { state: "failed", reason: "download", version: "0.4.0" },
      afterCheck: { state: "available", version: "0.4.1", notes: "新的说明", canInstall: true },
    });
    dialog = await openSettings(failed);
    await dialog.getByRole("status").getByText("更新失败").waitFor();
    assert.equal(await dialog.getByText("下载中断").count(), 0);
    await shot(failed, "failed-zh-380.png");
    await dialog.getByRole("button", { name: "查看详情" }).click();
    const failure = failed.getByRole("dialog", { name: "更新失败" });
    await failure.getByText("下载中断").waitFor();
    await failure.getByText("仍在使用 0.3.1").waitFor();
    await failed.keyboard.press("Escape");
    await failure.waitFor({ state: "hidden" });
    await dialog.getByRole("button", { name: "打开发布页" }).click();
    assert.equal((await calls(failed, "open_update")).length, 1);
    await dialog.getByRole("button", { name: "重试" }).click();
    await dialog.getByText("新版本 0.4.1").waitFor();
    assert.equal((await calls(failed, "check_update")).length, 1);
    assert.equal((await calls(failed, "install_update")).length, 0);
    await dialog.getByRole("button", { name: "更新并重启" }).click();
    assert.deepEqual(
      (await calls(failed, "install_update")).map((call) => call.args),
      [{ version: "0.4.1" }],
    );
    await failed.close();

    const manual = await openApp(browser, narrow, {
      update: { state: "available", version: "0.4.0", notes: "  ", canInstall: false },
    });
    dialog = await openSettings(manual);
    await dialog.getByText("此设备需要手动安装。").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "查看更新内容" }).count(), 0);
    assert.equal(await dialog.getByRole("button", { name: "更新并重启" }).count(), 0);
    await dialog.getByRole("button", { name: "打开发布页" }).click();
    assert.equal((await calls(manual, "open_update")).length, 1);
    assert.equal((await calls(manual, "install_update")).length, 0);
    await manual.close();

    const menu = await browser.newPage({ viewport: { width: 574, height: 480 } });
    await injectTauriMock(menu, { platform: "macos", windowLabel: "tray" });
    await menu.goto(new URL("/tray.html", url).href);
    await menu.evaluate(() => window.__boardbeatMock.emit("tray-open", { x: 200, y: 20 }));
    await menu.getByRole("button", { name: "检查更新" }).waitFor();
    await menu.evaluate(() =>
      window.__boardbeatMock.setUpdate({
        state: "available",
        version: "0.4.0",
        notes: "",
        canInstall: true,
      }),
    );
    await menu.getByRole("button", { name: "更新到 0.4.0" }).click();
    assert.deepEqual(
      (await calls(menu, "open_settings")).map((call) => call.args),
      [{ updates: true }],
    );
    assert.equal((await calls(menu, "install_update")).length, 0);
    await menu.close();

    const tray = await openApp(browser, wide);
    await tray.evaluate(() => window.__boardbeatMock.emit("boardbeat://updates"));
    dialog = tray.getByRole("dialog");
    await dialog.getByRole("heading", { name: "关于" }).waitFor();
    await tray.waitForFunction(() => document.activeElement?.id === "settings-about");
    await shot(tray, "idle-zh-1024.png");
    await tray.close();

    const english = await openApp(browser, narrow, {
      locale: "en",
      localePreference: "en",
      update: { state: "available", version: "0.4.0", notes: "Fix key sounds.", canInstall: true },
    });
    await english.emulateMedia({ colorScheme: "dark" });
    await english.locator("html.dark").waitFor();
    dialog = await openSettings(english, "Settings");
    await dialog.getByText("New version 0.4.0").waitFor();
    await dialog.getByRole("button", { name: "Update and restart" }).waitFor();
    await shot(english, "available-en-380.png");
    await english.close();

    const traditional = await openApp(browser, wide, {
      locale: "zh-TW",
      localePreference: "zh-TW",
      update: {
        state: "downloading",
        version: "0.4.0",
        downloaded: 2_000_000,
        total: 4_000_000,
      },
    });
    dialog = await openSettings(traditional, "設定");
    await dialog.getByText("正在下載更新").waitFor();
    await dialog.getByText("已下載 50%").waitFor();
    await shot(traditional, "downloading-zh-TW-1024.png");
    const box = await dialog.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 1024 && box.height <= 448);
    await traditional.close();

    const signature = await openApp(browser, narrow, {
      update: { state: "failed", reason: "signature", version: "0.4.0" },
    });
    dialog = await openSettings(signature);
    await dialog.getByRole("button", { name: "重试" }).waitFor();
    await dialog.getByRole("button", { name: "查看详情" }).click();
    await signature.getByRole("dialog", { name: "更新失败" }).getByText("更新校验失败").waitFor();
    await signature.evaluate(() =>
      window.__boardbeatMock.setUpdate({
        state: "failed",
        reason: "interrupted",
        version: "0.4.0",
      }),
    );
    await signature.getByRole("dialog", { name: "更新失败" }).getByText("更新已中断").waitFor();
    await signature
      .getByRole("dialog", { name: "更新失败" })
      .getByRole("button", { name: "关闭" })
      .click();
    await signature.evaluate(() =>
      window.__boardbeatMock.setUpdate({ state: "failed", reason: "restore", version: "0.4.0" }),
    );
    await dialog.getByText(/无法恢复原应用/).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "重试" }).count(), 0);
    await dialog.getByRole("button", { name: "打开发布页" }).waitFor();
    await signature.close();

    const island = await browser.newPage({ viewport: { width: 360, height: 64 } });
    await injectTauriMock(island, {
      platform: "macos",
      windowLabel: "island",
      island: true,
      update: { state: "downloading", version: "0.4.0", downloaded: 80, total: 100 },
    });
    await island.goto(new URL("/island.html", url).href);
    await island.waitForFunction(() =>
      window.__boardbeatMock.calls.some((c) => c.cmd === "arm_island"),
    );
    await island.evaluate(() => window.__boardbeatMock.emit("key-strike", "KeyA"));
    const cap = island.locator(".cap");
    await cap.waitFor({ state: "visible", timeout: 3000 });
    await cap.waitFor({ state: "detached", timeout: 3000 });
    assert.equal((await calls(island, "install_update")).length, 0);
    await island.close();
    console.log("update UI OK");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
