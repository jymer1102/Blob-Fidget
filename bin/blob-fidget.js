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
const { spawn } = require("node:child_process");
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

let electronPath;
try {
  electronPath = require("electron"); // the npm package exports the path to the Electron program
} catch {
  console.error('Electron is not installed. Run "npm install" inside the Blob Fidget folder first.');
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
