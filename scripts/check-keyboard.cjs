const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const packs = ["blue", "black", "brown", "red"].map((name) =>
  require(`../sounds/mx-${name}/pack.json`),
);

async function check(browser, platform, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.addInitScript(
    ({ platform, packs }) => {
      const status = {
        platform,
        packs,
        pack: packs[0],
        paused: false,
        volume: 0.6,
        autostart: false,
        input: { state: "running" },
        audio: { state: "ready" },
        locale: "zh-CN",
        localePreference: "zh-CN",
      };
      window.previews = [];
      window.setInputState = (state) => {
        status.input = { state };
      };
      window.__TAURI_INTERNALS__ = {
        async invoke(cmd, args) {
          if (cmd === "reveal_running_app") {
            window.revealed = true;
            return;
          }
          if (cmd === "preview") {
            window.previews.push(args);
            return;
          }
          if (cmd === "set_pack") status.pack = packs.find((p) => p.id === args.id);
          if (cmd === "set_volume") status.volume = args.volume;
          if (cmd === "set_paused") status.paused = args.paused;
          if (cmd === "set_locale") {
            status.localePreference = args.preference;
            status.locale = args.preference === "system" ? "zh-CN" : args.preference;
          }
          return structuredClone(status);
        },
      };
    },
    { platform, packs },
  );
  await page.goto("http://127.0.0.1:5391");
  const board = page.getByRole("toolbar", { name: "键盘试听" });
  const key = (code) => board.getByRole("button", { name: code, exact: true });
  const calls = () => page.evaluate(() => window.previews.splice(0));
  const pressed = (code) =>
    key(code)
      .locator("span")
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return style.backgroundImage === "none" && style.backgroundColor !== "rgba(0, 0, 0, 0)";
      });
  await board.waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator("footer").count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
  const sound = page.getByRole("switch", { name: "音效开关" });
  const slider = page.getByRole("slider", { name: "音量" });
  const toggle = await sound.boundingBox();
  const volume = await slider.boundingBox();
  assert.equal(
    toggle.x,
    (await page.getByRole("switch", { name: "开机自动启动" }).boundingBox()).x,
  );
  assert(toggle.x > volume.x + volume.width);
  assert(Math.abs(toggle.y + toggle.height / 2 - volume.y - volume.height / 2) < 1);
  assert.equal(await page.getByText("BoardBeat", { exact: true }).count(), 0);
  const bounds = await board.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
  assert.equal(await key("MetaLeft").innerText(), platform === "macos" ? "⌘" : "Win");
  const caps = board.getByRole("button");
  const positions = () =>
    caps.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()));
  const before = await positions();
  assert(
    await caps.evaluateAll((buttons) =>
      buttons.every((b) => {
        const { x, y, width, height } = b.getBoundingClientRect();
        return (
          document.elementFromPoint(x + width / 2, y + height / 2) === b &&
          b.firstChild.scrollWidth <= b.clientWidth
        );
      }),
    ),
  );

  const kb = page.keyboard;
  const designs = page.getByRole("radiogroup", { name: "键盘外观" });
  assert.equal(await designs.getByRole("radio").count(), 2);
  await page
    .getByRole("radiogroup", { name: "语言" })
    .getByRole("radio", { name: "English" })
    .click();
  const englishDesigns = page.getByRole("radiogroup", { name: "Keyboard style" });
  await englishDesigns.getByRole("radio", { name: "Classic" }).waitFor();
  await englishDesigns.getByRole("radio", { name: "Slim" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  await page
    .getByRole("radiogroup", { name: "Language" })
    .getByRole("radio", { name: "繁體中文" })
    .click();
  const traditionalDesigns = page.getByRole("radiogroup", { name: "鍵盤外觀" });
  await traditionalDesigns.getByRole("radio", { name: "經典" }).waitFor();
  await traditionalDesigns.getByRole("radio", { name: "輕薄" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-TW");
  await page
    .getByRole("radiogroup", { name: "語言" })
    .getByRole("radio", { name: "简体中文" })
    .click();
  await designs.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-CN");
  await page.evaluate(() => localStorage.setItem("keyboard-design", "ocean"));
  await page.reload();
  await board.waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert(await designs.getByRole("radio", { name: "经典" }).isChecked());
  const finishes = new Set();
  await kb.down("a");
  for (const name of ["经典", "轻薄"]) {
    await designs.getByText(name, { exact: true }).click();
    await kb.press("ArrowRight");
    assert(await designs.getByRole("radio", { name }).isChecked());
    assert(await pressed("KeyA"));
    assert.deepEqual(await positions(), before);
    finishes.add(
      await key("KeyS")
        .locator("span")
        .evaluate((el) => getComputedStyle(el).backgroundImage),
    );
  }
  assert.equal(finishes.size, 2);
  await kb.up("a");
  assert.deepEqual(await calls(), []);
  await page.reload();
  await board.waitFor();
  const slim = designs.getByRole("radio", { name: "轻薄" });
  assert(await slim.isChecked());
  await slim.focus();
  await kb.press("ArrowRight");
  assert(await designs.getByRole("radio", { name: "经典" }).isChecked());
  await key("Escape").focus();
  for (const code of ["MetaLeft", "ShiftRight", "a", "a"]) await kb.down(code);
  for (const code of ["MetaLeft", "ShiftRight", "KeyA"]) assert(await pressed(code));
  assert(!(await pressed("ShiftLeft")));
  assert.deepEqual(await positions(), before);
  await kb.up("a");
  assert(!(await pressed("KeyA")) && (await pressed("ShiftRight")));
  await kb.up("ShiftRight");
  await kb.up("MetaLeft");
  for (let i = 0; i < 5; i++) {
    await kb.down("f");
    assert(await pressed("KeyF"));
    await kb.up("f");
  }
  await kb.down("a");
  await key("KeyA").hover();
  await page.mouse.down();
  await kb.up("a");
  assert(await pressed("KeyA"));
  await page.mouse.move(5, 5);
  await page.mouse.up();
  assert(!(await pressed("KeyA")));
  assert.deepEqual(await calls(), [
    { key: "KeyA", edge: "down" },
    { key: "KeyA", edge: "up" },
  ]);

  await key("KeyL").hover();
  await page.mouse.down();
  await kb.down("l");
  await page.mouse.up();
  assert(await pressed("KeyL"));
  await kb.up("l");
  assert(!(await pressed("KeyL")));
  assert.deepEqual(await calls(), [
    { key: "KeyL", edge: "down" },
    { key: "KeyL", edge: "up" },
  ]);

  await kb.down("s");
  await kb.down("d");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert(!(await pressed("KeyS")) && !(await pressed("KeyD")));
  await kb.up("s");
  await kb.up("d");
  if (platform === "macos" && width === 440) {
    await kb.down("a");
    await kb.down("MetaLeft");
    // Simulate the missing keyup WebKit can produce under Command.
    await kb.down("s");
    await kb.up("MetaLeft");
    assert((await pressed("KeyA")) && !(await pressed("KeyS")));
    await kb.up("s");
    await kb.up("a");
    await kb.down("j");
    await kb.down("j");
    await page.waitForTimeout(3000);
    assert(await pressed("KeyJ"));
    await kb.up("j");
    assert(!(await pressed("KeyJ")));
  }
  await key("Escape").focus();
  await kb.press("ArrowRight");
  assert(await key("F1").evaluate((el) => el === document.activeElement));
  await kb.press("Enter");
  await kb.press("Tab");
  assert(!(await board.evaluate((el) => el.contains(document.activeElement))));
  await key("F1").focus();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await kb.down("Space");
  assert(await pressed("Space"));
  assert.equal(
    await key("Space")
      .locator("span")
      .evaluate((el) => getComputedStyle(el).transform),
    "none",
  );
  await kb.up("Space");
  assert.deepEqual(await calls(), []);
  await page.getByText("MX Red", { exact: true }).click();
  await slider.press("ArrowLeft");
  await page.getByText("59%", { exact: true }).waitFor();
  await sound.click();
  await slider.waitFor({ state: "hidden" });
  assert.equal(await page.getByText("59%", { exact: true }).count(), 0);
  assert.deepEqual(await sound.boundingBox(), toggle);
  assert.deepEqual(await board.boundingBox(), bounds);
  await key("KeyL").click();
  assert.deepEqual(await calls(), [
    { key: "KeyG", edge: "tap" },
    { key: "KeyL", edge: "down" },
    { key: "KeyL", edge: "up" },
  ]);
  await sound.click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute("aria-valuenow"), "59");
  if (platform === "macos") {
    await page.evaluate(() => window.setInputState("needsPermission"));
    const notice = page.getByRole("alert");
    await notice.getByRole("button", { name: "当前运行的应用" }).click();
    assert(await page.evaluate(() => window.revealed));
    await notice.getByRole("button", { name: "请求权限" }).click();
    assert(await notice.isVisible());
    await page.evaluate(() => window.setInputState("running"));
    await notice.waitFor({ state: "hidden", timeout: 3000 });
  }
  await page.close();
  console.log(`${platform} ${width}x${height} OK`);
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const platform of ["macos", "windows"]) {
      await check(browser, platform, 440, 600);
      await check(browser, platform, 380, 600);
    }
  } finally {
    await browser.close();
  }
})();
