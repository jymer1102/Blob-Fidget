/**
 * Phone tilt -> gravity direction, phone shake -> a kick.
 * Does nothing until enabled (see tilt-toggle.js).
 */

import { MOTION, PHYSICS } from "./config.js";
import { clamp } from "./geometry.js";

export class MotionInput {
  constructor() {
    this.enabled = false;
    /** Gravity the physics should use this step. */
    this.gravity = { x: 0, y: PHYSICS.GRAVITY };
    this._shakePending = false;
    this._lastShakeAt = 0;

    this._onOrientation = this._onOrientation.bind(this);
    this._onMotion = this._onMotion.bind(this);
  }

  start() {
    window.addEventListener("deviceorientation", this._onOrientation);
    window.addEventListener("devicemotion", this._onMotion);
  }

  stop() {
    window.removeEventListener("deviceorientation", this._onOrientation);
    window.removeEventListener("devicemotion", this._onMotion);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.gravity.x = 0;
      this.gravity.y = PHYSICS.GRAVITY;
      this._shakePending = false;
    }
  }

  /** Returns true once per detected shake. */
  consumeShake() {
    const pending = this._shakePending;
    this._shakePending = false;
    return pending;
  }

  _onOrientation(event) {
    if (!this.enabled || (event.gamma == null && event.beta == null)) return;
    const range = MOTION.TILT_RANGE_DEG;
    const sideways = clamp(event.gamma ?? 0, -range, range);
    const forward = clamp((event.beta ?? 0) - MOTION.TILT_LEVEL_BETA, -range, range);
    const strength = PHYSICS.GRAVITY * MOTION.TILT_STRENGTH;
    this.gravity.x = (sideways / range) * strength;
    this.gravity.y = (forward / range) * strength + PHYSICS.GRAVITY * 0.3;
  }

  _onMotion(event) {
    if (!this.enabled) return;
    const a = event.accelerationIncludingGravity;
    if (!a) return;
    const magnitude = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
    const now = performance.now();
    if (magnitude > MOTION.SHAKE_THRESHOLD && now - this._lastShakeAt > MOTION.SHAKE_COOLDOWN_MS) {
      this._lastShakeAt = now;
      this._shakePending = true;
    }
  }
}
