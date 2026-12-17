/**
 * Entry point: creates the pieces and puts them on the page.
 *
 *   audio ─┐
 *   pointer ┼─> blob (physics + renderer)      color picker ──> blob tint
 *   motion ─┘                                   tilt toggle  ──> motion on/off
 *                                               lock toggle  ──> blob follows the cursor
 *
 * The blob's colour is also the page's accent colour, the cursor colour and the favicon (theme.js),
 * and it is remembered between visits if the visitor allowed saved settings (storage.js).
 */

import { createAudio } from "./audio.js";
import { createBlobCanvas } from "./blob-canvas.js";
import { createColorPicker } from "./color-picker.js";
import { initConsentBanner } from "./consent-banner.js";
import { STORAGE } from "./config.js";
import { readAccentColor } from "./geometry.js";
import { createLockToggle } from "./lock-toggle.js";
import { MotionInput } from "./motion-input.js";
import { PointerInput } from "./pointer-input.js";
import { readPref, writePref } from "./storage.js";
import { applyAccent } from "./theme.js";
import { createTiltToggle } from "./tilt-toggle.js";

const savedColor = readPref(STORAGE.COLOR_KEY);
const startColor = /^#[0-9a-f]{6}$/i.test(savedColor ?? "") ? savedColor : readAccentColor();
applyAccent(startColor);

let saveTimer = 0;
function onColorChange(hex, { rainbow }) {
  blob.setColor(hex);
  applyAccent(hex);
  if (rainbow) return; // the rainbow is a toy, not a choice worth remembering
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writePref(STORAGE.COLOR_KEY, hex), 300); // the colour dialog fires many times while dragging
}

const audio = createAudio();
const pointer = new PointerInput({ onGesture: audio.unlock });
const motion = new MotionInput();
const blob = createBlobCanvas({
  audio,
  pointer: pointer.state,
  motion,
  color: startColor,
  // keep the blob's floor just above the legal links instead of on top of them
  getBottomInset: () => {
    const links = document.querySelector(".legal-links");
    return links ? window.innerHeight - links.getBoundingClientRect().top + 6 : 0;
  },
});

const colorPicker = createColorPicker({ color: startColor, onChange: onColorChange });
const tiltToggle = createTiltToggle({ onChange: (on) => motion.setEnabled(on) });
const lockToggle = createLockToggle({ onChange: (locked) => pointer.setLocked(locked) });

const app = document.createElement("div");
app.className = "app";
app.append(blob.canvas, colorPicker.element, lockToggle.element, tiltToggle.element);
document.getElementById("root").append(app);

pointer.start();
motion.start();
blob.start();
initConsentBanner();
