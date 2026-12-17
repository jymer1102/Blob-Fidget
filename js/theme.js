/**
 * One colour for everything: whatever colour the blob is also becomes
 *   - the accent colour of the page  (--accent, plus --accent-text / --accent-contrast helpers)
 *   - the cursor colour              (--cursor-arrow / --cursor-pointer / --cursor-precision)
 *   - the favicon                    (a tiny copy of the blob, drawn by the blob's own renderer)
 *
 * applyAccent() is cheap to call every frame (the rainbow does): the page colour changes at once,
 * the cursor and favicon are redrawn at most every SLOW_MS.
 */

import { BlobRenderer } from "./blob-renderer.js";
import { BLOB } from "./config.js";
import { CURSOR_ART } from "./cursor-art.js";
import { hexToRgb, hslToHex, relativeLuminance, rgbToHsl } from "./geometry.js";

const SLOW_MS = 200;
const MIN_TEXT_LIGHTNESS = 45; // % - darker blobs get a lifted colour for text and cursors so they stay visible on the dark page
const FAVICON_SIZE = 64;
const FAVICON_SOURCE = 200; // drawn at the blob's real size, then scaled down so the shading keeps its proportions

let wanted = null; // last colour asked for
let wantsFavicon = true;
let timer = 0;
let lastSlow = -Infinity;

/** The accent colour with enough lightness to read on the dark page. */
export function legibleColor(hex) {
  const { h, s, l } = rgbToHsl(hexToRgb(hex));
  return l >= MIN_TEXT_LIGHTNESS ? hex : hslToHex(h, s, MIN_TEXT_LIGHTNESS);
}

/**
 * @param {string} hex  "#rrggbb"
 * @param {{favicon?: boolean}} [options]  favicon: false on screens that have no tab (desktop overlay)
 */
export function applyAccent(hex, { favicon = true } = {}) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  wanted = hex.toLowerCase();
  wantsFavicon = favicon;

  const root = document.documentElement.style;
  root.setProperty("--accent", wanted);
  root.setProperty("--accent-text", legibleColor(wanted));
  root.setProperty("--accent-contrast", relativeLuminance(hexToRgb(wanted)) > 0.4 ? "#0a0a0c" : "#ffffff");

  if (!timer) timer = setTimeout(runSlow, Math.max(0, SLOW_MS - (performance.now() - lastSlow)));
}

function runSlow() {
  timer = 0;
  lastSlow = performance.now();
  if (!wanted) return;
  updateCursors(legibleColor(wanted));
  if (wantsFavicon) updateFavicon(wanted);
}

/* ---------- cursors ---------- */

let cursorAlpha = null; // decoded once: { name: { x, y, alpha: Uint8ClampedArray } }
let cursorAlphaLoading = null;

function loadCursorAlpha() {
  cursorAlphaLoading ??= Promise.all(
    Object.entries(CURSOR_ART).map(async ([name, art]) => {
      const image = new Image();
      image.src = art.png;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      return [name, { x: art.x, y: art.y, width: image.width, height: image.height, data: ctx.getImageData(0, 0, image.width, image.height) }];
    }),
  ).then((entries) => {
    cursorAlpha = Object.fromEntries(entries);
  });
  return cursorAlphaLoading;
}

async function updateCursors(hex) {
  try {
    if (!cursorAlpha) await loadCursorAlpha();
  } catch {
    return; // keep the default cursors from css/style.css
  }
  const { r, g, b } = hexToRgb(hex);
  const root = document.documentElement.style;
  for (const [name, art] of Object.entries(cursorAlpha)) {
    const canvas = document.createElement("canvas");
    canvas.width = art.width;
    canvas.height = art.height;
    const ctx = canvas.getContext("2d");
    const pixels = new ImageData(new Uint8ClampedArray(art.data.data), art.width, art.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i] = r;
      pixels.data[i + 1] = g;
      pixels.data[i + 2] = b; // alpha stays: it is the cursor's shape
    }
    ctx.putImageData(pixels, 0, 0);
    root.setProperty(`--cursor-${name}`, `url("${canvas.toDataURL("image/png")}") ${art.x} ${art.y}`);
  }
}

/* ---------- favicon ---------- */

let faviconRenderer = null;
let faviconSource = null;
let faviconOut = null;
let faviconLink = null;

function circlePoints(cx, cy, radius, count) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

function updateFavicon(hex) {
  try {
    if (!faviconRenderer) {
      faviconSource = document.createElement("canvas");
      faviconRenderer = new BlobRenderer(faviconSource, { transparent: true });
      faviconRenderer.resize(FAVICON_SOURCE, FAVICON_SOURCE);
      faviconOut = document.createElement("canvas");
      faviconOut.width = FAVICON_SIZE;
      faviconOut.height = FAVICON_SIZE;
    }
    faviconRenderer.draw(circlePoints(FAVICON_SOURCE / 2, FAVICON_SOURCE / 2, BLOB.RADIUS, BLOB.POINTS), hex, { glow: false });

    const ctx = faviconOut.getContext("2d");
    ctx.clearRect(0, 0, FAVICON_SIZE, FAVICON_SIZE);
    ctx.imageSmoothingQuality = "high";
    const crop = BLOB.RADIUS * 2 + 4; // the blob plus a hair of margin
    const from = (FAVICON_SOURCE - crop) / 2;
    const scale = faviconSource.width / FAVICON_SOURCE;
    ctx.drawImage(faviconSource, from * scale, from * scale, crop * scale, crop * scale, 0, 0, FAVICON_SIZE, FAVICON_SIZE);

    if (!faviconLink) {
      for (const old of document.querySelectorAll('link[rel~="icon"]')) old.remove();
      faviconLink = document.createElement("link");
      faviconLink.rel = "icon";
      faviconLink.type = "image/png";
      document.head.append(faviconLink);
    }
    faviconLink.href = faviconOut.toDataURL("image/png");
  } catch {
    /* keep whatever icon the page already has */
  }
}
