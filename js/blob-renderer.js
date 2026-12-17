/**
 * Draws the blob as a glossy 3D object lit from one fixed direction.
 *
 * The look is built to stay the same however the blob is dragged:
 *   - nothing is remembered between frames, so nothing can get stuck;
 *   - the lighting is measured from the blob's current outline every frame, so
 *     it always spans the whole shape, however stretched, squashed or twisted;
 *   - every shade is the blob's own hue (never black or white overlays), so the
 *     colour can't drift toward grey.
 *
 * Takes a list of {x, y} rim points and a hex colour; owns no physics.
 */

import { BLOB, RENDER } from "./config.js";
import { clamp, hexToRgb, rgbToHsl } from "./geometry.js";

const EDGE_STEPS = 24; // layers that fake a soft edge falloff
const EDGE_ALPHA = 0.04; // strength of each layer

export class BlobRenderer {
  /** @param {{transparent?: boolean}} [options] transparent: clear to see-through instead of painting the background (desktop app) */
  constructor(canvas, { transparent = false } = {}) {
    this.canvas = canvas;
    this.transparent = transparent;
    this.ctx = canvas.getContext("2d");
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, RENDER.MAX_DPR);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /** Wipe the canvas to the background (or to see-through). */
  clear() {
    const { ctx, width, height } = this;
    if (this.transparent) {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = RENDER.BACKGROUND;
      ctx.fillRect(0, 0, width, height);
    }
  }

  /** @param {{glow?: boolean}} [options] glow: false skips the soft halo (used for the favicon) */
  draw(points, colorHex, { glow = true } = {}) {
    const { ctx } = this;
    this.clear();
    if (points.length < 3 || !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return;

    const frame = this._measure(points);
    const tones = this._tones(colorHex);
    const outline = () => this._traceOutline(points);

    if (glow) this._drawGlow(tones, outline);
    this._drawBody(tones, frame, outline);
    this._drawShading(tones, frame, outline);
  }

  /**
   * Where the blob sits relative to the light, measured fresh each frame:
   * its centre, how far it reaches toward / away from the light, and how wide
   * it is across the light direction.
   */
  _measure(points) {
    let cx = 0;
    let cy = 0;
    for (const p of points) {
      cx += p.x;
      cy += p.y;
    }
    cx /= points.length;
    cy /= points.length;

    const dx = Math.cos(RENDER.LIGHT_ANGLE);
    const dy = Math.sin(RENDER.LIGHT_ANGLE);
    let toward = 0; // farthest reach toward the light
    let away = 0; // farthest reach away from it
    let across = 0; // half-width perpendicular to the light
    for (const p of points) {
      const px = p.x - cx;
      const py = p.y - cy;
      const along = px * dx + py * dy;
      toward = Math.max(toward, along);
      away = Math.max(away, -along);
      across = Math.max(across, Math.abs(-px * dy + py * dx));
    }
    toward = Math.max(toward, 6);
    away = Math.max(away, 6);
    across = Math.max(across, 6);

    return {
      cx,
      cy,
      dx,
      dy,
      toward,
      away,
      across,
      // Gradient line from the lit end of the blob to its shadowed end.
      litX: cx + dx * toward,
      litY: cy + dy * toward,
      darkX: cx - dx * away,
      darkY: cy - dy * away,
    };
  }

  /**
   * Every shade of the blob, all from one hue. Lightness moves, hue stays,
   * and saturation is kept up in the shadows so they stay colourful.
   */
  _tones(colorHex) {
    const { h, s, l } = rgbToHsl(hexToRgb(colorHex));
    const hsla = (sat, light, a = 1) => `hsla(${h.toFixed(1)},${clamp(sat, 0, 100).toFixed(1)}%,${clamp(light, 0, 100).toFixed(1)}%,${a})`;
    return {
      base: hsla(s, l),
      glow: hsla(s, l, 0.5),
      lit: hsla(s * 0.95, l + (100 - l) * 0.28),
      shadow: hsla(s * 1.05 + 4, l * 0.66),
      edge: (a) => hsla(s * 1.05 + 6, l * 0.3, a),
      rim: (a) => hsla(100, clamp(l, 45, 62), a), // reflected light: vivid, not pale
      sheen: (a) => hsla(s, l + (100 - l) * 0.5, a),
      spec: (a) => hsla(s * 0.6, 96, a),
    };
  }

  /** Smooth closed curve through the rim points. */
  _traceOutline(points) {
    const ctx = this.ctx;
    const n = points.length;
    const last = points[n - 1];
    ctx.moveTo((last.x + points[0].x) / 2, (last.y + points[0].y) / 2);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const next = points[(i + 1) % n];
      ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
    }
    ctx.closePath();
  }

