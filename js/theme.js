/**
 * One colour for everything: whatever colour the blob is also becomes
 *   - the accent colour of the page  (--accent, plus --accent-text / --accent-contrast helpers)
 *   - the cursor colour              (--cursor-arrow / --cursor-pointer / --cursor-precision)
 *   - the favicon                    (the Blob Fidget icon artwork, recoloured pixel by pixel)
 *
 * applyAccent() is cheap to call every frame (the rainbow does): the page colour changes at once,
 * the cursor and favicon are redrawn at most every SLOW_MS.
 */

import { CURSOR_ART } from "./cursor-art.js";
import { hexToRgb, hslToHex, relativeLuminance, rgbToHsl } from "./geometry.js";

const SLOW_MS = 200;
const MIN_TEXT_LIGHTNESS = 45; // % - darker blobs get a lifted colour for text and cursors so they stay visible on the dark page
const FAVICON_SIZE = 64;
const FAVICON_ART = "/icons/blob_fidget_icon.png"; // the icon as designed (blue)
// The colour the artwork was painted in (HSL: hue in degrees, lightness 0-1). Recolouring moves it from here to the target.
const ART_HUE = 208;
const ART_LIGHTNESS = 0.65;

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

let faviconBase = null; // the artwork, cropped tight and scaled to FAVICON_SIZE: ImageData
let faviconLoading = null;
let faviconOut = null;
let faviconLink = null;

function loadFaviconArt() {
  faviconLoading ??= (async () => {
    const image = new Image();
    image.src = FAVICON_ART;
    await image.decode();

    // Find where the artwork actually is inside its transparent padding, so the tab icon is as big as it can be.
    const full = document.createElement("canvas");
    full.width = image.width;
    full.height = image.height;
    const fullCtx = full.getContext("2d", { willReadFrequently: true });
    fullCtx.drawImage(image, 0, 0);
    const { data } = fullCtx.getImageData(0, 0, full.width, full.height);
    let minX = full.width, minY = full.height, maxX = -1, maxY = -1;
    for (let y = 0; y < full.height; y++) {
      for (let x = 0; x < full.width; x++) {
        if (data[(y * full.width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) throw new Error("empty icon");

    const side = Math.max(maxX - minX + 1, maxY - minY + 1) * 1.06; // a hair of margin
    const cx = (minX + maxX + 1) / 2;
    const cy = (minY + maxY + 1) / 2;
    faviconOut = document.createElement("canvas");
    faviconOut.width = FAVICON_SIZE;
    faviconOut.height = FAVICON_SIZE;
    const ctx = faviconOut.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, cx - side / 2, cy - side / 2, side, side, 0, 0, FAVICON_SIZE, FAVICON_SIZE);
    faviconBase = ctx.getImageData(0, 0, FAVICON_SIZE, FAVICON_SIZE);
  })();
  return faviconLoading;
}

/** r,g,b 0-255 -> [h 0-360, s 0-1, l 0-1] */
function toHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function toRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * Moves every pixel of the artwork from its original blue to the target colour: hue follows the target
 * (keeping the artwork's little hue shifts), saturation scales with the target's, and lightness is stretched
 * so the artwork's base tone lands on the target's lightness while black stays black and the white glint stays white.
 */
function recolor(base, hex) {
  const { r: tr, g: tg, b: tb } = hexToRgb(hex);
  const [th, ts, tl] = toHsl(tr, tg, tb);
  const out = new ImageData(new Uint8ClampedArray(base.data), base.width, base.height);
  const px = out.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const [h, s, l] = toHsl(px[i], px[i + 1], px[i + 2]);
    const hue = (th + (h - ART_HUE) + 360) % 360;
    const sat = Math.min(1, s * ts);
    const light = l <= ART_LIGHTNESS ? tl * (l / ART_LIGHTNESS) : tl + (1 - tl) * ((l - ART_LIGHTNESS) / (1 - ART_LIGHTNESS));
    const [r, g, b] = toRgb(hue, sat, Math.min(1, Math.max(0, light)));
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b; // alpha untouched: it is the blob's outline
  }
  return out;
}

async function updateFavicon(hex) {
  try {
    if (!faviconBase) await loadFaviconArt();
    faviconOut.getContext("2d").putImageData(recolor(faviconBase, hex), 0, 0);
    if (!faviconLink) {
      for (const old of document.querySelectorAll('link[rel~="icon"]')) old.remove();
      faviconLink = document.createElement("link");
      faviconLink.rel = "icon";
      faviconLink.type = "image/png";
      document.head.append(faviconLink);
    }
    const dataUrl = faviconOut.toDataURL("image/png");
    faviconLink.href = dataUrl;
    // Pages that show the favicon in their header (the legal pages' top-left icon) stay in step with the tab icon.
    for (const img of document.querySelectorAll("img[data-favicon]")) img.src = dataUrl;
  } catch {
    /* keep whatever icon the page already has */
  }
}
