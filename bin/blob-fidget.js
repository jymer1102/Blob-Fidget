#!/usr/bin/env node
/**
 * Command-line launcher. Works the same in any terminal (cmd, PowerShell, bash, zsh, fish...).
 *
 *   blob-fidget                 start it (stays in the background of your terminal, which is freed)
 *   blob-fidget --background    blob bumps into windows and menus (default)
 *   blob-fidget --foreground    blob roams freely over everything, even fullscreen windows
 *   blob-fidget stop            quit a running one
 */
"use strict";
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HELP = `Blob Fidget (desktop)

Usage:
  blob-fidget [options]
  blob-fidget stop

Options:
  --background   The blob lives on the desktop: it bumps into windows, menus and the
                 selection box. (default; remembered for next time)
  --foreground   The blob roams freely over everything, even fullscreen windows.
  --attached     Keep running in this terminal (Ctrl+C quits) and show errors.
  -h, --help     Show this help.

Commands:
  stop           Quit a running Blob Fidget.
`;

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  process.stdout.write(HELP);
  process.exit(0);
}

const REPO = "jymer1102/Blob-Fidget";
const GLOBAL_INSTALL = `npm install -g github:${REPO} --allow-scripts=electron`;
const ALLOW_FOREVER = "npm config set allow-scripts=electron --location=user";
const IS_WIN = process.platform === "win32";

/** The Electron program, if it is really installed (npm only downloads it in an install script). */
function findElectron() {
  try {
    const exe = require("electron"); // the npm package exports the path to the Electron program
    return typeof exe === "string" && fs.existsSync(exe) ? exe : null;
  } catch {
    return null; // not installed, or its install step never finished (no path.txt)
  }
}

function electronFolder() {
  try {
    return path.dirname(require.resolve("electron/package.json"));
  } catch {
    return null;
  }
}

/** Finds a file by exact name below `dir` (a few levels deep). */
function findFile(dir, name, depth = 3) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name === name) return path.join(dir, entry.name);
  }
  if (depth > 0) {
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const found = findFile(path.join(dir, entry.name), name, depth - 1);
        if (found) return found;
      }
    }
  }
  return null;
}

/**
 * Windows only. On school / work computers Electron's own install step can download its zip
 * into the cache and then fail to unpack it, leaving no electron.exe and no path.txt.
 * If that zip is in the cache, unpack it ourselves (no network needed).
 */
function repairFromCache(folder) {
  try {
    const version = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")).version;
    const arch = process.arch; // x64, ia32 or arm64: the same names Electron uses
    const zipName = `electron-v${version}-win32-${arch}.zip`;
    const cacheRoot =
      process.env.electron_config_cache || path.join(process.env.LOCALAPPDATA || "", "electron", "Cache");
    const zip = findFile(cacheRoot, zipName);
    if (!zip) return false;

    const dist = path.join(folder, "dist");
    fs.mkdirSync(dist, { recursive: true });
    // tar.exe ships with Windows 10 and 11 and can unpack zip files; PowerShell is the backup.
    let result = spawnSync("tar", ["-xf", zip, "-C", dist], { windowsHide: true });
    if (result.status !== 0 || !fs.existsSync(path.join(dist, "electron.exe"))) {
      const ps = `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dist.replace(/'/g, "''")}' -Force`;
      result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true });
    }
    if (!fs.existsSync(path.join(dist, "electron.exe"))) return false;
    fs.writeFileSync(path.join(folder, "path.txt"), "electron.exe");
    return true;
  } catch {
    return false;
  }
}

function explainMissingElectron() {
  const appDir = path.join(__dirname, "..");
  const installedGlobally = appDir.split(path.sep).includes("node_modules");
  const lines = ["", "Blob Fidget cannot start: Electron (the part that draws the blob) did not finish installing.", ""];
  lines.push(
    "Newer npm versions skip install steps of dependencies unless you allow them, and Electron needs its install",
    "step to download itself."
  );
  if (installedGlobally) {
    lines.push("", "Reinstall, allowing it:", `  ${GLOBAL_INSTALL}`, "", "Or allow it once for all future installs, then reinstall:", `  ${ALLOW_FOREVER}`);
  } else {
    lines.push("", "In this folder, run:", "  npm install --allow-scripts=electron");
  }
  if (IS_WIN) {
    lines.push(
      "",
      "Still not working (common on school and work computers)? Windows can download Electron but fail to unpack it.",
      `Follow "Windows: if Electron is missing" in the README:`,
      `  https://github.com/${REPO}#windows-if-electron-is-missing`
    );
  }
  lines.push("");
  console.error(lines.join("\n"));
}

let electronPath = findElectron();
if (!electronPath && IS_WIN) {
  const folder = electronFolder();
  if (folder && repairFromCache(folder)) {
    electronPath = findElectron();
    if (electronPath) console.log("Electron was missing, so Blob Fidget restored it from the download cache.");
  }
}
if (!electronPath) {
  explainMissingElectron();
  process.exit(1);
}

const attached = args.includes("--attached");
const forwarded = args.filter((a) => a !== "--attached").map((a) => (a === "stop" ? "--stop" : a));
const appDir = path.join(__dirname, "..");

// Some terminals (VS Code's, for example) set this, which would make Electron behave as plain Node.
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const electronArgs = [appDir, ...forwarded];
// Linux: the sandbox helper that npm installs is rarely set up correctly (it needs root).
if (process.platform === "linux") electronArgs.unshift("--no-sandbox");

const child = spawn(electronPath, electronArgs, {
  stdio: attached ? "inherit" : "ignore",
  detached: !attached,
  windowsHide: true,
  env,
});

child.on("error", (err) => {
  console.error("Could not start Electron:", err.message);
  process.exit(1);
});

if (attached) {
  child.on("exit", (code) => process.exit(code ?? 0));
} else {
  child.unref();
  if (forwarded.includes("--stop")) console.log("Asked Blob Fidget to quit.");
  else console.log('Blob Fidget is running. Quit it with "blob-fidget stop" (or from its tray icon / right-click menu).');
}
