/**
 * The "Lock to Cursor" button (top-right, computers only).
 *
 * While locked the blob follows the mouse without any button held down.
 * Click again to let it go. The button is hidden on touch-only devices,
 * where there is no cursor to follow.
 */

const DESKTOP_QUERY = "(hover: hover) and (pointer: fine)";

function buildLockIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [name, value] of Object.entries({
    width: "16",
    height: "16",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  })) {
    svg.setAttribute(name, value);
  }
  const body = document.createElementNS(ns, "rect");
  for (const [name, value] of Object.entries({ x: "5", y: "11", width: "14", height: "10", rx: "2" })) {
    body.setAttribute(name, value);
  }
  const shackle = document.createElementNS(ns, "path");
  shackle.setAttribute("d", "M8 11V7a4 4 0 0 1 8 0v4");
  svg.append(body, shackle);
  return svg;
}

/**
 * @param {object} options
 * @param {(locked: boolean) => void} options.onChange  lock turned on or off
 */
export function createLockToggle({ onChange }) {
  const element = document.createElement("button");
  element.type = "button";
  element.dataset.ui = "true"; // presses here must not grab the blob
  element.className = "lock-btn";

  const text = document.createTextNode("");
  element.append(buildLockIcon(), text);

  const desktop = window.matchMedia(DESKTOP_QUERY);
  let locked = false;

  function render() {
    // (not the `hidden` attribute: .lock-btn sets display, which would override it)
    element.style.display = desktop.matches ? "" : "none";
    element.classList.toggle("is-on", locked);
    element.setAttribute("aria-pressed", String(locked));
    text.nodeValue = locked ? "Unlock Blob" : "Lock to Cursor";
  }

  function setLocked(next) {
    if (next === locked) return;
    locked = next;
    render();
    onChange(locked);
  }

  element.addEventListener("click", () => setLocked(!locked));

  // Switching to a touch-only mode (e.g. detaching a mouse) must not leave the blob stuck.
  desktop.addEventListener("change", () => {
    if (!desktop.matches) setLocked(false);
    render();
  });

  render();
  return { element };
}
