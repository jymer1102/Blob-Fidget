/**
 * Creates the full-screen canvas and runs the loop that ties everything together:
 *
 *   input  ->  BlobPhysics (fixed 60 Hz steps)  ->  BlobRenderer (every screen frame)
 *
 * Physics always ticks at 60 Hz so it feels the same on every device. The
 * drawing, however, blends between the last two physics states. That keeps the
 * blob perfectly smooth on 90 / 120 / 144 Hz screens (without the blending it
 * would visibly stutter next to the cursor, which the OS draws at full speed).
 */

import { STEP_MS } from "./config.js";
import { BlobPhysics } from "./blob-physics.js";
import { BlobRenderer } from "./blob-renderer.js";

const MAX_FRAME_MS = 100; // after a hidden tab, don't try to "catch up" for ages
const HOVER_DISTANCE = 10; // how close the cursor must be to a rim point to count as "over the blob"

export function createBlobCanvas({ audio, pointer, motion, color }) {
  const canvas = document.createElement("canvas");
  canvas.className = "blob-canvas";

  const physics = new BlobPhysics(audio);
  const renderer = new BlobRenderer(canvas);

  let currentColor = color;
  let width = window.innerWidth;
  let height = window.innerHeight;
  let lastFrameAt = performance.now();
  let leftoverMs = 0; // time not yet consumed by a physics step
  let frameId = 0;
  let overBlob = false;
  let heldClass = false;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.resize(width, height);
    if (!physics.ready) physics.reset(width, height);
  }

  /** Is the mouse over the blob? (inside the outline, or very near its edge) */
  function isMouseOverBlob() {
    if (!pointer.hovering) return false;
    const { x, y } = pointer;
    const pts = physics.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i];
      const b = pts[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return true;
    return pts.some((p) => Math.hypot(p.x - x, p.y - y) < HOVER_DISTANCE);
  }

  function frame(now) {
    const elapsed = Math.min(now - lastFrameAt, MAX_FRAME_MS);
    lastFrameAt = now;
    leftoverMs += elapsed;

    while (leftoverMs >= STEP_MS) {
      physics.step({
        width,
        height,
        gravity: motion.gravity,
        pointer,
        shake: motion.consumeShake(),
        now: performance.now(),
      });
      leftoverMs -= STEP_MS;
    }

    if (!physics.isHealthy()) physics.reset(width, height);

    renderer.draw(physics.interpolate(leftoverMs / STEP_MS), currentColor);

    // Cursor styling (see .over-blob / .is-dragging in style.css)
    const over = isMouseOverBlob();
    if (over !== overBlob) {
      overBlob = over;
      canvas.classList.toggle("over-blob", over);
    }
    if (pointer.held !== heldClass) {
      heldClass = pointer.held;
      canvas.classList.toggle("is-dragging", heldClass);
    }

    frameId = requestAnimationFrame(frame);
  }

  return {
    canvas,
    setColor(hex) {
      currentColor = hex;
    },
    start() {
      resize();
      window.addEventListener("resize", resize);
      lastFrameAt = performance.now();
      frameId = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
    },
  };
}
