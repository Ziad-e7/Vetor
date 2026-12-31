import { raycastRect } from './combat';
import {
  BLOCK_RADIUS,
  EXPLOSION_RADIUS,
  TIMED_BOMB_DELAY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import type {
  BotState,
  DestructibleBlockState,
  ExplosiveBarrelState,
  PendulumState,
  PhysicsCrateState,
  PlayerState,
  PortalPairState,
  Projectile,
  Rect,
  SolidSurface,
  WeaponId,
  WindTunnelState,
  ZoneEffect,
} from './types';

let nextProjectileId = 1;
let nextZoneId = 1;

export interface SpawnProjectileParams {
  ownerId: 'p1' | 'p2';
  weaponId: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  radius?: number;
  knockback: number;
  color: string;
  life?: number;
  bouncesLeft?: number;
  wallPierceLeft?: number;
  homingStrength?: number;
  growStacks?: number;
  explosiveStacks?: number;
  poisonStacks?: number;
  frostStacks?: number;
  lifesteal?: number;
  targetBounce?: boolean;
  drillAmmo?: boolean;
  timedDetonation?: boolean;
  empowered?: boolean;
  isRadarBolt?: boolean;
  splitShotLeft?: number;
  gravityShot?: boolean;
  isGoldenFinale?: boolean;
  isMiniSplit?: boolean;
  gravityScale?: number;
  isSawblade?: boolean;
  boomerangOwner?: 'p1' | 'p2';
  isVortexOrb?: boolean;
  reverseKnockback?: boolean;
  clusterSplitCount?: number;
  stickyFuseOverride?: number;
  microSlow?: boolean;
  isHarpoon?: boolean;
  originX?: number;
  originY?: number;
}

export function createProjectile(params: SpawnProjectileParams): Projectile {
  const baseRadius = params.radius ?? (params.weaponId === 'heavy' ? 5.2 : params.weaponId === 'fast' ? 3.4 : 4.2);
  return {
    id: nextProjectileId++,
    ownerId: params.ownerId,
    weaponId: params.weaponId,
    x: params.x,
    y: params.y,
    prevX: params.x,
    prevY: params.y,
    vx: params.vx,
    vy: params.vy,
    damage: params.damage,
    baseDamage: params.damage,
    radius: baseRadius,
    baseRadius,
    knockback: params.knockback,
    color: params.color,
    age: 0,
    life: params.life ?? 2.6,
    distanceTraveled: 0,
    bouncesLeft: params.bouncesLeft ?? 0,
    wallPierceLeft: params.wallPierceLeft ?? 0,
    homingStrength: params.homingStrength ?? 0,
    growStacks: params.growStacks ?? 0,
    explosiveStacks: params.explosiveStacks ?? 0,
    poisonStacks: params.poisonStacks ?? 0,
    frostStacks: params.frostStacks ?? 0,
    lifesteal: params.lifesteal ?? 0,
    targetBounce: params.targetBounce ?? false,
    drillAmmo: params.drillAmmo ?? false,
    timedDetonation: params.timedDetonation ?? false,
    empowered: params.empowered ?? false,
    isRadarBolt: params.isRadarBolt ?? false,
    splitShotLeft: params.splitShotLeft ?? 0,
    gravityShot: params.gravityShot ?? false,
    isGoldenFinale: params.isGoldenFinale ?? false,
    isMiniSplit: params.isMiniSplit ?? false,
    gravityScale: params.gravityScale ?? 0,
    spinAngle: 0,
    isSawblade: params.isSawblade ?? false,
    boomerangOwner: params.boomerangOwner,
    boomerangPhase: params.boomerangOwner ? 'out' : undefined,
    isVortexOrb: params.isVortexOrb ?? false,
    reverseKnockback: params.reverseKnockback ?? false,
    clusterSplitCount: params.clusterSplitCount ?? 0,
    stickyFuseOverride: params.stickyFuseOverride,
    microSlow: params.microSlow ?? false,
    isHarpoon: params.isHarpoon ?? false,
    originX: params.originX ?? params.x,
    originY: params.originY ?? params.y,
    stuck: false,
    stickTimer: 0,
    stuckTargetId: null,
    stuckOffsetX: 0,
    stuckOffsetY: 0,
    deflectedBy: new Set<string>(),
  };
}

export function createZoneEffect(params: {
  kind: 'heal' | 'vortex';
  ownerId: 'p1' | 'p2';
  x: number;
  y: number;
  radius: number;
  life: number;
  color: string;
}): ZoneEffect {
  return {
    id: nextZoneId++,
    kind: params.kind,
    ownerId: params.ownerId,
    x: params.x,
    y: params.y,
    radius: params.radius,
    age: 0,
    life: params.life,
    color: params.color,
    tickTimer: 0,
  };
}

export type ProjectileEvent =
  | {
      kind: 'hit_player';
      playerId: 'p1' | 'p2';
      ownerId: 'p1' | 'p2';
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      knockback: number;
      projectile: Projectile;
    }
  | {
      kind: 'hit_bot';
      botId: string;
      ownerId: 'p1' | 'p2';
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      knockback: number;
      projectile: Projectile;
    }
  | {
      kind: 'hit_solid';
      x: number;
      y: number;
      normalX: number;
      normalY: number;
      color: string;
    }
  | {
      kind: 'hit_destructible';
      id: string;
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      drill: boolean;
    }
  | {
      kind: 'hit_crate';
      id: string;
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      impulse: number;
    }
  | {
      kind: 'hit_barrel';
      id: string;
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      impulse: number;
    }
  | {
      kind: 'hit_pendulum';
      id: string;
      damage: number;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      impulse: number;
    }
  | {
      kind: 'bounce';
      x: number;
      y: number;
      normalX: number;
      normalY: number;
      color: string;
      targetBounced: boolean;
      isSawblade?: boolean;
    }
  | {
      kind: 'wall_pierce';
      x: number;
      y: number;
      color: string;
    }
  | {
      kind: 'stick';
      x: number;
      y: number;
      color: string;
    }
  | {
      kind: 'sticky_beep';
      x: number;
      y: number;
    }
  | {
      kind: 'explode';
      x: number;
      y: number;
      radius: number;
      damage: number;
      ownerId: 'p1' | 'p2';
      knockback: number;
      color: string;
    }
  | {
      kind: 'deflect';
      x: number;
      y: number;
      defenderId: 'p1' | 'p2';
      ownerId: 'p1' | 'p2';
    }
  | {
      kind: 'portal_warp';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    }
  | {
      kind: 'spawn_vortex';
      x: number;
      y: number;
      ownerId: 'p1' | 'p2';
    }
  | {
      kind: 'split_shot';
      parent: Projectile;
      x: number;
      y: number;
      normalX: number;
      normalY: number;
    }
  | {
      kind: 'cluster_split';
      parent: Projectile;
      x: number;
      y: number;
      normalX: number;
      normalY: number;
      count: number;
    }
  | {
      kind: 'harpoon_tether';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    };

export interface ProjectileStepContext {
  solids: readonly SolidSurface[];
  players: readonly PlayerState[];
  bots: readonly BotState[];
  destructibles?: readonly DestructibleBlockState[];
  crates?: readonly PhysicsCrateState[];
  barrels?: readonly ExplosiveBarrelState[];
  pendulum?: PendulumState | null;
  windTunnels?: readonly WindTunnelState[];
  portals?: readonly PortalPairState[];
  allowPvp: boolean;
}

function getPlayerCenter(p: PlayerState): { x: number; y: number } {
  return { x: p.x + p.w * 0.5, y: p.y + p.h * 0.5 };
}

function findNearestEnemy(
  x: number,
  y: number,
  ownerId: 'p1' | 'p2',
  players: readonly PlayerState[],
  bots: readonly BotState[],
  allowPvp: boolean
): { x: number; y: number; dist: number } | null {
  let best: { x: number; y: number; dist: number } | null = null;

  if (allowPvp) {
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive || p.id === ownerId) continue;
      const c = getPlayerCenter(p);
      const dist = Math.hypot(c.x - x, c.y - y);
      if (!best || dist < best.dist) best = { x: c.x, y: c.y, dist };
    }
  }

  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    if (!b.alive) continue;
    const cx = b.x + b.w * 0.5;
    const cy = b.y + b.h * 0.5;
    const dist = Math.hypot(cx - x, cy - y);
    if (!best || dist < best.dist) best = { x: cx, y: cy, dist };
  }

  return best;
}

function distPointToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function expandRect(r: Rect, pad: number): Rect {
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

/**
 * Deflects all enemy projectiles within `radius` around defender center.
 * Used by both normal Block pulses and Shockwave card pulses.
 */
export function deflectProjectilesInRadius(
  projectiles: Projectile[],
  defender: PlayerState,
  radius: number,
  pulseKey: string
): ProjectileEvent[] {
  const events: ProjectileEvent[] = [];
  const cx = defender.x + defender.w * 0.5;
  const cy = defender.y + defender.h * 0.5;

  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    if (proj.stuck || proj.ownerId === defender.id) continue;
    if (proj.deflectedBy.has(pulseKey)) continue;

    const dx = proj.x - cx;
    const dy = proj.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > radius + proj.radius) continue;

    const speed = Math.max(480, Math.hypot(proj.vx, proj.vy) * 1.15);
    const nx = dist > 1e-4 ? dx / dist : Math.cos(defender.aimAngle);
    const ny = dist > 1e-4 ? dy / dist : Math.sin(defender.aimAngle);

    proj.vx = nx * speed;
    proj.vy = ny * speed;
    proj.x = cx + nx * (radius + proj.radius + 4);
    proj.y = cy + ny * (radius + proj.radius + 4);
    proj.ownerId = defender.id;
    proj.color = defender.id === 'p2' ? '#22d3ee' : '#f5f6fa';
    proj.age = 0;
    proj.bouncesLeft = Math.max(proj.bouncesLeft, 1);
    proj.deflectedBy.add(pulseKey);

    events.push({
      kind: 'deflect',
      x: proj.x,
      y: proj.y,
      defenderId: defender.id,
      ownerId: defender.id,
    });
  }

  return events;
}

/**
 * Advances all active projectiles by `dt`, mutating the array in place (removing expired ones).
 */
