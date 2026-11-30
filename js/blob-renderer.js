/**
 * Draws the blob as a glossy 3D object lit from one fixed direction.
 *
 * Every shade (highlight, shadow, rim) is built from the blob's own hue, never
 * from black or white overlays, so the colour stays the same however the blob
 * is squashed or stretched. Takes a list of {x, y} rim points and a hex
 * colour; owns no physics.
 */

import { BLOB, RENDER } from "./config.js";
import { analyzeShape, clamp, hexToRgb, rgbToHsl } from "./geometry.js";

export class BlobRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.look = null; // smoothed highlight values, so the lighting glides instead of jumping
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, RENDER.MAX_DPR);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  draw(points, colorHex) {
    const { ctx, width, height } = this;
    ctx.fillStyle = RENDER.BACKGROUND;
    ctx.fillRect(0, 0, width, height);
    if (points.length === 0) return;

    const shape = analyzeShape(points);
    if (![shape.cx, shape.cy, shape.maxDist].every(Number.isFinite) || shape.maxDist < 1) return;

    const look = this._updateLook(points, shape);
    if (!Object.values(look).every(Number.isFinite)) return;

    const tones = this._tones(colorHex);
    const outline = () => this._traceOutline(points);

    this._drawGlow(tones, shape, outline);
    this._drawBody(tones, shape, look, outline);
    this._drawShading(tones, points, shape, look, outline);
  }

  /**
   * Every shade of the blob, all from one hue. Lightness moves, hue stays,
   * and saturation is kept up in the shadows so they stay colourful, not grey.
   */
  _tones(colorHex) {
    const { h, s, l } = rgbToHsl(hexToRgb(colorHex));
    const hsla = (sat, light, a = 1) => `hsla(${h.toFixed(1)},${clamp(sat, 0, 100).toFixed(1)}%,${clamp(light, 0, 100).toFixed(1)}%,${a})`;
    return {
      base: hsla(s, l),
      glow: hsla(s, l, 0.45),
      glowSoft: (a) => hsla(s, l, a),
      lit: hsla(s * 0.95, l + (100 - l) * 0.3),
      sheen: (a) => hsla(s, l + (100 - l) * 0.5, a),
      spec: (a) => hsla(s * 0.6, 96, a),
      shadow: hsla(s * 1.05 + 4, l * 0.62),
      deep: hsla(s * 1.05 + 6, l * 0.34),
      deepA: (a) => hsla(s * 1.05 + 6, l * 0.3, a),
      bounce: (a) => hsla(100, clamp(l, 45, 62), a),
    };
  }

  /**
   * Finds where the highlight belongs. The light direction is fixed, so the
   * highlight rides along the blob's lit edge instead of hopping around as
   * the shape changes. Eased so it glides.
   */
  _updateLook(points, shape) {
    const { cx, cy, maxDist } = shape;
    const angle = RENDER.LIGHT_ANGLE;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    // How far the blob reaches toward the light, and sideways across it.
    let toward = 0;
    let across = 0;
    for (const p of points) {
      const px = p.x - cx;
      const py = p.y - cy;
      toward = Math.max(toward, px * dx + py * dy);
      across = Math.max(across, Math.abs(-px * dy + py * dx));
    }

    const target = {
      highlightX: cx + dx * toward * 0.5,
      highlightY: cy + dy * toward * 0.5,
      radius: maxDist,
      major: clamp(across * 0.55, 8, BLOB.RADIUS * 0.7),
      minor: clamp(toward * 0.3, 6, BLOB.RADIUS * 0.3),
    };

    if (!this.look) {
      this.look = { ...target };
      return this.look;
    }
    const fast = RENDER.FAST_EASE;
    const slow = RENDER.SLOW_EASE;
    const l = this.look;
    l.highlightX += (target.highlightX - l.highlightX) * fast;
    l.highlightY += (target.highlightY - l.highlightY) * fast;
    l.radius += (target.radius - l.radius) * fast;
    l.major += (target.major - l.major) * slow;
    l.minor += (target.minor - l.minor) * slow;
    return l;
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

  /** Soft coloured halo behind the blob. */
  _drawGlow(tones, shape, outline) {
    const ctx = this.ctx;
    const r = shape.maxDist;
    const halo = ctx.createRadialGradient(shape.cx, shape.cy, r * 0.4, shape.cx, shape.cy, r * 1.9);
    halo.addColorStop(0, tones.glowSoft(0));
    halo.addColorStop(0.5, tones.glowSoft(0.12));
    halo.addColorStop(1, tones.glowSoft(0));

    ctx.beginPath();
    outline();
    ctx.shadowColor = tones.glow;
    ctx.shadowBlur = 65 * this.dpr;
    ctx.fillStyle = halo;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  /** The body: its own colour across most of it, lighter toward the light, deeper (same hue) away from it. */
  _drawBody(tones, shape, look, outline) {
    const ctx = this.ctx;
    const dx = Math.cos(RENDER.LIGHT_ANGLE);
    const dy = Math.sin(RENDER.LIGHT_ANGLE);
    const r = look.radius;

    const body = ctx.createRadialGradient(
      look.highlightX, look.highlightY, r * 0.05,
      shape.cx - dx * r * 0.25, shape.cy - dy * r * 0.25, r * 1.25,
    );
    body.addColorStop(0, tones.lit);
    body.addColorStop(0.22, tones.lit);
    body.addColorStop(0.5, tones.base);
    body.addColorStop(0.82, tones.shadow);
    body.addColorStop(1, tones.deep);

    ctx.beginPath();
    outline();
    ctx.fillStyle = body;
    ctx.fill();
  }

  /** Inner shadow, reflected rim light, soft sheen and a crisp glint, all clipped to the body. */
  _drawShading(tones, points, shape, look, outline) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    // Shading widths stay near the resting size, so a stretched blob isn't swamped by edge shading.
    const r = clamp(look.radius, BLOB.RADIUS * 0.8, BLOB.RADIUS * 1.15);
    const dx = Math.cos(RENDER.LIGHT_ANGLE);
    const dy = Math.sin(RENDER.LIGHT_ANGLE);

    // Bounding box of the blob, so the shadow paths stay small.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }

    /** Inner shadow: the blob's edge casts `color` inward, shifted by (ox, oy). */
    const innerShadow = (color, blur, ox, oy) => {
      const m = blur * 1.5 + Math.hypot(ox, oy) + 20;
      ctx.save();
      ctx.beginPath();
      outline();
      ctx.clip();
      ctx.beginPath();
      ctx.rect(minX - m, minY - m, maxX - minX + m * 2, maxY - minY + m * 2);
      outline();
      ctx.shadowColor = color;
      ctx.shadowBlur = blur * dpr;
      ctx.shadowOffsetX = ox * dpr;
      ctx.shadowOffsetY = oy * dpr;
      ctx.fillStyle = "#000";
      ctx.fill("evenodd");
      ctx.restore();
    };

    // Depth: the edge darkens (in the blob's own deep colour), most on the side away from the light.
    innerShadow(tones.deepA(0.95), r * 0.5, dx * r * 0.14, dy * r * 0.14);
    // Reflected light hugging the shadow-side edge makes it read as a rounded 3D form.
    innerShadow(tones.bounce(0.55), r * 0.1, dx * r * 0.06, dy * r * 0.06);

    ctx.save();
    ctx.beginPath();
    outline();
    ctx.clip();

    const glint = (cx, cy, major, minor, stops) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(RENDER.LIGHT_ANGLE + Math.PI / 2); // long axis runs along the surface, not into it
      ctx.scale(1, minor / major);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, major);
      for (const [stop, color] of stops) g.addColorStop(stop, color);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, major, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // Broad tinted sheen, then a small crisp glint on top.
    glint(look.highlightX, look.highlightY, look.major, look.minor, [
      [0, tones.sheen(0.5)],
      [0.55, tones.sheen(0.16)],
      [1, tones.sheen(0)],
    ]);
    glint(look.highlightX - dx * look.minor * 0.15, look.highlightY - dy * look.minor * 0.15, look.major * 0.42, look.minor * 0.5, [
      [0, tones.spec(0.9)],
      [0.6, tones.spec(0.35)],
      [1, tones.spec(0)],
    ]);

    ctx.restore();
  }
}
