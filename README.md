<div align="center">

  # Blob Fidget

![README Banner](/icons/blob_fidget_icon.png)

An incredibly satisfying visual blob. Drag, stretch, and interact with a physics-based colorful blob.

</div>

Blob Fidget comes in two flavours:

- **In the browser** — open the website. Nothing to install.
- **On your computer** — a desktop version with no background at all: just the blob, living on your screen. Install it from any terminal (see below).

## Install on your computer

Works the same in any terminal: Command Prompt, PowerShell, Windows Terminal, Terminal.app, iTerm, GNOME Terminal, bash, zsh, fish...

**You need [Node.js](https://nodejs.org) 18 or newer** (it comes with `npm`). Check with `node --version`.

> **Newer npm versions (12 and up) block install scripts by default.** Blob Fidget uses Electron, which downloads itself in an install script, so you must allow it with `--allow-scripts=electron` (shown in the commands below). Older npm versions don't need it; they may print a harmless "unknown config" warning.

### Option 1: install it as a command (recommended)

Allow Electron's install step once (this remembers it for your user account):

```sh
npm config set allow-scripts=electron --location=user
```

Then install:

```sh
npm install -g github:jymer1102/Blob-Fidget --allow-scripts=electron
```

Then, from any terminal, any folder:

```sh
blob-fidget
```

The blob appears on your screen and your terminal is free again.

### Option 2: run it from a downloaded copy

```sh
git clone https://github.com/jymer1102/Blob-Fidget.git
cd Blob-Fidget
npm install --allow-scripts=electron
npm start
```

(No git? Download the ZIP from GitHub, unzip it, open a terminal in that folder, and run the last two commands.)

To get the `blob-fidget` command from this copy too, run `npm install -g . --allow-scripts=electron` inside the folder.

### Quit, update, uninstall

| What | Command |
| --- | --- |
| Quit | `blob-fidget stop` — or right-click the blob / use the tray icon and pick **Quit** — or press `Ctrl+Alt+Q` (`Cmd+Option+Q` on a Mac) |
| Update | run the install command again |
| Uninstall | `npm uninstall -g blob-fidget` |

### Windows: if Electron is missing

On school and work computers, Electron can download but fail to unpack, silently. You'll see Blob Fidget say Electron didn't finish installing, or `electron.exe` / `path.txt` will be missing from the install folder.

**You usually don't have to do anything:** the next time you run `blob-fidget`, it looks for Electron's download in `%LOCALAPPDATA%\electron\Cache` and unpacks it for you. If that doesn't happen, do the same by hand in PowerShell:

```powershell
$electronDir = Join-Path (npm root -g) "blob-fidget\node_modules\electron"
$version = (Get-Content "$electronDir\package.json" | ConvertFrom-Json).version
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
$zip = Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter "electron-v$version-win32-$arch.zip" | Select-Object -First 1

if ($zip -and !(Test-Path "$electronDir\dist\electron.exe")) {
    Expand-Archive -Path $zip.FullName -DestinationPath "$electronDir\dist" -Force
    Set-Content -Path "$electronDir\path.txt" -Value "electron.exe" -NoNewline
}
```

If no zip is found, Electron's download didn't finish either. Run its installer directly (this ignores npm's script blocking) and then try the snippet above again:

```powershell
node "$electronDir\install.js"
```

If `npm root -g` isn't where you installed Blob Fidget (for example you used Option 2), point `$electronDir` at that folder's `node_modules\electron` instead.

## Using the desktop blob

There is no window and no background: only the blob and two small controls. Everywhere else, your clicks go straight through to whatever is underneath.

- **Drag the blob** to carry, stretch and squish it. Let go and it drops.
- **Blob Tint** (top-left) opens a colour palette. The easter egg is still here: click the **Blob Tint** label 10 times quickly to start the rainbow. Picking a colour stops it.
- **Lock to Cursor** (top-right) makes the blob follow your mouse without holding a button. Click again to let it go. While it is locked, your clicks pass through the blob so you can keep working.
- The two controls fade out when you are not using them, so they never cover the buttons of the window underneath. They appear when your mouse is over the blob. (While locked, they appear when your mouse goes near their corner.)
- **Right-click the blob** (or use the tray icon) for the menu: switch mode, lock, quit.
- `Ctrl+Alt+L` (`Cmd+Option+L` on a Mac) toggles the lock from anywhere.

Your mode and colour are remembered for next time.

### Background or foreground

Choose how the blob lives on your screen:

| Mode | What it does | Start it with |
| --- | --- | --- |
| **Background** (default) | The blob lives on your desktop. It bumps into windows, the taskbar/Dock, right-click menus and other menus, and the selection box you drag on the empty desktop: rest it on a window's edge, push it around by moving windows. A maximised or fullscreen window hides it, like anything else on the desktop. | `blob-fidget --background` |
| **Foreground** | The blob roams freely over everything, ignoring windows, and stays visible even when a window is fullscreen. | `blob-fidget --foreground` |

Switch at any time, even while it is running: run the command again with the other flag, or use the right-click / tray menu. From a downloaded copy: `npm start` (background) or `npm run start:foreground`.

Other options: `blob-fidget --attached` keeps it running in the terminal (Ctrl+C quits, and errors are printed). `blob-fidget --help` lists everything.

## Good to know

- **Windows and macOS** work out of the box. On macOS the first launch may ask to allow Terminal to control your computer; no screen-recording permission is needed.
- **Linux** needs a desktop session with a compositor (nearly all have one) and `python3`. Wayland sessions run through XWayland: the blob works, but in background mode it can only bump into windows that are XWayland windows (not native Wayland ones).
- **One monitor:** the blob lives on your main display.
- **Fullscreen games** that take over the screen exclusively cannot be drawn over by any app. Normal and borderless fullscreen windows (video, browsers, slides) are fine in foreground mode.
- **The selection box** is detected as "you pressed on the empty desktop and dragged". Dragging a desktop icon looks the same to the blob, so it bumps then too.
- **Some menus** that an app draws entirely by itself may not be seen as windows, so the blob can go through them.
- Nothing is sent anywhere. The app works offline.

### If something does not work

- *Electron did not finish installing* — see [Windows: if Electron is missing](#windows-if-electron-is-missing), or reinstall with `--allow-scripts=electron`.
- *`blob-fidget: command not found`* — npm's global folder is not on your `PATH`. Run `npm prefix -g` and add its `bin` folder (on Windows, the folder itself) to your `PATH`, or use Option 2.
- *Nothing appears on Linux* — run `blob-fidget --attached` to see the error. A compositor is required for the see-through background.

## For developers

```
index.html, style.css, js/   the website (also reused by the desktop version)
desktop/main.js              Electron main process: overlay window, click-through, modes, tray
desktop/desktop-main.js      the page inside the overlay
desktop/helpers/             one small window tracker per OS (windows.ps1, macos.js, linux.py)
bin/blob-fidget.js           the command-line launcher
```

The physics (`js/blob-physics.js`) accepts a list of solid rectangles; in background mode the window trackers feed it the position of every other window about 30 times a second.
