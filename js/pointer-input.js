/**
 * One code path for mouse, touch and pen (Pointer Events).
 *
 * Exposes a plain state object the rest of the app reads every frame:
 *   x, y       latest pointer position (CSS px)
 *   held       true while the blob should be carried (a pressed button, or the lock is on)
 *   hovering   a mouse is over the page (used for the hover cursor)
 *   pressedAt  performance.now() when the current press started
 *
 * Pressing anywhere outside an element marked [data-ui] picks the blob up.
 */

import { HOLD } from "./config.js";

export class PointerInput {
  /**
   * @param {object} options
   * @param {() => void} options.onGesture  called on user gestures (unlocks audio)
   * @param {string} [options.ignoreSelector]  presses inside these elements are ignored
   */
  constructor({ onGesture, ignoreSelector = "[data-ui]" }) {
    this.state = { x: 0, y: 0, held: false, hovering: false, pressedAt: 0 };
    this.onGesture = onGesture;
    this.ignoreSelector = ignoreSelector;

    this._activeId = null; // pointerId currently carrying the blob
    this._locked = false; // lock button: the blob stays with the cursor without pressing
    this._releaseTimer = 0;

    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onLeaveWindow = this._onLeaveWindow.bind(this);
    this._onBlur = this._onBlur.bind(this);
  }

  start() {
    window.addEventListener("pointerdown", this._onDown);
    window.addEventListener("pointermove", this._onMove);
    window.addEventListener("pointerup", this._onUp);
    window.addEventListener("pointercancel", this._onUp);
    window.addEventListener("mouseout", this._onLeaveWindow);
    window.addEventListener("blur", this._onBlur);
  }

  stop() {
    window.removeEventListener("pointerdown", this._onDown);
    window.removeEventListener("pointermove", this._onMove);
    window.removeEventListener("pointerup", this._onUp);
    window.removeEventListener("pointercancel", this._onUp);
    window.removeEventListener("mouseout", this._onLeaveWindow);
    window.removeEventListener("blur", this._onBlur);
    clearTimeout(this._releaseTimer);
  }

  /** Lock the blob to the cursor (or let it go). Only the mouse position is followed while locked. */
  setLocked(locked) {
    this._locked = locked;
    clearTimeout(this._releaseTimer);
    if (locked) {
      this.state.held = true;
      this.state.pressedAt = performance.now();
    } else if (this._activeId === null) {
      this._release();
    }
  }

  _onDown(event) {
    this.onGesture?.();
    if (event.target.closest?.(this.ignoreSelector)) return;
    if (event.pointerType === "mouse" && event.button !== 0) return; // left button only

    clearTimeout(this._releaseTimer);
    this._activeId = event.pointerId;
    const s = this.state;
    s.x = event.clientX;
    s.y = event.clientY;
    s.held = true;
    s.pressedAt = performance.now();
    s.hovering = event.pointerType === "mouse";
  }

  _onMove(event) {
    const s = this.state;
    const isMouse = event.pointerType === "mouse";
    if (isMouse || event.pointerId === this._activeId) {
      s.x = event.clientX;
      s.y = event.clientY;
    }
    if (isMouse) s.hovering = true;
  }

  _onUp(event) {
    if (event.pointerId !== this._activeId) return;
    this._activeId = null;
    this.state.x = event.clientX;
    this.state.y = event.clientY;
    if (event.pointerType !== "mouse") this.state.hovering = false;
    this.onGesture?.(); // touch only counts as a gesture for audio on release

    // A quick tap still "holds" for a moment, so the blob visibly glides toward
    // the tap instead of barely twitching.
    const remaining = HOLD.MIN_HOLD_MS - (performance.now() - this.state.pressedAt);
    clearTimeout(this._releaseTimer);
    if (remaining > 0) this._releaseTimer = setTimeout(() => this._release(), remaining);
    else this._release();
  }

  _onLeaveWindow(event) {
    if (!event.relatedTarget) this.state.hovering = false;
  }

  /** Window lost focus mid-press: let go so the blob is never stuck. */
  _onBlur() {
    this._activeId = null;
    clearTimeout(this._releaseTimer);
    this._release();
  }

  _release() {
    this.state.held = this._locked;
  }
}
