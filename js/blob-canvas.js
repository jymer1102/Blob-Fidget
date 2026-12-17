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

const NO_OBSTACLES = [];

/**
 * @param {object} options
 * @param {boolean} [options.transparent]  see-through background (desktop app)
 * @param {{x:number,y:number}} [options.spawn]  where the blob starts (default: screen centre)
 * @param {() => number[][]} [options.getObstacles]  solid rectangles [x, y, w, h] the blob bumps into
 * @param {() => number} [options.getBottomInset]  height of a strip along the bottom that the blob keeps clear of
 *        (the website uses it for the legal links); read again whenever the window is resized
 */
export function createBlobCanvas({ audio, pointer, motion, color, transparent = false, spawn = null, getObstacles = null, getBottomInset = null }) {
  const canvas = document.createElement("canvas");
  canvas.className = "blob-canvas";

  const physics = new BlobPhysics(audio);
  const renderer = new BlobRenderer(canvas, { transparent });

  let currentColor = color;
  let width = window.innerWidth;
  let height = window.innerHeight; // the part of the screen the blob lives in
  let bottomInset = 0;
  let lastFrameAt = performance.now();
  let leftoverMs = 0; // time not yet consumed by a physics step
  let frameId = 0;
  let hidden = false;
  let lastPoints = [];

  function resize() {
    width = window.innerWidth;
    bottomInset = getBottomInset ? Math.max(0, getBottomInset()) : 0;
    height = window.innerHeight - bottomInset;
    renderer.resize(width, window.innerHeight);
    if (!physics.ready) physics.reset(width, height, spawn);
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
        obstacles: getObstacles ? getObstacles() : NO_OBSTACLES,
      });
      leftoverMs -= STEP_MS;
    }

    if (!physics.isHealthy()) physics.reset(width, height, spawn);

    lastPoints = physics.interpolate(leftoverMs / STEP_MS);
    if (hidden) renderer.clear();
    else renderer.draw(lastPoints, currentColor);

    frameId = requestAnimationFrame(frame);
  }

  return {
    canvas,
    setColor(hex) {
      currentColor = hex;
    },
    /** Stop drawing the blob (it keeps simulating). */
    setHidden(value) {
      hidden = value;
    },
    /** Bounding box of the blob right now, or null. */
    getBounds() {
      if (!lastPoints.length) return null;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of lastPoints) {
        if (p.x < x0) x0 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x;
        if (p.y > y1) y1 = p.y;
      }
      return [x0, y0, x1, y1];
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
