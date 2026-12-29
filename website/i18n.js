(function () {
  var STORAGE_KEY = "boardbeat-homepage-lang";

  var strings = {
    zh: {
      title: "BoardBeat — 安静的键盘，听起来像机械键盘",
      description: "任何应用里打字，都会播放机械键盘音色。支持 macOS 和 Windows。",
      skip: "跳到正文",
      navLabel: "页面导航",
      navPrivacy: "只听不记",
      navTones: "音色",
      navTray: "托盘",
      navDownload: "下载",
      langLabel: "语言",
      downloadFree: "免费下载",
      kicker: "免费开源 · macOS 与 Windows",
      heroTitle: "安静的键盘，<br />听起来像机械键盘",
      heroLead: "任何应用里打字，都会播放机械键盘音色。支持 macOS 和 Windows。",
      downloadMac: "下载 macOS",
      downloadWin: "下载 Windows",
      heroMeta: "MIT 许可 · 不记录输入内容 · 灵感来自 KuroCat",
      heroAltDesktop: "BoardBeat 浅色毛玻璃设置窗口，左侧是音色和音量，右侧是键盘试听",
      heroAltMobile: "窄屏下的 BoardBeat 设置窗口，音色在上，键盘试听在下",
      privacyEyebrow: "隐私",
      privacyTitle: "只听不记",
      privacyBody:
        "BoardBeat 只读取哪个物理键按下或松开。原来的应用照常收到输入。它不记录、不保存、不上传你输入的内容。",
      privacyCard1Title: "不拦截",
      privacyCard1Body: "只旁听键盘事件，不改写按键。",
      privacyCard2Title: "不保存",
      privacyCard2Body: "输入内容不会写到磁盘，也不会离开这台电脑。",
      privacyCard3Title: "本机设置",
      privacyCard3Body: "音色、音量、配列和外观都保存在本机。",
      strikesEyebrow: "击键",
      strikesTitle: "按下和回弹，各一声",
      strikesBody:
        "按下时一声，松开时一声回弹。长按触发的自动重复不会再出声。每次敲击都会轻微改变响度和音高。左手区偏左，右手区偏右。",
      strikeDown: "按下",
      strikeDownHint: "一声落下",
      strikeUp: "松开",
      strikeUpHint: "一声回弹",
      tonesEyebrow: "音色",
      tonesTitle: "支持多种音色",
      tonesLead: "BoardBeat 支持多种音色，可在设置窗口或托盘里切换。",
      keyboardAltDesktop: "键盘试听：可切换配列和经典或轻薄外观",
      keyboardAltMobile: "窄屏键盘试听，可选择 80 键和经典外观",
      keyboardEyebrow: "键盘试听",
      keyboardTitle: "先看配列，再听声音",
      keyboardBody:
        "默认标准配列：macOS 为 80 键，Windows 为 79 键。也可以选 68 键紧凑、87 键无数字区或 104 键全尺寸。外观可选「经典」或「轻薄」。敲击时键帽下沉并高亮。窗口旁可以连续试听约 4.5 秒，不会向任何应用输入文字。",
      trayEyebrow: "托盘",
      trayTitle: "菜单栏和托盘里就能调",
      trayBody:
        "macOS 点击菜单栏图标，Windows 右击托盘图标。拖动滑杆调整音量，展开音色列表单独试听。还可以开关打字音效、麦克风自动暂停、播放时自动暂停、桌面组件和开机启动。",
      trayAlt: "BoardBeat 托盘菜单，可调音量并展开音色列表",
      desktopEyebrow: "桌面",
      desktopTitle: "需要时出现，不挡下面的窗口",
      desktopLead: "设置窗口和托盘是浅色毛玻璃，透出模糊后的桌面。外观可以跟随系统、浅色或深色。",
      widgetTitle: "桌面组件",
      widgetBody:
        "打字时，屏幕顶部中间弹出刚按下的键帽，约 1 秒后上浮淡出。样式可选经典白色键帽，或毛玻璃底板。点击会穿过组件。",
      widgetClassic: "经典",
      widgetClassicAlt: "经典白色键帽桌面组件",
      widgetFrost: "毛玻璃",
      widgetFrostAlt: "毛玻璃底板桌面组件",
      pauseTitle: "自动暂停",
      pauseBody:
        "麦克风使用时，或其他应用正在播放时，可以暂停打字音效。两项默认关闭，互不影响。BoardBeat 不打开麦克风，也不读取音频。",
      pauseAlt: "深色外观下的 BoardBeat 设置窗口",
      downloadEyebrow: "下载",
      downloadTitle: "免费，开源，装上就能用",
      downloadBody:
        "从 GitHub Releases 下载安装包。macOS 需要 10.15 或更高，并授予输入监控。Windows 支持 10 和 11。",
      downloadMacMeta: "Apple 芯片与 Intel · 菜单栏常驻 · DMG",
      downloadWinMeta: "Windows 10 / 11 x64 · 系统托盘 · 安装程序",
      downloadLangTitle: "语言",
      downloadLangBody: "简体中文、繁體中文、English，默认跟随系统",
      footerInspired: "灵感来自",
    },
    en: {
      title: "BoardBeat — Quiet keys that sound mechanical",
      description:
        "Type in any app and hear mechanical-keyboard tones. Works on macOS and Windows.",
      skip: "Skip to content",
      navLabel: "Page navigation",
      navPrivacy: "Privacy",
      navTones: "Tones",
      navTray: "Tray",
      navDownload: "Download",
      langLabel: "Language",
      downloadFree: "Free download",
      kicker: "Free and open source · macOS and Windows",
      heroTitle: "Quiet keys<br />that sound mechanical",
      heroLead: "Type in any app and hear mechanical-keyboard tones. Works on macOS and Windows.",
      downloadMac: "Download for macOS",
      downloadWin: "Download for Windows",
      heroMeta: "MIT license · Does not keep what you type · Inspired by KuroCat",
      heroAltDesktop:
        "BoardBeat settings in light frosted glass, with tones and volume on the left and a keyboard preview on the right",
      heroAltMobile: "BoardBeat settings on a narrow screen, with tones above the keyboard preview",
      privacyEyebrow: "Privacy",
      privacyTitle: "It listens. It doesn't keep a record.",
      privacyBody:
        "BoardBeat only reads which physical key went down or up. The app you are using still gets the keystroke. It does not log, save, or upload what you type.",
      privacyCard1Title: "Doesn't intercept",
      privacyCard1Body: "It listens to keyboard events and leaves the keys unchanged.",
      privacyCard2Title: "Doesn't save",
      privacyCard2Body: "What you type is never written to disk or sent off this computer.",
      privacyCard3Title: "Stays on this computer",
      privacyCard3Body: "Tone, volume, layout, and look are stored locally.",
      strikesEyebrow: "Keystrokes",
      strikesTitle: "One sound down, one sound up",
      strikesBody:
        "Press a key and you hear the press. Release it and you hear the rebound. Holding a key does not keep repeating the sound. Each strike varies slightly in loudness and pitch. Keys on the left sit a little left; keys on the right sit a little right.",
      strikeDown: "Press",
      strikeDownHint: "The strike",
      strikeUp: "Release",
      strikeUpHint: "The rebound",
      tonesEyebrow: "Tones",
      tonesTitle: "Multiple tones",
      tonesLead: "BoardBeat supports multiple tones. Switch them in Settings or from the tray.",
      keyboardAltDesktop: "Keyboard preview with layout and Classic or Slim look",
      keyboardAltMobile: "Keyboard preview on a narrow screen, with 80 keys and the Classic look",
      keyboardEyebrow: "Keyboard preview",
      keyboardTitle: "See the layout, then hear it",
      keyboardBody:
        "The default is Standard: 80 keys on macOS, 79 on Windows. You can also choose Compact (68), Tenkeyless (87), or Full size (104). Looks are Classic or Slim. Keycaps sink and highlight as you type. Play next to the window runs a typing sample of about 4.5 seconds, without typing into any app.",
      trayEyebrow: "Tray",
      trayTitle: "Adjust it from the menu bar or tray",
      trayBody:
        "Click the menu bar icon on macOS, or right-click the tray icon on Windows. Drag the slider to change volume, and open the tone list to preview a tone on its own. You can also turn typing sounds, microphone pause, playback pause, the desktop widget, and launch at login on or off.",
      trayAlt: "BoardBeat tray menu, with volume and an open tone list",
      desktopEyebrow: "Desktop",
      desktopTitle: "There when you need it, out of the way",
      desktopLead:
        "Settings and the tray use light frosted glass that shows a blurred desktop. Appearance can follow the system, or stay Light or Dark.",
      widgetTitle: "Desktop widget",
      widgetBody:
        "While you type, the keys you press appear at the top of the screen, then float up and fade after about a second. Choose Classic white keycaps or a frosted glass base. Clicks pass through the widget.",
      widgetClassic: "Classic",
      widgetClassicAlt: "Classic white keycap desktop widget",
      widgetFrost: "Frosted glass",
      widgetFrostAlt: "Frosted glass desktop widget",
      pauseTitle: "Auto-pause",
      pauseBody:
        "Pause typing sounds while the microphone is in use, or while another app is playing. Both are off by default and work independently. BoardBeat does not open the microphone or read audio.",
      pauseAlt: "BoardBeat settings window in Dark appearance",
      downloadEyebrow: "Download",
      downloadTitle: "Free, open source, ready to install",
      downloadBody:
        "Download the installer from GitHub Releases. macOS needs 10.15 or later and Input Monitoring. Windows supports 10 and 11.",
      downloadMacMeta: "Apple silicon and Intel · Lives in the menu bar · DMG",
      downloadWinMeta: "Windows 10 / 11 x64 · System tray · Installer",
      downloadLangTitle: "Language",
      downloadLangBody:
        "Simplified Chinese, Traditional Chinese, and English, following the system by default",
      footerInspired: "Inspired by",
    },
  };

  function readSaved() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "zh" || saved === "en") return saved;
    } catch {
      return null;
    }
    return null;
  }

  function writeSaved(lang) {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore quota or private-mode failures; the page can still switch.
    }
  }

  function detectFromBrowser() {
    var list =
      navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || navigator.userLanguage || ""];
    for (var i = 0; i < list.length; i += 1) {
      var value = String(list[i] || "").toLowerCase();
      if (value.indexOf("zh") === 0) return "zh";
      if (value.indexOf("en") === 0) return "en";
    }
    return "zh";
  }

  function resolveLang() {
    return readSaved() || detectFromBrowser();
  }

  function applyAttr(selector, attr, dict, keyName) {
    var nodes = document.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i += 1) {
      var key = nodes[i].getAttribute(keyName);
      if (key && dict[key]) nodes[i].setAttribute(attr, dict[key]);
    }
  }

  function apply(lang) {
    var dict = strings[lang] || strings.zh;
    var resolved = strings[lang] ? lang : "zh";
    document.documentElement.lang = resolved === "en" ? "en" : "zh-CN";
    document.documentElement.setAttribute("data-lang", resolved);
    document.title = dict.title;

    var shots = document.querySelectorAll("img.shot-zh, img.shot-en");
    for (var s = 0; s < shots.length; s += 1) {
      var englishShot = shots[s].classList.contains("shot-en");
      shots[s].hidden = resolved === "en" ? !englishShot : englishShot;
    }

    var description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute("content", dict.description);

    var textNodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < textNodes.length; i += 1) {
      var textKey = textNodes[i].getAttribute("data-i18n");
      if (textKey && dict[textKey]) textNodes[i].textContent = dict[textKey];
    }

    var htmlNodes = document.querySelectorAll("[data-i18n-html]");
    for (var j = 0; j < htmlNodes.length; j += 1) {
      var htmlKey = htmlNodes[j].getAttribute("data-i18n-html");
      if (htmlKey && dict[htmlKey]) htmlNodes[j].innerHTML = dict[htmlKey];
    }

    applyAttr("[data-i18n-alt]", "alt", dict, "data-i18n-alt");
    applyAttr("[data-i18n-aria]", "aria-label", dict, "data-i18n-aria");

    var buttons = document.querySelectorAll("[data-lang-set]");
    for (var k = 0; k < buttons.length; k += 1) {
      var pressed = buttons[k].getAttribute("data-lang-set") === resolved;
      buttons[k].setAttribute("aria-pressed", pressed ? "true" : "false");
    }
  }

  function setLang(lang, persist) {
    var resolved = lang === "en" ? "en" : "zh";
    if (persist) writeSaved(resolved);
    apply(resolved);
  }

  function bindSwitcher() {
    var buttons = document.querySelectorAll("[data-lang-set]");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].addEventListener("click", function (event) {
        var next = event.currentTarget.getAttribute("data-lang-set");
        setLang(next, true);
      });
    }
  }

  window.BoardBeatHomepageI18n = {
    resolveLang: resolveLang,
    apply: apply,
    setLang: setLang,
  };

  setLang(resolveLang(), false);
  bindSwitcher();
  document.documentElement.classList.remove("i18n-pending");
})();
