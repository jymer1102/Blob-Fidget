/**
 * Shared start-up for the pages that are not the blob itself (Terms, Privacy, Cookies, 404):
 * restore the blob's saved colour (accent, cursor, favicon) and show the cookie popup.
 */

import { initConsentBanner } from "./consent-banner.js";
import { STORAGE } from "./config.js";
import { readAccentColor } from "./geometry.js";
import { readPref } from "./storage.js";
import { applyAccent } from "./theme.js";

const saved = readPref(STORAGE.COLOR_KEY);
applyAccent(/^#[0-9a-f]{6}$/i.test(saved ?? "") ? saved : readAccentColor());
initConsentBanner();

// Copyright year in the footer: always the current year (the HTML holds a plain fallback for no-JS).
for (const node of document.querySelectorAll("[data-year]")) node.textContent = String(new Date().getFullYear());
