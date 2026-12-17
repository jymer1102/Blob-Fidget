/**
 * The cookie popup. A small non-modal <dialog> at the bottom of the page: the visitor can keep
 * using the page while it is open, and both answers have the same weight.
 *
 *   "Allow saved settings"  -> blob colour and tilt setting are remembered on this device
 *   "Necessary only"        -> nothing but this choice is stored
 *
 * The choice is saved in localStorage (see storage.js) and asked again after 12 months.
 * Any element with [data-cookie-settings] reopens the popup; any element with
 * [data-consent-status] shows the current choice.
 */

import { getConsent, onConsentChange, setConsent } from "./storage.js";

let dialog = null;
let currentLine = null;
let announce = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "text") node.textContent = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function build() {
  dialog = el("dialog", { class: "consent", "aria-labelledby": "consent-title", "data-ui": "true" });
  dialog.setAttribute("popover", "manual"); // setAttribute, not the property: also works before any polyfill
  // Focus lands on the popup itself rather than on one of the two answers, so neither is pre-selected.
  dialog.setAttribute("tabindex", "-1");
  dialog.setAttribute("autofocus", "");

  const title = el("h2", { id: "consent-title", class: "consent-title", text: "Cookies and saved settings" });
  const body = el("p", {
    class: "consent-text",
    text: "Blob Fidget has no ads, accounts or tracking. If you allow it, your blob color and tilt setting are saved on this device so they are there next time.",
  });
  currentLine = el("p", { class: "consent-current", hidden: "" });

  const allow = el("button", { type: "button", class: "consent-btn", text: "Allow saved settings" });
  const decline = el("button", { type: "button", class: "consent-btn", text: "Necessary only" });
  allow.addEventListener("click", () => choose(true));
  decline.addEventListener("click", () => choose(false));

  const links = el(
    "p",
    { class: "consent-links" },
    el("a", { href: "/cookies/", text: "Cookie Policy" }),
    el("a", { href: "/privacy/", text: "Privacy Policy" }),
  );

  dialog.append(title, body, currentLine, el("div", { class: "consent-actions" }, allow, decline), links);

  announce = el("p", { class: "sr-only", role: "status" });
  document.body.prepend(dialog, announce); // first in the tab order, so keyboard users meet it early
}

function isOpen() {
  return dialog.matches(":popover-open") || dialog.hasAttribute("open");
}

function open() {
  if (!dialog) build();
  const current = getConsent();
  currentLine.hidden = !current;
  if (current) currentLine.textContent = current.preferences ? "Current choice: saved settings allowed." : "Current choice: necessary only.";
  if (isOpen()) return;
  if (typeof dialog.showPopover === "function") dialog.showPopover();
  else dialog.show(); // older browsers: a normal non-modal dialog
}

function close() {
  if (!dialog || !isOpen()) return;
  if (typeof dialog.hidePopover === "function" && dialog.matches(":popover-open")) dialog.hidePopover();
  else dialog.close();
}

function choose(preferences) {
  setConsent(preferences);
  close();
  announce.textContent = preferences ? "Saved settings allowed." : "Only necessary storage will be used.";
}

function syncStatus() {
  const consent = getConsent();
  const text = !consent
    ? "You haven't made a choice yet."
    : consent.preferences
      ? `Saved settings are allowed on this device (chosen ${new Date(consent.at).toLocaleDateString(undefined, { dateStyle: "long" })}).`
      : `Only necessary storage is used on this device (chosen ${new Date(consent.at).toLocaleDateString(undefined, { dateStyle: "long" })}).`;
  for (const node of document.querySelectorAll("[data-consent-status]")) node.textContent = text;
}

export function initConsentBanner() {
  if (!getConsent()) open();
  syncStatus();
  onConsentChange(syncStatus);
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-cookie-settings]")) {
      event.preventDefault();
      open();
    }
  });
}
