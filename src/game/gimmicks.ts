import { computeRicochetDirection, isGlancingHit, raycastRect, type RayTarget } from './combat';
import { WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { rectsOverlap } from './physics';
import type {
  ArenaDef,
  BotState,
  GimmickSyncPayload,
  LaserPhase,
  MapGimmicksState,
  PendulumState,
  PlayerState,
  Rect,
  SolidSurface,
} from './types';

const FLOOR_Y = WORLD_HEIGHT - 66; // 884

export type GimmickEvent =
  | { type: 'jump_pad'; x: number; y: number }
  | { type: 'lava_kill'; target: 'player' | 'bot'; id: string; x: number; y: number }
  | { type: 'portal_warp'; x: number; y: number; color: string; destX: number; destY: number; destColor: string }
  | { type: 'barrel_explode'; id: string; x: number; y: number; radius: number }
  | { type: 'laser_warning'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'laser_fire'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'laser_kill'; target: 'player' | 'bot'; id: string; x: number; y: number }
  | { type: 'block_crack'; id: string; x: number; y: number; w: number; h: number }
  | { type: 'block_shatter'; id: string; x: number; y: number; w: number; h: number; color: string }
  | { type: 'crumble_shake'; x: number; y: number; w: number }
  | { type: 'crumble_break'; id: string; x: number; y: number; w: number; h: number }
  | { type: 'crumble_restore'; id: string; x: number; y: number; w: number }
  | { type: 'pendulum_bump'; x: number; y: number; speed: number };

function updatePendulumGeometry(p: PendulumState, dt: number): void {
  const prevX = p.bx;
  const prevY = p.by;
  p.bx = p.pivotX + Math.sin(p.angle) * p.length;
  p.by = p.pivotY + Math.cos(p.angle) * p.length;
  if (dt > 0) {
    p.vx = (p.bx - prevX) / dt;
    p.vy = (p.by - prevY) / dt;
  } else {
    p.vx = 0;
    p.vy = 0;
  }
}

export function createGimmicksForMap(arena: ArenaDef): MapGimmicksState {
  const state: MapGimmicksState = {
    mapId: arena.id,
    time: 0,
    movingPlatforms: [],
    hazardPits: [],
    jumpPads: [],
    conveyors: [],
    portals: [],
    windTunnels: [],
    lowGravFields: [],
    destructibles: [],
    crates: [],
    barrels: [],
    lasers: [],
    crumblers: [],
    pendulum: null,
    replacedSolidIds: [],
  };

  switch (arena.id) {
    // 1. COPPER FOUNDRY — Moving platforms on glowing rails + molten hazard pit
    case 'copper-foundry': {
      state.movingPlatforms = [
        {
          id: 'cf-lift-l',
          x: 370,
          y: 650,
          w: 140,
          h: 18,
          startX: 370,
          startY: 690,
          endX: 370,
          endY: 465,
          speed: 1.05,
          phase: 0,
          vx: 0,
          vy: 0,
          accentRole: 'primary',
        },
        {
          id: 'cf-lift-r',
          x: 1090,
          y: 650,
          w: 140,
          h: 18,
          startX: 1090,
          startY: 465,
          endX: 1090,
          endY: 690,
          speed: 1.05,
          phase: 0,
          vx: 0,
          vy: 0,
          accentRole: 'primary',
        },
      ];
      state.hazardPits = [
        {
          id: 'cf-lava-pit',
          x: 566,
          y: FLOOR_Y - 14,
          w: 468,
          h: 16,
          color: '#f97316',
        },
      ];
      break;
    }

    // 2. CYAN OVERPASS — High-energy Jump Pads + Conveyor Belt highway decks
    case 'cyan-overpass': {
      state.jumpPads = [
        { id: 'co-pad-l', x: 642, y: FLOOR_Y - 12, w: 72, h: 12, launchVy: -1240, bounceFlash: 0 },
        { id: 'co-pad-r', x: 886, y: FLOOR_Y - 12, w: 72, h: 12, launchVy: -1240, bounceFlash: 0 },
      ];
      state.conveyors = [
        { id: 'co-conv-l', solidId: 'co-hwy-l1', x: 140, y: 726, w: 460, h: 22, pushSpeed: 195 },
        { id: 'co-conv-r', solidId: 'co-hwy-r1', x: 1000, y: 726, w: 460, h: 22, pushSpeed: -195 },
      ];
      break;
    }

    // 3. VELVET ARCADE — Linked Neon Portals (warp both players & bullets!)
    case 'velvet-arcade': {
      state.portals = [
        {
          id: 'va-portal-main',
          a: { x: 96, y: 390, rx: 14, ry: 52, color: '#D63384', exitDirX: 1 },
          b: { x: 1504, y: 390, rx: 14, ry: 52, color: '#E6B422', exitDirX: -1 },
          flashA: 0,
          flashB: 0,
        },
      ];
      break;
    }

    // 4. RUST SILO — Central vertical Wind Tunnel / Updraft column
    case 'rust-silo': {
      state.windTunnels = [
        {
          id: 'rs-updraft',
          x: 690,
          y: 246,
          w: 220,
          h: FLOOR_Y - 246,
          liftAccel: 3500,
          maxUpSpeed: -540,
          bulletCurve: -58,
        },
      ];
      break;
    }

    // 5. MOSS REACTOR — Central circular Low-Gravity Field (60% reduced gravity + amplified knockback)
    case 'moss-reactor': {
      state.lowGravFields = [
        {
          id: 'mr-lowgrav-core',
          cx: 800,
          cy: 500,
          radius: 235,
          gravityScale: 0.4,
          knockbackBoost: 1.45,
        },
      ];
      break;
    }

    // 6. AMBER CATHEDRAL — Destructible cover pillars that crack and shatter
    case 'amber-cathedral': {
      const targetIds = ['ac-pil-l1', 'ac-pil-r1', 'ac-pil-l2', 'ac-pil-r2'];
      state.replacedSolidIds = targetIds;
      for (const id of targetIds) {
        const s = arena.solids.find((sol) => sol.id === id);
        if (!s) continue;
        const maxHp = s.h > 140 ? 100 : 70;
        state.destructibles.push({
          id: `dest-${id}`,
          solidId: id,
          x: s.x,
          y: s.y,
          w: s.w,
          h: s.h,
          hp: maxHp,
          maxHp,
          alive: true,
          hitFlash: 0,
          accentRole: s.accentRole ?? 'primary',
        });
      }
      break;
    }

    // 7. NEON DOCKS — Pushable physics crates + chain-reacting explosive barrels
    case 'neon-docks': {
      state.crates = [
        { id: 'nd-crate-l', x: 470, y: FLOOR_Y - 42, w: 42, h: 42, vx: 0, vy: 0, grounded: true, hitFlash: 0 },
        { id: 'nd-crate-c', x: 779, y: FLOOR_Y - 96 - 40, w: 40, h: 40, vx: 0, vy: 0, grounded: true, hitFlash: 0 },
        { id: 'nd-crate-r', x: 1088, y: FLOOR_Y - 42, w: 42, h: 42, vx: 0, vy: 0, grounded: true, hitFlash: 0 },
      ];
      state.barrels = [
        { id: 'nd-barrel-l', x: 548, y: FLOOR_Y - 42, w: 26, h: 42, hp: 35, maxHp: 35, alive: true, fuseTimer: 0, hitFlash: 0, blastRadius: 195 },
        { id: 'nd-barrel-c', x: 616, y: FLOOR_Y - 42, w: 26, h: 42, hp: 35, maxHp: 35, alive: true, fuseTimer: 0, hitFlash: 0, blastRadius: 195 },
        { id: 'nd-barrel-r', x: 1020, y: FLOOR_Y - 42, w: 26, h: 42, hp: 35, maxHp: 35, alive: true, fuseTimer: 0, hitFlash: 0, blastRadius: 195 },
      ];
      break;
    }

    // 8. STATIC LAB — Timed lethal laser beams (1.2s warning -> 0.8s firing)
    case 'static-lab': {
      state.lasers = [
        {
          id: 'sl-laser-h1',
          x1: 36,
          y1: 656,
          x2: WORLD_WIDTH - 36,
          y2: 656,
          cycleOffset: 0,
          idleDuration: 2.2,
          warningDuration: 1.2,
          fireDuration: 0.8,
          phase: 'idle',
          phaseProgress: 0,
          timer: 0,
        },
        {
          id: 'sl-laser-h2',
          x1: 36,
          y1: 496,
          x2: WORLD_WIDTH - 36,
          y2: 496,
          cycleOffset: 2.1,
          idleDuration: 2.2,
          warningDuration: 1.2,
          fireDuration: 0.8,
          phase: 'idle',
          phaseProgress: 0,
          timer: 0,
        },
        {
          id: 'sl-laser-v1',
          x1: 800,
          y1: 26,
          x2: 800,
          y2: 396,
          cycleOffset: 1.05,
          idleDuration: 2.6,
          warningDuration: 1.2,
          fireDuration: 0.8,
          phase: 'idle',
          phaseProgress: 0,
          timer: 0,
        },
      ];
      break;
    }

    // 9. SUNSET QUARRY — Crumbling platforms (0.7s shake -> drop -> 3.0s regenerate)
    case 'sunset-quarry': {
      const targetIds = ['sq-l1', 'sq-r1', 'sq-l2', 'sq-r2'];
      state.replacedSolidIds = targetIds;
      for (const id of targetIds) {
        const s = arena.solids.find((sol) => sol.id === id);
        if (!s) continue;
        state.crumblers.push({
          id: `crum-${id}`,
          solidId: id,
          x: s.x,
          y: s.y,
          w: s.w,
          h: s.h,
          phase: 'solid',
          timer: 0,
          shakeDuration: 0.7,
          respawnDuration: 3.0,
          accentRole: s.accentRole ?? 'primary',
        });
      }
      break;
    }

    // 10. VOID NEXUS — Large central swinging wrecking pendulum
    case 'void-nexus': {
      const pendulum: PendulumState = {
        id: 'vn-pendulum',
        pivotX: 800,
        pivotY: 26,
        length: 345,
        blockW: 112,
        blockH: 44,
        angle: 0.42,
        angVel: 0,
        hitFlash: 0,
        bx: 800,
        by: 371,
        vx: 0,
        vy: 0,
      };
      updatePendulumGeometry(pendulum, 0);
      state.pendulum = pendulum;
      break;
    }
  }

  return state;
}

/**
 * Solids baked into the static offscreen arena cache (excludes dynamic/replaced solids).
 */
export function getStaticCacheSolids(arena: ArenaDef, gimmicks: MapGimmicksState): SolidSurface[] {
  if (gimmicks.replacedSolidIds.length === 0) return arena.solids;
  return arena.solids.filter((s) => !gimmicks.replacedSolidIds.includes(s.id));
}

export function getPendulumRect(p: PendulumState): Rect {
  return {
    x: p.bx - p.blockW * 0.5,
    y: p.by - p.blockH * 0.5,
    w: p.blockW,
    h: p.blockH,
  };
}

/**
 * Full collision & occlusion solid list for the current frame.
 */
export function getEffectiveSolids(arena: ArenaDef, gimmicks: MapGimmicksState): SolidSurface[] {
  const base =
    gimmicks.replacedSolidIds.length === 0
      ? arena.solids.slice()
      : arena.solids.filter((s) => !gimmicks.replacedSolidIds.includes(s.id));

  for (let i = 0; i < gimmicks.movingPlatforms.length; i++) {
    const mp = gimmicks.movingPlatforms[i];
    base.push({
      id: mp.id,
      kind: 'platform',
      x: mp.x,
      y: mp.y,
      w: mp.w,
      h: mp.h,
      accentRole: mp.accentRole,
    });
  }

  for (let i = 0; i < gimmicks.destructibles.length; i++) {
    const d = gimmicks.destructibles[i];
    if (!d.alive) continue;
    base.push({
      id: d.solidId,
      kind: 'cover',
      x: d.x,
      y: d.y,
      w: d.w,
      h: d.h,
      accentRole: d.accentRole,
    });
  }

  for (let i = 0; i < gimmicks.crumblers.length; i++) {
    const c = gimmicks.crumblers[i];
    if (c.phase === 'broken') continue;
    base.push({
      id: c.solidId,
      kind: 'platform',
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      accentRole: c.accentRole,
    });
  }

  for (let i = 0; i < gimmicks.crates.length; i++) {
    const cr = gimmicks.crates[i];
    base.push({
      id: cr.id,
      kind: 'cover',
      x: cr.x,
      y: cr.y,
      w: cr.w,
      h: cr.h,
    });
  }

  if (gimmicks.pendulum) {
    const pr = getPendulumRect(gimmicks.pendulum);
    base.push({
      id: gimmicks.pendulum.id,
      kind: 'cover',
      x: pr.x,
      y: pr.y,
      w: pr.w,
      h: pr.h,
    });
  }

  return base;
}

export function getGravityScaleAt(gimmicks: MapGimmicksState, cx: number, cy: number): {
  gravityScale: number;
  knockbackBoost: number;
  inLowGrav: boolean;
} {
  for (let i = 0; i < gimmicks.lowGravFields.length; i++) {
    const f = gimmicks.lowGravFields[i];
    const dist = Math.hypot(cx - f.cx, cy - f.cy);
    if (dist <= f.radius) {
      return { gravityScale: f.gravityScale, knockbackBoost: f.knockbackBoost, inLowGrav: true };
    }
  }
  return { gravityScale: 1, knockbackBoost: 1, inLowGrav: false };
}

export function getConveyorPushAt(gimmicks: MapGimmicksState, x: number, y: number, w: number, h: number): number {
  const footProbe: Rect = { x: x + 2, y: y + h - 1, w: w - 4, h: 4 };
  for (let i = 0; i < gimmicks.conveyors.length; i++) {
    const c = gimmicks.conveyors[i];
    if (rectsOverlap(footProbe, c)) return c.pushSpeed;
  }
  return 0;
}

/**
 * Pure simulation tick for all dynamic arena gimmicks.
 * `authoritative` should be true for offline/host, false for PeerJS client (visuals + local triggers only).
 */
export function stepGimmicks(
  gimmicks: MapGimmicksState,
  arena: ArenaDef,
  localPlayer: PlayerState,
  remotePlayer: PlayerState | null,
  bots: BotState[],
  dt: number,
  authoritative: boolean
): GimmickEvent[] {
  const events: GimmickEvent[] = [];
  gimmicks.time += dt;

  // 1. Moving platforms (Copper Foundry)
  for (let i = 0; i < gimmicks.movingPlatforms.length; i++) {
    const mp = gimmicks.movingPlatforms[i];
    const prevX = mp.x;
    const prevY = mp.y;
    const u = 0.5 - 0.5 * Math.cos(gimmicks.time * mp.speed + mp.phase);
    mp.x = mp.startX + (mp.endX - mp.startX) * u;
    mp.y = mp.startY + (mp.endY - mp.startY) * u;
    mp.vx = dt > 0 ? (mp.x - prevX) / dt : 0;
    mp.vy = dt > 0 ? (mp.y - prevY) / dt : 0;

    // Carry grounded local player smoothly with platform
    if (localPlayer.alive && localPlayer.grounded) {
      const footProbe: Rect = { x: localPlayer.x + 2, y: localPlayer.y + localPlayer.h - 2, w: localPlayer.w - 4, h: 6 };
      if (rectsOverlap(footProbe, { x: prevX, y: prevY, w: mp.w, h: mp.h })) {
        localPlayer.x += mp.x - prevX;
        localPlayer.y += mp.y - prevY;
      }
    }
  }

  // 2. Molten hazard pits (Copper Foundry)
  if (localPlayer.alive) {
    for (let i = 0; i < gimmicks.hazardPits.length; i++) {
      const pit = gimmicks.hazardPits[i];
      if (rectsOverlap(localPlayer, pit)) {
        events.push({
          type: 'lava_kill',
          target: 'player',
          id: localPlayer.id,
          x: localPlayer.x + localPlayer.w * 0.5,
          y: pit.y,
        });
      }
    }
  }
  if (authoritative) {
    for (let bIdx = 0; bIdx < bots.length; bIdx++) {
      const bot = bots[bIdx];
      if (!bot.alive) continue;
      for (let i = 0; i < gimmicks.hazardPits.length; i++) {
        if (rectsOverlap(bot, gimmicks.hazardPits[i])) {
          events.push({
            type: 'lava_kill',
            target: 'bot',
            id: bot.id,
            x: bot.x + bot.w * 0.5,
            y: gimmicks.hazardPits[i].y,
          });
        }
      }
    }
  }

  // 3. Jump pads (Cyan Overpass)
  for (let i = 0; i < gimmicks.jumpPads.length; i++) {
    const pad = gimmicks.jumpPads[i];
    pad.bounceFlash = Math.max(0, pad.bounceFlash - dt * 4.5);
    if (localPlayer.alive && rectsOverlap(localPlayer, pad) && localPlayer.vy >= -40) {
      localPlayer.vy = pad.launchVy;
      localPlayer.grounded = false;
      localPlayer.isJumping = true;
      localPlayer.scaleX = 0.72;
      localPlayer.scaleY = 1.32;
      pad.bounceFlash = 1;
      events.push({ type: 'jump_pad', x: pad.x + pad.w * 0.5, y: pad.y });
    }
    for (let bIdx = 0; bIdx < bots.length; bIdx++) {
      const b = bots[bIdx];
      if (b.alive && rectsOverlap(b, pad) && b.vy >= -20) {
        b.vy = pad.launchVy * 0.78;
        b.grounded = false;
        pad.bounceFlash = 1;
      }
    }
  }

  // 4. Conveyor belts (Cyan Overpass)
  if (localPlayer.alive && localPlayer.grounded && localPlayer.dashTimer <= 0) {
    const push = getConveyorPushAt(gimmicks, localPlayer.x, localPlayer.y, localPlayer.w, localPlayer.h);
    if (push !== 0) {
      localPlayer.x += push * dt;
    }
  }
  if (authoritative) {
    for (let bIdx = 0; bIdx < bots.length; bIdx++) {
      const b = bots[bIdx];
      if (!b.alive || !b.grounded) continue;
      const push = getConveyorPushAt(gimmicks, b.x, b.y, b.w, b.h);
      if (push !== 0) b.x += push * dt;
    }
  }

  // 5. Linked Neon Portals (Velvet Arcade)
  if ((localPlayer.portalCooldownTimer ?? 0) > 0) {
    localPlayer.portalCooldownTimer = Math.max(0, (localPlayer.portalCooldownTimer ?? 0) - dt);
  }
  for (let i = 0; i < gimmicks.portals.length; i++) {
    const pair = gimmicks.portals[i];
    pair.flashA = Math.max(0, pair.flashA - dt * 3.5);
    pair.flashB = Math.max(0, pair.flashB - dt * 3.5);
    if (localPlayer.alive && (localPlayer.portalCooldownTimer ?? 0) <= 0) {
      const pcx = localPlayer.x + localPlayer.w * 0.5;
      const pcy = localPlayer.y + localPlayer.h * 0.5;
      const distA = Math.hypot((pcx - pair.a.x) / (pair.a.rx + 18), (pcy - pair.a.y) / (pair.a.ry + 8));
      const distB = Math.hypot((pcx - pair.b.x) / (pair.b.rx + 18), (pcy - pair.b.y) / (pair.b.ry + 8));
      if (distA < 1) {
        const destX = pair.b.x + pair.b.exitDirX * 36;
        const destY = pair.b.y;
        localPlayer.x = destX - localPlayer.w * 0.5;
        localPlayer.y = destY - localPlayer.h * 0.5;
        localPlayer.portalCooldownTimer = 0.35;
        pair.flashA = 1;
        pair.flashB = 1;
        events.push({
          type: 'portal_warp',
          x: pair.a.x,
          y: pair.a.y,
          color: pair.a.color,
          destX,
          destY,
          destColor: pair.b.color,
        });
      } else if (distB < 1) {
        const destX = pair.a.x + pair.a.exitDirX * 36;
        const destY = pair.a.y;
        localPlayer.x = destX - localPlayer.w * 0.5;
        localPlayer.y = destY - localPlayer.h * 0.5;
        localPlayer.portalCooldownTimer = 0.35;
        pair.flashA = 1;
        pair.flashB = 1;
        events.push({
          type: 'portal_warp',
          x: pair.b.x,
          y: pair.b.y,
          color: pair.b.color,
          destX,
          destY,
          destColor: pair.a.color,
        });
      }
    }
  }

  // 6. Vertical Wind Tunnel / Updraft (Rust Silo)
  for (let i = 0; i < gimmicks.windTunnels.length; i++) {
    const wt = gimmicks.windTunnels[i];
    if (localPlayer.alive && localPlayer.dashTimer <= 0 && rectsOverlap(localPlayer, wt)) {
      localPlayer.vy = Math.max(wt.maxUpSpeed, localPlayer.vy - wt.liftAccel * dt);
      localPlayer.grounded = false;
    }
    if (authoritative) {
      for (let bIdx = 0; bIdx < bots.length; bIdx++) {
        const b = bots[bIdx];
        if (b.alive && rectsOverlap(b, wt)) {
          b.vy = Math.max(wt.maxUpSpeed * 0.65, b.vy - wt.liftAccel * 0.65 * dt);
          b.grounded = false;
        }
      }
    }
  }

  // 7. Destructible cover flashes (Amber Cathedral)
  for (let i = 0; i < gimmicks.destructibles.length; i++) {
    gimmicks.destructibles[i].hitFlash = Math.max(0, gimmicks.destructibles[i].hitFlash - dt * 10);
  }

  // 8. Interactive Physics Crates & Chain-Reacting Explosive Barrels (Neon Docks)
  if (gimmicks.crates.length > 0 || gimmicks.barrels.length > 0) {
    const staticSolids = getStaticCacheSolids(arena, gimmicks);

    for (let i = 0; i < gimmicks.crates.length; i++) {
      const cr = gimmicks.crates[i];
      cr.hitFlash = Math.max(0, cr.hitFlash - dt * 10);

      // Pushable by local player body contact
      if (localPlayer.alive) {
        const expanded: Rect = { x: cr.x - 2, y: cr.y + 4, w: cr.w + 4, h: cr.h - 6 };
        if (rectsOverlap(localPlayer, expanded) && Math.abs(localPlayer.vx) > 25) {
          const pCenter = localPlayer.x + localPlayer.w * 0.5;
          const cCenter = cr.x + cr.w * 0.5;
          if ((localPlayer.vx > 0 && pCenter < cCenter) || (localPlayer.vx < 0 && pCenter > cCenter)) {
            cr.vx += localPlayer.vx * 0.55;
            cr.vx = Math.max(-360, Math.min(360, cr.vx));
          }
        }
      }

      if (!authoritative) continue;

      cr.vy = Math.min(cr.vy + 1850 * dt, 980);
      cr.vx *= Math.exp((cr.grounded ? -7.5 : -1.5) * dt);
      if (Math.abs(cr.vx) < 2) cr.vx = 0;

      cr.x += cr.vx * dt;
      for (let sIdx = 0; sIdx < staticSolids.length; sIdx++) {
        const s = staticSolids[sIdx];
        if (!rectsOverlap(cr, s)) continue;
        if (cr.vx > 0) cr.x = s.x - cr.w;
        else if (cr.vx < 0) cr.x = s.x + s.w;
        cr.vx = -cr.vx * 0.25;
      }

      cr.y += cr.vy * dt;
      cr.grounded = false;
      for (let sIdx = 0; sIdx < staticSolids.length; sIdx++) {
        const s = staticSolids[sIdx];
        if (!rectsOverlap(cr, s)) continue;
        if (cr.vy > 0) {
          cr.y = s.y - cr.h;
          cr.vy = 0;
          cr.grounded = true;
        } else if (cr.vy < 0) {
          cr.y = s.y + s.h;
          cr.vy = 0;
        }
      }
    }

    for (let i = 0; i < gimmicks.barrels.length; i++) {
      const b = gimmicks.barrels[i];
      b.hitFlash = Math.max(0, b.hitFlash - dt * 10);
      if (b.alive && b.fuseTimer > 0 && authoritative) {
        b.fuseTimer -= dt;
        if (b.fuseTimer <= 0) {
          b.alive = false;
          b.fuseTimer = 0;
          events.push({
            type: 'barrel_explode',
            id: b.id,
            x: b.x + b.w * 0.5,
            y: b.y + b.h * 0.5,
            radius: b.blastRadius,
          });
          // Chain reaction into nearby barrels!
          for (let j = 0; j < gimmicks.barrels.length; j++) {
            if (i === j) continue;
            const other = gimmicks.barrels[j];
            if (!other.alive || other.fuseTimer > 0) continue;
            const d = Math.hypot(
              other.x + other.w * 0.5 - (b.x + b.w * 0.5),
              other.y + other.h * 0.5 - (b.y + b.h * 0.5)
            );
            if (d <= b.blastRadius * 1.15) {
              other.fuseTimer = 0.14;
            }
          }
        }
      }
    }
  }

  // 9. Timed Laser Beams (Static Lab) — deterministic function of gimmicks.time
  for (let i = 0; i < gimmicks.lasers.length; i++) {
    const l = gimmicks.lasers[i];
    const prevPhase: LaserPhase = l.phase;
    const total = l.idleDuration + l.warningDuration + l.fireDuration;
    const t = (gimmicks.time + l.cycleOffset) % total;
    l.timer = t;

    if (t < l.idleDuration) {
      l.phase = 'idle';
      l.phaseProgress = t / l.idleDuration;
    } else if (t < l.idleDuration + l.warningDuration) {
      l.phase = 'warning';
      l.phaseProgress = (t - l.idleDuration) / l.warningDuration;
    } else {
      l.phase = 'firing';
      l.phaseProgress = (t - l.idleDuration - l.warningDuration) / l.fireDuration;
    }

    if (prevPhase !== l.phase) {
      if (l.phase === 'warning') {
        events.push({ type: 'laser_warning', x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 });
      } else if (l.phase === 'firing') {
        events.push({ type: 'laser_fire', x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 });
      }
    }

    if (l.phase === 'firing') {
      if (localPlayer.alive && raycastRect(l.x1, l.y1, l.x2, l.y2, localPlayer)) {
        events.push({
          type: 'laser_kill',
          target: 'player',
          id: localPlayer.id,
          x: localPlayer.x + localPlayer.w * 0.5,
          y: localPlayer.y + localPlayer.h * 0.5,
        });
      }
      if (authoritative) {
        for (let bIdx = 0; bIdx < bots.length; bIdx++) {
          const b = bots[bIdx];
          if (b.alive && raycastRect(l.x1, l.y1, l.x2, l.y2, b)) {
            events.push({
              type: 'laser_kill',
              target: 'bot',
              id: b.id,
              x: b.x + b.w * 0.5,
              y: b.y + b.h * 0.5,
            });
          }
        }
      }
    }
  }

  // 10. Crumbling Platforms (Sunset Quarry): 0.7s shake -> drop -> 3.0s regenerate
  for (let i = 0; i < gimmicks.crumblers.length; i++) {
    const c = gimmicks.crumblers[i];
    if (c.phase === 'solid') {
      // Check if either player steps onto the platform
      const checkStep = (p: PlayerState | null): boolean => {
        if (!p || !p.alive || !p.grounded) return false;
        const probe: Rect = { x: p.x + 2, y: p.y + p.h - 2, w: p.w - 4, h: 6 };
        return rectsOverlap(probe, c);
      };
      if (checkStep(localPlayer) || (authoritative && checkStep(remotePlayer))) {
        c.phase = 'shaking';
        c.timer = c.shakeDuration;
        events.push({ type: 'crumble_shake', x: c.x + c.w * 0.5, y: c.y, w: c.w });
      }
    } else if (c.phase === 'shaking') {
      c.timer -= dt;
      if (c.timer <= 0) {
        c.phase = 'broken';
        c.timer = c.respawnDuration;
        events.push({ type: 'crumble_break', id: c.id, x: c.x, y: c.y, w: c.w, h: c.h });
      }
    } else if (c.phase === 'broken') {
      c.timer -= dt;
      if (c.timer <= 0) {
        c.phase = 'solid';
        c.timer = 0;
        events.push({ type: 'crumble_restore', id: c.id, x: c.x, y: c.y, w: c.w });
      }
    }
  }

  // 11. Central Physics Pendulum (Void Nexus)
  if (gimmicks.pendulum) {
    const p = gimmicks.pendulum;
    p.hitFlash = Math.max(0, p.hitFlash - dt * 10);
    // Gentle self-sustaining drive keeps arena alive while allowing gunshots to crank velocity
    const gOverL = 3.2;
    const damping = 0.22;
    const angAccel = -gOverL * Math.sin(p.angle) - damping * p.angVel + Math.cos(gimmicks.time * 1.45) * 0.16;
    p.angVel += angAccel * dt;
    p.angVel = Math.max(-3.6, Math.min(3.6, p.angVel));
    p.angle += p.angVel * dt;
    p.angle = Math.max(-1.25, Math.min(1.25, p.angle));
    updatePendulumGeometry(p, dt);

    const pRect = getPendulumRect(p);
    if (localPlayer.alive && rectsOverlap(localPlayer, pRect)) {
      const pushDir = localPlayer.x + localPlayer.w * 0.5 >= p.bx ? 1 : -1;
      const speed = Math.max(260, Math.abs(p.vx) * 1.15);
      localPlayer.vx = pushDir * speed;
      localPlayer.vy = Math.min(localPlayer.vy, -140);
      localPlayer.grounded = false;
      localPlayer.x += pushDir * 12;
      events.push({ type: 'pendulum_bump', x: p.bx, y: p.by, speed });
    }
  }

  return events;
}

/**
 * Apply bullet impact to interactive gimmick objects (destructible cover, crates, barrels, pendulum).
 */
export function applyGimmickBulletHit(
  gimmicks: MapGimmicksState,
  kind: 'destructible' | 'crate' | 'barrel' | 'pendulum',
  id: string,
  damage: number,
  dirX: number,
  dirY: number,
  hitX: number,
  hitY: number,
  impulse: number
): GimmickEvent | null {
  if (kind === 'destructible') {
    const d = gimmicks.destructibles.find((x) => x.id === id || x.solidId === id);
    if (!d || !d.alive) return null;
    d.hp -= damage;
    d.hitFlash = 1;
    if (d.hp <= 0) {
      d.hp = 0;
      d.alive = false;
      return { type: 'block_shatter', id: d.id, x: d.x, y: d.y, w: d.w, h: d.h, color: '#D49A3A' };
    }
    return { type: 'block_crack', id: d.id, x: hitX, y: hitY, w: d.w, h: d.h };
  }

  if (kind === 'crate') {
    const cr = gimmicks.crates.find((x) => x.id === id);
    if (!cr) return null;
    cr.vx += dirX * impulse * 0.72;
    cr.vy += Math.min(-45, dirY * impulse * 0.35);
    cr.grounded = false;
    cr.hitFlash = 1;
    return null;
  }

  if (kind === 'barrel') {
    const b = gimmicks.barrels.find((x) => x.id === id);
    if (!b || !b.alive) return null;
    b.hp -= damage;
    b.hitFlash = 1;
    if (b.hp <= 0 && b.fuseTimer <= 0) {
      b.fuseTimer = 0.04;
    }
    return null;
  }

  if (kind === 'pendulum' && gimmicks.pendulum) {
    const p = gimmicks.pendulum;
    // Inject real torque around pivot: r x F
    const rx = hitX - p.pivotX;
    const ry = hitY - p.pivotY;
    const torque = (rx * dirY - ry * dirX) / Math.max(120, p.length);
    p.angVel += torque * (impulse / 220) * -0.9;
    p.angVel = Math.max(-4.2, Math.min(4.2, p.angVel));
    p.hitFlash = 1;
    return { type: 'pendulum_bump', x: hitX, y: hitY, speed: impulse };
  }

  return null;
}

export interface GimmickShotSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number;
  cy?: number;
}

