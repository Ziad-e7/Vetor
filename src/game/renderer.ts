import { findGroundShadowY } from './arena';
import { drawCharacterTrailsWorld, drawRoundsCharacter } from './characterArt';
import {
  BLOCK_DURATION,
  BLOCK_RADIUS,
  PALETTE,
  PHYSICS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { getColorDef } from './cosmetics';
import { getStaticCacheSolids } from './gimmicks';
import type { ViewportTransform } from './input';
import type { EffectsPool } from './particles';
import type {
  ArenaDef,
  BeamEffect,
  BotState,
  GameMode,
  MapGimmicksState,
  MapTheme,
  PedestalState,
  PlayerState,
  Projectile,
  SolidSurface,
  Vec2,
  WeaponId,
  ZoneEffect,
} from './types';
import { getWeaponDef, WEAPONS } from './weapons';

export interface RenderContextState {
  arena: ArenaDef;
  gimmicks: MapGimmicksState;
  cameraX: number;
  cameraY: number;
  localPlayer: PlayerState;
  remotePlayer: PlayerState | null;
  pedestals: PedestalState[];
  bots: BotState[];
  projectiles: Projectile[];
  zones: ZoneEffect[];
  beamEffects?: BeamEffect[];
  effects: EffectsPool;
  mode: GameMode;
  mouseWorld: Vec2;
  hasMouseMoved: boolean;
  isMouseInside: boolean;
  shakeOffsetX: number;
  shakeOffsetY: number;
  crosshairKick: number;
  time: number;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

// Cached static full-viewport backdrop (deep muted fill + subtle atmospheric radial vignette)
let bgCacheCanvas: HTMLCanvasElement | null = null;
let bgCacheKey = '';

// Cached static world-space arena layer (grid + matte solids + restrained shadowBlur: 8-10 neon trims)
let arenaCacheCanvas: HTMLCanvasElement | null = null;
let arenaCacheKey = '';

function ensureBackdropCache(cssWidth: number, cssHeight: number, theme: MapTheme): HTMLCanvasElement {
  const key = `${cssWidth}x${cssHeight}:${theme.bg}:${theme.primaryNeon}`;
  if (bgCacheCanvas && bgCacheKey === key) return bgCacheCanvas;

  const canvas = bgCacheCanvas ?? document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cssWidth));
  canvas.height = Math.max(1, Math.round(cssHeight));
  const bctx = canvas.getContext('2d');
  if (bctx) {
    bctx.fillStyle = theme.bg;
    bctx.fillRect(0, 0, cssWidth, cssHeight);

    // Subtle map-tinted atmospheric glow in upper-center
    const centerGlow = bctx.createRadialGradient(
      cssWidth * 0.5,
      cssHeight * 0.44,
      Math.min(cssWidth, cssHeight) * 0.08,
      cssWidth * 0.5,
      cssHeight * 0.48,
      Math.max(cssWidth, cssHeight) * 0.65
    );
    centerGlow.addColorStop(0, theme.vignetteTint);
    centerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = centerGlow;
    bctx.fillRect(0, 0, cssWidth, cssHeight);

    // Faint moody dark edge vignette
    const vignette = bctx.createRadialGradient(
      cssWidth * 0.5,
      cssHeight * 0.48,
      Math.min(cssWidth, cssHeight) * 0.28,
      cssWidth * 0.5,
      cssHeight * 0.5,
      Math.max(cssWidth, cssHeight) * 0.8
    );
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(3, 3, 6, 0.56)');
    bctx.fillStyle = vignette;
    bctx.fillRect(0, 0, cssWidth, cssHeight);
  }

  bgCacheCanvas = canvas;
  bgCacheKey = key;
  return canvas;
}

function ensureArenaCache(arena: ArenaDef, gimmicks: MapGimmicksState): HTMLCanvasElement {
  const key = `${arena.id}:${arena.width}x${arena.height}:${gimmicks.replacedSolidIds.join(',')}`;
  if (arenaCacheCanvas && arenaCacheKey === key) return arenaCacheCanvas;

  const canvas = arenaCacheCanvas ?? document.createElement('canvas');
  canvas.width = arena.width;
  canvas.height = arena.height;
  const actx = canvas.getContext('2d');
  if (actx) {
    actx.clearRect(0, 0, arena.width, arena.height);
    const theme = arena.theme;

    // Faint world-aligned architectural grid
    drawWorldGrid(actx, theme);

    // Restrained outer framing silhouette lines around the chamber interior
    actx.strokeStyle = hexToRgba(theme.primaryNeon, 0.08);
    actx.lineWidth = 1;
    actx.strokeRect(36.5, 26.5, WORLD_WIDTH - 73, WORLD_HEIGHT - 93);

    // Faint symmetry centerline guide inside arena
    actx.strokeStyle = hexToRgba(theme.primaryNeon, 0.045);
    actx.lineWidth = 1;
    actx.setLineDash([8, 14]);
    actx.beginPath();
    actx.moveTo(WORLD_WIDTH * 0.5, 26);
    actx.lineTo(WORLD_WIDTH * 0.5, WORLD_HEIGHT - 66);
    actx.stroke();
    actx.setLineDash([]);

    // Bake ONLY immovable static solids so moving/destructible/crumbling platforms never leave ghost images
    const staticSolids = getStaticCacheSolids(arena, gimmicks);
    for (let i = 0; i < staticSolids.length; i++) {
      drawSolidSurface(actx, staticSolids[i], theme);
    }
  }

  arenaCacheCanvas = canvas;
  arenaCacheKey = key;
  return canvas;
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  transform: ViewportTransform,
  state: RenderContextState
): void {
  const { cssWidth, cssHeight, offsetX, offsetY, scale } = transform;
  const theme = state.arena.theme;

  // 1. Blit pre-rendered deep muted backdrop & atmospheric radial vignette
  ctx.drawImage(ensureBackdropCache(cssWidth, cssHeight, theme), 0, 0, cssWidth, cssHeight);

  // 2. Subtle deep parallax geometric silhouettes shifting slowly with camera & time
  drawParallaxSilhouettes(ctx, cssWidth, cssHeight, state.cameraX, state.cameraY, theme, state.time);

  // 3. Transform into dynamic camera world space (1600x950)
  ctx.save();
  ctx.translate(offsetX + state.shakeOffsetX * scale, offsetY + state.shakeOffsetY * scale);
  ctx.scale(scale, scale);

  // Map-specific ambient atmospheric particles (embers, rain, spores, ash, dust)
  drawArenaAmbience(ctx, state.effects, theme);

  // Backdrop gimmick layers (low-grav field, wind tunnel updraft streaks, rail tracks, portals)
  drawGimmicksBack(ctx, state.gimmicks, theme, state.time);

  // 4. Blit pre-rendered immovable world layer (grid + matte solids + neon trims)
  ctx.drawImage(ensureArenaCache(state.arena, state.gimmicks), 0, 0, state.arena.width, state.arena.height);

  // Active physical gimmick layers (moving platforms, crumblers, destructibles, crates, barrels, jump pads, conveyors, lava, pendulum, lasers)
  drawGimmicksFront(ctx, state.gimmicks, theme, state.time);

  // 5. Weapon pedestals
  for (let i = 0; i < state.pedestals.length; i++) {
    const ped = state.pedestals[i];
    const isNear =
      state.mode === 'playing' &&
      state.localPlayer.alive &&
      state.localPlayer.nearbyPedestalId === ped.id;
    drawPedestal(ctx, ped, state.time, isNear, state.localPlayer.weaponId !== null);
  }

  // 5. Coral-Red Target Bots
  for (let i = 0; i < state.bots.length; i++) {
    const bot = state.bots[i];
    if (!bot.alive) continue;
    drawEntityShadow(ctx, state.arena, bot.x, bot.y, bot.w, bot.h, bot.scaleX);
    drawBot(ctx, bot, state.time);
  }

  drawEjectedMags(ctx, state.effects);
  drawShellCasings(ctx, state.effects);
  drawBodyShards(ctx, state.effects);
  drawZones(ctx, state.zones, state.time);
  drawDashGhosts(ctx, state.effects);
  drawTracers(ctx, state.effects);
  if (state.beamEffects && state.beamEffects.length > 0) {
    drawBeamEffects(ctx, state.beamEffects, state.time);
  }
  drawProjectiles(ctx, state.projectiles, state.time);
  drawParticles(ctx, state.effects);

  // Remote Player (2-player PeerJS — sleek circular ROUNDS character + diegetic UI)
  if (state.remotePlayer && (state.remotePlayer.alive || state.remotePlayer.deadEyesTimer > 0)) {
    drawEntityShadow(
      ctx,
      state.arena,
      state.remotePlayer.x,
      state.remotePlayer.y,
      state.remotePlayer.w,
      state.remotePlayer.h,
      state.remotePlayer.scaleX
    );
    const rr = Math.min(state.remotePlayer.w, state.remotePlayer.h) * 0.58 + 1.5;
    drawCharacterTrailsWorld(
      ctx,
      state.remotePlayer.loadout,
      state.remotePlayer.cosmetics,
      rr,
      state.remotePlayer.cloakTimer > 0 ? 0.15 : 1
    );
    drawPlayer(ctx, state.remotePlayer, state.time);
    if (state.remotePlayer.alive) {
      drawPlayerWeaponOrPivot(ctx, state.remotePlayer, false);
      if (state.mode === 'playing') {
        drawDiegeticPlayerUI(ctx, state.remotePlayer, false);
      }
      drawBlockShield(ctx, state.remotePlayer);
    }
  }

  // Local Player (sleek circular ROUNDS character + diegetic UI)
  if (state.localPlayer.alive || state.localPlayer.deadEyesTimer > 0) {
    drawEntityShadow(
      ctx,
      state.arena,
      state.localPlayer.x,
      state.localPlayer.y,
      state.localPlayer.w,
      state.localPlayer.h,
      state.localPlayer.scaleX
    );
    const lr = Math.min(state.localPlayer.w, state.localPlayer.h) * 0.58 + 1.5;
    drawCharacterTrailsWorld(
      ctx,
      state.localPlayer.loadout,
      state.localPlayer.cosmetics,
      lr,
      state.localPlayer.cloakTimer > 0 ? 0.15 : 1
    );
    drawPlayer(ctx, state.localPlayer, state.time);
    if (state.localPlayer.alive) {
      if (state.mode !== 'title' || state.hasMouseMoved) {
        drawPlayerWeaponOrPivot(ctx, state.localPlayer, state.mode === 'playing');
      }
      if (state.mode !== 'title') {
        drawDiegeticPlayerUI(ctx, state.localPlayer, true);
      }
      drawBlockShield(ctx, state.localPlayer);
    }
  }

  // Dynamic muzzle flash / bullet / explosion glow illuminating nearby platforms
  drawDynamicLights(ctx, state.effects);

  // Custom minimalist crosshair with circular reload progress arc
  if (state.mode === 'playing' && (state.isMouseInside || state.hasMouseMoved)) {
    drawCrosshair(ctx, state.mouseWorld, state.localPlayer, state.crosshairKick);
  }

  ctx.restore();
}

