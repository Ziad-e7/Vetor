import { damp, dampAngle, updateWeaponSpring } from './physics';
import type { PlayerState, Rect, RemotePlayerTarget, SolidSurface, Vec2 } from './types';

export interface RayHit {
  t: number; // distance fraction in [0, 1]
  x: number;
  y: number;
  normalX: number;
  normalY: number;
}

/**
 * Slab-method ray segment vs AABB intersection test.
 * Returns the closest entry hit along segment (x1, y1) -> (x2, y2), or null if missed.
 */
export function raycastRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Rect
): RayHit | null {
  const dx = x2 - x1;
  const dy = y2 - y1;

  let tMin = 0;
  let tMax = 1;
  let normalX = 0;
  let normalY = 0;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < rect.x || x1 > rect.x + rect.w) return null;
  } else {
    const invDx = 1 / dx;
    let tx1 = (rect.x - x1) * invDx;
    let tx2 = (rect.x + rect.w - x1) * invDx;
    let n = -1;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
      n = 1;
    }
    if (tx1 > tMin) {
      tMin = tx1;
      normalX = n;
      normalY = 0;
    }
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < rect.y || y1 > rect.y + rect.h) return null;
  } else {
    const invDy = 1 / dy;
    let ty1 = (rect.y - y1) * invDy;
    let ty2 = (rect.y + rect.h - y1) * invDy;
    let n = -1;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
      n = 1;
    }
    if (ty1 > tMin) {
      tMin = ty1;
      normalX = 0;
      normalY = n;
    }
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) return null;
  }

  return {
    t: tMin,
    x: x1 + dx * tMin,
    y: y1 + dy * tMin,
    normalX,
    normalY,
  };
}

export interface ShotTraceResult {
  endX: number;
  endY: number;
  hitKind: 'none' | 'solid' | 'bot' | 'player';
  hitId: string | null;
  normalX: number;
  normalY: number;
}

export interface RayTarget {
  id: string;
  kind: 'bot' | 'player';
  rect: Rect;
}

/**
 * Traces a hitscan shot from muzzle (x1, y1) along angle up to maxRange.
 * Solid arena geometry (floors, walls, cover, platforms) cleanly occludes targets behind it.
 */
export function traceWeaponShot(
  x1: number,
  y1: number,
  angle: number,
  maxRange: number,
  solids: readonly SolidSurface[],
  targets: readonly RayTarget[]
): ShotTraceResult {
  const x2 = x1 + Math.cos(angle) * maxRange;
  const y2 = y1 + Math.sin(angle) * maxRange;

  let bestT = 1;
  let bestHit: ShotTraceResult = {
    endX: x2,
    endY: y2,
    hitKind: 'none',
    hitId: null,
    normalX: -Math.cos(angle),
    normalY: -Math.sin(angle),
  };

  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    const hit = raycastRect(x1, y1, x2, y2, s);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestHit = {
        endX: hit.x,
        endY: hit.y,
        hitKind: 'solid',
        hitId: s.id,
        normalX: hit.normalX,
        normalY: hit.normalY,
      };
    }
  }

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const hit = raycastRect(x1, y1, x2, y2, target.rect);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestHit = {
        endX: hit.x,
        endY: hit.y,
        hitKind: target.kind,
        hitId: target.id,
        normalX: hit.normalX,
        normalY: hit.normalY,
      };
    }
  }

  return bestHit;
}

/**
 * Computes crisp shooter recoil impulse opposite the shot vector.
 *  - Grounded: subtle vertical damping keeps gun recoil grounded and controllable.
 *  - Airborne: full opposing vertical vector enables mid-air recoil boosting / rocket saves.
 */
export function computeRecoilImpulse(angle: number, recoilSpeed: number, grounded = true): Vec2 {
  const verticalFactor = grounded ? 0.42 : 1.18;
  return {
    x: -Math.cos(angle) * recoilSpeed,
    y: -Math.sin(angle) * recoilSpeed * verticalFactor,
  };
}

/**
 * Returns true when a ray strikes a surface at a shallow grazing angle (glancing ricochet).
 * `threshold` is |dot(dir, normal)| — 0.42 ≈ within ~25° of the surface tangent.
 */
