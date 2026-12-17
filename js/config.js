/**
 * Every tunable number in one place.
 * Distances are CSS pixels; "step" means one fixed physics tick (1/60 s).
 */

/** Physics runs at a fixed rate, independent of the screen's refresh rate. */
export const STEP_MS = 1000 / 60;

export const BLOB = {
  POINTS: 36, // points around the rim
  RADIUS: 85, // resting radius
};

export const PHYSICS = {
  GRAVITY: 0.35, // downward pull per step
  DAMPING: 0.985, // velocity kept each step
  REST_SPEED: 0.015, // velocities smaller than this snap to zero
  MAX_SPEED: 12, // speed limit for any single rim point
  SPIN_DAMPING: 0.9, // how fast free-floating rotation dies out
  SHAKE_IMPULSE: 8, // kick given by a phone shake

  // Rim edges are springs between neighbouring points.
  SOLVER_ITERATIONS: 8,
  EDGE_MAX_STRETCH: 1.5, // x rest length
  EDGE_MIN_STRETCH: 0.5, // x rest length
  EDGE_STIFFNESS: 0.25,
  EDGE_STIFFNESS_HELD: 0.45,

  // Pressure keeps the blob's area constant (it behaves like a water balloon).
  AREA_STRENGTH: 0.07,
  AREA_STRENGTH_HELD: 0.04,
  AREA_MAX_CORRECTION: 0.04,

  // Walls
  WALL_MARGIN: 12,
  BOUNCE: 0.15,
  WALL_FRICTION: 0.6, // sliding speed kept after touching a wall

  // While held
  HELD_SPIN_DAMPING: 0.45,
  HELD_SHAPE_SPRING: 0.04, // pulls the rim back toward a circle
};

/** How the blob follows a finger / mouse button that is held down. */
export const HOLD = {
  FOLLOW: 0.14, // how hard it homes in on the pointer (per step)
  MAX_SPEED: 22, // top gliding speed (px per step)
  MAX_ACCEL: 3.2, // max speed change per step -> eased start, never a snap
  STRETCH: 0.05, // leading edge stretches toward a far-away pointer
  MAX_STRETCH_DISTANCE: 160,
  EDGE_INSET: 0.6, // keep the centre this many radii from the screen edge
  POINTER_VELOCITY_SMOOTHING: 0.35,
  MIN_HOLD_MS: 500, // a quick tap still glides the blob toward the tap
};

/** Phone tilt (gravity) and shake. */
export const MOTION = {
  TILT_RANGE_DEG: 45,
  TILT_STRENGTH: 2.5, // x PHYSICS.GRAVITY at full tilt
  TILT_LEVEL_BETA: 45, // beta value treated as "level"
  SHAKE_THRESHOLD: 18, // acceleration magnitude
  SHAKE_COOLDOWN_MS: 600,
  PROBE_TIMEOUT_MS: 1500, // how long to wait for sensor data
  STORAGE_KEY: "blob-fidget:tilt",
};

/** Rendering */
export const RENDER = {
  BACKGROUND: "#0a0a0c", // must match --bg in css/style.css
  FALLBACK_COLOR: "#4faafe",
  LIGHT_ANGLE: -Math.PI * 0.75, // where the light comes from (radians, y points down): upper left
  MAX_DPR: 2,
};

/** Where the visitor's saved choices live (browser localStorage, only with consent). */
export const STORAGE = {
  CONSENT_KEY: "blob-fidget:consent",
  COLOR_KEY: "blob-fidget:color",
  CONSENT_MAX_AGE_MS: 365 * 24 * 60 * 60 * 1000, // ask again after 12 months
};

/** Throttles so sounds never machine-gun (ms). */
export const SOUND = {
  SQUISH_COOLDOWN: 90,
  WALL_COOLDOWN: 80,
  HUM_COOLDOWN: 160,
  MIN_WALL_SPEED: 1.5,
};
