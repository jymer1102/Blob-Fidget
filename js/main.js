/**
 * Entry point: creates the pieces and puts them on the page.
 *
 *   audio ─┐
 *   pointer ┼─> blob (physics + renderer)      color picker ──> blob tint
 *   motion ─┘                                   tilt toggle  ──> motion on/off
 */

import { createAudio } from "./audio.js";
import { createBlobCanvas } from "./blob-canvas.js";
import { createColorPicker } from "./color-picker.js";
import { readAccentColor } from "./geometry.js";
import { MotionInput } from "./motion-input.js";
import { PointerInput } from "./pointer-input.js";
import { createTiltToggle } from "./tilt-toggle.js";

const audio = createAudio();
const pointer = new PointerInput({ onGesture: audio.unlock });
const motion = new MotionInput();
const blob = createBlobCanvas({ audio, pointer: pointer.state, motion, color: readAccentColor() });

const colorPicker = createColorPicker({ color: readAccentColor(), onChange: blob.setColor });
const tiltToggle = createTiltToggle({ onChange: (on) => motion.setEnabled(on) });

const app = document.createElement("div");
app.className = "app";
app.append(blob.canvas, colorPicker.element, tiltToggle.element);
document.getElementById("root").append(app);

pointer.start();
motion.start();
blob.start();