function drawParallaxSilhouettes(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  cameraX: number,
  cameraY: number,
  theme: MapTheme,
  time: number
): void {
  const px = (cameraX - WORLD_WIDTH * 0.5) * 0.08;
  const py = (cameraY - WORLD_HEIGHT * 0.5) * 0.05;
  const drift = Math.sin(time * 0.14) * 14;

  ctx.save();
  ctx.fillStyle = hexToRgba(theme.primaryNeon, 0.03);
  const cols = 6;
  for (let i = 0; i < cols; i++) {
    const w = 90 + (i % 3) * 44;
    const h = cssHeight * (0.38 + (i % 2) * 0.22);
    const x = (((i * (cssWidth / 4.8)) - px * 0.7 + drift + cssWidth) % (cssWidth + 160)) - 80;
    const y = cssHeight - h - py * 0.4;
    ctx.fillRect(x, y, w, h);
  }

  // Slow-rotating background structural ring
  ctx.strokeStyle = hexToRgba(theme.secondaryAccent, 0.055);
  ctx.lineWidth = 1.5;
  ctx.save();
  ctx.translate(cssWidth * 0.5 - px * 1.1, cssHeight * 0.44 - py * 0.9);
  ctx.rotate(time * 0.04);
  const ringR = Math.min(cssWidth, cssHeight) * 0.34;
  ctx.setLineDash([28, 36]);
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Mid-depth geometric floating diamonds
  ctx.strokeStyle = hexToRgba(theme.primaryNeon, 0.048);
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const cx = cssWidth * (0.18 + i * 0.22) - px * 1.35 + Math.sin(time * 0.22 + i) * 16;
    const cy = cssHeight * (0.28 + (i % 2) * 0.36) - py * 1.1 + Math.cos(time * 0.18 + i) * 12;
    const r = 34 + (i % 2) * 18;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawDynamicLights(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < effects.lights.length; i++) {
    const l = effects.lights[i];
    if (!l.active) continue;
    const ratio = 1 - l.age / l.life;
    const alpha = l.intensity * ratio * ratio;
    if (alpha <= 0.008) continue;

    ctx.fillStyle = hexToRgba(l.color, alpha * 0.28);
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hexToRgba(l.color, alpha * 0.55);
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.radius * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawGimmicksBack(
  ctx: CanvasRenderingContext2D,
  gimmicks: MapGimmicksState,
  theme: MapTheme,
  time: number
): void {
  // Copper Foundry moving platform rail tracks
  for (let i = 0; i < gimmicks.movingPlatforms.length; i++) {
    const mp = gimmicks.movingPlatforms[i];
    const rx = mp.startX + mp.w * 0.5;
    const minY = Math.min(mp.startY, mp.endY);
    const maxY = Math.max(mp.startY, mp.endY) + mp.h;
    ctx.strokeStyle = hexToRgba(theme.primaryNeon, 0.3);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(rx, minY);
    ctx.lineTo(rx, maxY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = theme.primaryNeon;
    ctx.fillRect(rx - 4, minY - 2, 8, 4);
    ctx.fillRect(rx - 4, maxY - 2, 8, 4);
  }

  // Rust Silo vertical Wind Tunnel / Updraft column
  for (let i = 0; i < gimmicks.windTunnels.length; i++) {
    const wt = gimmicks.windTunnels[i];
    ctx.fillStyle = hexToRgba('#f1f5f9', 0.04);
    ctx.fillRect(wt.x, wt.y, wt.w, wt.h);

    ctx.strokeStyle = hexToRgba(theme.secondaryAccent, 0.22);
    ctx.lineWidth = 1;
    ctx.setLineDash([12, 18]);
    ctx.beginPath();
    ctx.moveTo(wt.x, wt.y);
    ctx.lineTo(wt.x, wt.y + wt.h);
    ctx.moveTo(wt.x + wt.w, wt.y);
    ctx.lineTo(wt.x + wt.w, wt.y + wt.h);
    ctx.stroke();
    ctx.setLineDash([]);

    const count = 16;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let s = 0; s < count; s++) {
      const frac = (s * 0.19 + time * 1.15) % 1;
      const sx = wt.x + 18 + ((s * 37) % (wt.w - 36));
      const sy = wt.y + wt.h - frac * wt.h;
      const len = 34 + (s % 3) * 16;
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, Math.max(wt.y, sy - len));
    }
    ctx.stroke();
  }

  // Moss Reactor circular Low-Gravity Field
  for (let i = 0; i < gimmicks.lowGravFields.length; i++) {
    const f = gimmicks.lowGravFields[i];
    const pulse = 0.065 + Math.sin(time * 2.2) * 0.02;
    ctx.save();
    ctx.translate(f.cx, f.cy);

    ctx.fillStyle = hexToRgba('#38BDF8', pulse);
    ctx.beginPath();
    ctx.arc(0, 0, f.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(time * 0.28);
    ctx.strokeStyle = hexToRgba('#38BDF8', 0.52);
    ctx.lineWidth = 2;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, f.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(-time * 0.56);
    ctx.strokeStyle = hexToRgba(theme.primaryNeon, 0.34);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, f.radius - 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Velvet Arcade linked Neon Portals
  for (let i = 0; i < gimmicks.portals.length; i++) {
    const pair = gimmicks.portals[i];
    drawPortalNode(ctx, pair.a.x, pair.a.y, pair.a.rx, pair.a.ry, pair.a.color, pair.flashA, time);
    drawPortalNode(ctx, pair.b.x, pair.b.y, pair.b.rx, pair.b.ry, pair.b.color, pair.flashB, time + 1.5);
  }
}

function drawPortalNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
  flash: number,
  time: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = hexToRgba(color, 0.18 + flash * 0.34);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx + 12 + flash * 8, ry + 10 + flash * 8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = hexToRgba('#09060e', 0.88);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = flash > 0.2 ? '#ffffff' : color;
  ctx.lineWidth = 2.6 + flash * 1.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba('#ffffff', 0.56);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  const a0 = time * 4;
  ctx.ellipse(0, 0, rx * 0.58, ry * 0.68, 0, a0, a0 + 2.4);
  ctx.stroke();
  ctx.restore();
}

function drawGimmicksFront(
  ctx: CanvasRenderingContext2D,
  gimmicks: MapGimmicksState,
  theme: MapTheme,
  time: number
): void {
  // 1. Moving platforms (Copper Foundry)
  for (let i = 0; i < gimmicks.movingPlatforms.length; i++) {
    const mp = gimmicks.movingPlatforms[i];
    drawSolidSurface(ctx, {
      id: mp.id,
      kind: 'platform',
      x: mp.x,
      y: mp.y,
      w: mp.w,
      h: mp.h,
      accentRole: mp.accentRole,
    }, theme, false);
  }

  // 2. Molten hazard pits (Copper Foundry)
  for (let i = 0; i < gimmicks.hazardPits.length; i++) {
    const pit = gimmicks.hazardPits[i];
    ctx.fillStyle = hexToRgba('#f97316', 0.16 + Math.sin(time * 3.8) * 0.05);
    ctx.fillRect(pit.x, pit.y - 26, pit.w, 26);

    ctx.fillStyle = '#c2410c';
    ctx.fillRect(pit.x, pit.y, pit.w, pit.h);

    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(pit.x, pit.y + 6);
    for (let xx = 0; xx <= pit.w; xx += 26) {
      const wave = Math.sin(time * 4.5 + xx * 0.045) * 3;
      ctx.lineTo(pit.x + xx, pit.y + 2 + wave);
    }
    ctx.lineTo(pit.x + pit.w, pit.y + 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.fillRect(pit.x, pit.y + 1, pit.w, 1.5);
  }

  // 3. Jump Pads (Cyan Overpass)
  for (let i = 0; i < gimmicks.jumpPads.length; i++) {
    const pad = gimmicks.jumpPads[i];
    const lift = pad.bounceFlash * 7;
    ctx.fillStyle = hexToRgba('#00D4FF', 0.2 + pad.bounceFlash * 0.28);
    ctx.fillRect(pad.x - 4, pad.y - 16 - lift, pad.w + 8, 16 + lift);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(pad.x, pad.y, pad.w, pad.h);
    ctx.fillStyle = pad.bounceFlash > 0.2 ? '#ffffff' : '#00D4FF';
    ctx.fillRect(pad.x, pad.y - lift, pad.w, 4);

    const cx = pad.x + pad.w * 0.5;
    const cy = pad.y - 9 - lift * 1.4 + Math.sin(time * 6) * 2;
    ctx.strokeStyle = hexToRgba('#67e8f9', 0.88);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy + 4);
    ctx.lineTo(cx, cy - 4);
    ctx.lineTo(cx + 10, cy + 4);
    ctx.stroke();
  }

  // 4. Conveyor Belt overlays (Cyan Overpass)
  for (let i = 0; i < gimmicks.conveyors.length; i++) {
    const c = gimmicks.conveyors[i];
    const dir = c.pushSpeed >= 0 ? 1 : -1;
    const step = 36;
    const offset = ((time * Math.abs(c.pushSpeed) * 0.35) % step) * dir;
    ctx.save();
    ctx.beginPath();
    ctx.rect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
    ctx.clip();
    ctx.strokeStyle = hexToRgba('#00D4FF', 0.55);
    ctx.lineWidth = 2;
    for (let x = c.x - step; x < c.x + c.w + step; x += step) {
      const ax = x + offset;
      const ay = c.y + c.h * 0.5;
      ctx.beginPath();
      ctx.moveTo(ax - 5 * dir, ay - 5);
      ctx.lineTo(ax + 3 * dir, ay);
      ctx.lineTo(ax - 5 * dir, ay + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Destructible Cover Pillars with progressive cracks (Amber Cathedral)
  for (let i = 0; i < gimmicks.destructibles.length; i++) {
    const d = gimmicks.destructibles[i];
    if (!d.alive) continue;
    const dmgRatio = 1 - d.hp / d.maxHp;
    drawSolidSurface(ctx, {
      id: d.solidId,
      kind: 'cover',
      x: d.x,
      y: d.y,
      w: d.w,
      h: d.h,
      accentRole: d.accentRole,
    }, d.hitFlash > 0.2 ? { ...theme, coverFill: '#5a4326' } : theme, false);

    if (dmgRatio > 0.05) {
      ctx.strokeStyle = '#140F0C';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(d.x + d.w * 0.2, d.y + d.h * 0.25);
      ctx.lineTo(d.x + d.w * 0.72, d.y + d.h * 0.42);
      if (dmgRatio > 0.45) {
        ctx.lineTo(d.x + d.w * 0.3, d.y + d.h * 0.65);
        ctx.moveTo(d.x + d.w * 0.72, d.y + d.h * 0.42);
        ctx.lineTo(d.x + d.w * 0.88, d.y + d.h * 0.78);
      }
      ctx.stroke();
    }
  }

  // 6. Interactive Physics Crates (Neon Docks)
  for (let i = 0; i < gimmicks.crates.length; i++) {
    const cr = gimmicks.crates[i];
    ctx.fillStyle = cr.hitFlash > 0.2 ? '#2f4558' : '#182433';
    ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
    ctx.strokeStyle = theme.primaryNeon;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    ctx.strokeStyle = hexToRgba(theme.primaryNeon, 0.34);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cr.x + 4, cr.y + 4);
    ctx.lineTo(cr.x + cr.w - 4, cr.y + cr.h - 4);
    ctx.moveTo(cr.x + cr.w - 4, cr.y + 4);
    ctx.lineTo(cr.x + 4, cr.y + cr.h - 4);
    ctx.stroke();
  }

  // 7. Glowing Explosive Barrels (Neon Docks)
  for (let i = 0; i < gimmicks.barrels.length; i++) {
    const b = gimmicks.barrels[i];
    if (!b.alive) continue;
    const blinking = b.fuseTimer > 0 && Math.floor(time * 28) % 2 === 0;
    ctx.fillStyle = b.hitFlash > 0.2 || blinking ? '#ffffff' : '#3a141b';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = blinking ? '#fef08a' : '#E04F5F';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    ctx.fillStyle = blinking ? '#fef08a' : '#E04F5F';
    ctx.fillRect(b.x + 2, b.y + 9, b.w - 4, 4);
    ctx.fillRect(b.x + 2, b.y + b.h - 13, b.w - 4, 4);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(b.x + b.w * 0.5, b.y + b.h * 0.5 - 4);
    ctx.lineTo(b.x + b.w * 0.5 + 4, b.y + b.h * 0.5);
    ctx.lineTo(b.x + b.w * 0.5, b.y + b.h * 0.5 + 4);
    ctx.lineTo(b.x + b.w * 0.5 - 4, b.y + b.h * 0.5);
    ctx.closePath();
    ctx.fill();
  }

  // 8. Timed Laser Beams (Static Lab)
  for (let i = 0; i < gimmicks.lasers.length; i++) {
    const l = gimmicks.lasers[i];
    ctx.fillStyle = '#252936';
    ctx.fillRect(l.x1 - 5, l.y1 - 5, 10, 10);
    ctx.fillRect(l.x2 - 5, l.y2 - 5, 10, 10);
    ctx.fillStyle = l.phase === 'firing' ? '#fef08a' : l.phase === 'warning' ? '#67E8F9' : '#8B5CF6';
    ctx.fillRect(l.x1 - 2, l.y1 - 2, 4, 4);
    ctx.fillRect(l.x2 - 2, l.y2 - 2, 4, 4);

    if (l.phase === 'warning') {
      const flicker = 0.42 + Math.sin(time * 40) * 0.25;
      ctx.strokeStyle = hexToRgba('#67E8F9', flicker);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (l.phase === 'firing') {
      ctx.strokeStyle = hexToRgba('#8B5CF6', 0.45);
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();

      ctx.strokeStyle = '#67E8F9';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
    }
  }

  // 9. Crumbling Platforms (Sunset Quarry)
  for (let i = 0; i < gimmicks.crumblers.length; i++) {
    const c = gimmicks.crumblers[i];
    if (c.phase === 'broken') {
      const pct = 1 - c.timer / c.respawnDuration;
      ctx.strokeStyle = hexToRgba('#E09F3E', 0.16 + pct * 0.28);
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
      ctx.setLineDash([]);
      continue;
    }

    const ox = c.phase === 'shaking' ? Math.sin(time * 90 + i) * 3.5 : 0;
    const oy = c.phase === 'shaking' ? Math.cos(time * 75 + i) * 1.8 : 0;
    drawSolidSurface(ctx, {
      id: c.solidId,
      kind: 'platform',
      x: c.x + ox,
      y: c.y + oy,
      w: c.w,
      h: c.h,
      accentRole: c.accentRole,
    }, c.phase === 'shaking' ? { ...theme, primaryNeon: '#fb7185' } : theme, false);
  }

  // 10. Central Swinging Physics Pendulum (Void Nexus)
  if (gimmicks.pendulum) {
    const p = gimmicks.pendulum;
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(p.pivotX - 10, p.pivotY - 3, 20, 7);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(p.pivotX, p.pivotY);
    ctx.lineTo(p.bx, p.by);
    ctx.stroke();

    const bx = p.bx - p.blockW * 0.5;
    const by = p.by - p.blockH * 0.5;
    ctx.fillStyle = p.hitFlash > 0.2 ? '#423823' : '#1b1d28';
    ctx.fillRect(bx, by, p.blockW, p.blockH);
    ctx.strokeStyle = p.hitFlash > 0.2 ? '#fef08a' : '#F59E0B';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx + 0.5, by + 0.5, p.blockW - 1, p.blockH - 1);
    ctx.fillStyle = hexToRgba('#E2E8F0', 0.22);
    ctx.fillRect(bx + 10, by + p.blockH * 0.5 - 2, p.blockW - 20, 4);
  }
}

function drawWorldGrid(ctx: CanvasRenderingContext2D, theme: MapTheme): void {
  const minor = 50;
  const major = 200;

  ctx.beginPath();
  for (let x = 0; x <= WORLD_WIDTH; x += minor) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, WORLD_HEIGHT);
  }
  for (let y = 0; y <= WORLD_HEIGHT; y += minor) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(WORLD_WIDTH, y + 0.5);
  }
  ctx.strokeStyle = theme.gridMinor;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  for (let x = 0; x <= WORLD_WIDTH; x += major) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, WORLD_HEIGHT);
  }
  for (let y = 0; y <= WORLD_HEIGHT; y += major) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(WORLD_WIDTH, y + 0.5);
  }
  ctx.strokeStyle = theme.gridMajor;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Subtle corner ticks at major grid intersections
  ctx.beginPath();
  for (let x = major; x < WORLD_WIDTH; x += major) {
    for (let y = major; y < WORLD_HEIGHT; y += major) {
      ctx.moveTo(x - 4, y + 0.5);
      ctx.lineTo(x + 4, y + 0.5);
      ctx.moveTo(x + 0.5, y - 4);
      ctx.lineTo(x + 0.5, y + 4);
    }
  }
  ctx.strokeStyle = hexToRgba(theme.primaryNeon, 0.16);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawArenaAmbience(
  ctx: CanvasRenderingContext2D,
  effects: EffectsPool,
  theme: MapTheme
): void {
  const atm = theme.atmosphere;
  for (let i = 0; i < effects.motes.length; i++) {
    const m = effects.motes[i];
    const pulse = 0.65 + Math.sin(m.phase * 1.4) * 0.35;
    const color = i % 4 === 0 ? theme.secondaryAccent : theme.moteColor;
    if (atm === 'neon_rain' || atm === 'harbor_mist') {
      ctx.strokeStyle = hexToRgba(color, m.alpha * 1.45);
      ctx.lineWidth = atm === 'neon_rain' ? 1.3 : 1.0;
      const len = atm === 'neon_rain' ? 16 : 10;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x - (atm === 'neon_rain' ? 4 : 1.5), m.y + len);
      ctx.stroke();
    } else if (atm === 'embers' || atm === 'static_sparks') {
      ctx.fillStyle = hexToRgba(i % 3 === 0 ? '#fef08a' : color, m.alpha * 1.9 * pulse);
      ctx.fillRect(m.x - m.size * 0.5, m.y - m.size * 0.5, m.size, m.size * (atm === 'static_sparks' ? 1.8 : 1));
    } else {
      ctx.fillStyle = hexToRgba(color, m.alpha * pulse * 1.2);
      ctx.fillRect(m.x - m.size * 0.5, m.y - m.size * 0.5, m.size, m.size);
    }
  }
}

