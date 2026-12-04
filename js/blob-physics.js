/**
 * The blob is a ring of points joined by springs (Verlet integration).
 * This file knows nothing about drawing, the DOM or input devices: it is
 * given a `world` description every step and moves the points.
 */

import { BLOB, HOLD, PHYSICS, SOUND } from "./config.js";
import { analyzeShape, centroidOf, clamp, polygonArea } from "./geometry.js";

const REST_AREA = Math.PI * BLOB.RADIUS * BLOB.RADIUS;
const REST_EDGE_LENGTH = (BLOB.RADIUS * 2 * Math.PI) / BLOB.POINTS;

export class BlobPhysics {
  /**
   * @param {{squish(n:number):void, thud(n:number):void, hum(n:number):void}} sfx
   */
  constructor(sfx) {
    this.sfx = sfx;
    this.points = [];
    this.drawPoints = []; // points interpolated between steps, for smooth drawing

    // Hold-follow state (see _holdController)
    this.hold = { active: false, lastX: 0, lastY: 0, velX: 0, velY: 0 };

    // Sound bookkeeping
    this.wasHeld = false;
    this.prevSquash = 1;
    this.lastSquishAt = 0;
    this.lastThudAt = 0;
    this.lastHumAt = 0;
    this.wallContact = { top: false, bottom: false, left: false, right: false, obstacle: false };

    this._velocity = { x: 0, y: 0 }; // scratch value reused every point
  }

  get ready() {
    return this.points.length > 0;
  }

  /** Put a round, motionless blob in the middle of the screen (or at `spawn`). */
  reset(width, height, spawn = null) {
    const cx = spawn ? spawn.x : width / 2;
    const cy = spawn ? spawn.y : height / 2;
    this.points = [];
    for (let i = 0; i < BLOB.POINTS; i++) {
      const angle = (i / BLOB.POINTS) * Math.PI * 2;
      const x = cx + Math.cos(angle) * BLOB.RADIUS;
      const y = cy + Math.sin(angle) * BLOB.RADIUS;
      this.points.push({ x, y, oldX: x, oldY: y, prevX: x, prevY: y, baseAngle: angle });
    }
    this.drawPoints = this.points.map((p) => ({ x: p.x, y: p.y }));
    this.hold.active = false;
  }

  /** True while every coordinate is a real number (guards against blow-ups). */
  isHealthy() {
    return this.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  }

  /**
   * Advance one fixed step.
   * @param {object} world
   * @param {number} world.width   screen width
   * @param {number} world.height  screen height
   * @param {{x:number,y:number}} world.gravity  tilt-adjusted gravity
   * @param {{x:number,y:number,held:boolean}} world.pointer
   * @param {boolean} world.shake  a phone shake happened
   * @param {number[][]} [world.obstacles]  solid rectangles [x, y, w, h] (desktop app: other windows)
   * @param {number} world.now     performance.now()
   */
  step({ width, height, gravity, pointer, shake, now, obstacles = [] }) {
    const points = this.points;
    for (const p of points) {
      p.prevX = p.x;
      p.prevY = p.y;
    }

    if (shake) this._applyShake();

    const held = pointer.held;
    const centre = centroidOf(points);
    if (!held) this._dampSpin(centre);

    const hold = held ? this._holdController(pointer, centre, width, height) : this._releaseHold();

    // A held blob is carried by the pointer, so gravity / tilt do not act on it.
    const gx = held ? 0 : gravity.x;
    const gy = held ? 0 : gravity.y;

    const walls = {
      touching: { top: false, bottom: false, left: false, right: false, obstacle: false },
      impact: { top: 0, bottom: 0, left: 0, right: 0, obstacle: 0 },
    };

    for (const p of points) {
      const v = this._pointVelocity(p, centre, hold);
      p.oldX = p.x;
      p.oldY = p.y;
      p.x += v.x + gx;
      p.y += v.y + gy;
      if (hold) this._applyHoldForces(p, centre, hold);
      this._collideWithWalls(p, v, width, height, walls);
      if (obstacles.length) this._collideWithObstacles(p, v, obstacles, walls);
    }

    this._playWallSounds(walls, now);
    this._solveConstraints(centre, held);
    this._playSquishSounds(held, now);
  }