export interface GimmickShotResult {
  segments: GimmickShotSegment[];
  endX: number;
  endY: number;
  hitKind: 'none' | 'solid' | 'bot' | 'player' | 'destructible' | 'crate' | 'barrel' | 'pendulum';
  hitId: string | null;
  normalX: number;
  normalY: number;
  dirX: number;
  dirY: number;
  warpedThroughPortal: boolean;
  ricocheted: boolean;
  ricochetPoint?: { x: number; y: number; normalX: number; normalY: number };
}

/**
 * Advanced hitscan tracer supporting:
 *  - Velvet Arcade portal bullet pass-through (up to 1 warp preserving angle/momentum)
 *  - Rust Silo subtle upward bullet curve inside the updraft column
 *  - Hits on destructible pillars, crates, explosive barrels, and the swinging pendulum
 */
export function traceShotWithGimmicks(
  startX: number,
  startY: number,
  angle: number,
  maxRange: number,
  arena: ArenaDef,
  gimmicks: MapGimmicksState,
  targets: readonly RayTarget[],
  weaponId: 'heavy' | 'light' | 'fast'
): GimmickShotResult {
  const staticSolids = getStaticCacheSolids(arena, gimmicks);

  const traceSingleSegment = (
    ox: number,
    oy: number,
    ang: number,
    range: number,
    allowPortal: boolean
  ): {
    segEndX: number;
    segEndY: number;
    dist: number;
    hitKind: GimmickShotResult['hitKind'];
    hitId: string | null;
    normalX: number;
    normalY: number;
    portalExit?: { x: number; y: number; color: string; enterX: number; enterY: number; enterColor: string };
  } => {
    const ex = ox + Math.cos(ang) * range;
    const ey = oy + Math.sin(ang) * range;
    let bestT = 1;
    let hitKind: GimmickShotResult['hitKind'] = 'none';
    let hitId: string | null = null;
    let nx = -Math.cos(ang);
    let ny = -Math.sin(ang);
    let portalExit:
      | { x: number; y: number; color: string; enterX: number; enterY: number; enterColor: string }
      | undefined;

    const consider = (t: number, k: GimmickShotResult['hitKind'], id: string | null, normalX: number, normalY: number) => {
      if (t < bestT) {
        bestT = t;
        hitKind = k;
        hitId = id;
        nx = normalX;
        ny = normalY;
        portalExit = undefined;
      }
    };

    // Static immovable walls/platforms
    for (let i = 0; i < staticSolids.length; i++) {
      const s = staticSolids[i];
      const h = raycastRect(ox, oy, ex, ey, s);
      if (h) consider(h.t, 'solid', s.id, h.normalX, h.normalY);
    }
    // Moving platforms
    for (let i = 0; i < gimmicks.movingPlatforms.length; i++) {
      const mp = gimmicks.movingPlatforms[i];
      const h = raycastRect(ox, oy, ex, ey, mp);
      if (h) consider(h.t, 'solid', mp.id, h.normalX, h.normalY);
    }
    // Intact crumblers
    for (let i = 0; i < gimmicks.crumblers.length; i++) {
      const c = gimmicks.crumblers[i];
      if (c.phase === 'broken') continue;
      const h = raycastRect(ox, oy, ex, ey, c);
      if (h) consider(h.t, 'solid', c.solidId, h.normalX, h.normalY);
    }
    // Destructible cover blocks
    for (let i = 0; i < gimmicks.destructibles.length; i++) {
      const d = gimmicks.destructibles[i];
      if (!d.alive) continue;
      const h = raycastRect(ox, oy, ex, ey, d);
      if (h) consider(h.t, 'destructible', d.id, h.normalX, h.normalY);
    }
    // Physics crates
    for (let i = 0; i < gimmicks.crates.length; i++) {
      const cr = gimmicks.crates[i];
      const h = raycastRect(ox, oy, ex, ey, cr);
      if (h) consider(h.t, 'crate', cr.id, h.normalX, h.normalY);
    }
    // Explosive barrels
    for (let i = 0; i < gimmicks.barrels.length; i++) {
      const b = gimmicks.barrels[i];
      if (!b.alive) continue;
      const h = raycastRect(ox, oy, ex, ey, b);
      if (h) consider(h.t, 'barrel', b.id, h.normalX, h.normalY);
    }
    // Swinging pendulum wrecking block
    if (gimmicks.pendulum) {
      const pr = getPendulumRect(gimmicks.pendulum);
      const h = raycastRect(ox, oy, ex, ey, pr);
      if (h) consider(h.t, 'pendulum', gimmicks.pendulum.id, h.normalX, h.normalY);
    }
    // Players / bots
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const h = raycastRect(ox, oy, ex, ey, t.rect);
      if (h) consider(h.t, t.kind, t.id, h.normalX, h.normalY);
    }
    // Velvet Arcade linked portals
    if (allowPortal) {
      for (let i = 0; i < gimmicks.portals.length; i++) {
        const pair = gimmicks.portals[i];
        const rectA: Rect = { x: pair.a.x - pair.a.rx, y: pair.a.y - pair.a.ry, w: pair.a.rx * 2, h: pair.a.ry * 2 };
        const rectB: Rect = { x: pair.b.x - pair.b.rx, y: pair.b.y - pair.b.ry, w: pair.b.rx * 2, h: pair.b.ry * 2 };
        const hA = raycastRect(ox, oy, ex, ey, rectA);
        if (hA && hA.t < bestT) {
          bestT = hA.t;
          hitKind = 'none';
          hitId = null;
          portalExit = {
            x: pair.b.x + pair.b.exitDirX * 18,
            y: hA.y,
            color: pair.b.color,
            enterX: hA.x,
            enterY: hA.y,
            enterColor: pair.a.color,
          };
        }
        const hB = raycastRect(ox, oy, ex, ey, rectB);
        if (hB && hB.t < bestT) {
          bestT = hB.t;
          hitKind = 'none';
          hitId = null;
          portalExit = {
            x: pair.a.x + pair.a.exitDirX * 18,
            y: hB.y,
            color: pair.a.color,
            enterX: hB.x,
            enterY: hB.y,
            enterColor: pair.b.color,
          };
        }
      }
    }

    return {
      segEndX: ox + (ex - ox) * bestT,
      segEndY: oy + (ey - oy) * bestT,
      dist: range * bestT,
      hitKind,
      hitId,
      normalX: nx,
      normalY: ny,
      portalExit,
    };
  };

  // Optional subtle curve control point when passing through Rust Silo's wind tunnel
  const computeCurve = (x1: number, y1: number, x2: number, y2: number): { cx?: number; cy?: number } => {
    if (gimmicks.windTunnels.length === 0 || weaponId === 'heavy') return {};
    const wt = gimmicks.windTunnels[0];
    const midX = (x1 + x2) * 0.5;
    const midY = (y1 + y2) * 0.5;
    const crossesX = (Math.min(x1, x2) < wt.x + wt.w && Math.max(x1, x2) > wt.x);
    if (!crossesX) return {};
    const scale = weaponId === 'fast' ? 1.15 : 0.7;
    return { cx: midX, cy: midY + wt.bulletCurve * scale };
  };

  const segments: GimmickShotSegment[] = [];
  const first = traceSingleSegment(startX, startY, angle, maxRange, true);
  const c1 = computeCurve(startX, startY, first.segEndX, first.segEndY);
  segments.push({ x1: startX, y1: startY, x2: first.segEndX, y2: first.segEndY, ...c1 });

  if (first.portalExit) {
    const remaining = Math.max(120, maxRange - first.dist);
    const second = traceSingleSegment(first.portalExit.x, first.portalExit.y, angle, remaining, false);
    segments.push({ x1: first.portalExit.x, y1: first.portalExit.y, x2: second.segEndX, y2: second.segEndY });
    return {
      segments,
      endX: second.segEndX,
      endY: second.segEndY,
      hitKind: second.hitKind,
      hitId: second.hitId,
      normalX: second.normalX,
      normalY: second.normalY,
      dirX: Math.cos(angle),
      dirY: Math.sin(angle),
      warpedThroughPortal: true,
      ricocheted: false,
    };
  }

  // Shallow grazing-angle glancing ricochet off solid walls/platforms (1 bounce max)
  const dir1X = Math.cos(angle);
  const dir1Y = Math.sin(angle);
  if (
    first.hitKind === 'solid' &&
    isGlancingHit(dir1X, dir1Y, first.normalX, first.normalY, 0.42)
  ) {
    const rDir = computeRicochetDirection(dir1X, dir1Y, first.normalX, first.normalY);
    const rAngle = Math.atan2(rDir.y, rDir.x);
    const rxStart = first.segEndX + first.normalX * 2.5;
    const ryStart = first.segEndY + first.normalY * 2.5;
    const rRange = Math.min(540, Math.max(140, (maxRange - first.dist) * 0.62));
    const bounce = traceSingleSegment(rxStart, ryStart, rAngle, rRange, false);
    segments.push({ x1: first.segEndX, y1: first.segEndY, x2: bounce.segEndX, y2: bounce.segEndY });
    return {
      segments,
      endX: bounce.segEndX,
      endY: bounce.segEndY,
      hitKind: bounce.hitKind,
      hitId: bounce.hitId,
      normalX: bounce.normalX,
      normalY: bounce.normalY,
      dirX: rDir.x,
      dirY: rDir.y,
      warpedThroughPortal: false,
      ricocheted: true,
      ricochetPoint: {
        x: first.segEndX,
        y: first.segEndY,
        normalX: first.normalX,
        normalY: first.normalY,
      },
    };
  }

  return {
    segments,
    endX: first.segEndX,
    endY: first.segEndY,
    hitKind: first.hitKind,
    hitId: first.hitId,
    normalX: first.normalX,
    normalY: first.normalY,
    dirX: dir1X,
    dirY: dir1Y,
    warpedThroughPortal: false,
    ricocheted: false,
  };
}

