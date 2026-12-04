"use strict";
/**
 * Blob Fidget, desktop edition (Electron main process).
 *
 * One transparent, always-on-top window covers the screen. Only the blob and the two
 * corner controls are "solid"; everywhere else mouse clicks fall straight through to
 * whatever is underneath.
 *
 *   background mode: the blob bumps into other windows, menus and the desktop selection box
 *   foreground mode: the blob roams freely over everything, even fullscreen windows
 *
 * Layout of this file:
 *   1. settings + command-line flags
 *   2. the page's own address scheme (blobfidget://)
 *   3. the overlay window
 *   4. the window tracker (a tiny helper program per OS that lists other windows)
 *   5. the 60 Hz loop (cursor, click-through, selection box)
 *   6. tray icon, menus, shortcuts
 */

const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, protocol, screen } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const MODES = ["background", "foreground"];
const SCHEME = "blobfidget";
const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";
const IS_LINUX = process.platform === "linux";

/* ------------------------------------------------------------------ */
/* 1. Settings + flags                                                 */
/* ------------------------------------------------------------------ */

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
const settings = { mode: "background", color: null };

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (MODES.includes(saved.mode)) settings.mode = saved.mode;
    if (/^#[0-9a-f]{6}$/i.test(saved.color || "")) settings.color = saved.color;
  } catch {
    /* first run, or unreadable: keep defaults */
  }
}

let saveTimer = 0;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
      fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    } catch (err) {
      console.error("Could not save settings:", err.message);
    }
  }, 400);
}

/** Reads --background / --foreground / --mode=x / --stop out of an argument list. */
function parseArgs(argv) {
  const out = { stop: false, mode: null };
  for (const arg of argv) {
    if (arg === "--stop" || arg === "stop") out.stop = true;
    else if (arg === "--background") out.mode = "background";
    else if (arg === "--foreground") out.mode = "foreground";
    else if (arg.startsWith("--mode=") && MODES.includes(arg.slice(7))) out.mode = arg.slice(7);
  }
  return out;
}

if (IS_LINUX) {
  // Transparent windows need these on many Linux setups.
  app.commandLine.appendSwitch("enable-transparent-visuals");
  app.disableHardwareAcceleration();
}

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const startupArgs = parseArgs(process.argv.slice(1));
const isPrimary = app.requestSingleInstanceLock() && !startupArgs.stop;
if (!isPrimary) {
  // Either one is already running (it gets told about our flags via "second-instance"), or this was "stop".
  app.exit(0);
}

/* ------------------------------------------------------------------ */
/* 2. blobfidget:// -> files in this folder                            */
/* ------------------------------------------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".cur": "image/x-icon",
  ".json": "application/json",
};
const SERVED = ["/desktop/index.html", "/desktop/", "/js/", "/icons/", "/cursor/", "/cursors/", "/style.css"];

function registerProtocol() {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(ROOT, pathname));
    const allowed = SERVED.some((p) => pathname === p || (p.endsWith("/") && pathname.startsWith(p)));
    if (!allowed || !file.startsWith(ROOT + path.sep)) return new Response("Not found", { status: 404 });
    try {
      const body = await fs.promises.readFile(file);
      return new Response(body, { headers: { "content-type": MIME[path.extname(file)] || "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

/* ------------------------------------------------------------------ */
/* 3. The overlay window                                               */
/* ------------------------------------------------------------------ */

let overlay = null;
let rendererReady = false;
let tray = null;

/** Where the overlay sits, in the same units Electron uses for windows. */
function overlayBounds() {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  // Windows treats a window that exactly covers the screen as "fullscreen" and can hide the taskbar.
  return { x, y, width, height: IS_WIN ? height - 1 : height };
}

