/**
 * The "Enable / Disable Tilt & Shake" button (bottom-centre).
 *
 * It only appears on devices that actually have motion sensors:
 *   - Android / most browsers: sensors just work  -> status "available"
 *   - iOS Safari: needs the user to grant access  -> status "needs-permission"
 *   - desktops without sensors: no button         -> status "unavailable"
 */

import { MOTION } from "./config.js";
import { readPref, writePref } from "./storage.js";

/* ---------- sensor detection ---------- */

/** Resolves true as soon as a real sensor event arrives, false after the timeout. */
function probeMotionSensors(timeoutMs = MOTION.PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let timer = 0;

    const finish = (found) => {
      clearTimeout(timer);
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
      resolve(found);
    };
    const onOrientation = (e) => {
      if (e.alpha != null || e.beta != null || e.gamma != null) finish(true);
    };
    const onMotion = (e) => {
      const a = e.accelerationIncludingGravity;
      const r = e.rotationRate;
      const hasAccel = a && (a.x != null || a.y != null || a.z != null);
      const hasRotation = r && (r.alpha != null || r.beta != null || r.gamma != null);
      if (hasAccel || hasRotation) finish(true);
    };

    window.addEventListener("deviceorientation", onOrientation);
    window.addEventListener("devicemotion", onMotion);
    timer = setTimeout(() => finish(false), timeoutMs);
  });
}

/** iOS 13+ hides sensors until requestPermission() is called from a tap. */
function needsPermissionPrompt() {
  const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
  return isTouch && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function";
}

async function requestSensorPermission() {
  const results = await Promise.all([
    DeviceOrientationEvent.requestPermission(),
    typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function"
      ? DeviceMotionEvent.requestPermission()
      : Promise.resolve("granted"),
  ]);
  return results.every((r) => r === "granted");
}

/* ---------- remembered on/off choice ---------- */

/* Kept on this device only if the visitor allowed saved settings (see storage.js). */
function loadPreference() {
  return readPref(MOTION.STORAGE_KEY) !== "off";
}

function savePreference(on) {
  writePref(MOTION.STORAGE_KEY, on ? "on" : "off");
}

/* ---------- the button ---------- */

function buildPhoneIcon() {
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
  for (const [name, value] of Object.entries({ x: "7", y: "2", width: "10", height: "20", rx: "2" })) {
    body.setAttribute(name, value);
  }
  const button = document.createElementNS(ns, "path");
  button.setAttribute("d", "M11 18h2");
  svg.append(body, button);
  return svg;
}

/**
 * @param {object} options
 * @param {(tiltOn: boolean) => void} options.onChange  tilt/shake turned on or off
 */
export function createTiltToggle({ onChange }) {
  const element = document.createElement("button");
  element.type = "button";
  element.dataset.ui = "true"; // presses here must not grab the blob
  element.className = "tilt-btn";
  element.style.display = "none"; // shown once we know the device has sensors

  const text = document.createTextNode("");
  element.append(buildPhoneIcon(), text);

  let status = "checking"; // checking | available | needs-permission | unavailable
  let wantsTilt = loadPreference();
  let tiltOn = false;

  function render() {
    const next = status === "available" && wantsTilt;
    // (not the `hidden` attribute: .tilt-btn sets display, which would override it)
    element.style.display = status === "available" || status === "needs-permission" ? "" : "none";
    element.classList.toggle("is-on", next);
    text.nodeValue = `${next ? "Disable" : "Enable"} Tilt & Shake`;
    if (next !== tiltOn) {
      tiltOn = next;
      onChange(tiltOn);
    }
  }

  element.addEventListener("click", async () => {
    if (status === "needs-permission") {
      let granted = false;
      try {
        granted = await requestSensorPermission();
      } catch {
        granted = false;
      }
      if (granted && (await probeMotionSensors())) {
        status = "available";
        wantsTilt = true;
        savePreference(true);
      } else {
        status = "unavailable";
      }
    } else if (status === "available") {
      wantsTilt = !wantsTilt;
      savePreference(wantsTilt);
    }
    render();
  });

  // Find out what this device can do.
  probeMotionSensors().then((found) => {
    status = found ? "available" : needsPermissionPrompt() ? "needs-permission" : "unavailable";
    render();
  });

  render();
  return { element };
}
