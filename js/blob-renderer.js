/**
 * Draws the blob: soft glow, glossy body, edge shading and a moving highlight.
 * Takes a list of {x, y} rim points and a colour; owns no physics.
 */

import { BLOB, RENDER } from "./config.js";
import { analyzeShape, hexToRgb, lerpAngle } from "./geometry.js";

const rgba = (c, a) => `rgba(${c.r},${c.g},${c.b},${a})`;
const lighten = (c, amount) => `rgb(${Math.min(255, c.r + amount)},${Math.min(255, c.g + amount)},${Math.min(255, c.b + amount)})`;
const darken = (c, amount) => `rgb(${Math.max(5, c.r - amount)},${Math.max(5, c.g - amount)},${Math.max(5, c.b - amount)})`;

export class BlobRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.look = null; // smoothed lighting values, so highlights glide instead of jumping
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

    const look = this._updateLook(shape);
    if (!Object.values(look).every(Number.isFinite)) return;

    const color = hexToRgb(colorHex);
    const outline = () => this._traceOutline(points);

    this._drawGlow(color, shape, look, outline);
    this._drawBody(color, shape, look, outline);
    this._drawShadingAndHighlight(color, shape, look, outline);
  }

  /**
   * Works out where the highlight and shadow belong for the current shape,
   * then eases toward those values so the lighting moves smoothly.
   */
  _updateLook(shape) {
    const { cx, cy, stretchAngle, squash, maxDist, lightAngle } = shape;
    const lightDir = lightAngle - Math.PI * 0.6;

    const highlightDistance = BLOB.RADIUS * (0.3 + (1 - squash) * 0.4);
    const target = {
      highlightX: cx + Math.cos(lightDir) * highlightDistance,
      highlightY: cy + Math.sin(lightDir) * highlightDistance,
      shadowX: cx - Math.cos(lightDir) * maxDist * 0.55,
      shadowY: cy - Math.sin(lightDir) * maxDist * 0.55,
      radius: maxDist,
      squash,
      stretchAngle,
      highlightAngle: lightDir - Math.PI * 0.1,
      highlightMajor: maxDist * (0.28 + squash * 0.08),
      highlightMinor: maxDist * (0.14 + squash * 0.05),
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
    l.shadowX += (target.shadowX - l.shadowX) * fast;
    l.shadowY += (target.shadowY - l.shadowY) * fast;
    l.radius += (target.radius - l.radius) * fast;
    l.squash += (target.squash - l.squash) * slow;
    l.stretchAngle = lerpAngle(l.stretchAngle, target.stretchAngle, slow);
    l.highlightAngle = lerpAngle(l.highlightAngle, target.highlightAngle, slow);
    l.highlightMajor += (target.highlightMajor - l.highlightMajor) * slow;
    l.highlightMinor += (target.highlightMinor - l.highlightMinor) * slow;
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
  _drawGlow(color, shape, look, outline) {
    const ctx = this.ctx;
    const outer = look.radius * (1.1 + look.squash * 0.35);
    const halo = ctx.createRadialGradient(shape.cx, shape.cy, look.radius * 0.4, shape.cx, shape.cy, outer * 1.6);
    halo.addColorStop(0, rgba(color, 0));
    halo.addColorStop(0.5, rgba(color, 0.12));
    halo.addColorStop(1, rgba(color, 0));

    ctx.beginPath();
    outline();
    ctx.shadowColor = rgba(color, 0.45);
    ctx.shadowBlur = (55 + look.squash * 20) * this.dpr;
    ctx.fillStyle = halo;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  /** The coloured body, light near the highlight and dark on the far side. */
  _drawBody(color, shape, look, outline) {
    const ctx = this.ctx;
    const outer = look.radius * (1.1 + look.squash * 0.35);
    const awayX = shape.cx + Math.cos(look.stretchAngle + Math.PI) * look.radius * 0.3;
    const awayY = shape.cy + Math.sin(look.stretchAngle + Math.PI) * look.radius * 0.3;

    const body = ctx.createRadialGradient(look.highlightX, look.highlightY, look.radius * 0.04, awayX, awayY, outer);
    body.addColorStop(0, lighten(color, 170));
    body.addColorStop(0.25, lighten(color, 70));
    body.addColorStop(0.72, `rgb(${color.r},${color.g},${color.b})`);
    body.addColorStop(1, darken(color, 70));

    ctx.beginPath();
    outline();
    ctx.fillStyle = body;
    ctx.fill();
  }

  /** Dark edges, flattened-blob tint and the glossy highlight, clipped to the body. */
  _drawShadingAndHighlight(color, shape, look, outline) {
    const { ctx, width, height } = this;
    const { cx, cy } = shape;

    ctx.save();
    ctx.beginPath();
    outline();
    ctx.clip();

    // Shadow on the side away from the light.
    const shade = ctx.createRadialGradient(look.shadowX, look.shadowY, look.radius * 0.1, cx, cy, look.radius * 1.15);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.65, "rgba(0,0,18,0.18)");
    shade.addColorStop(1, "rgba(0,0,20,0.52)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);

    // Darker rim, stronger when the blob is flattened.
    const rim = ctx.createRadialGradient(cx, cy, look.radius * (0.45 + look.squash * 0.2), cx, cy, look.radius * 1.12);
    rim.addColorStop(0, "rgba(0,0,0,0)");
    rim.addColorStop(1, `rgba(0,0,0,${0.3 + (1 - look.squash) * 0.25})`);
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, width, height);

    // Glossy highlight (an ellipse).
    ctx.save();
    ctx.translate(look.highlightX, look.highlightY);
    ctx.rotate(look.highlightAngle + Math.PI / 4);
    const gloss = ctx.createRadialGradient(0, 0, 0, 0, 0, look.highlightMajor);
    gloss.addColorStop(0, "rgba(255,255,255,0.72)");
    gloss.addColorStop(0.5, "rgba(255,255,255,0.28)");
    gloss.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gloss;
    ctx.scale(1, look.highlightMinor / look.highlightMajor);
    ctx.beginPath();
    ctx.arc(0, 0, look.highlightMajor, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Extra bounce-light on the far side while squashed.
    if (look.squash < 0.75) {
      const bx = cx + Math.cos(look.stretchAngle + Math.PI) * look.radius * 0.6;
      const by = cy + Math.sin(look.stretchAngle + Math.PI) * look.radius * 0.6;
      const bounce = ctx.createRadialGradient(bx, by, 0, bx, by, look.radius * 0.25);
      bounce.addColorStop(0, rgba({ r: Math.min(255, color.r + 200), g: Math.min(255, color.g + 200), b: Math.min(255, color.b + 200) }, 0.3 * (1 - look.squash)));
      bounce.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = bounce;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }
}