function createOverlay() {
  overlay = new BrowserWindow({
    ...overlayBounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false, // clicking the blob must not steal focus from the app you are using
    skipTaskbar: true,
    enableLargerThanScreen: true,
    thickFrame: false,
    title: "Blob Fidget overlay",
    ...(IS_MAC ? { type: "panel" } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  overlay.setIgnoreMouseEvents(true);
  overlay.once("ready-to-show", () => {
    applyMode(settings.mode);
    overlay.showInactive();
  });
  overlay.webContents.on("did-finish-load", () => {
    rendererReady = true;
    sendMode();
  });
  overlay.loadURL(`${SCHEME}://app/desktop/index.html`);
}

function send(channel, data) {
  if (overlay && !overlay.isDestroyed() && rendererReady) overlay.webContents.send(channel, data);
}

function sendMode() {
  send("mode", settings.mode);
}

/**
 * Background: above normal windows (so you can see it) but it never goes under them, because
 * it bumps into them; fullscreen windows hide it. Foreground: above absolutely everything.
 */
let keepOnTopTimer = 0;
function applyMode(mode) {
  if (!overlay || overlay.isDestroyed()) return;
  clearInterval(keepOnTopTimer);

  if (mode === "foreground") {
    const raise = () => {
      overlay.setAlwaysOnTop(true, "screen-saver", 1);
      if (!IS_MAC) overlay.moveTop();
    };
    raise();
    if (IS_MAC) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    keepOnTopTimer = setInterval(raise, 2000); // other "topmost" windows can climb over us; take the top back
    stopTracker();
  } else {
    overlay.setAlwaysOnTop(true, "floating");
    if (IS_MAC) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
    startTracker();
  }
}

function setMode(mode) {
  if (!MODES.includes(mode) || mode === settings.mode) return;
  settings.mode = mode;
  saveSettings();
  applyMode(mode);
  sendMode();
  refreshTray();
}

/* ------------------------------------------------------------------ */
/* 4. Window tracker (background mode only)                            */
/* ------------------------------------------------------------------ */

let tracker = null; // child process
let trackerRestarts = 0;
let trackerStopping = false;
let latest = { down: false }; // is the left mouse button down
let screenWins = []; // other windows in screen units (for "was the press on the desktop?")
let world = { obstacles: [], covered: false }; // what the page gets: solid rectangles in overlay units
let worldDirty = false; // world changed since the last time it was sent

function trackerCommand() {
  const dir = path.join(__dirname, "helpers");
  if (IS_WIN) {
    return ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, "windows.ps1"), "-OwnPid", String(process.pid)]];
  }
  if (IS_MAC) return ["osascript", ["-l", "JavaScript", path.join(dir, "macos.js"), String(process.pid)]];
  let xid = "0";
  try {
    xid = String(overlay.getNativeWindowHandle().readUInt32LE(0));
  } catch {
    /* not X11: the helper will report that */
  }
  return ["python3", [path.join(dir, "linux.py"), "--exclude", xid]];
}

function startTracker() {
  if (tracker || trackerStopping) return;
  const [cmd, args] = trackerCommand();
  let buffer = "";
  try {
    tracker = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  } catch (err) {
    console.error("Window tracker could not start:", err.message);
    return;
  }
  tracker.stdout.setEncoding("utf8");
  tracker.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) handleTrackerLine(line);
    }
  });
  tracker.stderr.setEncoding("utf8");
  tracker.stderr.on("data", (text) => console.error("[window tracker]", text.trim()));
  tracker.on("error", (err) => console.error("Window tracker error:", err.message));
  tracker.on("exit", () => {
    tracker = null;
    clearWorld();
    // If it dies on its own, try a few more times, then give up quietly (the blob just stops bumping).
    if (!trackerStopping && settings.mode === "background" && trackerRestarts < 3) {
      trackerRestarts += 1;
      setTimeout(startTracker, 2000);
    }
  });
}

function clearWorld() {
  latest = { down: false };
  screenWins = [];
  world = { obstacles: [], covered: false };
  worldDirty = true;
}

function stopTracker() {
  trackerStopping = true;
  if (tracker) tracker.kill();
  tracker = null;
  trackerStopping = false;
  trackerRestarts = 0;
  clearWorld();
}

/** The helper's numbers -> the units the overlay uses. */
function toDipRect([x, y, width, height], aware) {
  const rect = { x, y, width, height };
  if (IS_WIN && aware) {
    try {
      return screen.screenToDipRect(null, rect);
    } catch {
      return rect;
    }
  }
  if (IS_LINUX) {
    const scale = screen.getPrimaryDisplay().scaleFactor || 1;
    return { x: x / scale, y: y / scale, width: width / scale, height: height / scale };
  }
  return rect;
}

function handleTrackerLine(line) {
  let data;
  try {
    data = JSON.parse(line);
  } catch {
    return;
  }
  if (data.error) {
    console.error("[window tracker]", data.error);
    return;
  }
  if (!Array.isArray(data.wins) || !overlay || overlay.isDestroyed()) return;

  const bounds = overlay.getBounds();
  const area = bounds.width * bounds.height;
  screenWins = data.wins.map((w) => toDipRect(w, data.aware));

  let covered = false;
  const obstacles = [];
  for (const w of screenWins) {
    // How much of the screen does this window hide?
    const overlapW = Math.min(w.x + w.width, bounds.x + bounds.width) - Math.max(w.x, bounds.x);
    const overlapH = Math.min(w.y + w.height, bounds.y + bounds.height) - Math.max(w.y, bounds.y);
    if (overlapW > 0 && overlapH > 0 && (overlapW * overlapH) / area >= 0.9) {
      covered = true; // maximised / fullscreen: the blob is "behind" it
      continue;
    }
    obstacles.push([w.x - bounds.x, w.y - bounds.y, w.width, w.height]);
  }
  latest = { down: !!data.down };
  world = { obstacles, covered };
  worldDirty = true;
}

/* ------------------------------------------------------------------ */
/* 5. The 60 Hz loop                                                   */
/* ------------------------------------------------------------------ */

let regions = { blob: null, ui: [], pressed: false, locked: false, hidden: false };
let capturing = false;
let wasDown = false;
let drag = null; // { x, y, valid } in screen units
let hadSelection = false;

const inRect = (px, py, [x, y, w, h]) => px >= x && px <= x + w && py >= y && py <= y + h;