export function isGlancingHit(
  dirX: number,
  dirY: number,
  normalX: number,
  normalY: number,
  threshold = 0.42
): boolean {
  const len = Math.hypot(normalX, normalY);
  if (len < 1e-6) return false;
  const nx = normalX / len;
  const ny = normalY / len;
  const dot = dirX * nx + dirY * ny;
  // Must be striking into the surface (dot < 0) at a shallow angle
  return dot < -0.02 && Math.abs(dot) <= threshold;
}

/**
 * Reflects a normalized direction vector across a surface normal.
 */
export function computeRicochetDirection(
  dirX: number,
  dirY: number,
  normalX: number,
  normalY: number
): Vec2 {
  const len = Math.hypot(normalX, normalY) || 1;
  const nx = normalX / len;
  const ny = normalY / len;
  const dot = dirX * nx + dirY * ny;
  const rx = dirX - 2 * dot * nx;
  const ry = dirY - 2 * dot * ny;
  const rLen = Math.hypot(rx, ry) || 1;
  return { x: rx / rLen, y: ry / rLen };
}

/**
 * Computes balanced knockback impulse applied to a hit target along the bullet path.
 * Adds a subtle upward pop so grounded targets feel crisp without becoming floaty.
 */
export function computeKnockbackImpulse(dirX: number, dirY: number, knockbackSpeed: number): Vec2 {
  return {
    x: dirX * knockbackSpeed,
    y: dirY * knockbackSpeed * 0.45 - Math.min(130, knockbackSpeed * 0.24),
  };
}

/**
 * Smoothly blends a remote player's rendered position & aim toward the latest
 * PeerJS network snapshot so online 2-player motion looks crisp and fluid.
 */
export function interpolateRemotePlayer(
  remote: PlayerState,
  target: RemotePlayerTarget,
  dt: number
): void {
  // Subtle latency compensation: extrapolate along last velocity up to 85ms
  const ageSec =
    typeof performance !== 'undefined' && target.lastReceivedAt > 0
      ? Math.max(0, Math.min(0.085, (performance.now() - target.lastReceivedAt) / 1000))
      : 0;
  const leadX = target.x + target.vx * ageSec * 0.7;
  const leadY = target.y + target.vy * ageSec * (target.grounded ? 0.15 : 0.55);

  const dist = Math.hypot(leadX - remote.x, leadY - remote.y);
  // Snap immediately on respawn / teleport discontinuities
  if (dist > 200 || (!remote.alive && target.alive)) {
    remote.x = target.x;
    remote.y = target.y;
  } else {
    // Tight exponential smoothing balances crispness and zero micro-jitter over internet RTT
    const rate = dist > 70 ? 22 : 17;
    remote.x = damp(remote.x, leadX, rate, dt);
    remote.y = damp(remote.y, leadY, rate, dt);
  }

  remote.vx = target.vx;
  remote.vy = target.vy;
  remote.facing = target.facing;
  remote.grounded = target.grounded;
  remote.dashTimer = target.dashing ? 0.1 : 0;
  remote.hp = target.hp;
  remote.alive = target.alive;
  remote.weaponId = target.weaponId;
  remote.ammo = target.ammo;
  remote.reloading = target.reloading;
  remote.kills = target.kills;
  remote.deaths = target.deaths;
  remote.dashCooldownTimer = (1 - target.dashCooldownRatio) * 0.56;
  remote.aimAngle = dampAngle(remote.aimAngle, target.aimAngle, 22, dt);
  updateWeaponSpring(remote, dt);

  const targetTilt = (target.vx / 420) * (target.grounded ? 0.12 : 0.16);
  remote.tiltAngle = damp(remote.tiltAngle, targetTilt, 16, dt);
  remote.scaleX = damp(remote.scaleX, 1, 16, dt);
  remote.scaleY = damp(remote.scaleY, 1, 16, dt);
  remote.aimRecoilKick = damp(remote.aimRecoilKick, 0, 14, dt);
  remote.hitFlashTimer = Math.max(0, remote.hitFlashTimer - dt);
  remote.muzzleFlashTimer = Math.max(0, remote.muzzleFlashTimer - dt);
}