  /** Soft coloured halo behind the blob (the body is painted over the shape itself). */
  _drawGlow(tones, outline) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    outline();
    ctx.shadowColor = tones.glow;
    ctx.shadowBlur = 60 * this.dpr;
    ctx.fillStyle = tones.base;
    ctx.fill();
    ctx.restore();
  }

  /** Flat colour with a smooth light-to-shadow sweep that always spans the whole blob. */
  _drawBody(tones, f, outline) {
    const ctx = this.ctx;
    const sweep = ctx.createLinearGradient(f.litX, f.litY, f.darkX, f.darkY);
    sweep.addColorStop(0, tones.lit);
    sweep.addColorStop(0.35, tones.base);
    sweep.addColorStop(0.7, tones.base);
    sweep.addColorStop(1, tones.shadow);

    ctx.beginPath();
    outline();
    ctx.fillStyle = sweep;
    ctx.fill();
  }

  /** Soft dark edge, reflected rim light, broad sheen and a crisp glint, all clipped to the body. */
  _drawShading(tones, f, outline) {
    const ctx = this.ctx;
    const R = BLOB.RADIUS;

    ctx.save();
    ctx.beginPath();
    outline();
    ctx.clip();
    ctx.lineJoin = "round";

    // Depth: the edge darkens toward the rim. Stacked strokes build a soft falloff
    // that follows the outline, so it works for any shape and never flips or vanishes.
    const edgeWidth = R * 0.34; // visible width of the dark edge
    ctx.strokeStyle = tones.edge(EDGE_ALPHA);
    for (let i = 0; i < EDGE_STEPS; i++) {
      ctx.lineWidth = 2 * edgeWidth * (1 - i / EDGE_STEPS);
      ctx.beginPath();
      outline();
      ctx.stroke();
    }

    // Reflected light hugging the edge on the shadowed side, so it reads as rounded.
    // A few thinning strokes give it a soft inner edge instead of a hard line.
    for (const width of [16, 11, 7, 3]) {
      const bounce = ctx.createLinearGradient(f.litX, f.litY, f.darkX, f.darkY);
      bounce.addColorStop(0, tones.rim(0));
      bounce.addColorStop(0.55, tones.rim(0));
      bounce.addColorStop(1, tones.rim(0.3));
      ctx.strokeStyle = bounce;
      ctx.lineWidth = width;
      ctx.beginPath();
      outline();
      ctx.stroke();
    }

    // Highlight: rides along the lit edge, kept inside the body and a steady size.
    const reach = Math.min(f.toward * 0.55, R * 0.55);
    const hx = f.cx + f.dx * reach;
    const hy = f.cy + f.dy * reach;
    const major = clamp(f.across * 0.5, 12, R * 0.62);
    const minor = clamp(f.toward * 0.3, 8, R * 0.26);

    const glint = (x, y, a, b, stops) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(RENDER.LIGHT_ANGLE + Math.PI / 2); // long axis runs along the surface
      ctx.scale(1, b / a);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, a);
      for (const [stop, color] of stops) g.addColorStop(stop, color);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    glint(hx, hy, major, minor, [
      [0, tones.sheen(0.5)],
      [0.55, tones.sheen(0.16)],
      [1, tones.sheen(0)],
    ]);
    glint(hx - f.dx * minor * 0.15, hy - f.dy * minor * 0.15, major * 0.42, minor * 0.5, [
      [0, tones.spec(0.9)],
      [0.6, tones.spec(0.35)],
      [1, tones.spec(0)],
    ]);

    ctx.restore();
  }
}