function wantsMouse(lx, ly) {
  if (regions.pressed) return true; // mid-drag: keep the blob even if the cursor outruns it
  if (regions.ui.some((r) => inRect(lx, ly, r))) return true;
  if (regions.locked || regions.hidden || !regions.blob) return false; // locked: the blob must not block your clicks
  const [x0, y0, x1, y1] = regions.blob;
  const pad = 6;
  return lx >= x0 - pad && lx <= x1 + pad && ly >= y0 - pad && ly <= y1 + pad;
}

/** The rubber-band box you drag on the empty desktop: treated as a solid rectangle. */
function updateSelection(cursor) {
  const down = latest.down && settings.mode === "background";
  if (down && !wasDown) {
    const onWindow = screenWins.some((w) => cursor.x >= w.x && cursor.x <= w.x + w.width && cursor.y >= w.y && cursor.y <= w.y + w.height);
    drag = { x: cursor.x, y: cursor.y, valid: !capturing && !onWindow };
  }
  if (!down) drag = null;
  wasDown = down;

  if (drag && drag.valid && Math.hypot(cursor.x - drag.x, cursor.y - drag.y) > 5) {
    const b = overlay.getBounds();
    return [Math.min(drag.x, cursor.x) - b.x, Math.min(drag.y, cursor.y) - b.y, Math.abs(cursor.x - drag.x), Math.abs(cursor.y - drag.y)];
  }
  return null;
}

function loop() {
  if (!overlay || overlay.isDestroyed() || !rendererReady) return;
  const cursor = screen.getCursorScreenPoint();
  const b = overlay.getBounds();
  const lx = cursor.x - b.x;
  const ly = cursor.y - b.y;

  const want = wantsMouse(lx, ly);
  if (want !== capturing) {
    capturing = want;
    overlay.setIgnoreMouseEvents(!want);
  }

  const selection = updateSelection(cursor);
  send("tick", { x: lx, y: ly });
  if (worldDirty || selection || hadSelection) {
    send("world", { ...world, selection });
    worldDirty = false;
  }
  hadSelection = !!selection;
}

ipcMain.on("regions", (_event, data) => {
  if (data && typeof data === "object") regions = { ...regions, ...data };
});

ipcMain.on("color:save", (_event, hex) => {
  if (/^#[0-9a-f]{6}$/i.test(hex || "")) {
    settings.color = hex;
    saveSettings();
  }
});

ipcMain.handle("state:get", () => ({ mode: settings.mode, color: settings.color }));

/* ------------------------------------------------------------------ */
/* 6. Tray, menus, shortcuts                                           */
/* ------------------------------------------------------------------ */

function buildMenu() {
  return Menu.buildFromTemplate([
    { label: "Background: bump into windows", type: "radio", checked: settings.mode === "background", click: () => setMode("background") },
    { label: "Foreground: roam over everything", type: "radio", checked: settings.mode === "foreground", click: () => setMode("foreground") },
    { type: "separator" },
    { label: "Lock to cursor", type: "checkbox", checked: regions.locked, click: () => send("lock:toggle") },
    { type: "separator" },
    { label: "Quit Blob Fidget", click: () => app.quit() },
  ]);
}

function refreshTray() {
  if (tray) tray.setContextMenu(buildMenu());
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(ROOT, "icons", "favicon.png")).resize({ width: 18, height: 18 });
    tray = new Tray(icon);
    tray.setToolTip("Blob Fidget");
    refreshTray();
    tray.on("click", () => tray.popUpContextMenu(buildMenu())); // Windows: left click also opens it
  } catch (err) {
    console.error("No tray icon:", err.message);
  }
}

ipcMain.on("menu:show", () => {
  if (overlay && !overlay.isDestroyed()) buildMenu().popup({ window: overlay });
});

function registerShortcuts() {
  const tryRegister = (accelerator, fn) => {
    try {
      if (!globalShortcut.register(accelerator, fn)) console.error(`Shortcut ${accelerator} is taken by another app.`);
    } catch {
      /* not supported here */
    }
  };
  tryRegister("CommandOrControl+Alt+L", () => send("lock:toggle"));
  tryRegister("CommandOrControl+Alt+Q", () => app.quit());
}

/* ------------------------------------------------------------------ */
/* Start-up                                                            */
/* ------------------------------------------------------------------ */

app.on("second-instance", (_event, argv) => {
  const args = parseArgs(argv.slice(1));
  if (args.stop) app.quit();
  else if (args.mode) setMode(args.mode);
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  clearInterval(keepOnTopTimer);
  trackerStopping = true;
  if (tracker) tracker.kill();
});

app.whenReady().then(() => {
  if (!isPrimary) return;
  if (IS_MAC) app.dock?.hide(); // no Dock icon: it would stop the overlay from showing over fullscreen apps
  loadSettings();
  if (startupArgs.mode) {
    settings.mode = startupArgs.mode;
    saveSettings();
  }
  registerProtocol();
  createOverlay();
  createTray();
  registerShortcuts();
  setInterval(loop, 1000 / 60);

  const refit = () => overlay && !overlay.isDestroyed() && overlay.setBounds(overlayBounds());
  screen.on("display-metrics-changed", refit);
  screen.on("display-added", refit);
  screen.on("display-removed", refit);
});