function drawSolidSurface(
  ctx: CanvasRenderingContext2D,
  s: SolidSurface,
  theme: MapTheme,
  useShadowBlur = true
): void {
  const isPlatform = s.kind === 'platform';
  const isCover = s.kind === 'cover';
  const trimColor =
    s.accentRole === 'secondary' ? theme.secondaryAccent : theme.primaryNeon;

  // Soft depth shadow under floating platforms & cover blocks
  if (isPlatform || isCover) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.fillRect(s.x + 3, s.y + 5, s.w, s.h);
  }

  // Dark matte body fill
  ctx.fillStyle = isCover
    ? theme.coverFill
    : isPlatform
      ? theme.platformFill
      : 'rgba(10, 10, 14, 0.92)';
  ctx.fillRect(s.x, s.y, s.w, s.h);

  // Subtle architectural detail inside cover blocks & platforms
  if (isPlatform) {
    ctx.fillStyle = hexToRgba(trimColor, 0.08);
    ctx.fillRect(s.x + 1, s.y + 1, s.w - 2, 4);
    ctx.fillStyle = hexToRgba(trimColor, 0.16);
    ctx.fillRect(s.x + 14, s.y + 7, 2, Math.max(4, s.h - 11));
    ctx.fillRect(s.x + s.w - 16, s.y + 7, 2, Math.max(4, s.h - 11));
  } else if (isCover) {
    ctx.fillStyle = hexToRgba(trimColor, 0.06);
    for (let yy = s.y + 10; yy < s.y + s.h - 8; yy += 16) {
      ctx.fillRect(s.x + 6, yy, Math.max(4, s.w - 12), 2);
    }
  } else if (s.kind === 'floor') {
    ctx.fillStyle = hexToRgba(theme.primaryNeon, 0.05);
    ctx.fillRect(s.x, s.y, s.w, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let x = 200; x < WORLD_WIDTH; x += 200) {
      ctx.fillRect(x, s.y + 8, 1, s.h - 16);
    }
  }

  // Subtle restrained perimeter outline
  ctx.strokeStyle =
    isPlatform || isCover
      ? hexToRgba(trimColor, 0.42)
      : hexToRgba(theme.primaryNeon, 0.25);
  ctx.lineWidth = 1.25;
  ctx.strokeRect(s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1);

  // Restrained "gloomy neon" 1.5px top walkable edge trim (shadowBlur baked only into static cache)
  if (isPlatform || isCover || s.kind === 'floor') {
    if (useShadowBlur) {
      ctx.save();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 1.5;
      ctx.shadowColor = trimColor;
      ctx.shadowBlur = isPlatform || isCover ? 10 : 8;
      ctx.beginPath();
      ctx.moveTo(s.x + 1, s.y + 0.75);
      ctx.lineTo(s.x + s.w - 1, s.y + 0.75);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = hexToRgba(trimColor, 0.22);
      ctx.fillRect(s.x - 1, s.y - 2.5, s.w + 2, 6);
      ctx.fillStyle = trimColor;
      ctx.fillRect(s.x + 1, s.y, s.w - 2, 1.8);
    }
  }
}

