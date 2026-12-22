const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { injectTauriMock } = require("./tauri-mock.cjs");
const packs = [
  "mx-blue",
  "alps-orange",
  "buckling-spring",
  "hhkb-topre",
  "mx-black",
  "mx-brown",
  "mx-red",
  "typewriter",
].map((id) => require(`../sounds/${id}/pack.json`));
const outputDevices = [
  { id: "mock:speakers", name: "MacBook Pro 扬声器" },
  { id: "mock:usb", name: "扬声器 (USB Audio Device with an Unusually Long Driver Name)" },
];

async function check(browser, platform, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: "light" });
  await injectTauriMock(page, {
    platform,
    packs,
    locale: "zh-CN",
    localePreference: "zh-CN",
    island: false,
    outputDevices,
  });
  await page.goto(process.env.BOARDBEAT_TEST_URL ?? "http://127.0.0.1:5391");
  const board = page.getByRole("toolbar", { name: "键盘试听" });
  const key = (code) => board.getByRole("button", { name: code, exact: true });
  const calls = () => page.evaluate(() => window.previews.splice(0));
  const pressed = (code) =>
    key(code)
      .locator("span")
      .evaluate((el) => {
        return (
          getComputedStyle(el, "::before").opacity === "0" &&
          getComputedStyle(el, "::after").opacity === "1"
        );
      });
  const checkTextures = () =>
    board.evaluate(async (root) => {
      const sources = new Set([getComputedStyle(root).backgroundImage]);
      for (const cap of root.querySelectorAll("span")) {
        for (const layer of ["::before", "::after"]) {
          sources.add(getComputedStyle(cap, layer).borderImageSource);
        }
      }
      // Case, regular, modifier, Escape and pressed. Test bundled data URLs too.
      if (sources.size !== 5) throw new Error("Expected five keyboard textures");
      for (const source of sources) {
        const image = new Image();
        image.src = source.match(/^url\("(.*)"\)$/)[1];
        await image.decode();
      }
      return getComputedStyle(root.querySelector('[value="KeyS"] span'), "::before")
        .borderImageSource;
    });
  await board.waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator("footer").count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
  const settings = (name) => page.getByRole("button", { name, exact: true });
  const sound = page.getByRole("switch", { name: "音效开关" });
  const slider = page.getByRole("slider", { name: "音量" });
  const gear = await settings("设置").boundingBox();
  const volume = await page.locator(".volume-control").boundingBox();
  const split = width >= 768;
  assert(gear.x < volume.x + 8 && gear.y > volume.y);
  assert.equal(await sound.count(), 0);
  const tone = page.getByRole("radiogroup", { name: "音色" });
  const tap = { key: "KeyG", edge: "tap" };
  assert.equal(await tone.getByRole("radio").count(), packs.length);
  await page.getByRole("button", { name: "上一个音色" }).click();
  assert(await tone.getByRole("radio", { name: "打字机" }).isChecked());
  await page.getByRole("button", { name: "下一个音色" }).click();
  assert(await tone.getByRole("radio", { name: "青轴" }).isChecked());
  await page.getByRole("button", { name: "试听当前音色" }).click();
  await page.keyboard.press("Space");
  assert.deepEqual(await calls(), [tap, tap, tap]);
  const sources = new Set();
  for (const radio of await tone.getByRole("radio").all()) {
    if (!(await radio.isChecked())) await radio.click();
    assert(await radio.isChecked());
    sources.add(
      await page.locator(".keycap img").evaluate(async (img) => {
        await img.decode();
        return img.currentSrc;
      }),
    );
  }
  await page.keyboard.press("ArrowRight");
  assert(await tone.getByRole("radio", { name: "打字机" }).isChecked());
  assert.equal(sources.size, packs.length);
  assert.deepEqual(
    await calls(),
    packs.slice(1).map(() => tap),
  );
  const dialog = page.getByRole("dialog");
  const title = (name) => page.getByRole("heading", { name, exact: true });
  assert.equal(await page.getByRole("button", { name: "打字机", exact: true }).count(), 0);
  await title("打字机").click();
  assert.equal(await dialog.count(), 0);
  assert.deepEqual(await calls(), []);
  await tone.getByRole("radio", { name: "青轴" }).click();
  await title("青轴").waitFor();
  assert.deepEqual(await calls(), [tap]);
  assert(await tone.getByRole("radio", { name: "青轴" }).isChecked());
  assert.equal(await page.getByText("BoardBeat", { exact: true }).count(), 0);
  const bounds = await board.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
  if (split) {
    assert(bounds.x > volume.x + volume.width);
    assert.equal(volume.width, 248);
    if (width === 1024) assert.equal(bounds.width, 680);
  } else {
    assert(bounds.y > volume.y + volume.height);
  }
  assert.equal(await key("MetaLeft").innerText(), platform === "macos" ? "⌘" : "Win");
  const caps = board.getByRole("button");
  assert.equal(await caps.count(), platform === "macos" ? 80 : 79);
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

  const play = page.getByRole("button", { name: "播放试听" });
  await play.click();
  await board.locator("[data-audition]").first().waitFor({ state: "attached" });
  await page.getByRole("button", { name: "停止试听" }).click();
  await play.waitFor();
  assert.equal(await board.locator("[data-audition]").count(), 0);
  assert.deepEqual((await calls())[0], { key: "KeyH", edge: "down" });
  const kb = page.keyboard;
  const designs = page.getByRole("button", { name: /键盘外观/ });
  const menu = page.getByRole("menu");
  const option = (name) => menu.getByRole("menuitemradio", { name, exact: true });
  async function checkStyles(label, classic, slim) {
    await page.getByRole("button", { name: new RegExp(label) }).click();
    await menu.waitFor();
    assert.equal(await menu.getByRole("menuitemradio").count(), 2);
    assert(await option(classic).isChecked());
    assert(!(await option(slim).isChecked()));
    const box = await menu.boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
    await kb.press("Escape");
    await menu.waitFor({ state: "hidden" });
  }
  await checkStyles("键盘外观", "经典", "轻薄");
  const layouts = page.getByRole("button", { name: /键盘配列/ });
  const standard = platform === "macos" ? 80 : 79;
  async function selectLayout(count) {
    const previous = await layouts.boundingBox();
    await layouts.click();
    assert.equal(await menu.getByRole("menuitemradio").count(), 4);
    await menu.getByRole("menuitemradio", { name: new RegExp(count + " 键") }).click();
    await menu.waitFor({ state: "hidden" });
    assert.equal((await layouts.boundingBox()).y, previous.y);
    assert((await layouts.innerText()).includes(count + " 键"));
    assert.equal(await caps.count(), count);
  }
  assert.equal(await layouts.count(), 1);
  for (const count of [68, 87, 104]) {
    await selectLayout(count);
    assert.equal(await key("F1").count(), Number(count !== 68));
    assert.equal(await key("Home").count(), Number(count !== 68));
    assert.equal(await key("NumpadEnter").count(), Number(count === 104));
    assert.equal(await key("ArrowUp").count(), 1);
    assert.equal(await key("PageDown").count(), 1);
    assert.equal(await board.locator("button[tabindex='0']").count(), 1);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight),
      true,
    );
    assert(
      await caps.evaluateAll((buttons) => {
        const codes = new Set(buttons.map((b) => b.value));
        return (
          codes.size === buttons.length &&
          buttons.every((b) => {
            const { x, y, width, height, right, bottom } = b.getBoundingClientRect();
            return (
              x >= 0 &&
              y >= 0 &&
              right <= innerWidth &&
              bottom <= innerHeight &&
              document.elementFromPoint(x + width / 2, y + height / 2) === b &&
              b.firstChild.scrollWidth <= b.clientWidth
            );
          })
        );
      }),
      `${count} keys at ${width}x${height}`,
    );
    await kb.down("PageDown");
    assert(await pressed("PageDown"));
    await kb.up("PageDown");
    assert(!(await pressed("PageDown")));
  }
  const numpad = await key("Numpad1").boundingBox();
  for (const code of ["NumpadEnter", "NumpadAdd"]) {
    assert((await key(code).boundingBox()).height > numpad.height * 1.9);
    await key(code).click();
    assert.deepEqual(await calls(), [
      { key: code, edge: "down" },
      { key: code, edge: "up" },
    ]);
  }
  assert((await key("Numpad0").boundingBox()).width > numpad.width * 1.9);
  await designs.click();
  await option("轻薄").click();
  await menu.waitFor({ state: "hidden" });
  assert.equal(await caps.count(), 104);
  await page.reload();
  await board.waitFor();
  assert.equal(await caps.count(), 104);
  assert.equal(await board.getAttribute("data-design"), "slim");
  await selectLayout(87);
  assert.equal(await board.getAttribute("data-design"), "slim");
  await selectLayout(68);
  assert.equal(await board.getAttribute("data-design"), "slim");
  await kb.press("F1");
  assert.equal(await board.locator("[data-held]").count(), 0);
  await selectLayout(standard);
  assert.equal(await board.getAttribute("data-design"), "slim");
  await designs.click();
  await option("经典").click();
  await menu.waitFor({ state: "hidden" });
  assert.deepEqual(await positions(), before);
  await tone.getByRole("radio", { name: "屈曲弹簧" }).click();
  const language = (name) => dialog.getByRole("combobox", { name });
  const settled = () =>
    dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await settings("设置").click();
  await settled();
  const sheetWidth = Math.min(360, width);
  assert.deepEqual(await dialog.boundingBox(), {
    x: width - sheetWidth,
    y: 0,
    width: sheetWidth,
    height,
  });
  assert.deepEqual(await dialog.getByRole("heading").allInnerTexts(), [
    "设置",
    "通用",
    "声音",
    "关于",
  ]);
  await dialog.getByText("BoardBeat 0.3.1").waitFor();
  await dialog.getByRole("button", { name: "检查更新" }).click();
  await dialog.getByText("已是最新版本").waitFor();
  assert(await dialog.getByRole("switch", { name: "音效开关" }).isChecked());
  const mic = dialog.getByRole("switch", { name: "麦克风使用时暂停音效" });
  await mic.click();
  assert(await mic.isChecked());
  const login = dialog.getByRole("switch", { name: "开机自动启动" });
  await login.click();
  assert(await login.isChecked());
  const theme = dialog.getByRole("combobox", { name: "外观" });
  await theme.selectOption("dark");
  await page.locator("html.dark").waitFor();
  await theme.selectOption("system");
  await page.locator("html:not(.dark)").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("boardbeat.theme")), "system");
  await language("语言").selectOption("en");
  await dialog.getByRole("heading", { name: "Settings" }).waitFor();
  await kb.press("Escape");
  await checkStyles("Keyboard style", "Classic", "Slim");
  assert.equal(await page.getByRole("button", { name: /Keyboard layout/ }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  await title("Buckling Spring").waitFor();
  await page.getByRole("radio", { name: "Typewriter" }).waitFor();
  await settings("Settings").click();
  await language("Language").selectOption("zh-TW");
  await kb.press("Escape");
  await checkStyles("鍵盤外觀", "經典", "輕薄");
  assert.equal(await page.getByRole("button", { name: /鍵盤配列/ }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-TW");
  await title("屈曲彈簧").waitFor();
  await page.getByRole("radio", { name: "打字機" }).waitFor();
  await settings("設定").click();
  await language("語言").selectOption("system");
  await kb.press("Escape");
  await designs.waitFor();
  await title("屈曲弹簧").waitFor();
  await kb.press(platform === "macos" ? "Meta+Comma" : "Control+Comma");
  await dialog.getByRole("heading", { name: "设置" }).waitFor();
  await settled();
  await page.mouse.click(4, height / 2);
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await calls(), [tap]);
  assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-CN");
  await checkOutputDevice();
  await page.evaluate(() => localStorage.setItem("keyboard-design", "ocean"));
  await page.evaluate(() => localStorage.setItem("keyboard-layout", "invalid"));
  if (width === 1024) {
    await page.evaluate(() => {
      localStorage.removeItem("boardbeat.theme");
      localStorage.setItem("keysound.theme", "dark");
    });
  }
  await page.reload();
  await board.waitFor();
  if (width === 1024) {
    assert.equal(await page.evaluate(() => localStorage.getItem("boardbeat.theme")), "dark");
    await page.locator("html.dark").waitFor();
    await page.evaluate(() => localStorage.setItem("boardbeat.theme", "system"));
    await page.reload();
    await board.waitFor();
    await page.locator("html:not(.dark)").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("keysound.theme")), "dark");
  }
  assert.equal(await caps.count(), standard);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await board.getAttribute("data-design"), "classic");
  await designs.press("Enter");
  await option("经典").waitFor();
  await kb.press("End");
  await kb.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.locator('[aria-haspopup="menu"]:focus').waitFor();
  assert.equal(await board.getAttribute("data-design"), "classic");
  await designs.click();
  await menu.waitFor();
  await page.mouse.move(3, 3, { steps: 3 });
  await page.mouse.click(3, 3);
  await menu.waitFor({ state: "hidden" });
  const finishes = new Set();
  await kb.down("a");
  for (const name of ["经典", "轻薄"]) {
    await designs.click();
    await option(name).click();
    await menu.waitFor({ state: "hidden" });
    await kb.press("ArrowDown");
    await kb.press("Space");
    assert(!(await menu.isVisible()));
    assert((await designs.innerText()).includes(name));
    assert(await pressed("KeyA"));
    assert.deepEqual(await positions(), before);
    finishes.add(await checkTextures());
    assert.equal(
      await key("KeyA")
        .locator("span")
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42),
      (name === "经典" ? 2 : 1) + (split ? 1 : 0),
    );
  }
  assert.equal(finishes.size, 2);
  await kb.up("a");
  await key("KeyA")
    .locator("span")
    .evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished));
      if (getComputedStyle(el).transform !== "none") throw new Error("Key did not rebound");
    });
  assert.deepEqual(await calls(), []);
  await page.reload();
  await board.waitFor();
  assert.equal(await board.getAttribute("data-design"), "slim");
  await designs.press("Enter");
  assert(await option("轻薄").isChecked());
  await kb.press("Home");
  await kb.press("Enter");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await board.getAttribute("data-design"), "classic");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("html.dark").waitFor();
  assert(!finishes.has(await checkTextures()));
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator("html:not(.dark)").waitFor();
  assert.deepEqual(await calls(), []);
  await key("Escape").focus();
  for (const code of ["MetaLeft", "ShiftRight", "a", "a"]) await kb.down(code);
  for (const code of ["MetaLeft", "ShiftRight", "KeyA"]) assert(await pressed(code));
  if (width === 1024) {
    for (const w of [1280, 768, 767, 380, width]) {
      await page.setViewportSize({ width: w, height });
      const box = await board.boundingBox();
      const bar = await slider.boundingBox();
      assert(w >= 768 ? box.x > bar.x + bar.width : box.y > bar.y + bar.height);
      assert(box.y + box.height <= height && box.x + box.width <= w);
      if (w === 1280) assert(box.width > bounds.width);
      assert(await pressed("KeyA"));
    }
  }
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
  await tone.getByRole("radio", { name: "红轴" }).click();
  await slider.press("ArrowLeft");
  await page.getByText("59%", { exact: true }).waitFor();
  await settings("设置").click();
  await sound.click();
  await kb.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await slider.waitFor({ state: "hidden" });
  assert.equal(await page.getByText("59%", { exact: true }).count(), 0);
  assert.deepEqual(await settings("设置").boundingBox(), gear);
  assert.deepEqual(await board.boundingBox(), bounds);
  await page.getByRole("button", { name: "试听当前音色" }).click();
  await key("KeyL").click();
  assert.deepEqual(await calls(), [
    tap,
    tap,
    { key: "KeyL", edge: "down" },
    { key: "KeyL", edge: "up" },
  ]);
  await settings("设置").click();
  await sound.click();
  await kb.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await slider.waitFor();
  assert.equal(await slider.getAttribute("aria-valuenow"), "59");
  if (platform === "macos") {
    await page.evaluate(() => window.setInputState("needsPermission"));
    const details = page.getByRole("button", { name: /查看详情/ });
    await details.waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
    await details.click();
    const notice = page.getByRole("alert");
    await notice.getByRole("button", { name: "当前运行的应用" }).click();
    assert(await page.evaluate(() => window.revealed));
    await notice.getByRole("button", { name: "请求权限" }).click();
    assert(await notice.isVisible());
    await page.evaluate(() => window.setInputState("running"));
    await notice.waitFor({ state: "hidden", timeout: 3000 });
  }
  if (height === 760) {
    await page.evaluate(() => {
      window.__boardbeatMock.setUpdate({
        state: "available",
        version: "9.9.9",
        notes: "修复按键声音。",
        canInstall: true,
      });
    });
    await settings("设置").click();
    await dialog.getByRole("heading", { name: "关于" }).waitFor();
    await dialog.getByText("新版本 9.9.9").waitFor();
    await dialog.getByRole("button", { name: "查看更新内容" }).click();
    const notes = page.getByRole("dialog", { name: "更新内容" });
    await notes.getByText("修复按键声音。").waitFor();
    await notes.getByRole("button", { name: "打开发布页" }).click();
    assert(
      await page.evaluate(() =>
        window.__boardbeatMock.calls.some((call) => call.cmd === "open_update"),
      ),
    );
    await dialog.getByRole("button", { name: "更新并重启" }).click();
    assert(
      await page.evaluate(() =>
        window.__boardbeatMock.calls.some(
          (call) => call.cmd === "install_update" && call.args.version === "9.9.9",
        ),
      ),
    );
    await dialog.getByText("正在下载更新").waitFor();
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      window.selectFromTray("hhkb-topre");
      window.setAudioState("unavailable");
    });
    await page.getByRole("button", { name: /找不到可用的音频输出/ }).click();
    await dialog.getByRole("alert").waitFor();
    await kb.press("Escape");
    assert(await tone.getByRole("radio", { name: "静电容" }).isChecked());
    assert.deepEqual(await calls(), []);
  }
  if (width === 1024) {
    await settings("设置").click();
    await mic.click();
    assert(await mic.isChecked());
    await sound.click();
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await play.click();
    await page.evaluate(() => window.setMicActive(true));
    await page.getByText("麦克风使用中，音效已暂停").waitFor();
    assert(await play.isDisabled());
    assert.equal(await board.locator("[data-audition]").count(), 0);
    await calls();
    await key("KeyL").click();
    await page.getByRole("button", { name: "试听当前音色" }).click();
    assert.deepEqual(await calls(), []);
    await page.evaluate(() => window.setMicActive(null));
    await page.getByText("无法检测麦克风，音效已暂停").waitFor();
    await page.evaluate(() => window.setMicActive(false));
    await page.getByText("仍可点击键帽试听").waitFor();
    assert(await page.evaluate(() => window.__boardbeatMock.status.paused));
    assert(await play.isEnabled());
    const media = dialog.getByRole("switch", { name: "其他应用播放时暂停音效" });
    await settings("设置").click();
    assert(!(await media.isChecked()));
    await media.click();
    assert(await media.isChecked());
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.evaluate(() => window.setMediaActive(true));
    await page.getByText("其他应用正在播放，音效已暂停").waitFor();
    assert(await play.isDisabled());
    await calls();
    await key("KeyL").click();
    assert.deepEqual(await calls(), []);
    await page.evaluate(() => window.setMicActive(true));
    await page.getByText("麦克风使用中，音效已暂停").waitFor();
    await page.evaluate(() => window.setMicActive(false));
    await page.getByText("其他应用正在播放，音效已暂停").waitFor();
    await page.evaluate(() => window.setMediaActive(null));
    await page.getByText("无法检测播放状态，音效已暂停").waitFor();
    await settings("设置").click();
    await media.click();
    assert(!(await media.isChecked()));
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.getByText("仍可点击键帽试听").waitFor();
    assert(await play.isEnabled());
  }
  await page.close();
  console.log(`${platform} ${width}x${height} OK`);

  async function checkOutputDevice() {
    const [speakers, usb] = outputDevices;
    const output = dialog.getByRole("combobox", { name: "输出设备" });
    const optionNames = () => output.locator("option").allTextContents();
    const nextPreview = async () => {
      await page.waitForFunction(() => window.previews.length > 0);
      assert.deepEqual(await calls(), [tap]);
    };
    const picked = () => page.evaluate(() => window.__boardbeatMock.status.outputDevice);
    const issue = page.getByRole("button", { name: /找不到可用的音频输出/ });
    await settings("设置").click();
    await settled();
    assert.equal(await output.inputValue(), "system");
    assert.deepEqual(await optionNames(), ["跟随系统", speakers.name, usb.name]);
    await output.selectOption(usb.id);
    await nextPreview();
    assert.deepEqual(await picked(), usb);
    const sheet = await dialog.boundingBox();
    const select = await output.boundingBox();
    assert(
      select.x >= sheet.x && select.x + select.width <= sheet.x + sheet.width,
      "the device name fits",
    );
    const label = await output.locator("xpath=ancestor::label/span[1]").boundingBox();
    assert(label.height < 24 && label.x + label.width <= select.x, "the label stays on one line");
    await page.evaluate((devices) => window.setOutputDevices(devices), [speakers]);
    await output
      .locator("option", { hasText: `未连接 · ${usb.name}` })
      .waitFor({ state: "attached" });
    assert.equal(await output.inputValue(), usb.id);
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await issue.click();
    await dialog.getByText(`所选的输出设备「${usb.name}」现在不可用`).waitFor();
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.evaluate((devices) => window.setOutputDevices(devices), outputDevices);
    await issue.waitFor({ state: "hidden" });
    await settings("设置").click();
    await settled();
    assert.deepEqual(await optionNames(), ["跟随系统", speakers.name, usb.name]);
    await output.selectOption("system");
    await nextPreview();
    assert.equal(await picked(), null);
    await kb.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
}