export function stepProjectiles(
  projectiles: Projectile[],
  ctx: ProjectileStepContext,
  dt: number
): ProjectileEvent[] {
  const events: ProjectileEvent[] = [];
  if (dt <= 0 || projectiles.length === 0) return events;

  const destructibleBySolidId = new Map<string, DestructibleBlockState>();
  if (ctx.destructibles) {
    for (const d of ctx.destructibles) {
      if (d.alive) destructibleBySolidId.set(d.solidId, d);
    }
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];

    // Sticky timed detonation bomb logic
    if (p.stuck) {
      if (p.stuckTargetId) {
        const targetPlayer = ctx.players.find((pl) => pl.id === p.stuckTargetId && pl.alive);
        const targetBot = targetPlayer ? null : ctx.bots.find((b) => b.id === p.stuckTargetId && b.alive);
        if (targetPlayer) {
          p.x = targetPlayer.x + targetPlayer.w * 0.5 + p.stuckOffsetX;
          p.y = targetPlayer.y + targetPlayer.h * 0.5 + p.stuckOffsetY;
        } else if (targetBot) {
          p.x = targetBot.x + targetBot.w * 0.5 + p.stuckOffsetX;
          p.y = targetBot.y + targetBot.h * 0.5 + p.stuckOffsetY;
        }
      }
      const prevTimer = p.stickTimer;
      p.stickTimer -= dt;
      // Beep at 0.6s, 0.35s, 0.14s before sticky detonation
      if (
        (prevTimer > 0.6 && p.stickTimer <= 0.6) ||
        (prevTimer > 0.35 && p.stickTimer <= 0.35) ||
        (prevTimer > 0.14 && p.stickTimer <= 0.14)
      ) {
        events.push({ kind: 'sticky_beep', x: p.x, y: p.y });
      }
      if (p.stickTimer <= 0) {
        events.push({
          kind: 'explode',
          x: p.x,
          y: p.y,
          radius: EXPLOSION_RADIUS + (p.explosiveStacks > 0 ? 22 : 12),
          damage: p.damage * 1.15,
          ownerId: p.ownerId,
          knockback: p.knockback * 1.35 + 220,
          color: '#fb7185',
        });
        projectiles.splice(i, 1);
      }
      continue;
    }

    p.age += dt;
    if (p.age >= p.life) {
      if (p.isVortexOrb) {
        events.push({
          kind: 'explode',
          x: p.x,
          y: p.y,
          radius: EXPLOSION_RADIUS + 42,
          damage: p.damage,
          ownerId: p.ownerId,
          knockback: p.knockback + 220,
          color: '#c084fc',
        });
      } else if (p.explosiveStacks > 0 || (p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'explode',
          x: p.x,
          y: p.y,
          radius: EXPLOSION_RADIUS + Math.max(0, p.explosiveStacks - 1) * 18,
          damage: p.damage * 0.9,
          ownerId: p.ownerId,
          knockback: p.knockback * 1.2 + 180,
          color: p.color,
        });
      }
      projectiles.splice(i, 1);
      continue;
    }

    p.prevX = p.x;
    p.prevY = p.y;

    // 0. Spin animation for sawblades & boomerangs
    if (p.isSawblade || p.boomerangOwner) {
      p.spinAngle = (p.spinAngle ?? 0) + dt * (p.isSawblade ? 24 : 18);
    }

    // 0b. Gravity arc for sticky grenades, cluster mortar & bomblets
    if ((p.gravityScale ?? 0) > 0) {
      p.vy += 980 * (p.gravityScale ?? 0) * dt;
    }

    // 0c. Boomerang Disc return physics
    if (p.boomerangOwner) {
      if (p.boomerangPhase === 'out') {
        const drag = Math.exp(-2.3 * dt);
        p.vx *= drag;
        p.vy *= drag;
        if (p.age >= 0.36 || Math.hypot(p.vx, p.vy) < 340) {
          p.boomerangPhase = 'return';
        }
      } else {
        const owner = ctx.players.find((pl) => pl.id === p.boomerangOwner && pl.alive);
        const tx = owner ? owner.x + owner.w * 0.5 : (p.originX ?? p.x);
        const ty = owner ? owner.y + owner.h * 0.5 : (p.originY ?? p.y);
        const dx = tx - p.x;
        const dy = ty - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 28 && p.age > 0.42) {
          projectiles.splice(i, 1);
          continue;
        }
        const accel = 2500;
        if (d > 1) {
          p.vx += (dx / d) * accel * dt;
          p.vy += (dy / d) * accel * dt;
        }
        const curSpd = Math.hypot(p.vx, p.vy);
        if (curSpd > 1120) {
          p.vx = (p.vx / curSpd) * 1120;
          p.vy = (p.vy / curSpd) * 1120;
        }
      }
    }

    // 0d. Vortex Cannon Orb pulls nearby players, crates, and bullets inward as it travels!
    if (p.isVortexOrb) {
      const pullRadius = 215;
      for (let pi = 0; pi < ctx.players.length; pi++) {
        const pl = ctx.players[pi];
        if (!pl.alive || pl.id === p.ownerId) continue;
        const pc = getPlayerCenter(pl);
        const dx = p.x - pc.x;
        const dy = p.y - pc.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14 && dist < pullRadius) {
          const pull = (1 - dist / pullRadius) * 1180 + 360;
          pl.vx += (dx / dist) * pull * dt;
          pl.vy += (dy / dist) * pull * dt;
        }
      }
      if (ctx.crates) {
        for (let ci = 0; ci < ctx.crates.length; ci++) {
          const cr = ctx.crates[ci];
          const cx = cr.x + cr.w * 0.5;
          const cy = cr.y + cr.h * 0.5;
          const dx = p.x - cx;
          const dy = p.y - cy;
          const dist = Math.hypot(dx, dy);
          if (dist > 12 && dist < pullRadius) {
            const pull = (1 - dist / pullRadius) * 900 + 260;
            cr.vx += (dx / dist) * pull * dt;
            cr.vy += (dy / dist) * pull * dt;
          }
        }
      }
      for (let oi = 0; oi < projectiles.length; oi++) {
        if (oi === i) continue;
        const other = projectiles[oi];
        if (other.stuck || other.isVortexOrb) continue;
        const dx = p.x - other.x;
        const dy = p.y - other.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 10 && dist < pullRadius * 0.85) {
          const pull = (1 - dist / (pullRadius * 0.85)) * 1850;
          other.vx += (dx / dist) * pull * dt;
          other.vy += (dy / dist) * pull * dt;
        }
      }
    }

    // 1. Homing steering toward nearest enemy
    if (p.homingStrength > 0) {
      const target = findNearestEnemy(p.x, p.y, p.ownerId, ctx.players, ctx.bots, ctx.allowPvp);
      if (target && target.dist > 12) {
        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 10) {
          const curAngle = Math.atan2(p.vy, p.vx);
          const targetAngle = Math.atan2(target.y - p.y, target.x - p.x);
          let diff = targetAngle - curAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = p.homingStrength * dt;
          const nextAngle = curAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
          p.vx = Math.cos(nextAngle) * speed;
          p.vy = Math.sin(nextAngle) * speed;
        }
      }
    }

    // 2. Wind tunnel curving
    if (ctx.windTunnels) {
      for (let w = 0; w < ctx.windTunnels.length; w++) {
        const wt = ctx.windTunnels[w];
        if (p.x >= wt.x && p.x <= wt.x + wt.w && p.y >= wt.y && p.y <= wt.y + wt.h) {
          p.vy -= wt.bulletCurve * 2.4 * dt;
        }
      }
    }

    // 3. Proposed segment move
    const stepX = p.vx * dt;
    const stepY = p.vy * dt;
    const stepDist = Math.hypot(stepX, stepY);
    const nextX = p.x + stepX;
    const nextY = p.y + stepY;

    // 4. Grow card scaling with distance traveled
    p.distanceTraveled += stepDist;
    if (p.growStacks > 0) {
      const growthFactor = 1 + Math.min(2.6, (p.distanceTraveled / 340) * p.growStacks);
      p.radius = p.baseRadius * growthFactor;
      p.damage = p.baseDamage * (1 + Math.min(2.2, (p.distanceTraveled / 380) * p.growStacks * 0.75));
    }

    // 5. Block shield pulse interception BEFORE player hurt check
    let deflected = false;
    for (let pi = 0; pi < ctx.players.length; pi++) {
      const pl = ctx.players[pi];
      if (!pl.alive || pl.blockTimer <= 0 || pl.id === p.ownerId) continue;
      const pc = getPlayerCenter(pl);
      const pulseKey = `${pl.id}-${Math.floor(pl.blockTimer * 100)}`;
      if (p.deflectedBy.has(pulseKey)) continue;
      const d = distPointToSegment(pc.x, pc.y, p.x, p.y, nextX, nextY);
      if (d <= BLOCK_RADIUS + p.radius) {
        const speed = Math.max(520, Math.hypot(p.vx, p.vy) * 1.18);
        const dx = p.x - pc.x;
        const dy = p.y - pc.y;
        const dl = Math.hypot(dx, dy);
        const nx = dl > 1e-4 ? dx / dl : -p.vx / Math.max(1, Math.hypot(p.vx, p.vy));
        const ny = dl > 1e-4 ? dy / dl : -p.vy / Math.max(1, Math.hypot(p.vx, p.vy));
        p.vx = nx * speed;
        p.vy = ny * speed;
        p.x = pc.x + nx * (BLOCK_RADIUS + p.radius + 5);
        p.y = pc.y + ny * (BLOCK_RADIUS + p.radius + 5);
        p.ownerId = pl.id;
        p.color = pl.id === 'p2' ? '#22d3ee' : '#f5f6fa';
        p.age = 0;
        p.deflectedBy.add(pulseKey);
        events.push({
          kind: 'deflect',
          x: p.x,
          y: p.y,
          defenderId: pl.id,
          ownerId: pl.id,
        });
        deflected = true;
        break;
      }
    }
    if (deflected) continue;

    // 6. Portal warping
    let warped = false;
    if (ctx.portals && !p.deflectedBy.has('portal_recent')) {
      for (let pi = 0; pi < ctx.portals.length; pi++) {
        const pair = ctx.portals[pi];
        const da = Math.hypot(nextX - pair.a.x, nextY - pair.a.y);
        const db = Math.hypot(nextX - pair.b.x, nextY - pair.b.y);
        if (da < pair.a.rx + 10) {
          const ex = pair.b.x + pair.b.exitDirX * (pair.b.rx + 16);
          const ey = pair.b.y + (nextY - pair.a.y) * 0.6;
          events.push({ kind: 'portal_warp', x1: nextX, y1: nextY, x2: ex, y2: ey, color: pair.b.color });
          p.x = ex;
          p.y = ey;
          p.prevX = ex;
          p.prevY = ey;
          p.deflectedBy.add('portal_recent');
          warped = true;
          break;
        }
        if (db < pair.b.rx + 10) {
          const ex = pair.a.x + pair.a.exitDirX * (pair.a.rx + 16);
          const ey = pair.a.y + (nextY - pair.b.y) * 0.6;
          events.push({ kind: 'portal_warp', x1: nextX, y1: nextY, x2: ex, y2: ey, color: pair.a.color });
          p.x = ex;
          p.y = ey;
          p.prevX = ex;
          p.prevY = ey;
          p.deflectedBy.add('portal_recent');
          warped = true;
          break;
        }
      }
    }
    if (warped) continue;

    // 7. Find earliest collision along segment
    let bestT = 2;
    let bestKind: 'none' | 'solid' | 'player' | 'bot' | 'crate' | 'barrel' | 'pendulum' = 'none';
    let bestX = nextX;
    let bestY = nextY;
    let bestNx = 0;
    let bestNy = 0;
    let bestId = '';
    let bestSolid: SolidSurface | null = null;

    // Solids (skip thin ignore if already piercing same solid)
    for (let s = 0; s < ctx.solids.length; s++) {
      const solid = ctx.solids[s];
      if (p.deflectedBy.has(`pierce_${solid.id}`)) continue;
      const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(solid, p.radius * 0.45));
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestKind = 'solid';
        bestX = hit.x;
        bestY = hit.y;
        bestNx = hit.normalX;
        bestNy = hit.normalY;
        bestId = solid.id;
        bestSolid = solid;
      }
    }

    // Crates
    if (ctx.crates) {
      for (let c = 0; c < ctx.crates.length; c++) {
        const cr = ctx.crates[c];
        const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(cr, p.radius * 0.4));
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bestKind = 'crate';
          bestX = hit.x;
          bestY = hit.y;
          bestNx = hit.normalX;
          bestNy = hit.normalY;
          bestId = cr.id;
        }
      }
    }

    // Barrels
    if (ctx.barrels) {
      for (let b = 0; b < ctx.barrels.length; b++) {
        const br = ctx.barrels[b];
        if (!br.alive) continue;
        const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(br, p.radius * 0.4));
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bestKind = 'barrel';
          bestX = hit.x;
          bestY = hit.y;
          bestNx = hit.normalX;
          bestNy = hit.normalY;
          bestId = br.id;
        }
      }
    }

    // Pendulum
    if (ctx.pendulum) {
      const pend = ctx.pendulum;
      const rect: Rect = {
        x: pend.bx - pend.blockW * 0.5,
        y: pend.by - pend.blockH * 0.5,
        w: pend.blockW,
        h: pend.blockH,
      };
      const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(rect, p.radius * 0.4));
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestKind = 'pendulum';
        bestX = hit.x;
        bestY = hit.y;
        bestNx = hit.normalX;
        bestNy = hit.normalY;
        bestId = pend.id;
      }
    }

    // Players (only when PvP enabled, skip owner unless deflected back)
    if (ctx.allowPvp) {
      for (let pi = 0; pi < ctx.players.length; pi++) {
        const pl = ctx.players[pi];
        if (!pl.alive || pl.id === p.ownerId) continue;
        const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(pl, p.radius * 0.65));
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bestKind = 'player';
          bestX = hit.x;
          bestY = hit.y;
          bestNx = hit.normalX;
          bestNy = hit.normalY;
          bestId = pl.id;
        }
      }
    }

    // Bots
    for (let bi = 0; bi < ctx.bots.length; bi++) {
      const bot = ctx.bots[bi];
      if (!bot.alive) continue;
      const hit = raycastRect(p.x, p.y, nextX, nextY, expandRect(bot, p.radius * 0.65));
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestKind = 'bot';
        bestX = hit.x;
        bestY = hit.y;
        bestNx = hit.normalX;
        bestNy = hit.normalY;
        bestId = bot.id;
      }
    }

    const speed = Math.hypot(p.vx, p.vy) || 1;
    const dirX = p.vx / speed;
    const dirY = p.vy / speed;

    if (bestKind === 'none') {
      p.x = nextX;
      p.y = nextY;
      // Cull wildly out-of-bounds bullets
      if (p.x < -120 || p.x > WORLD_WIDTH + 120 || p.y < -120 || p.y > WORLD_HEIGHT + 160) {
        projectiles.splice(i, 1);
      }
      continue;
    }

    if (bestKind === 'player') {
      const pl = ctx.players.find((x) => x.id === bestId)!;
      if (p.timedDetonation || p.stickyFuseOverride !== undefined) {
        p.stuck = true;
        p.stickTimer = p.stickyFuseOverride ?? TIMED_BOMB_DELAY;
        p.stuckTargetId = pl.id;
        p.stuckOffsetX = bestX - (pl.x + pl.w * 0.5);
        p.stuckOffsetY = bestY - (pl.y + pl.h * 0.5);
        p.x = bestX;
        p.y = bestY;
        events.push({ kind: 'stick', x: bestX, y: bestY, color: p.color });
        continue;
      }
      // Boomerang hits once per phase and keeps flying!
      const bKey = p.boomerangOwner ? `boom_${p.boomerangPhase}_${pl.id}` : '';
      if (bKey && p.deflectedBy.has(bKey)) {
        p.x = nextX;
        p.y = nextY;
        continue;
      }
      // Reverse Harpoon pulls opponent violently toward shooter
      let hitDirX = dirX;
      let hitDirY = dirY;
      if (p.reverseKnockback) {
        const owner = ctx.players.find((op) => op.id === p.ownerId);
        const ox = owner ? owner.x + owner.w * 0.5 : (p.originX ?? bestX);
        const oy = owner ? owner.y + owner.h * 0.5 : (p.originY ?? bestY);
        const pdx = ox - (pl.x + pl.w * 0.5);
        const pdy = oy - (pl.y + pl.h * 0.5);
        const pd = Math.hypot(pdx, pdy) || 1;
        hitDirX = pdx / pd;
        hitDirY = pdy / pd - 0.16;
        events.push({ kind: 'harpoon_tether', x1: ox, y1: oy, x2: bestX, y2: bestY, color: p.color });
      }
      events.push({
        kind: 'hit_player',
        playerId: pl.id,
        ownerId: p.ownerId,
        damage: p.damage,
        x: bestX,
        y: bestY,
        dirX: hitDirX,
        dirY: hitDirY,
        knockback: p.knockback,
        projectile: p,
      });
      if ((p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'cluster_split',
          parent: p,
          x: bestX,
          y: bestY,
          normalX: -dirX,
          normalY: -1,
          count: p.clusterSplitCount ?? 3,
        });
      }
      if (p.gravityShot) {
        events.push({ kind: 'spawn_vortex', x: bestX, y: bestY, ownerId: p.ownerId });
      }
      if (p.explosiveStacks > 0 || p.isVortexOrb || (p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'explode',
          x: bestX,
          y: bestY,
          radius: p.isVortexOrb
            ? EXPLOSION_RADIUS + 42
            : EXPLOSION_RADIUS + Math.max(0, p.explosiveStacks - 1) * 18,
          damage: p.isVortexOrb ? p.damage : p.damage * 0.65,
          ownerId: p.ownerId,
          knockback: p.knockback * 1.2 + 160,
          color: p.isVortexOrb ? '#c084fc' : '#f59e0b',
        });
      }
      if (p.boomerangOwner) {
        p.deflectedBy.add(bKey);
        p.boomerangPhase = 'return';
        p.x = nextX;
        p.y = nextY;
        continue;
      }
      projectiles.splice(i, 1);
      continue;
    }

    if (bestKind === 'bot') {
      const bot = ctx.bots.find((x) => x.id === bestId)!;
      if (p.timedDetonation || p.stickyFuseOverride !== undefined) {
        p.stuck = true;
        p.stickTimer = p.stickyFuseOverride ?? TIMED_BOMB_DELAY;
        p.stuckTargetId = bot.id;
        p.stuckOffsetX = bestX - (bot.x + bot.w * 0.5);
        p.stuckOffsetY = bestY - (bot.y + bot.h * 0.5);
        p.x = bestX;
        p.y = bestY;
        events.push({ kind: 'stick', x: bestX, y: bestY, color: p.color });
        continue;
      }
      const bKey = p.boomerangOwner ? `boom_${p.boomerangPhase}_${bot.id}` : '';
      if (bKey && p.deflectedBy.has(bKey)) {
        p.x = nextX;
        p.y = nextY;
        continue;
      }
      let hitDirX = dirX;
      let hitDirY = dirY;
      if (p.reverseKnockback) {
        const owner = ctx.players.find((op) => op.id === p.ownerId);
        const ox = owner ? owner.x + owner.w * 0.5 : (p.originX ?? bestX);
        const oy = owner ? owner.y + owner.h * 0.5 : (p.originY ?? bestY);
        const pdx = ox - (bot.x + bot.w * 0.5);
        const pdy = oy - (bot.y + bot.h * 0.5);
        const pd = Math.hypot(pdx, pdy) || 1;
        hitDirX = pdx / pd;
        hitDirY = pdy / pd - 0.14;
        events.push({ kind: 'harpoon_tether', x1: ox, y1: oy, x2: bestX, y2: bestY, color: p.color });
      }
      events.push({
        kind: 'hit_bot',
        botId: bot.id,
        ownerId: p.ownerId,
        damage: p.damage,
        x: bestX,
        y: bestY,
        dirX: hitDirX,
        dirY: hitDirY,
        knockback: p.knockback,
        projectile: p,
      });
      if ((p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'cluster_split',
          parent: p,
          x: bestX,
          y: bestY,
          normalX: -dirX,
          normalY: -1,
          count: p.clusterSplitCount ?? 3,
        });
      }
      if (p.gravityShot) {
        events.push({ kind: 'spawn_vortex', x: bestX, y: bestY, ownerId: p.ownerId });
      }
      if (p.explosiveStacks > 0 || p.isVortexOrb || (p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'explode',
          x: bestX,
          y: bestY,
          radius: p.isVortexOrb
            ? EXPLOSION_RADIUS + 42
            : EXPLOSION_RADIUS + Math.max(0, p.explosiveStacks - 1) * 18,
          damage: p.isVortexOrb ? p.damage : p.damage * 0.65,
          ownerId: p.ownerId,
          knockback: p.knockback * 1.2 + 160,
          color: p.isVortexOrb ? '#c084fc' : '#f59e0b',
        });
      }
      if (p.boomerangOwner) {
        p.deflectedBy.add(bKey);
        p.boomerangPhase = 'return';
        p.x = nextX;
        p.y = nextY;
        continue;
      }
      projectiles.splice(i, 1);
      continue;
    }

    if (bestKind === 'crate') {
      events.push({
        kind: 'hit_crate',
        id: bestId,
        damage: p.damage,
        x: bestX,
        y: bestY,
        dirX,
        dirY,
        impulse: p.knockback * 0.8 + 140,
      });
      projectiles.splice(i, 1);
      continue;
    }

    if (bestKind === 'barrel') {
      events.push({
        kind: 'hit_barrel',
        id: bestId,
        damage: p.damage,
        x: bestX,
        y: bestY,
        dirX,
        dirY,
        impulse: p.knockback * 0.6 + 120,
      });
      projectiles.splice(i, 1);
      continue;
    }

    if (bestKind === 'pendulum') {
      events.push({
        kind: 'hit_pendulum',
        id: bestId,
        damage: p.damage,
        x: bestX,
        y: bestY,
        dirX,
        dirY,
        impulse: p.knockback * 0.5 + 100,
      });
      if (p.bouncesLeft > 0) {
        p.bouncesLeft -= 1;
        const dot = p.vx * bestNx + p.vy * bestNy;
        p.vx -= 2 * dot * bestNx;
        p.vy -= 2 * dot * bestNy;
        p.x = bestX + bestNx * (p.radius + 3);
        p.y = bestY + bestNy * (p.radius + 3);
        events.push({ kind: 'bounce', x: bestX, y: bestY, normalX: bestNx, normalY: bestNy, color: p.color, targetBounced: false });
      } else {
        projectiles.splice(i, 1);
      }
      continue;
    }

    // Solid surface hit
    if (bestKind === 'solid' && bestSolid) {
      const destr = destructibleBySolidId.get(bestSolid.id);
      if (destr) {
        events.push({
          kind: 'hit_destructible',
          id: destr.id,
          damage: p.damage * (p.drillAmmo ? 1.8 : 1),
          x: bestX,
          y: bestY,
          dirX,
          dirY,
          drill: p.drillAmmo,
        });
        if (p.drillAmmo) {
          p.deflectedBy.add(`pierce_${bestSolid.id}`);
          p.x = bestX + dirX * 4;
          p.y = bestY + dirY * 4;
          events.push({ kind: 'wall_pierce', x: bestX, y: bestY, color: '#d946ef' });
          continue;
        }
      }

      // Sneaky: pass through 1 solid wall (not outer world boundary)
      const isInnerSolid =
        bestSolid.kind !== 'floor' &&
        bestSolid.kind !== 'ceiling' &&
        bestSolid.x > 40 &&
        bestSolid.x + bestSolid.w < WORLD_WIDTH - 40;
      if (p.wallPierceLeft > 0 && isInnerSolid && !p.deflectedBy.has(`pierce_${bestSolid.id}`)) {
        p.wallPierceLeft -= 1;
        p.deflectedBy.add(`pierce_${bestSolid.id}`);
        p.x = bestX + dirX * 6;
        p.y = bestY + dirY * 6;
        events.push({ kind: 'wall_pierce', x: bestX, y: bestY, color: '#d946ef' });
        continue;
      }

      // Timed detonation / Sticky Launcher sticks to wall
      if (p.timedDetonation || p.stickyFuseOverride !== undefined) {
        p.stuck = true;
        p.stickTimer = p.stickyFuseOverride ?? TIMED_BOMB_DELAY;
        p.stuckTargetId = null;
        p.x = bestX + bestNx * (p.radius * 0.6);
        p.y = bestY + bestNy * (p.radius * 0.6);
        events.push({ kind: 'stick', x: p.x, y: p.y, color: p.color });
        continue;
      }

      // Cluster Mortar splits into 3 bouncing mini-bomblets on impact
      if ((p.clusterSplitCount ?? 0) > 0) {
        events.push({
          kind: 'cluster_split',
          parent: p,
          x: bestX + bestNx * (p.radius + 6),
          y: bestY + bestNy * (p.radius + 6),
          normalX: bestNx,
          normalY: bestNy,
          count: p.clusterSplitCount ?? 3,
        });
        events.push({
          kind: 'explode',
          x: bestX,
          y: bestY,
          radius: EXPLOSION_RADIUS,
          damage: p.damage * 0.85,
          ownerId: p.ownerId,
          knockback: p.knockback + 140,
          color: '#eab308',
        });
        projectiles.splice(i, 1);
        continue;
      }

      // Split Shot: spawn 2 angled mini-projectiles on wall impact
      if ((p.splitShotLeft ?? 0) > 0 && !p.isMiniSplit) {
        p.splitShotLeft = (p.splitShotLeft ?? 1) - 1;
        events.push({
          kind: 'split_shot',
          parent: p,
          x: bestX + bestNx * (p.radius + 4),
          y: bestY + bestNy * (p.radius + 4),
          normalX: bestNx,
          normalY: bestNy,
        });
      }

      // Bouncy / Target Bounce / Sawblade ricochet
      if (p.bouncesLeft > 0) {
        p.bouncesLeft -= 1;
        if (p.boomerangOwner) p.boomerangPhase = 'return';
        let didTargetBounce = false;
        if (p.targetBounce) {
          const enemy = findNearestEnemy(bestX, bestY, p.ownerId, ctx.players, ctx.bots, ctx.allowPvp);
          if (enemy && enemy.dist > 16) {
            const aimX = (enemy.x - bestX) / enemy.dist;
            const aimY = (enemy.y - bestY) / enemy.dist;
            const keepSpeed = Math.hypot(p.vx, p.vy) * 0.96;
            p.vx = aimX * keepSpeed;
            p.vy = aimY * keepSpeed;
            didTargetBounce = true;
          }
        }
        if (!didTargetBounce) {
          const dot = p.vx * bestNx + p.vy * bestNy;
          const keep = p.isSawblade ? 0.99 : (p.gravityScale ?? 0) > 0 ? 0.68 : 0.95;
          p.vx = (p.vx - 2 * dot * bestNx) * keep;
          p.vy = (p.vy - 2 * dot * bestNy) * keep;
        }
        p.x = bestX + bestNx * (p.radius + 3);
        p.y = bestY + bestNy * (p.radius + 3);
        p.deflectedBy.delete('portal_recent');
        events.push({
          kind: 'bounce',
          x: bestX,
          y: bestY,
          normalX: bestNx,
          normalY: bestNy,
          color: p.color,
          targetBounced: didTargetBounce,
          isSawblade: p.isSawblade,
        });
        continue;
      }

      // Terminal impact
      events.push({ kind: 'hit_solid', x: bestX, y: bestY, normalX: bestNx, normalY: bestNy, color: p.color });
      if (p.gravityShot) {
        events.push({ kind: 'spawn_vortex', x: bestX, y: bestY, ownerId: p.ownerId });
      }
      if (p.explosiveStacks > 0 || p.isVortexOrb) {
        events.push({
          kind: 'explode',
          x: bestX,
          y: bestY,
          radius: p.isVortexOrb
            ? EXPLOSION_RADIUS + 42
            : EXPLOSION_RADIUS + (p.explosiveStacks - 1) * 18,
          damage: p.isVortexOrb ? p.damage : p.damage * 0.72,
          ownerId: p.ownerId,
          knockback: p.knockback * 1.2 + 180,
          color: p.isVortexOrb ? '#c084fc' : '#f59e0b',
        });
      }
      projectiles.splice(i, 1);
    }
  }

  return events;
}