export function drawWeaponSilhouette(
  ctx: CanvasRenderingContext2D,
  weaponId: WeaponId,
  accent: string,
  flashWhite = false
): void {
  const body = flashWhite ? '#ffffff' : accent;
  const dark = '#252936';
  const metal = '#94a3b8';

  switch (weaponId) {
    case 'heavy':
      ctx.fillStyle = dark;
      ctx.fillRect(-5, -3.5, 24, 6.5);
      ctx.fillStyle = body;
      ctx.fillRect(-4, -4.5, 25, 4);
      ctx.fillStyle = dark;
      ctx.fillRect(1, -2.5, 7, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(18, -5.8, 3, 2);
      ctx.fillStyle = dark;
      ctx.fillRect(-6, 1.5, 5, 6);
      return;

    case 'light':
      ctx.fillStyle = dark;
      ctx.fillRect(-5, -2.5, 16, 5.5);
      ctx.fillStyle = body;
      ctx.fillRect(-4, -3.5, 17, 3.8);
      ctx.fillStyle = dark;
      ctx.fillRect(-5, 0.5, 4.2, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(11, -4.4, 2, 1.5);
      return;

    case 'fast':
      ctx.fillStyle = dark;
      ctx.fillRect(-5, -3.5, 19, 7);
      ctx.fillStyle = body;
      ctx.fillRect(-4, -4.2, 17, 3.2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(13, -2.2, 6, 2.5);
      ctx.fillStyle = body;
      ctx.fillRect(2, 2.5, 3.5, 6.5);
      ctx.fillStyle = dark;
      ctx.fillRect(-4, 2.5, 4, 4.5);
      return;

    case 'shotgun':
      // Chunky pump-action flak scattergun
      ctx.fillStyle = dark;
      ctx.fillRect(-9, -2.5, 10, 5.2); // stock
      ctx.fillRect(-3, -4.2, 26, 7.6);
      ctx.fillStyle = body;
      ctx.fillRect(-2, -4.8, 25, 3.6);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(8, 1.2, 10, 3.4); // pump slide
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(22, -4.2, 2.5, 6.5); // flared muzzle choke
      return;

    case 'railgun':
      // Long sleek split twin-rail electromagnetic cannon
      ctx.fillStyle = dark;
      ctx.fillRect(-8, -3.6, 17, 7.2);
      ctx.fillStyle = body;
      ctx.fillRect(6, -5.0, 22, 2.4); // upper rail
      ctx.fillRect(6, 2.4, 22, 2.4); // lower rail
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(8, -1.1, 18, 2.2); // glowing inner core
      ctx.fillStyle = body;
      ctx.fillRect(-5, -2.5, 8, 5);
      ctx.fillStyle = dark;
      ctx.fillRect(-7, 2.5, 4.5, 5.5);
      return;

    case 'sawblade':
      // Industrial launcher housing a protruding neon saw disc
      ctx.fillStyle = dark;
      ctx.fillRect(-8, -4.5, 22, 9);
      ctx.fillStyle = body;
      ctx.fillRect(-7, -4.8, 17, 3.2);
      ctx.save();
      ctx.translate(15, 0);
      ctx.fillStyle = body;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? 7.8 : 4.8;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = dark;
      ctx.fillRect(-6, 3.5, 4.5, 5);
      return;

    case 'sticky':
      // Stubby rounded grenade launcher with glowing drum
      ctx.fillStyle = dark;
      ctx.fillRect(-7, -3.5, 24, 7.5);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(2, 1, 5.2, 0, Math.PI * 2); // drum
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(2, 1, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = body;
      ctx.fillRect(10, -4.2, 10, 4.2);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(18, -3.5, 3, 5.6); // sticky grenade tip
      return;

    case 'boomerang':
      // Sleek crescent neon chakram resting in a rail grip
      ctx.fillStyle = dark;
      ctx.fillRect(-7, -2.5, 11, 5);
      ctx.save();
      ctx.translate(10, 0);
      ctx.strokeStyle = body;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, 7.4, -Math.PI * 0.72, Math.PI * 0.72);
      ctx.stroke();
      ctx.fillStyle = '#ccfbf1';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;

    case 'vortex':
      // Wide-bore gravity orb cannon with floating dark-violet sphere
      ctx.fillStyle = dark;
      ctx.fillRect(-8, -4.5, 22, 9);
      ctx.fillStyle = body;
      ctx.fillRect(-6, -5.2, 16, 2.8);
      ctx.fillRect(-6, 2.4, 16, 2.8);
      ctx.fillRect(13, -7, 3, 14); // dish ring
      ctx.fillStyle = '#09040f';
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(21, 0, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;

    case 'tesla':
      // Copper/blue emitter rifle with twin Tesla coils
      ctx.fillStyle = dark;
      ctx.fillRect(-7, -3.5, 21, 7);
      ctx.fillStyle = body;
      ctx.fillRect(2, -5.5, 3, 11);
      ctx.fillRect(7.5, -5.0, 3, 10);
      ctx.fillRect(13, -4.0, 3, 8);
      ctx.fillStyle = '#dbeafe';
      ctx.fillRect(16, -1.6, 7, 3.2);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(23.5, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      return;

    case 'pulse':
      // Crisp tactical bullpup 3-burst rifle
      ctx.fillStyle = dark;
      ctx.fillRect(-10, -2.8, 30, 6.2);
      ctx.fillStyle = body;
      ctx.fillRect(-7, -4.2, 23, 3.4);
      ctx.fillStyle = '#ede9fe';
      ctx.fillRect(4, -6.4, 7, 2.4); // low-profile optic
      ctx.fillStyle = metal;
      ctx.fillRect(19, -1.8, 7, 2.6); // long barrel
      ctx.fillStyle = body;
      ctx.fillRect(-5, 2.8, 4, 5.5); // bullpup mag
      return;

    case 'minigun':
      // Heavy multi-barrel rotary gatling cannon
      ctx.fillStyle = dark;
      ctx.fillRect(-9, -6, 18, 12);
      ctx.fillStyle = body;
      ctx.fillRect(-6, -5.2, 12, 3.2);
      ctx.fillRect(1, 2.4, 5.5, 5); // box drum handle
      ctx.fillStyle = metal;
      ctx.fillRect(9, -5.2, 18, 2.3);
      ctx.fillRect(9, -1.2, 19, 2.4);
      ctx.fillRect(9, 2.8, 18, 2.3);
      ctx.fillStyle = body;
      ctx.fillRect(22, -6.0, 2.5, 12.0); // front barrel clamp
      return;

    case 'laser':
      // Sleek prism beam emitter with angled mirror fins
      ctx.fillStyle = dark;
      ctx.fillRect(-7, -3.2, 25, 6.4);
      ctx.fillStyle = body;
      ctx.fillRect(-4, -4.2, 19, 3.2);
      ctx.fillStyle = '#dcfce7';
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(24, -4.2);
      ctx.lineTo(22, 0);
      ctx.lineTo(24, 4.2);
      ctx.closePath();
      ctx.fill();
      return;

    case 'harpoon':
      // Pneumatic crossbow frame loaded with a barbed spear bolt
      ctx.fillStyle = dark;
      ctx.fillRect(-7, -2.5, 22, 5);
      ctx.fillStyle = body;
      ctx.fillRect(6, -8.5, 3, 17); // bow arms
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(9, -1.1, 15, 2.2); // spear shaft
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(20, -4.2);
      ctx.lineTo(22, 0);
      ctx.lineTo(20, 4.2);
      ctx.closePath();
      ctx.fill();
      return;

    case 'mortar':
      // Heavy wide-tube artillery mortar with bipod stub
      ctx.fillStyle = dark;
      ctx.fillRect(-8, -5.5, 26, 11);
      ctx.fillStyle = body;
      ctx.fillRect(-7, -6.2, 24, 4);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(15, -4.8, 5.5, 9.6); // flared blast ring
      ctx.fillStyle = dark;
      ctx.fillRect(1, 5.0, 4, 4.5);
      ctx.fillRect(11, 5.0, 4, 4.5);
      return;
  }
}

function drawPedestal(
  ctx: CanvasRenderingContext2D,
  ped: PedestalState,
  time: number,
  isNear: boolean,
  playerHasWeapon: boolean
): void {
  const def = WEAPONS[ped.weaponId];
  const baseW = 46;
  const baseH = 6;

  ctx.save();
  ctx.translate(ped.x, ped.y);

  ctx.fillStyle = '#181822';
  ctx.fillRect(-baseW * 0.5, -baseH, baseW, baseH);
  ctx.strokeStyle = ped.available ? def.accent : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = isNear && ped.available ? 1.8 : 1.25;
  ctx.strokeRect(-baseW * 0.5 + 0.5, -baseH + 0.5, baseW - 1, baseH - 1);

  if (ped.available) {
    const hover = Math.sin(time * 2.8 + ped.pulsePhase) * 3.8;
    const alpha = (isNear ? 0.24 : 0.1) + Math.sin(time * 2.8 + ped.pulsePhase) * 0.03;
    ctx.fillStyle = hexToRgba(def.accent, alpha);
    ctx.fillRect(-18, -36, 36, 30);

    ctx.save();
    ctx.translate(0, -25 + hover);
    ctx.scale(1.22, 1.22);
    // Centered soft zero-cost neon halo backing instead of per-frame shadowBlur
    ctx.fillStyle = hexToRgba(def.accent, 0.14);
    roundedRectPath(ctx, -20.5, -9, 41, 18, 6);
    ctx.fill();
    ctx.translate(-8, 0);
    drawWeaponSilhouette(ctx, ped.weaponId, def.accent, false);
    ctx.restore();

    if (isNear) {
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0c0c12';
      const label = playerHasWeapon ? `[E] SWAP ${def.shortLabel}` : `[E] ${def.shortLabel}`;
      const tw = ctx.measureText(label).width + 12;
      roundedRectPath(ctx, -tw * 0.5, -66, tw, 18, 3);
      ctx.fill();
      ctx.strokeStyle = def.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f5f6fa';
      ctx.fillText(label, 0, -54);
    } else {
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = hexToRgba(def.accent, 0.78);
      ctx.fillText(def.shortLabel, 0, -47 + hover * 0.4);
    }
  } else {
    const progress = 1 - ped.respawnTimer / ped.respawnDuration;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -22, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = def.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -22, 9, -Math.PI * 0.5, -Math.PI * 0.5 + progress * Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawEntityShadow(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDef,
  x: number,
  y: number,
  w: number,
  h: number,
  scaleX: number
): void {
  const shadowY = findGroundShadowY(arena, x, x + w, y + h);
  if (shadowY === null) return;
  const heightAbove = Math.max(0, shadowY - (y + h));
  if (heightAbove > 240) return;

  const factor = Math.max(0, 1 - heightAbove / 240);
  const rx = w * 0.6 * (0.45 + 0.55 * factor) * scaleX;
  const alpha = 0.46 * factor * factor;
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, shadowY + 1, rx, 2.5 + factor * 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawBot(ctx: CanvasRenderingContext2D, bot: BotState, time: number): void {
  const hitWhite = bot.hitFlashTimer > 0;
  ctx.save();
  ctx.translate(bot.x + bot.w * 0.5, bot.y + bot.h);
  ctx.scale(bot.scaleX, bot.scaleY);

  const bw = bot.w;
  const bh = bot.h;
  const bob = bot.grounded ? Math.sin(time * 5 + bot.bobPhase) * 1.2 : 0;

  roundedRectPath(ctx, -bw * 0.5, -bh + bob, bw, bh, 5);
  ctx.fillStyle = hitWhite ? '#ffffff' : PALETTE.bot;
  ctx.fill();
  ctx.strokeStyle = hitWhite ? '#ffffff' : PALETTE.botRim;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = hitWhite ? PALETTE.bot : '#111116';
  ctx.beginPath();
  ctx.moveTo(0, -bh * 0.56 + bob);
  ctx.lineTo(5, -bh * 0.44 + bob);
  ctx.lineTo(0, -bh * 0.32 + bob);
  ctx.lineTo(-5, -bh * 0.44 + bob);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#111116';
  ctx.fillRect(-7 + bot.patrolDir * 2, -bh + 9 + bob, 14, 4.5);
  ctx.restore();

  if (bot.hp < bot.maxHp) {
    const barW = 30;
    const barH = 3.5;
    const bx = bot.x + bot.w * 0.5 - barW * 0.5;
    const by = bot.y - 10;
    ctx.fillStyle = 'rgba(17, 17, 22, 0.85)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(bx, by, barW, barH);
    ctx.fillStyle = PALETTE.bot;
    ctx.fillRect(bx, by, barW * Math.max(0, bot.hp / bot.maxHp), barH);
  }
}

function drawZones(ctx: CanvasRenderingContext2D, zones: ZoneEffect[], time: number): void {
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const lifeRatio = Math.max(0, 1 - z.age / z.life);
    const fadeIn = Math.min(1, z.age / 0.14);
    const alpha = fadeIn * Math.min(1, lifeRatio * 2.2);
    if (alpha <= 0.01) continue;

    ctx.save();
    ctx.translate(z.x, z.y);

    if (z.kind === 'heal') {
      // Glowing green healing field
      ctx.fillStyle = hexToRgba('#4ade80', 0.1 * alpha);
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexToRgba('#4ade80', 0.65 * alpha);
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 8]);
      ctx.rotate(time * 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle central plus icon
      ctx.rotate(-time * 0.6);
      ctx.fillStyle = hexToRgba('#86efac', 0.55 * alpha);
      ctx.fillRect(-3, -10, 6, 20);
      ctx.fillRect(-10, -3, 20, 6);
    } else {
      // Abyssal Countdown gravity vortex
      const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, z.radius);
      grad.addColorStop(0, hexToRgba('#09040f', 0.85 * alpha));
      grad.addColorStop(0.28, hexToRgba('#d946ef', 0.28 * alpha));
      grad.addColorStop(1, 'rgba(217, 70, 239, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();

      // Rotating inward spiral rings
      for (let ring = 0; ring < 3; ring++) {
        const rr = ((z.radius * (0.28 + ring * 0.3) - (time * 95) % (z.radius * 0.3)) + z.radius) % z.radius;
        ctx.strokeStyle = hexToRgba(ring === 0 ? '#f0abfc' : '#d946ef', 0.55 * alpha * (rr / z.radius));
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(10, rr), time * 3 + ring * 2, time * 3 + ring * 2 + 2.4);
        ctx.stroke();
      }
      ctx.fillStyle = hexToRgba('#09040f', 0.92 * alpha);
      ctx.strokeStyle = hexToRgba('#d946ef', 0.9 * alpha);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawBeamEffects(ctx: CanvasRenderingContext2D, beams: BeamEffect[], time: number): void {
  for (let i = 0; i < beams.length; i++) {
    const b = beams[i];
    if (b.points.length < 2) continue;
    const ratio = Math.max(0, 1 - b.age / Math.max(0.01, b.life));
    const alpha = ratio * (b.kind === 'railgun' ? 1 : Math.sqrt(ratio));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(b.points[0].x, b.points[0].y);
      for (let j = 1; j < b.points.length; j++) {
        ctx.lineTo(b.points[j].x, b.points[j].y);
      }
    };

    if (b.kind === 'harpoon_tether') {
      ctx.strokeStyle = hexToRgba(b.color, alpha * 0.85);
      ctx.lineWidth = b.width;
      ctx.setLineDash([8, 5]);
      tracePath();
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (b.kind === 'tesla') {
      // Crackling blue electric outer glow + crisp white lightning core
      ctx.strokeStyle = hexToRgba(b.color, alpha * 0.52);
      ctx.lineWidth = b.width * 3.1;
      tracePath();
      ctx.stroke();
      ctx.strokeStyle = hexToRgba('#dbeafe', alpha);
      ctx.lineWidth = b.width * 0.9;
      tracePath();
      ctx.stroke();
    } else if (b.kind === 'railgun') {
      // Massive piercing hyper-beam with expanding outer band + white laser core
      ctx.strokeStyle = hexToRgba(b.color, alpha * 0.35);
      ctx.lineWidth = b.width * (2.6 + (1 - ratio) * 1.4);
      tracePath();
      ctx.stroke();
      ctx.strokeStyle = hexToRgba(b.color, alpha * 0.78);
      ctx.lineWidth = b.width * 1.25 * ratio;
      tracePath();
      ctx.stroke();
      ctx.strokeStyle = hexToRgba('#ffffff', alpha);
      ctx.lineWidth = Math.max(1.5, b.width * 0.55 * ratio);
      tracePath();
      ctx.stroke();
    } else {
      // Mirror Laser crisp reflecting beam + vertex diamonds
      ctx.strokeStyle = hexToRgba(b.color, alpha * 0.45);
      ctx.lineWidth = b.width * 2.6;
      tracePath();
      ctx.stroke();
      ctx.strokeStyle = hexToRgba('#ffffff', alpha);
      ctx.lineWidth = Math.max(1.2, b.width * 0.85);
      tracePath();
      ctx.stroke();
      for (let j = 1; j < b.points.length - 1; j++) {
        const pt = b.points[j];
        ctx.fillStyle = hexToRgba('#ffffff', alpha);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5 + Math.sin(time * 30) * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

function drawProjectiles(ctx: CanvasRenderingContext2D, projectiles: Projectile[], time: number): void {
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];

    // Special Sawblade spinning circular disc
    if (p.isSawblade) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spinAngle ?? time * 24);
      ctx.fillStyle = hexToRgba(p.color, 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath();
      const teeth = 8;
      for (let t = 0; t < teeth * 2; t++) {
        const a = (t / (teeth * 2)) * Math.PI * 2;
        const r = t % 2 === 0 ? p.radius * 1.22 : p.radius * 0.72;
        if (t === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0c0c14';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
      continue;
    }

    // Special Boomerang Disc spinning hollow chakram
    if (p.boomerangOwner) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spinAngle ?? time * 18);
      ctx.fillStyle = hexToRgba(p.color, 0.2);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.9, a, a + 0.75);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    // Special Vortex Cannon Orb
    if (p.isVortexOrb) {
      ctx.save();
      ctx.translate(p.x, p.y);
      const grad = ctx.createRadialGradient(0, 0, 3, 0, 0, p.radius * 3.6);
      grad.addColorStop(0, '#09040f');
      grad.addColorStop(0.32, hexToRgba(p.color, 0.52));
      grad.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexToRgba('#f0abfc', 0.8);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.8, time * 5, time * 5 + 2.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.8, time * 5 + Math.PI, time * 5 + Math.PI + 2.4);
      ctx.stroke();

      ctx.fillStyle = '#09040f';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      continue;
    }

    // Special Harpoon barbed bolt + tether cord
    if (p.isHarpoon) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(p.color, 0.45);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(p.originX ?? p.prevX, p.originY ?? p.prevY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const ang = Math.atan2(p.vy, p.vx);
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-4, -5.5);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-10, -1.2, 14, 2.4);
      ctx.restore();
      continue;
    }

    // Speed trail for flying bullets
    if (!p.stuck) {
      const trailX = p.x - p.vx * 0.022;
      const trailY = p.y - p.vy * 0.022;
      ctx.strokeStyle = hexToRgba(p.color, 0.38);
      ctx.lineWidth = Math.max(2, p.radius * 1.45);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(trailX, trailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    // Soft outer halo (zero shadowBlur)
    const pulse = p.stuck ? 1 + Math.sin(time * 28) * 0.32 : 1;
    const haloColor = p.stuck
      ? '#fb7185'
      : p.isGoldenFinale
        ? '#facc15'
        : p.frostStacks > 0
          ? '#38bdf8'
          : p.gravityShot
            ? '#d946ef'
            : p.empowered
              ? '#facc15'
              : p.color;
    ctx.fillStyle = hexToRgba(haloColor, p.stuck ? 0.42 : p.isGoldenFinale ? 0.38 : 0.24);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * (p.isGoldenFinale ? 2.55 : 2.1) * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Crisp projectile body
    ctx.fillStyle = haloColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();

    // Bright center core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.4, p.radius * 0.48), 0, Math.PI * 2);
    ctx.fill();

    // Blinking ring on stuck Timed Detonation / Sticky bombs
    if (p.stuck) {
      ctx.strokeStyle = Math.floor(time * 16) % 2 === 0 ? '#fef08a' : '#fb7185';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.8 + Math.sin(time * 30) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawDashGhosts(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.ghosts.length; i++) {
    const g = effects.ghosts[i];
    if (!g.active) continue;
    const progress = g.age / g.life;
    const alpha = Math.pow(1 - progress, 1.5) * 0.46;
    if (alpha <= 0.01) continue;

    const r = Math.min(g.w, g.h) * 0.56;
    ctx.save();
    ctx.translate(g.x + g.w * 0.5, g.y + g.h * 0.5);
    ctx.rotate(g.tiltAngle);
    ctx.scale(g.scaleX * (1 - progress * 0.08), g.scaleY * (1 - progress * 0.08));
    ctx.fillStyle = hexToRgba(g.color, alpha);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    if (progress < 0.65) {
      ctx.strokeStyle = `rgba(240, 249, 255, ${(alpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawTracers(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.tracers.length; i++) {
    const t = effects.tracers[i];
    if (!t.active) continue;
    const lifeRatio = 1 - t.age / t.life;
    const alpha = lifeRatio * lifeRatio;
    if (alpha <= 0.01) continue;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = hexToRgba(t.color, alpha * 0.55);
    ctx.lineWidth = t.width * 1.9 * (0.4 + 0.6 * lifeRatio);
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    if (t.cx !== undefined && t.cy !== undefined) {
      ctx.quadraticCurveTo(t.cx, t.cy, t.x2, t.y2);
    } else {
      ctx.lineTo(t.x2, t.y2);
    }
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = t.width * 0.72 * (0.4 + 0.6 * lifeRatio);
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    if (t.cx !== undefined && t.cy !== undefined) {
      ctx.quadraticCurveTo(t.cx, t.cy, t.x2, t.y2);
    } else {
      ctx.lineTo(t.x2, t.y2);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawEjectedMags(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.mags.length; i++) {
    const m = effects.mags[i];
    if (!m.active) continue;
    const fadeStart = m.life * 0.65;
    const alpha = m.age > fadeStart ? Math.max(0, 1 - (m.age - fadeStart) / (m.life - fadeStart)) : 1;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(m.x, m.y);
    ctx.rotate(m.rotation);
    ctx.fillStyle = '#1f2330';
    ctx.fillRect(-m.w * 0.5, -m.h * 0.5, m.w, m.h);
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(-m.w * 0.5, -m.h * 0.5, m.w, m.h);
    ctx.restore();
  }
}

function drawShellCasings(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.casings.length; i++) {
    const c = effects.casings[i];
    if (!c.active) continue;
    const fadeStart = c.life * 0.7;
    const alpha = c.age > fadeStart ? Math.max(0, 1 - (c.age - fadeStart) / (c.life - fadeStart)) : 1;
    if (alpha <= 0.02) continue;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rotation);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(-c.w * 0.35, -c.h * 0.5, c.w * 0.7, 0.8);
    ctx.restore();
  }
}

function drawBodyShards(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.shards.length; i++) {
    const sh = effects.shards[i];
    if (!sh.active) continue;
    const fadeStart = sh.life * 0.65;
    const alpha = sh.age > fadeStart ? Math.max(0, 1 - (sh.age - fadeStart) / (sh.life - fadeStart)) : 1;
    if (alpha <= 0.02) continue;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sh.x, sh.y);
    ctx.rotate(sh.rotation);
    ctx.fillStyle = sh.color;
    ctx.fillRect(-sh.w * 0.5, -sh.h * 0.5, sh.w, sh.h);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-sh.w * 0.5, -sh.h * 0.5, sh.w, sh.h);
    if (sh.isVisor) {
      ctx.fillStyle = sh.accentColor;
      ctx.fillRect(-sh.w * 0.3, -sh.h * 0.1, sh.w * 0.6, sh.h * 0.45);
    }
    ctx.restore();
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, effects: EffectsPool): void {
  for (let i = 0; i < effects.particles.length; i++) {
    const p = effects.particles[i];
    if (!p.active) continue;
    const progress = p.age / p.life;
    const lifeRatio = 1 - progress;
    const alpha = p.alpha * lifeRatio * lifeRatio;
    if (alpha <= 0.01) continue;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    ctx.translate(p.x, p.y);
    if (p.shape === 'ring') {
      ctx.lineWidth = 2.5 * lifeRatio + 1;
      ctx.beginPath();
      ctx.arc(0, 0, p.size * (0.28 + progress * 1.45), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.rotate(p.rotation);
    const sz = p.size * (0.45 + 0.55 * lifeRatio);
    if (p.shape === 'line') {
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-sz * 1.9, 0);
      ctx.lineTo(sz * 1.9, 0);
      ctx.stroke();
    } else if (p.shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz, 0);
      ctx.lineTo(0, sz);
      ctx.lineTo(-sz, 0);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
    }
    ctx.restore();
  }
}

/**
 * Sleek minimalist circular ROUNDS character with expressive eyes that track the cursor,
 * blink periodically, and widen when hit, reloading, or blocking.
 */
function drawPlayer(ctx: CanvasRenderingContext2D, player: PlayerState, time: number): void {
  const {
    x,
    y,
    w,
    h,
    scaleX,
    scaleY,
    tiltAngle,
    aimAngle,
    facing,
    dashTimer,
    hitFlashTimer,
    blinkActiveTimer,
    eyeWidenTimer,
    reloading,
    blockTimer,
    empowered,
    slowTimer,
    poisonTimer,
    squintAmount,
    deadEyesTimer,
    loadout,
    cosmetics,
  } = player;
  const r = Math.min(w, h) * 0.58 + 1.5;
  const cx = x + w * 0.5;
  const feetY = y + h;
  const colorDef = getColorDef(loadout.colorId);
  const widened = eyeWidenTimer > 0 || reloading || blockTimer > 0;
  const blinking = blinkActiveTimer > 0 && !widened;

  drawRoundsCharacter({
    ctx,
    cx,
    feetY,
    r,
    loadout,
    cosmetics,
    scaleX,
    scaleY,
    tiltAngle,
    aimAngle,
    facing,
    time,
    hitFlash: hitFlashTimer > 0,
    slowed: slowTimer > 0,
    empowered,
    widened,
    blinking,
    squintAmount,
    deadEyes: deadEyesTimer > 0,
    alpha: player.cloakTimer > 0 ? 0.15 : 1,
    beforeBody: () => {
      // Chaos Pulse active surge aura
      if (player.chaosSurgeKind) {
        const sc =
          player.chaosSurgeKind === 'speed'
            ? '#22d3ee'
            : player.chaosSurgeKind === 'firerate'
              ? '#f59e0b'
              : '#d946ef';
        ctx.strokeStyle = hexToRgba(sc, 0.65);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 12.5, time * 4, time * 4 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Aegis Bubble regenerating 1-hit energy shield
      if (player.aegisReady) {
        ctx.fillStyle = hexToRgba('#f59e0b', 0.14);
        ctx.beginPath();
        ctx.arc(0, 0, r + 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hexToRgba('#fde68a', 0.78);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Subtle Empowered golden aura
      if (empowered) {
        const ePulse = 1 + Math.sin(time * 10) * 0.08;
        ctx.fillStyle = hexToRgba('#facc15', 0.24);
        ctx.beginPath();
        ctx.arc(0, 0, (r + 7) * ePulse, 0, Math.PI * 2);
        ctx.fill();
      }

      // Dash kinetic halo
      if (dashTimer > 0) {
        ctx.fillStyle = hexToRgba(colorDef.dashTint, 0.24);
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Poison bubbling green rim aura
      if (poisonTimer > 0) {
        ctx.strokeStyle = hexToRgba('#4ade80', 0.65);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, time * 2, time * 2 + 4.4);
        ctx.stroke();
      }
    },
  });
}

/**
 * Renders the iconic 0.35s ROUNDS Block neon energy shield pulse around the player.
 */
function drawBlockShield(ctx: CanvasRenderingContext2D, player: PlayerState): void {
  if (player.blockTimer <= 0) return;
  const progress = 1 - player.blockTimer / BLOCK_DURATION;
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;
  const pulseR = BLOCK_RADIUS * (0.86 + Math.sin(progress * Math.PI) * 0.16);
  const alpha = Math.max(0, 1 - progress * 0.72);
  const color = getColorDef(player.loadout.colorId).rim;

  ctx.save();
  ctx.translate(cx, cy);

  // Translucent neon shield dome
  ctx.fillStyle = hexToRgba(color, 0.22 * alpha);
  ctx.beginPath();
  ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
  ctx.fill();

  // Outer crisp expanding ring
  ctx.strokeStyle = hexToRgba('#ffffff', 0.92 * alpha);
  ctx.lineWidth = 3.2 * (1 - progress * 0.45);
  ctx.beginPath();
  ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
  ctx.stroke();

  // Secondary neon ring
  ctx.strokeStyle = hexToRgba(color, 0.8 * alpha);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, pulseR + 5 + progress * 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawPlayerWeaponOrPivot(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  showGuide: boolean
): void {
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;
  const guideAngle = player.aimAngle;
  const weaponAngle = player.weaponAngle ?? player.aimAngle;
  const facingLeft = Math.cos(weaponAngle) < 0;
  const weaponDef = getWeaponDef(player.weaponId);
  const kickDist = Math.max(player.aimRecoilKick * 4.2, player.weaponKickPos ?? 0);
  const bodyR = Math.min(player.w, player.h) * 0.58;
  const orbitR = bodyR + 7 - kickDist;

  ctx.save();
  ctx.translate(cx, cy);

  if (showGuide) {
    ctx.beginPath();
    ctx.arc(0, 0, bodyR + 9, guideAngle - 0.4, guideAngle + 0.4);
    ctx.strokeStyle = weaponDef ? hexToRgba(weaponDef.accent, 0.42) : PALETTE.aimArc;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.save();
    ctx.rotate(guideAngle);
    const startX = orbitR + (weaponDef ? weaponDef.muzzleOffset + 5 : 14);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(245, 246, 250, 0.22)';
    ctx.beginPath();
    ctx.moveTo(startX, 0);
    ctx.lineTo(startX + 10, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(245, 246, 250, 0.1)';
    ctx.beginPath();
    ctx.moveTo(startX + 14, 0);
    ctx.lineTo(startX + 24, 0);
    ctx.stroke();
    ctx.restore();
  }

  ctx.rotate(weaponAngle);

  ctx.save();
  ctx.translate(orbitR, 0);
  if (facingLeft) ctx.scale(1, -1);

  if (weaponDef) {
    // Railgun charge-up laser sight line
    if (weaponDef.id === 'railgun' && (player.railgunCharge ?? 0) > 0) {
      const ch = Math.min(1, (player.railgunCharge ?? 0) / Math.max(0.05, weaponDef.chargeTime ?? 0.35));
      ctx.save();
      ctx.strokeStyle = hexToRgba(weaponDef.accent, 0.25 + ch * 0.6);
      ctx.lineWidth = 1 + ch * 1.8;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(1100, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = hexToRgba('#ffffff', 0.4 + ch * 0.55);
      ctx.beginPath();
      ctx.arc(28, 0, 2.2 + ch * 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    drawWeaponSilhouette(ctx, weaponDef.id, weaponDef.accent, false);
  } else {
    ctx.beginPath();
    ctx.moveTo(4, -3.2);
    ctx.lineTo(10, 0);
    ctx.lineTo(4, 3.2);
    ctx.closePath();
    ctx.fillStyle = player.color;
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();

  if (player.muzzleFlashTimer > 0 && weaponDef) {
    ctx.save();
    ctx.translate(player.muzzleFlashX, player.muzzleFlashY);
    ctx.rotate(player.muzzleFlashAngle);
    const sz =
      weaponDef.id === 'heavy' || weaponDef.id === 'shotgun' || weaponDef.id === 'railgun'
        ? 17
        : weaponDef.id === 'mortar' || weaponDef.id === 'vortex'
          ? 14
          : 9.5;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -sz * 0.42);
    ctx.lineTo(sz * 1.45, 0);
    ctx.lineTo(0, sz * 0.42);
    ctx.lineTo(-sz * 0.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = weaponDef.accent;
    ctx.fillRect(-2, -sz * 0.72, 3, sz * 1.44);
    ctx.restore();
  }
}

/**
 * Diegetic ROUNDS UI attached directly around each player (zero cluttered HUD):
 *  - Curved HP arc right above the player
 *  - Circular BLOCK cooldown ring right around the player
 *  - Tiny glowing ammo pips arc right below the player
 */
function drawDiegeticPlayerUI(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  isLocal: boolean
): void {
  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.5;
  const bodyR = Math.min(player.w, player.h) * 0.58 + 1.5;

  // 1. Sleek circular BLOCK cooldown ring right around the character
  const blockRingR = bodyR + 8.5;
  const blockReady = player.blockCooldownTimer <= 0;
  const blockProgress = blockReady
    ? 1
    : Math.max(0, Math.min(1, 1 - player.blockCooldownTimer / Math.max(0.1, player.blockCooldownMax)));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, blockRingR, 0, Math.PI * 2);
  ctx.stroke();

  const uiAccent =
    player.loadout.colorId === 'obsidian-matte'
      ? '#F8FAFC'
      : getColorDef(player.loadout.colorId).body;

  if (blockReady) {
    ctx.strokeStyle = hexToRgba(uiAccent, isLocal ? 0.55 : 0.35);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, blockRingR, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = hexToRgba(uiAccent, 0.85);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, blockRingR, -Math.PI * 0.5, -Math.PI * 0.5 + blockProgress * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Curved HP bar arc right above the player
  const hpArcR = bodyR + 15.5;
  const hpStart = -Math.PI * 0.78;
  const hpEnd = -Math.PI * 0.22;
  const hpSpan = hpEnd - hpStart;
  const hpRatio = Math.max(0, Math.min(1, player.hp / Math.max(1, player.maxHp)));
  const hpColor = hpRatio > 0.5 ? uiAccent : hpRatio > 0.25 ? '#fbbf24' : '#fb7185';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(10, 11, 16, 0.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, hpArcR, hpStart, hpEnd);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(cx, cy, hpArcR, hpStart, hpEnd);
  ctx.stroke();

  if (hpRatio > 0) {
    ctx.strokeStyle = hpColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, cy, hpArcR, hpStart, hpStart + hpSpan * hpRatio);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Tiny glowing ammo pips arc right below the player
  const weapon = getWeaponDef(player.weaponId);
  if (weapon) {
    const pipR = bodyR + 15.5;
    const maxPips = Math.min(12, weapon.magSize);
    const pipStart = Math.PI * 0.26;
    const pipEnd = Math.PI * 0.74;
    const denom = Math.max(1, maxPips - 1);

    ctx.save();
    for (let i = 0; i < maxPips; i++) {
      const t = maxPips === 1 ? 0.5 : i / denom;
      // Draw left-to-right under player
      const angle = pipEnd - t * (pipEnd - pipStart);
      const px = cx + Math.cos(angle) * pipR;
      const py = cy + Math.sin(angle) * pipR;
      const filled =
        weapon.magSize <= 12
          ? i < player.ammo
          : i < Math.ceil((player.ammo / weapon.magSize) * maxPips);

      ctx.fillStyle = player.reloading
        ? 'rgba(255,255,255,0.22)'
        : filled
          ? weapon.accent
          : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(px, py, maxPips <= 6 ? 2.6 : 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Tiny dash charge dots tucked right above HP arc when Double Dash is active (local player)
  if (isLocal && (player.dashChargesMax > 1 || player.dashCooldownTimer > 0)) {
    const maxDashes = Math.max(1, player.dashChargesMax ?? 1);
    const dotY = cy - bodyR - 23;
    const gap = 8;
    const startX = cx - ((maxDashes - 1) * gap) * 0.5;
    for (let i = 0; i < maxDashes; i++) {
      const ready = i < (player.dashCharges ?? 1);
      ctx.fillStyle = ready ? '#7dd3fc' : 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(startX + i * gap, dotY, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCrosshair(
  ctx: CanvasRenderingContext2D,
  mouseWorld: Vec2,
  player: PlayerState,
  crosshairKick: number
): void {
  const x = mouseWorld.x;
  const y = mouseWorld.y;
  const weapon = getWeaponDef(player.weaponId);
  const gap = 5 + crosshairKick * 6.5;
  const arm = 6 + crosshairKick * 2;
  const color =
    player.dashTimer > 0
      ? PALETTE.crosshairDash
      : weapon
        ? weapon.accent
        : PALETTE.crosshair;

  ctx.save();
  ctx.translate(x, y);

  if (player.reloading && player.reloadDuration > 0) {
    const progress = Math.max(0, Math.min(1, 1 - player.reloadTimer / player.reloadDuration));
    const r = 15;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = weapon ? weapon.accent : PALETTE.crosshairReload;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI * 0.5, -Math.PI * 0.5 + progress * Math.PI * 2);
    ctx.stroke();
  }

  ctx.lineCap = 'square';
  ctx.strokeStyle = PALETTE.crosshairShadow;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-gap - arm, 0);
  ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0);
  ctx.lineTo(gap + arm, 0);
  ctx.moveTo(0, -gap - arm);
  ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap);
  ctx.lineTo(0, gap + arm);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-gap - arm, 0);
  ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0);
  ctx.lineTo(gap + arm, 0);
  ctx.moveTo(0, -gap - arm);
  ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap);
  ctx.lineTo(0, gap + arm);
  ctx.stroke();

  ctx.fillStyle = PALETTE.crosshairShadow;
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, 1.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  if (!hex.startsWith('#') || hex.length !== 7) {
    return `rgba(245, 246, 250, ${alpha.toFixed(3)})`;
  }
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}