// Older macOS cannot tell BoardBeat's own playback from other apps', so the switch stays off.
async function checkMediaSwitch(browser) {
  const url = process.env.BOARDBEAT_TEST_URL ?? "http://127.0.0.1:5391";
  const unavailable = "这个版本的 macOS 分不出是哪个应用在播放，无法开启";
  const page = await browser.newPage({
    viewport: { width: 380, height: 600 },
    colorScheme: "light",
  });
  await injectTauriMock(page, { platform: "macos", mediaAvailable: false });
  await page.goto(url);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const media = dialog.getByRole("switch", { name: "其他应用播放时暂停音效" });
  const hint = dialog.getByText(unavailable);
  await hint.waitFor();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  assert((await media.isDisabled()) && !(await media.isChecked()));
  assert.equal(await media.getAttribute("aria-description"), unavailable);
  const [sheet, text, toggle] = await Promise.all(
    [dialog, hint, media].map((locator) => locator.boundingBox()),
  );
  assert(text.x + text.width < toggle.x, "the hint wraps beside the switch");
  assert(toggle.x + toggle.width <= sheet.x + sheet.width);
  await page.mouse.click(text.x + text.width / 2, text.y + text.height / 2);
  assert(!(await media.isChecked()));
  assert(
    !(await page.evaluate(() =>
      window.__boardbeatMock.calls.some((call) => call.cmd === "set_pause_on_media"),
    )),
  );
  assert(await dialog.getByRole("switch", { name: "麦克风使用时暂停音效" }).isEnabled());
  await page.close();

  for (const mediaAvailable of [false, true]) {
    const tray = await browser.newPage({ viewport: { width: 574, height: 480 } });
    await injectTauriMock(tray, { platform: "macos", windowLabel: "tray", mediaAvailable });
    await tray.goto(`${url}/tray.html`);
    await tray.evaluate(() => window.__boardbeatMock.emit("tray-open", { x: 200, y: 20 }));
    const toggle = tray.getByRole("switch", { name: "其他应用播放时暂停音效" });
    await toggle.waitFor();
    assert.equal(await toggle.isDisabled(), !mediaAvailable);
    if (mediaAvailable) {
      await toggle.click();
      assert(await toggle.isChecked());
      await tray.evaluate(() => window.setMediaActive(true));
      await tray.getByRole("status").getByText("其他应用正在播放，音效已暂停").waitFor();
    } else {
      assert.equal(await toggle.getAttribute("aria-description"), unavailable);
    }
    await tray.close();
  }
  console.log("media switch OK");
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const platform of ["macos", "windows"]) {
      await check(browser, platform, 440, 760);
      await check(browser, platform, 440, 600);
      await check(browser, platform, 380, 600);
      await check(browser, platform, 448, 760);
      await check(browser, platform, 380, 448);
      await check(browser, platform, 1024, 448);
      await check(browser, platform, 1280, 600);
    }
    await checkMediaSwitch(browser);
  } finally {
    await browser.close();
  }
})();
