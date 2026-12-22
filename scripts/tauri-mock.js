// Browser-side Tauri mock for BoardBeat UI checks.
// Inject this file before page scripts. Optional overrides go on
// window.__BOARDBEAT_TAURI_MOCK__ before this file runs.
(() => {
  const fallbackPacks = [
    {
      id: "mx-blue",
      name: "MX Blue",
      description: "咔嗒 · 清脆，段落声明显",
      author: "EricsSoundschmiede",
      license: "CC0 1.0",
      source: "https://github.com/gumruyanzh/keyslam-packs/tree/main/examples/mx-blue",
    },
    {
      id: "mx-brown",
      name: "MX Brown",
      description: "轻触 · 声音圆润，段落很轻",
      author: "majod",
      license: "CC0 1.0",
      source: "https://freesound.org/s/400167/",
    },
    {
      id: "mx-red",
      name: "MX Red",
      description: "线性 · 触底轻快",
      author: "handygaber",
      license: "CC0 1.0",
      source: "https://freesound.org/s/499773/",
    },
    {
      id: "mx-black",
      name: "MX Black",
      description: "线性 · 低沉扎实",
      author: "ujonathan",
      license: "CC0 1.0",
      source: "https://freesound.org/s/628325/",
    },
    {
      id: "hhkb-topre",
      name: "HHKB Topre",
      description: "圆润 · HHKB 橡胶碗回弹，不刺耳",
      author: "grcekh",
      license: "CC0 1.0",
      source: "https://freesound.org/s/546164/",
    },
    {
      id: "buckling-spring",
      name: "Buckling Spring",
      description: "咔嗒 · 清脆响亮，金属余音",
      author: "nakkivene66",
      license: "CC0 1.0",
      source: "https://freesound.org/s/551404/",
    },
    {
      id: "alps-orange",
      name: "Alps Orange",
      description: "段落 · 低沉，偏闷",
      author: "robni7",
      license: "CC0 1.0",
      source: "https://freesound.org/s/680714/",
    },
    {
      id: "typewriter",
      name: "Typewriter",
      description: "连杆 · 敲击清脆，余音较长",
      author: "nvmbky",
      license: "CC0 1.0",
      source: "https://freesound.org/s/801121/",
    },
  ];

  const fallbackOutputDevices = [
    { id: "mock:speakers", name: "Mock Speakers" },
    { id: "mock:headphones", name: "Mock Headphones" },
  ];

  const options = window.__BOARDBEAT_TAURI_MOCK__ ?? {};
  let outputDevices = structuredClone(options.outputDevices ?? fallbackOutputDevices);
  const packs = (options.packs ?? fallbackPacks).map((pack) => ({
    id: pack.id,
    name: pack.name,
    description: pack.description ?? null,
    author: pack.author,
    license: pack.license,
    source: pack.source ?? null,
  }));
  const packById = (id) => packs.find((pack) => pack.id === id) ?? packs[0];
  const localeFromPreference = (preference) =>
    preference === "system" ? (options.systemLocale ?? "zh-CN") : preference;
  const readyAudio = {
    state: "ready",
    device: "Mock Output",
    sampleRate: 48000,
    bufferFrames: 256,
  };

  const status = {
    platform: options.platform ?? "linux",
    packs,
    pack: packById(options.pack ?? packs[0].id),
    paused: options.paused ?? false,
    pauseOnMic: options.pauseOnMic ?? false,
    micActive: false,
    pauseOnMedia: options.pauseOnMedia ?? false,
    mediaActive: false,
    mediaAvailable: options.mediaAvailable ?? true,
    island: options.island ?? true,
    islandWidth: options.islandWidth ?? 360,
    islandStyle: options.islandStyle ?? "classic",
    volume: options.volume ?? 0.6,
    autostart: options.autostart ?? false,
    input: options.input ?? { state: "running" },
    audio: options.audio ?? { ...readyAudio },
    locale: options.locale ?? "zh-CN",
    localePreference: options.localePreference ?? "zh-CN",
    outputDevice: options.outputDevice ?? null,
    version: options.version ?? "0.3.1",
    update: options.update ?? { state: "idle" },
    stats: {
      presses: 0,
      releases: 0,
      repeatsIgnored: 0,
      missedReleases: 0,
      orphanReleases: 0,
      repairedReleases: 0,
      resets: 0,
    },
    voicesPlayed: 0,
  };

  const snapshot = () => structuredClone(status);
  // Like the engine, a picked device that is gone leaves the audio unavailable
  // instead of falling back to the system default.
  const syncOutput = () => {
    const picked = status.outputDevice;
    if (!picked) {
      status.audio = { ...readyAudio };
    } else if (outputDevices.some((device) => device.id === picked.id)) {
      status.audio = { ...readyAudio, device: picked.name };
    } else {
      status.audio = { state: "unavailable", message: "output device not connected" };
    }
  };
  const windowLabel = options.windowLabel ?? "main";
  const monitor = {
    name: "Mock Display",
    scaleFactor: 1,
    position: { x: 0, y: 0 },
    size: { width: 1920, height: 1080 },
    workArea: {
      position: { x: 0, y: 0 },
      size: { width: 1920, height: 1040 },
    },
  };

  const callbacks = new Map();
  const listeners = new Map();
  let nextCallbackId = 1;

  function transformCallback(callback, once = false) {
    const identifier = nextCallbackId++;
    callbacks.set(identifier, (data) => {
      if (once) callbacks.delete(identifier);
      return callback?.(data);
    });
    return identifier;
  }

  function unregisterCallback(id) {
    callbacks.delete(id);
  }

  function runCallback(id, data) {
    callbacks.get(id)?.(data);
  }

  function listen(args) {
    const event = args.event;
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(args.handler);
    return args.handler;
  }

  function unlisten(args) {
    const eventListeners = listeners.get(args.event);
    if (!eventListeners) return;
    const index = eventListeners.indexOf(args.eventId);
    if (index !== -1) eventListeners.splice(index, 1);
    unregisterCallback(args.eventId);
  }

  function emitEvent(event, payload) {
    const eventListeners = listeners.get(event) ?? [];
    for (const handler of eventListeners.slice()) {
      runCallback(handler, { event, id: handler, payload });
    }
  }

  function handleEventPlugin(cmd, args) {
    if (cmd === "plugin:event|listen") return listen(args);
    if (cmd === "plugin:event|unlisten") return unlisten(args);
    if (cmd === "plugin:event|emit" || cmd === "plugin:event|emit_to") {
      emitEvent(args.event, args.payload);
      return null;
    }
    return null;
  }

  function handleWindowPlugin(cmd) {
    if (cmd === "plugin:window|cursor_position") return { x: 240, y: 180 };
    if (
      cmd === "plugin:window|current_monitor" ||
      cmd === "plugin:window|primary_monitor" ||
      cmd === "plugin:window|monitor_from_point"
    ) {
      return monitor;
    }
    if (cmd === "plugin:window|available_monitors") return [monitor];
    if (cmd === "plugin:window|get_all_windows") return ["main", "island"];
    if (cmd === "plugin:window|scale_factor") return 1;
    if (cmd === "plugin:window|inner_size" || cmd === "plugin:window|outer_size") {
      return { width: 1024, height: 448 };
    }
    if (cmd === "plugin:window|inner_position" || cmd === "plugin:window|outer_position") {
      return { x: 0, y: 0 };
    }
    if (cmd === "plugin:window|theme") return "light";
    if (cmd === "plugin:window|title") return "BoardBeat";
    if (cmd.startsWith("plugin:window|is_")) {
      return cmd === "plugin:window|is_visible" || cmd === "plugin:window|is_focused";
    }
    return null;
  }

  async function invoke(cmd, args = {}) {
    window.__boardbeatMock.calls.push({ cmd, args: structuredClone(args) });

    if (cmd.startsWith("plugin:event|")) return handleEventPlugin(cmd, args);
    if (cmd.startsWith("plugin:window|") || cmd.startsWith("plugin:webview|")) {
      return handleWindowPlugin(cmd);
    }

    if (cmd === "get_status") return snapshot();
    // Pass `frost: true` to act as if the system material is in place.
    if (cmd === "set_window_surface") return !args.reduced && (options.frost ?? false);
    if (cmd === "preview") {
      window.previews.push(args);
      return;
    }
    if (cmd === "set_pack") status.pack = packById(args.id);
    if (cmd === "set_autostart") status.autostart = args.enabled;
    if (cmd === "set_volume") status.volume = args.volume;
    if (cmd === "set_pause_on_mic") status.pauseOnMic = args.enabled;
    // Like the backend, a system that cannot tell who plays keeps the switch off.
    if (cmd === "set_pause_on_media") status.pauseOnMedia = args.enabled && status.mediaAvailable;
    if (cmd === "set_paused") status.paused = args.paused;
    if (cmd === "set_island") status.island = args.island;
    // Like the backend: snap to the 45px steps, and tell the widget.
    if (cmd === "set_island_width" || cmd === "set_island_style") {
      if (cmd === "set_island_width") {
        const width = Number.isFinite(args.width) ? args.width : 360;
        status.islandWidth =
          270 + Math.round((Math.min(540, Math.max(270, width)) - 270) / 45) * 45;
      } else {
        status.islandStyle = args.style === "frost" ? "frost" : "classic";
      }
      emitEvent("boardbeat://island-changed", {
        width: status.islandWidth,
        style: status.islandStyle,
      });
    }
    if (cmd === "set_locale") {
      status.localePreference = args.preference;
      status.locale = localeFromPreference(args.preference);
    }
    if (cmd === "list_output_devices") return structuredClone(outputDevices);
    if (cmd === "set_output_device") {
      status.outputDevice = args.device ?? null;
      syncOutput();
    }
    if (cmd === "reveal_running_app") {
      window.revealed = true;
      window.__boardbeatMock.revealed = true;
      return;
    }
    if (
      cmd === "arm_island" ||
      cmd === "open_input_settings" ||
      cmd === "open_update" ||
      cmd === "check_update" ||
      cmd === "install_update" ||
      cmd === "restart_app"
    ) {
      if (cmd === "check_update") {
        status.update = options.afterCheck ?? { state: "current" };
      }
      if (cmd === "install_update") {
        const update = status.update;
        if (update.state !== "available" || update.version !== args.version || !update.canInstall) {
          throw new Error("update is not ready to install");
        }
        status.update = {
          state: "downloading",
          version: args.version,
          downloaded: 0,
          total: options.downloadTotal ?? 4_000_000,
        };
      }
      return;
    }
    if (
      cmd === "set_pack" ||
      cmd === "set_autostart" ||
      cmd === "set_volume" ||
      cmd === "set_pause_on_mic" ||
      cmd === "set_pause_on_media" ||
      cmd === "set_paused" ||
      cmd === "set_island" ||
      cmd === "set_island_width" ||
      cmd === "set_island_style" ||
      cmd === "set_locale" ||
      cmd === "set_output_device" ||
      cmd === "request_input_permission"
    ) {
      return snapshot();
    }
    throw new Error(`unmocked Tauri command: ${cmd}`);
  }

  window.previews = [];
  window.revealed = false;
  window.__boardbeatMock = {
    status,
    calls: [],
    previews: window.previews,
    revealed: false,
    emit(event, payload) {
      emitEvent(event, payload);
    },
    snapshot,
    setUpdate(update) {
      status.update = update;
      emitEvent("boardbeat://update-changed");
    },
    get outputDevices() {
      return structuredClone(outputDevices);
    },
  };
  window.selectFromTray = (id) => {
    status.pack = packById(id);
  };
  window.setMicActive = (active) => {
    status.micActive = active;
  };
  window.setMediaActive = (active) => {
    status.mediaActive = active;
  };
  window.setAudioState = (state) => {
    status.audio =
      state === "unavailable"
        ? { state, message: "mock audio unavailable" }
        : state === "ready"
          ? { ...readyAudio }
          : { state };
  };
  // Plugs or unplugs devices: pass the outputs the system offers now.
  window.setOutputDevices = (devices) => {
    outputDevices = structuredClone(devices);
    if (status.outputDevice) syncOutput();
  };
  window.setInputState = (state) => {
    status.input = typeof state === "string" ? { state } : state;
  };

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(event, id) {
      unlisten({ event, eventId: id });
    },
  };
  window.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback,
    unregisterCallback,
    runCallback,
    callbacks,
    convertFileSrc(filePath, protocol = "asset") {
      return `${protocol}://localhost/${encodeURIComponent(filePath)}`;
    },
    metadata: {
      currentWindow: { label: windowLabel },
      currentWebview: { label: windowLabel, windowLabel },
    },
  };
})();