export function serializeGimmicks(gimmicks: MapGimmicksState): GimmickSyncPayload {
  return {
    time: gimmicks.time,
    destructibles: gimmicks.destructibles.map((d) => ({ id: d.id, hp: d.hp, alive: d.alive })),
    crates: gimmicks.crates.map((c) => ({ id: c.id, x: c.x, y: c.y, vx: c.vx, vy: c.vy })),
    barrels: gimmicks.barrels.map((b) => ({ id: b.id, hp: b.hp, alive: b.alive, fuseTimer: b.fuseTimer })),
    crumblers: gimmicks.crumblers.map((c) => ({ id: c.id, phase: c.phase, timer: c.timer })),
    pendulum: gimmicks.pendulum ? { angle: gimmicks.pendulum.angle, angVel: gimmicks.pendulum.angVel } : null,
  };
}

export function applyGimmicksSync(gimmicks: MapGimmicksState, payload: GimmickSyncPayload): void {
  // Smoothly align deterministic time-driven gimmicks (moving platforms, lasers) without jitter
  const timeDiff = payload.time - gimmicks.time;
  if (Math.abs(timeDiff) > 0.35) {
    gimmicks.time = payload.time;
  } else if (Math.abs(timeDiff) > 0.015) {
    gimmicks.time += timeDiff * 0.28;
  }

  for (const sd of payload.destructibles) {
    const d = gimmicks.destructibles.find((x) => x.id === sd.id);
    if (d) {
      d.hp = sd.hp;
      d.alive = sd.alive;
    }
  }

  for (const sc of payload.crates) {
    const c = gimmicks.crates.find((x) => x.id === sc.id);
    if (c) {
      const dist = Math.hypot(sc.x - c.x, sc.y - c.y);
      if (dist > 120) {
        c.x = sc.x;
        c.y = sc.y;
      } else {
        c.x += (sc.x - c.x) * 0.38;
        c.y += (sc.y - c.y) * 0.38;
      }
      c.vx = sc.vx;
      c.vy = sc.vy;
    }
  }

  for (const sb of payload.barrels) {
    const b = gimmicks.barrels.find((x) => x.id === sb.id);
    if (b) {
      b.hp = sb.hp;
      b.alive = sb.alive;
      b.fuseTimer = sb.fuseTimer;
    }
  }

  for (const scr of payload.crumblers) {
    const cr = gimmicks.crumblers.find((x) => x.id === scr.id);
    if (cr) {
      cr.phase = scr.phase;
      cr.timer = scr.timer;
    }
  }

  if (payload.pendulum && gimmicks.pendulum) {
    const angleDiff = payload.pendulum.angle - gimmicks.pendulum.angle;
    if (Math.abs(angleDiff) > 0.45) {
      gimmicks.pendulum.angle = payload.pendulum.angle;
    } else {
      gimmicks.pendulum.angle += angleDiff * 0.35;
    }
    gimmicks.pendulum.angVel = payload.pendulum.angVel;
    updatePendulumGeometry(gimmicks.pendulum, 0);
  }
}
