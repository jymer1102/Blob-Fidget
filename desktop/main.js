/**
 * The page inside the overlay window. It reuses the web app's modules (/js/*) and adds
 * what only the desktop needs: a see-through background, bumping into other windows,
 * following the real cursor, and telling the app which parts of the screen are "solid".
 *
 *   main process --tick (cursor)--------> here ----> blob follows it while locked
 *   main process --world (windows)------> here ----> blob bumps into them (background mode)
 *   here --regions (blob + controls)----> main process: which spots must catch clicks
 */

import { createAudio } from "/js/audio.js";
import { createBlobCanvas } from "/js/blob-canvas.js";
import { createColorPicker } from "/js/color-picker.js";
import { BLOB } from "/js/config.js";
import { readAccentColor } from "/js/geometry.js";
import { createLockToggle } from "/js/lock-toggle.js";
import { MotionInput } from "/js/motion-input.js";
import { PointerInput } from "/js/pointer-input.js";
import { attachPalette } from "/desktop/color-palette.js";
import { applyAccent } from "/js/theme.js";

const api = window.desktop;
const state = await api.getState();

/* ---------- what the main process tells us ---------- */

let mode = state.mode;
let obstacles = []; // windows, menus and the selection box (background mode only)
let covered = false; // a maximised / fullscreen window hides the blob (background mode only)
let cursor = { x: -1, y: -1 };
let locked = false;

function applyWorld(world) {
  if (mode !== "background") {
    obstacles = [];
    covered = false;
    return;
  }
  obstacles = world.selection ? [...world.obstacles, world.selection] : world.obstacles;
  covered = world.covered;
}

let lastWorld = { obstacles: [], covered: false, selection: null };
api.onWorld((world) => {
  lastWorld = world;
  applyWorld(world);
});
api.onMode((next) => {
  mode = next;
  applyWorld(lastWorld);
});

/* ---------- the same pieces as the web app ---------- */

const audio = createAudio();
audio.unlock(); // the desktop app is allowed to play sound without a click first
const pointer = new PointerInput({ onGesture: audio.unlock });
const motion = new MotionInput(); // never started: no tilt on the desktop, plain gravity
const blob = createBlobCanvas({
  audio,
  pointer: pointer.state,
  motion,
  color: state.color ?? readAccentColor(),
  transparent: true,
  spawn: { x: window.innerWidth / 2, y: BLOB.RADIUS + 60 }, // starts high up and drops
  getObstacles: () => obstacles,
});

// The blob's colour is also the accent and cursor colour here (no tab, so no favicon).
applyAccent(state.color ?? readAccentColor(), { favicon: false });

let saveTimer = 0;
const colorPicker = createColorPicker({
  color: state.color ?? readAccentColor(),
  onChange: (hex) => {
    blob.setColor(hex);
    applyAccent(hex, { favicon: false });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api.saveColor(hex), 600);
  },
});
const palette = attachPalette(colorPicker.element);

const lockToggle = createLockToggle({
  onChange: (on) => {
    locked = on;
    pointer.setLocked(on);
  },
});

const app = document.createElement("div");
app.className = "app";
app.append(blob.canvas, colorPicker.element, lockToggle.element);
document.getElementById("root").append(app);

pointer.start();
blob.start();

/* ---------- cursor, lock, menu ---------- */

api.onTick((point) => {
  cursor = point;
  if (locked) {
    // The overlay is click-through, so the page never sees the real mouse: follow the one the app reports.
    pointer.state.x = point.x;
    pointer.state.y = point.y;
    pointer.state.hovering = true;
  }
});
api.onToggleLock(() => lockToggle.element.click());

let pressed = false;
window.addEventListener("pointerdown", () => (pressed = true), true);
window.addEventListener("pointerup", () => (pressed = false), true);
window.addEventListener("pointercancel", () => (pressed = false), true);
window.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  api.showMenu();
});

/* ---------- controls appear when you need them ---------- */

const REVEAL_MS = 2500; // how long they stay after you stop using them
const NEAR_PX = 30; // while locked, how close to a control's corner reveals it

const inside = (rect, pad = 0) =>
  cursor.x >= rect.left - pad && cursor.x <= rect.right + pad && cursor.y >= rect.top - pad && cursor.y <= rect.bottom + pad;

let revealedAt = 0;
let paletteIdleSince = 0;

function updateControls(bounds) {
  const now = performance.now();
  const pickerRect = colorPicker.element.getBoundingClientRect();
  const lockRect = lockToggle.element.getBoundingClientRect();
  const paletteRect = palette.element.getBoundingClientRect();

  const overBlob =
    !locked && !covered && bounds && cursor.x >= bounds[0] && cursor.x <= bounds[2] && cursor.y >= bounds[1] && cursor.y <= bounds[3];
  const nearCorner = locked && (inside(pickerRect, NEAR_PX) || inside(lockRect, NEAR_PX));
  const onControl = inside(pickerRect) || inside(lockRect) || (palette.isOpen() && inside(paletteRect));
  if (overBlob || nearCorner || onControl || pressed) revealedAt = now;

  // An open palette closes itself once the cursor has wandered off.
  if (palette.isOpen()) {
    if (inside(pickerRect, 80) || inside(paletteRect, 80)) paletteIdleSince = now;
    else if (now - paletteIdleSince > 1200) palette.close();
  } else {
    paletteIdleSince = now;
  }

  const visible = palette.isOpen() || now - revealedAt < REVEAL_MS;
  colorPicker.element.classList.toggle("is-hidden", !visible);
  lockToggle.element.classList.toggle("is-hidden", !visible);
  return visible;
}

/* ---------- tell the app what is solid ---------- */

const toArray = (r) => [r.left, r.top, r.width, r.height];

function frame() {
  const bounds = blob.getBounds();
  const visible = updateControls(bounds);
  const hidden = covered && mode === "background";
  blob.setHidden(hidden);

  const ui = [];
  if (visible) {
    ui.push(toArray(colorPicker.element.getBoundingClientRect()), toArray(lockToggle.element.getBoundingClientRect()));
    if (palette.isOpen()) ui.push(toArray(palette.element.getBoundingClientRect()));
  }
  api.sendRegions({ blob: bounds, ui, pressed, locked, hidden });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