export type ZoneEvent =
  | { kind: 'heal_tick'; playerId: 'p1' | 'p2'; amount: number; x: number; y: number }
  | { kind: 'vortex_pull'; playerId: 'p1' | 'p2'; x: number; y: number };

export function stepZones(
  zones: ZoneEffect[],
  players: readonly PlayerState[],
  dt: number
): ZoneEvent[] {
  const events: ZoneEvent[] = [];
  if (dt <= 0 || zones.length === 0) return events;

  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    z.age += dt;
    if (z.age >= z.life) {
      zones.splice(i, 1);
      continue;
    }

    z.tickTimer -= dt;
    if (z.kind === 'heal') {
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.25;
        for (let pi = 0; pi < players.length; pi++) {
          const pl = players[pi];
          if (!pl.alive || pl.id !== z.ownerId) continue;
          const pc = getPlayerCenter(pl);
          if (Math.hypot(pc.x - z.x, pc.y - z.y) <= z.radius + 14) {
            events.push({ kind: 'heal_tick', playerId: pl.id, amount: 7.5, x: pc.x, y: pc.y });
          }
        }
      }
    } else if (z.kind === 'vortex') {
      // Pull enemy player inward smoothly
      for (let pi = 0; pi < players.length; pi++) {
        const pl = players[pi];
        if (!pl.alive || pl.id === z.ownerId) continue;
        const pc = getPlayerCenter(pl);
        const dx = z.x - pc.x;
        const dy = z.y - pc.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14 && dist < z.radius) {
          const strength = (1 - dist / z.radius) * 1450 + 480;
          pl.vx += (dx / dist) * strength * dt;
          pl.vy += (dy / dist) * strength * dt;
          if (z.tickTimer <= 0) {
            events.push({ kind: 'vortex_pull', playerId: pl.id, x: pc.x, y: pc.y });
          }
        }
      }
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.14;
      }
    }
  }

  return events;
}

