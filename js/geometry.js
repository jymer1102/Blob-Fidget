/** Small pure helpers: polygon maths and colour conversion. */

import { RENDER } from "./config.js";

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Area of the polygon described by `points` (shoelace formula). */
export function polygonArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum * 0.5);
}

export function centroidOf(points) {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/**
 * Describes the blob's current shape:
 *  stretchAngle - direction of its longest axis
 *  squash       - shortest / longest radius (1 = round, small = flattened)
 *  lightAngle   - direction the highlight should sit
 */
export function analyzeShape(points) {
  const { x: cx, y: cy } = centroidOf(points);
  let maxDist = 0;
  let minDist = Infinity;
  let farthest = 0;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i].x - cx, points[i].y - cy);
    if (d > maxDist) {
      maxDist = d;
      farthest = i;
    }
    if (d < minDist) minDist = d;
  }
  const stretchAngle = Math.atan2(points[farthest].y - cy, points[farthest].x - cx);
  return {
    cx,
    cy,
    stretchAngle,
    squash: minDist / maxDist,
    maxDist,
    minDist,
    lightAngle: stretchAngle + Math.PI * 0.5,
  };
}

/** Blend two angles the short way round. */
export function lerpAngle(from, to, t) {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

/* ---------- colour ---------- */

export function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return m
    ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) }
    : { r: 0, g: 255, b: 170 };
}

/** {r,g,b} (0-255) to {h (degrees), s (0-100), l (0-100)}. */
export function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

/** Fully saturated colour for a hue in degrees, as "#rrggbb". */
export function hueToHex(hue) {
  const channel = (offset) => {
    const k = (offset + hue / 30) % 12;
    return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  return (
    "#" +
    [channel(0), channel(8), channel(4)]
      .map((v) => Math.round(255 * v).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** HSL (degrees, 0-100, 0-100) to "#rrggbb". */
export function hslToHex(h, s, l) {
  const sat = clamp(s, 0, 100) / 100;
  const light = clamp(l, 0, 100) / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return light - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  return "#" + [channel(0), channel(8), channel(4)].map((v) => Math.round(255 * v).toString(16).padStart(2, "0")).join("");
}

/** WCAG relative luminance (0 = black, 1 = white). */
export function relativeLuminance({ r, g, b }) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Reads --accent from css/style.css so the blob's default tint follows it. */
export function readAccentColor() {
  try {
    let v = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(v)) v = "#" + [...v.slice(1)].map((c) => c + c).join("");
    return /^#[0-9a-f]{6}$/.test(v) ? v : RENDER.FALLBACK_COLOR;
  } catch {
    return RENDER.FALLBACK_COLOR;
  }
}
