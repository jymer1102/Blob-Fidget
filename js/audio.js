/**
 * Tiny synthesised sound effects (no audio files).
 * Browsers only allow audio after a user gesture, so nothing plays until
 * unlock() has been called from a pointer event.
 */

import { PHYSICS } from "./config.js";

export function createAudio() {
  let context = null;
  let unlocked = false;

  function getContext() {
    if (!unlocked) return null;
    try {
      context ||= new (window.AudioContext || window.webkitAudioContext)();
      if (context.state === "suspended") context.resume();
      return context;
    } catch {
      return null;
    }
  }

  function noiseSource(ctx, seconds) {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    return source;
  }

  return {
    /** Call from any user gesture. */
    unlock() {
      unlocked = true;
      getContext();
    },

    /** Soft squelchy click: grabbing, letting go, squishing. */
    squish(intensity = 1) {
      const ctx = getContext();
      if (!ctx) return;
      const t = ctx.currentTime;
      const noise = noiseSource(ctx, 0.12);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(280 + intensity * 180, t);
      filter.frequency.exponentialRampToValueAtTime(120, t + 0.1);
      filter.Q.value = 3.5;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.min(0.18 * intensity, 0.22), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      noise.connect(filter).connect(gain).connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.13);
    },

    /** Low thud when the blob hits a wall. `speed` is the impact speed. */
    thud(speed = 5) {
      const ctx = getContext();
      if (!ctx) return;
      const t = ctx.currentTime;
      const power = Math.min(speed / PHYSICS.MAX_SPEED, 1);

      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(110 + power * 80, t);
      osc.frequency.exponentialRampToValueAtTime(40, t + 0.18);
      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.28 * power, t);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(oscGain).connect(ctx.destination);

      const noise = noiseSource(ctx, 0.08);
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 200;
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.12 * power, t);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      noise.connect(lowpass).connect(noiseGain).connect(ctx.destination);

      osc.start(t);
      osc.stop(t + 0.25);
      noise.start(t);
      noise.stop(t + 0.1);
    },

    /** Gentle hum while the blob is squashed flat. */
    hum(amount = 1) {
      const ctx = getContext();
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(60 + amount * 40, t);
      osc.frequency.linearRampToValueAtTime(80 + amount * 60, t + 0.08);
      osc.frequency.exponentialRampToValueAtTime(50, t + 0.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.07 * Math.min(amount, 1.5), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.22);
    },
  };
}