export interface BeamTraceResult {
  points: Array<{ x: number; y: number }>;
  hitPlayers: Array<{ playerId: 'p1' | 'p2'; x: number; y: number; dirX: number; dirY: number }>;
  hitBots: Array<{ botId: string; x: number; y: number; dirX: number; dirY: number }>;
  wallPierces: Array<{ x: number; y: number }>;
  bouncePoints: Array<{ x: number; y: number; normalX: number; normalY: number }>;
}

function isInnerSolidSurface(s: SolidSurface): boolean {
  return (
    s.kind !== 'floor' &&
    s.kind !== 'ceiling' &&
    s.x > 40 &&
    s.x + s.w < WORLD_WIDTH - 40
  );
}

/**
 * Pure hitscan raycast for Cyber Railgun — slices through up to `pierceWalls` inner walls.
 */
export function traceRailgunBeam(
  originX: number,
  originY: number,
  angle: number,
  maxLen: number,
  solids: readonly SolidSurface[],
  players: readonly PlayerState[],
  bots: readonly BotState[],
  ownerId: 'p1' | 'p2',
  allowPvp: boolean,
  pierceWalls = 1
): BeamTraceResult {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const endX = originX + dirX * maxLen;
  const endY = originY + dirY * maxLen;

  const piercedIds = new Set<string>();
  const wallPierces: Array<{ x: number; y: number }> = [];
  let curX = originX;
  let curY = originY;
  let finalX = endX;
  let finalY = endY;
  let remainingPierces = pierceWalls;

  for (let iter = 0; iter <= pierceWalls + 2; iter++) {
    let bestT = 2;
    let bestSolid: SolidSurface | null = null;
    let bx = finalX;
    let by = finalY;
    for (let s = 0; s < solids.length; s++) {
      const solid = solids[s];
      if (piercedIds.has(solid.id)) continue;
      const hit = raycastRect(curX, curY, endX, endY, solid);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestSolid = solid;
        bx = hit.x;
        by = hit.y;
      }
    }
    if (!bestSolid) {
      finalX = endX;
      finalY = endY;
      break;
    }
    if (remainingPierces > 0 && isInnerSolidSurface(bestSolid)) {
      remainingPierces -= 1;
      piercedIds.add(bestSolid.id);
      wallPierces.push({ x: bx, y: by });
      curX = bx + dirX * 4;
      curY = by + dirY * 4;
      continue;
    }
    finalX = bx;
    finalY = by;
    break;
  }

  const hitPlayers: BeamTraceResult['hitPlayers'] = [];
  if (allowPvp) {
    for (let i = 0; i < players.length; i++) {
      const pl = players[i];
      if (!pl.alive || pl.id === ownerId) continue;
      const hit = raycastRect(originX, originY, finalX, finalY, expandRect(pl, 6));
      if (hit) hitPlayers.push({ playerId: pl.id, x: hit.x, y: hit.y, dirX, dirY });
    }
  }

  const hitBots: BeamTraceResult['hitBots'] = [];
  for (let i = 0; i < bots.length; i++) {
    const bot = bots[i];
    if (!bot.alive) continue;
    const hit = raycastRect(originX, originY, finalX, finalY, expandRect(bot, 6));
    if (hit) hitBots.push({ botId: bot.id, x: hit.x, y: hit.y, dirX, dirY });
  }

  return {
    points: [
      { x: originX, y: originY },
      { x: finalX, y: finalY },
    ],
    hitPlayers,
    hitBots,
    wallPierces,
    bouncePoints: [],
  };
}