  /** Positions between the previous and current step, 0 <= alpha <= 1. */
  interpolate(alpha) {
    const points = this.points;
    if (this.drawPoints.length !== points.length) {
      this.drawPoints = points.map((p) => ({ x: p.x, y: p.y }));
    }
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const d = this.drawPoints[i];
      d.x = p.prevX + (p.x - p.prevX) * alpha;
      d.y = p.prevY + (p.y - p.prevY) * alpha;
    }
    return this.drawPoints;
  }

  /* ------------------------------------------------------------------ */
  /*  Pieces of a step                                                  */
  /* ------------------------------------------------------------------ */

  /** Random kick in one direction (phone shake). */
  _applyShake() {
    const angle = Math.random() * Math.PI * 2;
    for (const p of this.points) {
      p.oldX = p.x - Math.cos(angle) * PHYSICS.SHAKE_IMPULSE;
      p.oldY = p.y - Math.sin(angle) * PHYSICS.SHAKE_IMPULSE;
    }
    this.sfx.squish(2);
  }

  /** Slowly stops the whole blob spinning like a wheel when it is not held. */
  _dampSpin(centre) {
    let torque = 0;
    let inertia = 0;
    for (const p of this.points) {
      const rx = p.x - centre.x;
      const ry = p.y - centre.y;
      torque += rx * (p.y - p.oldY) - ry * (p.x - p.oldX);
      inertia += rx * rx + ry * ry;
    }
    if (inertia === 0) return;
    const spin = (torque / inertia) * PHYSICS.SPIN_DAMPING;
    for (const p of this.points) {
      p.oldX -= spin * (p.y - centre.y);
      p.oldY += spin * (p.x - centre.x);
    }
  }

  /**
   * HOLD CONTROLLER - makes the blob follow a pressed finger / mouse button.
   *
   * It only steers the blob's centre. The squishy motion of the rim is left
   * alone, so it still wobbles like jelly while being carried.
   *
   *  1. Aim for the pointer (kept far enough from the edges that the whole
   *     blob stays on screen).
   *  2. Desired speed = distance to target x FOLLOW, plus the pointer's own
   *     speed so it keeps up with a moving cursor instead of trailing.
   *  3. Speed is capped (MAX_SPEED) and may only change by MAX_ACCEL per
   *     step, so a press far away makes the blob glide there, never snap.
   */
  _holdController(pointer, centre, width, height) {
    const h = this.hold;
    if (!h.active) {
      h.active = true;
      h.lastX = pointer.x;
      h.lastY = pointer.y;
      h.velX = 0;
      h.velY = 0;
    }

    // Smoothed pointer velocity, measured once per step.
    const k = HOLD.POINTER_VELOCITY_SMOOTHING;
    h.velX += (pointer.x - h.lastX - h.velX) * k;
    h.velY += (pointer.y - h.lastY - h.velY) * k;
    h.lastX = pointer.x;
    h.lastY = pointer.y;

    // Target = pointer, clamped so the blob is not pushed through the edges.
    const inset = PHYSICS.WALL_MARGIN + BLOB.RADIUS * HOLD.EDGE_INSET;
    const targetX = clamp(pointer.x, inset, Math.max(inset, width - inset));
    const targetY = clamp(pointer.y, inset, Math.max(inset, height - inset));

    // Current velocity of the blob as a whole.
    let bodyVx = 0;
    let bodyVy = 0;
    for (const p of this.points) {
      bodyVx += p.x - p.oldX;
      bodyVy += p.y - p.oldY;
    }
    bodyVx = (bodyVx / this.points.length) * PHYSICS.DAMPING;
    bodyVy = (bodyVy / this.points.length) * PHYSICS.DAMPING;

    // Desired velocity.
    const errX = targetX - centre.x;
    const errY = targetY - centre.y;
    const distance = Math.hypot(errX, errY);
    let wantX = errX * HOLD.FOLLOW + (pointer.x === targetX ? h.velX : 0);
    let wantY = errY * HOLD.FOLLOW + (pointer.y === targetY ? h.velY : 0);
    const wantSpeed = Math.hypot(wantX, wantY);
    if (wantSpeed > HOLD.MAX_SPEED) {
      wantX *= HOLD.MAX_SPEED / wantSpeed;
      wantY *= HOLD.MAX_SPEED / wantSpeed;
    }

    // Limit how fast the velocity may change.
    let accelX = wantX - bodyVx;
    let accelY = wantY - bodyVy;
    const accel = Math.hypot(accelX, accelY);
    if (accel > HOLD.MAX_ACCEL) {
      accelX *= HOLD.MAX_ACCEL / accel;
      accelY *= HOLD.MAX_ACCEL / accel;
    }

    return {
      bodyVx,
      bodyVy, // what the blob is doing now
      vx: bodyVx + accelX,
      vy: bodyVy + accelY, // what we want it to do
      errX,
      errY,
      distance,
    };
  }

  _releaseHold() {
    this.hold.active = false;
    return null;
  }

  /**
   * Velocity of one rim point for this step (written into this._velocity).
   * While held, the blob's overall motion is replaced by the controller's
   * and only the rim's own wobble is kept.
   */
  _pointVelocity(p, centre, hold) {
    const out = this._velocity;
    let vx = (p.x - p.oldX) * PHYSICS.DAMPING;
    let vy = (p.y - p.oldY) * PHYSICS.DAMPING;
    if (Math.abs(vx) < PHYSICS.REST_SPEED) vx = 0;
    if (Math.abs(vy) < PHYSICS.REST_SPEED) vy = 0;

    if (hold) {
      vx -= hold.bodyVx;
      vy -= hold.bodyVy;
    }

    const speed = Math.hypot(vx, vy);
    if (speed > PHYSICS.MAX_SPEED) {
      vx = (vx / speed) * PHYSICS.MAX_SPEED;
      vy = (vy / speed) * PHYSICS.MAX_SPEED;
    }

    if (hold) {
      // Calm the rim's swirling around the centre.
      const angle = Math.atan2(p.y - centre.y, p.x - centre.x);
      const tx = -Math.sin(angle);
      const ty = Math.cos(angle);
      const swirl = vx * tx + vy * ty;
      vx -= tx * swirl * PHYSICS.HELD_SPIN_DAMPING;
      vy -= ty * swirl * PHYSICS.HELD_SPIN_DAMPING;
      vx += hold.vx;
      vy += hold.vy;
    }

    out.x = vx;
    out.y = vy;
    return out;
  }

  /** Extra shaping forces that only apply while held. */
  _applyHoldForces(p, centre, hold) {
    // Gently pull the rim back toward a circle around the (moving) centre.
    const circleX = centre.x + hold.vx + Math.cos(p.baseAngle) * BLOB.RADIUS;
    const circleY = centre.y + hold.vy + Math.sin(p.baseAngle) * BLOB.RADIUS;
    p.x += (circleX - p.x) * PHYSICS.HELD_SHAPE_SPRING;
    p.y += (circleY - p.y) * PHYSICS.HELD_SHAPE_SPRING;

    // The side facing a distant pointer leads, so the blob stretches toward it.
    if (hold.distance > 1) {
      const rx = p.oldX - centre.x;
      const ry = p.oldY - centre.y;
      const facing = (rx * hold.errX + ry * hold.errY) / ((Math.hypot(rx, ry) || 1) * hold.distance);
      const lead = Math.max(0, facing) ** 2;
      const pull = (Math.min(hold.distance, HOLD.MAX_STRETCH_DISTANCE) * HOLD.STRETCH * lead) / hold.distance;
      p.x += hold.errX * pull;
      p.y += hold.errY * pull;
    }
  }

  /** Keep a point on screen and bounce it. `v` is its velocity this step. */
  _collideWithWalls(p, v, width, height, walls) {
    const m = PHYSICS.WALL_MARGIN;
    const { touching, impact } = walls;

    if (p.y > height - m) {
      touching.bottom = true;
      impact.bottom = Math.max(impact.bottom, Math.abs(v.y));
      p.y = height - m;
      p.oldY = p.y + Math.abs(v.y) * PHYSICS.BOUNCE;
      p.oldX = p.x - (p.x - p.oldX) * PHYSICS.WALL_FRICTION;
    }
    if (p.y < m) {
      touching.top = true;
      impact.top = Math.max(impact.top, Math.abs(v.y));
      p.y = m;
      p.oldY = p.y - Math.abs(v.y) * PHYSICS.BOUNCE;
    }
    if (p.x > width - m) {
      touching.right = true;
      impact.right = Math.max(impact.right, Math.abs(v.x));
      p.x = width - m;
      p.oldX = p.x + Math.abs(v.x) * PHYSICS.BOUNCE;
      p.oldY = p.y - (p.y - p.oldY) * PHYSICS.WALL_FRICTION;
    }
    if (p.x < m) {
      touching.left = true;
      impact.left = Math.max(impact.left, Math.abs(v.x));
      p.x = m;
      p.oldX = p.x - Math.abs(v.x) * PHYSICS.BOUNCE;
      p.oldY = p.y - (p.y - p.oldY) * PHYSICS.WALL_FRICTION;
    }
  }

  /**
   * Solid rectangles ([x, y, w, h]). A point that ends up inside one is pushed out
   * through the nearest edge and bounces off it, like the screen walls above.
   */
  _collideWithObstacles(p, v, obstacles, walls) {
    const gap = 2;
    for (const o of obstacles) {
      const left = o[0];
      const top = o[1];
      const right = o[0] + o[2];
      const bottom = o[1] + o[3];
      if (p.x <= left || p.x >= right || p.y <= top || p.y >= bottom) continue;

      const toLeft = p.x - left;
      const toRight = right - p.x;
      const toTop = p.y - top;
      const toBottom = bottom - p.y;
      const nearest = Math.min(toLeft, toRight, toTop, toBottom);
      walls.touching.obstacle = true;

      if (nearest === toTop) {
        walls.impact.obstacle = Math.max(walls.impact.obstacle, Math.abs(v.y));
        p.y = top - gap;
        p.oldY = p.y + Math.abs(v.y) * PHYSICS.BOUNCE;
        p.oldX = p.x - (p.x - p.oldX) * PHYSICS.WALL_FRICTION;
      } else if (nearest === toBottom) {
        walls.impact.obstacle = Math.max(walls.impact.obstacle, Math.abs(v.y));
        p.y = bottom + gap;
        p.oldY = p.y - Math.abs(v.y) * PHYSICS.BOUNCE;
        p.oldX = p.x - (p.x - p.oldX) * PHYSICS.WALL_FRICTION;
      } else if (nearest === toLeft) {
        walls.impact.obstacle = Math.max(walls.impact.obstacle, Math.abs(v.x));
        p.x = left - gap;
        p.oldX = p.x + Math.abs(v.x) * PHYSICS.BOUNCE;
        p.oldY = p.y - (p.y - p.oldY) * PHYSICS.WALL_FRICTION;
      } else {
        walls.impact.obstacle = Math.max(walls.impact.obstacle, Math.abs(v.x));
        p.x = right + gap;
        p.oldX = p.x - Math.abs(v.x) * PHYSICS.BOUNCE;
        p.oldY = p.y - (p.y - p.oldY) * PHYSICS.WALL_FRICTION;
      }
    }
  }

  /** One thud when the blob *starts* touching a wall hard enough. */
  _playWallSounds({ touching, impact }, now) {
    let hardest = 0;
    for (const wall of ["top", "bottom", "left", "right", "obstacle"]) {
      if (touching[wall] && !this.wallContact[wall]) hardest = Math.max(hardest, impact[wall]);
      this.wallContact[wall] = touching[wall];
    }
    if (hardest > SOUND.MIN_WALL_SPEED && now - this.lastThudAt > SOUND.WALL_COOLDOWN) {
      this.lastThudAt = now;
      this.sfx.thud(hardest);
    }
  }

  /**
   * Keeps the shape blob-like:
   *  - every rim edge is pulled back toward its rest length
   *  - "pressure" nudges the whole ring so the area stays constant
   */
  _solveConstraints(centre, held) {
    const points = this.points;
    const count = points.length;
    const maxLength = REST_EDGE_LENGTH * PHYSICS.EDGE_MAX_STRETCH;
    const minLength = REST_EDGE_LENGTH * PHYSICS.EDGE_MIN_STRETCH;
    const stiffness = held ? PHYSICS.EDGE_STIFFNESS_HELD : PHYSICS.EDGE_STIFFNESS;
    const areaStrength = held ? PHYSICS.AREA_STRENGTH_HELD : PHYSICS.AREA_STRENGTH;

    for (let iteration = 0; iteration < PHYSICS.SOLVER_ITERATIONS; iteration++) {
      for (let i = 0; i < count; i++) {
        // Alternate direction each pass so corrections do not drift one way.
        const index = iteration % 2 === 0 ? i : count - 1 - i;
        const a = points[index];
        const b = points[(index + 1) % count];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        let length = Math.hypot(dx, dy);
        if (length === 0) continue;

        if (length > maxLength) {
          const excess = length - maxLength;
          a.x += (dx / length) * excess * 0.5;
          a.y += (dy / length) * excess * 0.5;
          b.x -= (dx / length) * excess * 0.5;
          b.y -= (dy / length) * excess * 0.5;
          length = maxLength;
        } else if (length < minLength) {
          const deficit = minLength - length;
          a.x -= (dx / length) * deficit * 0.5;
          a.y -= (dy / length) * deficit * 0.5;
          b.x += (dx / length) * deficit * 0.5;
          b.y += (dy / length) * deficit * 0.5;
          length = minLength;
        }

        const correction = (REST_EDGE_LENGTH - length) * stiffness;
        const cx = (dx / length) * correction;
        const cy = (dy / length) * correction;
        a.x -= cx;
        a.y -= cy;
        b.x += cx;
        b.y += cy;
      }

      const area = polygonArea(points);
      if (area !== 0) {
        const push = clamp(((REST_AREA - area) / area) * areaStrength, -PHYSICS.AREA_MAX_CORRECTION, PHYSICS.AREA_MAX_CORRECTION);
        for (const p of points) {
          p.x += (p.x - centre.x) * push;
          p.y += (p.y - centre.y) * push;
        }
      }
    }
  }

  /** Squelch on grab / release / deformation, hum while squashed flat. */
  _playSquishSounds(held, now) {
    const { squash } = analyzeShape(this.points);
    const change = Math.abs(squash - this.prevSquash);
    this.prevSquash = squash;

    if (held) {
      if (change > 0.012 && now - this.lastSquishAt > SOUND.SQUISH_COOLDOWN) {
        this.lastSquishAt = now;
        this.sfx.squish(change * 8);
      }
      const flatness = 1 - squash;
      if (flatness > 0.25 && now - this.lastHumAt > SOUND.HUM_COOLDOWN) {
        this.lastHumAt = now;
        this.sfx.hum(flatness * 2);
      }
    }

    if (held && !this.wasHeld) this.sfx.squish(1.2);
    if (!held && this.wasHeld) this.sfx.squish(0.8);
    this.wasHeld = held;
  }
}
