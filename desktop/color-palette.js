/**
 * A small colour palette that replaces the browser's own colour dialog on the desktop.
 * (The native dialog is unreliable inside a transparent overlay on some systems.)
 *
 * It drives the existing tint control: it writes the chosen colour into the control's
 * <input type="color"> and fires its normal "input" event, so everything else
 * (stopping the rainbow, tinting the blob) works exactly as in the web version.
 */

const PRESETS = ["#4faafe", "#38e8c6", "#7cf05a", "#ffe14d", "#ff9a3d", "#ff5a5f", "#ff5fb7", "#b57bff", "#ffffff", "#9aa0a6"];

function hslToHex(h, s, l) {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return light - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  return "#" + [channel(0), channel(8), channel(4)].map((v) => Math.round(255 * v).toString(16).padStart(2, "0")).join("");
}

/**
 * @param {HTMLElement} pickerElement  the element made by createColorPicker()
 * @returns {{ element: HTMLElement, isOpen(): boolean, close(): void }}
 */
export function attachPalette(pickerElement) {
  const input = pickerElement.querySelector('input[type="color"]');
  const panel = document.createElement("div");
  panel.className = "palette";
  panel.dataset.ui = "true";

  const choose = (hex) => {
    input.value = hex;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const swatches = document.createElement("div");
  swatches.className = "swatches";
  for (const hex of PRESETS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.style.background = hex;
    button.setAttribute("aria-label", `Tint ${hex}`);
    button.addEventListener("click", () => choose(hex));
    swatches.append(button);
  }

  const hue = { value: 200 };
  const shade = { value: 60 };
  const slider = (label, max, state, onInput) => {
    const row = document.createElement("label");
    const name = document.createElement("span");
    name.textContent = label;
    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = String(max);
    range.value = String(state.value);
    range.addEventListener("input", () => {
      state.value = Number(range.value);
      onInput();
    });
    row.append(name, range);
    return row;
  };
  const fromSliders = () => choose(hslToHex(hue.value, 100, shade.value));

  panel.append(swatches, slider("Hue", 360, hue, fromSliders), slider("Shade", 100, shade, fromSliders));
  pickerElement.append(panel);

  // Open our palette instead of the native colour dialog.
  input.addEventListener("click", (event) => {
    event.preventDefault();
    panel.classList.toggle("is-open");
  });

  return {
    element: panel,
    isOpen: () => panel.classList.contains("is-open"),
    close: () => panel.classList.remove("is-open"),
  };
}