/**
 * Pure hitscan raycast for Mirror Laser — reflects cleanly off walls up to `maxBounces` times.
 */
export function traceMirrorLaser(
  originX: number,
  originY: number,
  angle: number,
  maxLen: number,
  solids: readonly SolidSurface[],
  players: readonly PlayerState[],
  bots: readonly BotState[],
  ownerId: 'p1' | 'p2',
  allowPvp: boolean,
  maxBounces = 2
): BeamTraceResult {
  const points: Array<{ x: number; y: number }> = [{ x: originX, y: originY }];
  const hitPlayers: BeamTraceResult['hitPlayers'] = [];
  const hitBots: BeamTraceResult['hitBots'] = [];
  const bouncePoints: BeamTraceResult['bouncePoints'] = [];
  const seenPlayers = new Set<string>();
  const seenBots = new Set<string>();

  let curX = originX;
  let curY = originY;
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  let remaining = maxLen;

  for (let seg = 0; seg <= maxBounces; seg++) {
    if (remaining <= 4) break;
    const endX = curX + dx * remaining;
    const endY = curY + dy * remaining;

    let bestT = 2;
    let bestSolid: SolidSurface | null = null;
    let hitX = endX;
    let hitY = endY;
    let nx = 0;
    let ny = -1;
    for (let s = 0; s < solids.length; s++) {
      const solid = solids[s];
      const hit = raycastRect(curX, curY, endX, endY, solid);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestSolid = solid;
        hitX = hit.x;
        hitY = hit.y;
        nx = hit.normalX;
        ny = hit.normalY;
      }
    }

    // Check players/bots along this segment
    if (allowPvp) {
      for (let i = 0; i < players.length; i++) {
        const pl = players[i];
        if (!pl.alive || pl.id === ownerId || seenPlayers.has(pl.id)) continue;
        const hit = raycastRect(curX, curY, hitX, hitY, expandRect(pl, 5));
        if (hit) {
          seenPlayers.add(pl.id);
          hitPlayers.push({ playerId: pl.id, x: hit.x, y: hit.y, dirX: dx, dirY: dy });
        }
      }
    }
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      if (!bot.alive || seenBots.has(bot.id)) continue;
      const hit = raycastRect(curX, curY, hitX, hitY, expandRect(bot, 5));
      if (hit) {
        seenBots.add(bot.id);
        hitBots.push({ botId: bot.id, x: hit.x, y: hit.y, dirX: dx, dirY: dy });
      }
    }

    points.push({ x: hitX, y: hitY });
    const traveled = Math.hypot(hitX - curX, hitY - curY);
    remaining -= traveled;

    if (!bestSolid || seg === maxBounces) break;
    bouncePoints.push({ x: hitX, y: hitY, normalX: nx, normalY: ny });
    const dot = dx * nx + dy * ny;
    dx = dx - 2 * dot * nx;
    dy = dy - 2 * dot * ny;
    curX = hitX + nx * 2.5;
    curY = hitY + ny * 2.5;
  }

  return { points, hitPlayers, hitBots, wallPierces: [], bouncePoints };
}

