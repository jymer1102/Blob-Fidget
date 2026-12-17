/**
 * The "Blob Tint" control (top-left).
 * Easter egg: click the label 10 times quickly to start a rainbow cycle;
 * picking a colour stops it.
 */

import { hueToHex } from "./geometry.js";

const CLICKS_FOR_RAINBOW = 10;
const CLICK_WINDOW_MS = 1500;
const HUE_SPEED = 1.2; // degrees per frame

/**
 * @param {object} options
 * @param {string} options.color              starting colour, "#rrggbb"
 * @param {(hex: string, info: {rainbow: boolean}) => void} options.onChange  called whenever the colour changes
 *        (info.rainbow is true while the easter-egg rainbow is cycling, so callers can skip saving)
 */
export function createColorPicker({ color, onChange }) {
  const element = document.createElement("div");
  element.className = "color-picker";
  element.dataset.ui = "true"; // presses here must not grab the blob

  const input = document.createElement("input");
  input.type = "color";
  input.value = color;
  input.setAttribute("aria-label", "Blob tint colour");

  const label = document.createElement("span");
  label.textContent = "Blob Tint";

  element.append(input, label);

  let rainbow = false;
  let hue = 0;
  let rainbowFrame = 0;
  let clicks = 0;
  let clickTimer = 0;

  function setColor(hex) {
    input.value = hex;
    if (rainbow) {
      element.style.boxShadow = `0 8px 32px rgba(0,0,0,0.37), 0 0 18px ${hex}88`;
      label.style.color = hex;
      label.style.textShadow = `0 0 8px ${hex}`;
    }
    onChange(hex, { rainbow });
  }

  function startRainbow() {
    rainbow = true;
    element.classList.add("rainbow");
    const tick = () => {
      hue = (hue + HUE_SPEED) % 360;
      setColor(hueToHex(hue));
      rainbowFrame = requestAnimationFrame(tick);
    };
    rainbowFrame = requestAnimationFrame(tick);
  }

  function stopRainbow() {
    if (!rainbow) return;
    rainbow = false;
    cancelAnimationFrame(rainbowFrame);
    element.classList.remove("rainbow");
    element.style.boxShadow = "";
    label.style.color = "";
    label.style.textShadow = "";
  }

  input.addEventListener("input", () => {
    stopRainbow();
    setColor(input.value);
  });

  label.addEventListener("click", () => {
    clicks += 1;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => (clicks = 0), CLICK_WINDOW_MS);
    if (clicks >= CLICKS_FOR_RAINBOW) {
      clicks = 0;
      clearTimeout(clickTimer);
      startRainbow();
    }
  });

  return { element };
}
