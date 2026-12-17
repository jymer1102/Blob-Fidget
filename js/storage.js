/**
 * Saved choices, gated by the visitor's cookie choice.
 *
 *   necessary   the choice itself ("blob-fidget:consent") - always allowed, it is how we remember "no"
 *   preferences blob colour and the tilt toggle - written to localStorage only after "Allow"
 *
 * Without consent a preference still works for the current page (it is kept in memory),
 * it just is not remembered. Allowing later saves what is in memory; declining later
 * deletes what was saved.
 */

import { MOTION, STORAGE } from "./config.js";

const PREFERENCE_KEYS = [STORAGE.COLOR_KEY, MOTION.STORAGE_KEY];
const CHANGE_EVENT = "blob-fidget:consent-change";

const memory = new Map();

function lsGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode, storage full ... the choice just won't be remembered */
  }
}
function lsRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

let memoryConsent = null; // used only if localStorage is unavailable

/** @returns {{preferences: boolean, at: number} | null}  null = no valid choice yet (never asked, expired, or unreadable) */
export function getConsent() {
  let record = memoryConsent;
  const raw = lsGet(STORAGE.CONSENT_KEY);
  if (raw) {
    try {
      record = JSON.parse(raw);
    } catch {
      record = null;
    }
  }
  if (!record || typeof record.preferences !== "boolean" || typeof record.at !== "number") return null;
  if (Date.now() - record.at > STORAGE.CONSENT_MAX_AGE_MS) return null;
  return record;
}

export function setConsent(preferences) {
  const record = { v: 1, preferences: Boolean(preferences), at: Date.now() };
  memoryConsent = record;
  lsSet(STORAGE.CONSENT_KEY, JSON.stringify(record));
  if (record.preferences) {
    for (const [key, value] of memory) lsSet(key, value); // save what was chosen before the answer
  } else {
    for (const key of PREFERENCE_KEYS) lsRemove(key);
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: record }));
  return record;
}

export function onConsentChange(callback) {
  window.addEventListener(CHANGE_EVENT, (event) => callback(event.detail));
}

const preferencesAllowed = () => getConsent()?.preferences === true;

/** Read a preference: from storage if allowed, otherwise what was set during this visit (or null). */
export function readPref(key) {
  if (memory.has(key)) return memory.get(key);
  return preferencesAllowed() ? lsGet(key) : null;
}

/** Remember a preference for this visit, and on this device too if allowed. */
export function writePref(key, value) {
  memory.set(key, value);
  if (preferencesAllowed()) lsSet(key, value);
}