/**
 * Pure lightning arc generator for Tesla Arc — snaps gently toward enemies in range
 * and chains to 1 nearby secondary target with jagged midpoints.
 */
export function traceTeslaBolt(
  originX: number,
  originY: number,
  angle: number,
  range: number,
  solids: readonly SolidSurface[],
  players: readonly PlayerState[],
  bots: readonly BotState[],
  ownerId: 'p1' | 'p2',
  allowPvp: boolean
): BeamTraceResult {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const hitPlayers: BeamTraceResult['hitPlayers'] = [];
  const hitBots: BeamTraceResult['hitBots'] = [];

  // Look for best primary target within cone & range
  let bestTarget: { kind: 'player' | 'bot'; id: string; x: number; y: number; dist: number } | null = null;
  const checkCand = (kind: 'player' | 'bot', id: string, cx: number, cy: number) => {
    const dx = cx - originX;
    const dy = cy - originY;
    const dist = Math.hypot(dx, dy);
    if (dist > range || dist < 6) return;
    const dot = (dx / dist) * dirX + (dy / dist) * dirY;
    if (dot < 0.58) return;
    // Ensure line isn't blocked by solid wall
    for (let s = 0; s < solids.length; s++) {
      if (raycastRect(originX, originY, cx, cy, solids[s])) return;
    }
    if (!bestTarget || dist < bestTarget.dist) {
      bestTarget = { kind, id, x: cx, y: cy, dist };
    }
  };

  if (allowPvp) {
    for (let i = 0; i < players.length; i++) {
      const pl = players[i];
      if (!pl.alive || pl.id === ownerId) continue;
      checkCand('player', pl.id, pl.x + pl.w * 0.5, pl.y + pl.h * 0.5);
    }
  }
  for (let i = 0; i < bots.length; i++) {
    const bot = bots[i];
    if (!bot.alive) continue;
    checkCand('bot', bot.id, bot.x + bot.w * 0.5, bot.y + bot.h * 0.5);
  }

  let targetX = originX + dirX * range;
  let targetY = originY + dirY * range;
  if (bestTarget) {
    const bt = bestTarget as { kind: 'player' | 'bot'; id: string; x: number; y: number; dist: number };
    targetX = bt.x;
    targetY = bt.y;
    const dx = (bt.x - originX) / Math.max(1, bt.dist);
    const dy = (bt.y - originY) / Math.max(1, bt.dist);
    if (bt.kind === 'player') {
      hitPlayers.push({ playerId: bt.id as 'p1' | 'p2', x: bt.x, y: bt.y, dirX: dx, dirY: dy });
    } else {
      hitBots.push({ botId: bt.id, x: bt.x, y: bt.y, dirX: dx, dirY: dy });
    }
  } else {
    // Clamp miss bolt to first wall
    for (let s = 0; s < solids.length; s++) {
      const hit = raycastRect(originX, originY, targetX, targetY, solids[s]);
      if (hit) {
        targetX = hit.x;
        targetY = hit.y;
      }
    }
  }

  // Build jagged segments between origin and primary target
  const points: Array<{ x: number; y: number }> = [{ x: originX, y: originY }];
  const segCount = 6;
  const segDx = targetX - originX;
  const segDy = targetY - originY;
  const len = Math.hypot(segDx, segDy) || 1;
  const perpX = -segDy / len;
  const perpY = segDx / len;
  for (let i = 1; i < segCount; i++) {
    const t = i / segCount;
    const jitter = (Math.random() - 0.5) * 28;
    points.push({
      x: originX + segDx * t + perpX * jitter,
      y: originY + segDy * t + perpY * jitter,
    });
  }
  points.push({ x: targetX, y: targetY });

  // Chain to 1 nearby secondary target if we snapped to a primary target
  if (bestTarget) {
    const bt = bestTarget as { kind: 'player' | 'bot'; id: string; x: number; y: number };
    const chainRadius = 175;
    let chainTarget: { kind: 'player' | 'bot'; id: string; x: number; y: number; dist: number } | null = null;
    if (allowPvp) {
      for (let i = 0; i < players.length; i++) {
        const pl = players[i];
        if (!pl.alive || pl.id === ownerId || pl.id === bt.id) continue;
        const dist = Math.hypot(pl.x + pl.w * 0.5 - bt.x, pl.y + pl.h * 0.5 - bt.y);
        if (dist <= chainRadius && (!chainTarget || dist < chainTarget.dist)) {
          chainTarget = { kind: 'player', id: pl.id, x: pl.x + pl.w * 0.5, y: pl.y + pl.h * 0.5, dist };
        }
      }
    }
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      if (!bot.alive || bot.id === bt.id) continue;
      const dist = Math.hypot(bot.x + bot.w * 0.5 - bt.x, bot.y + bot.h * 0.5 - bt.y);
      if (dist <= chainRadius && (!chainTarget || dist < chainTarget.dist)) {
        chainTarget = { kind: 'bot', id: bot.id, x: bot.x + bot.w * 0.5, y: bot.y + bot.h * 0.5, dist };
      }
    }
    if (chainTarget) {
      const midX = (bt.x + chainTarget.x) * 0.5 + (Math.random() - 0.5) * 20;
      const midY = (bt.y + chainTarget.y) * 0.5 + (Math.random() - 0.5) * 20;
      points.push({ x: midX, y: midY }, { x: chainTarget.x, y: chainTarget.y });
      const cdx = (chainTarget.x - bt.x) / Math.max(1, chainTarget.dist);
      const cdy = (chainTarget.y - bt.y) / Math.max(1, chainTarget.dist);
      if (chainTarget.kind === 'player') {
        hitPlayers.push({ playerId: chainTarget.id as 'p1' | 'p2', x: chainTarget.x, y: chainTarget.y, dirX: cdx, dirY: cdy });
      } else {
        hitBots.push({ botId: chainTarget.id, x: chainTarget.x, y: chainTarget.y, dirX: cdx, dirY: cdy });
      }
    }
  }

  return { points, hitPlayers, hitBots, wallPierces: [], bouncePoints: [] };
}
