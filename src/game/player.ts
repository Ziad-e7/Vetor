import { computeCardStats, type CardId } from './cards';
import {
  createCosmeticMotionState,
  DEFAULT_P1_LOADOUT,
  DEFAULT_P2_LOADOUT,
  getColorDef,
  sanitizeLoadout,
  type PlayerLoadout,
} from './cosmetics';
import {
  AEGIS_RECHARGE_TIME,
  BLOCK_BASE_COOLDOWN,
  CHAOS_DURATION,
  CHAOS_INTERVAL,
  FROST_SLOW_MULT,
  GHOST_SPAWN_INTERVAL,
  PHYSICS,
  PLAYER_MAX_HP,
} from './constants';
import type { SoundEngine } from './audio';
import type { EffectsPool } from './particles';
import { dampAngle, kickWeaponSpring, stepPlayerPhysics, updateWeaponSpring } from './physics';
import type { ArenaDef, PlayerEventType, PlayerInputFrame, PlayerState } from './types';

/**
 * Creates a fresh unarmed PlayerState at the specified symmetrical spawn point.
 */
export function createPlayer(
  arena: ArenaDef,
  id: 'p1' | 'p2' = 'p1',
  initialLoadout?: PlayerLoadout
): PlayerState {
  const spawn = id === 'p2' ? arena.spawnP2 : arena.spawnP1;
  const fallback = id === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT;
  const loadout = sanitizeLoadout(initialLoadout, fallback);
  const colorDef = getColorDef(loadout.colorId);
  return {
    id,
    color: colorDef.body,
    x: spawn.x,
    y: spawn.y,
    w: PHYSICS.playerWidth,
    h: PHYSICS.playerHeight,
    vx: 0,
    vy: 0,

    facing: id === 'p2' ? -1 : 1,
    grounded: true,
    onWall: 0,
    wallSliding: false,
    wallSlideDir: 0,
    wallCoyoteTimer: 0,
    lastWallDir: 0,
    wallJumpLockTimer: 0,
    wallSlideSparkTimer: 0,
    isBraking: false,

    coyoteTimer: PHYSICS.coyoteTime,
    jumpBufferTimer: 0,
    isJumping: false,

    dashTimer: 0,
    dashCooldownTimer: 0,
    dashBufferTimer: 0,
    dashDirX: id === 'p2' ? -1 : 1,
    dashDirY: 0,
    ghostSpawnTimer: 0,
    dashRechargeFlash: 0,

    // Combat state — players always spawn UNARMED
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    alive: true,
    respawnTimer: 0,
    hitFlashTimer: 0,
    kills: 0,
    deaths: 0,

    weaponId: null,
    ammo: 0,
    fireCooldownTimer: 0,
    reloading: false,
    reloadTimer: 0,
    reloadDuration: 1,
    reloadStageTwoPlayed: false,
    muzzleFlashTimer: 0,
    muzzleFlashAngle: 0,
    muzzleFlashX: 0,
    muzzleFlashY: 0,
    nearbyPedestalId: null,
    railgunCharge: 0,
    minigunSpin: 0,
    burstShotsLeft: 0,
    burstTimer: 0,

    scaleX: 1,
    scaleY: 1,
    tiltAngle: 0,
    walkDistance: 0,
    stepTimer: 0,
    breathPhase: id === 'p2' ? 1.4 : 0,

    aimAngle: id === 'p2' ? Math.PI : 0,
    targetAimAngle: id === 'p2' ? Math.PI : 0,
    aimRecoilKick: 0,
    weaponAngle: id === 'p2' ? Math.PI : 0,
    weaponAngVel: 0,
    weaponKickPos: 0,
    weaponKickVel: 0,

    // ROUNDS state
    cards: [],
    blockTimer: 0,
    blockCooldownTimer: 0,
    blockCooldownMax: BLOCK_BASE_COOLDOWN,
    echoBlockTimer: 0,
    empowered: false,
    dashCharges: 1,
    dashChargesMax: 1,
    airJumpsLeft: 0,
    airJumpsMax: 0,
    phoenixUsedThisRound: false,
    poisonTimer: 0,
    poisonTickTimer: 0,
    poisonDps: 0,
    poisonAttackerId: null,
    slowTimer: 0,
    blinkTimer: 2.2 + (id === 'p2' ? 0.9 : 0),
    blinkActiveTimer: 0,
    eyeWidenTimer: 0,
    shieldChargeTimer: 0,
    shieldChargeDirX: 0,
    shieldChargeDirY: 0,
    baseW: PHYSICS.playerWidth,
    baseH: PHYSICS.playerHeight,
    aegisReady: false,
    aegisRechargeTimer: 0,
    cloakTimer: 0,
    hotSwapTimer: 0,
    chaosPulseTimer: CHAOS_INTERVAL,
    chaosSurgeTimer: 0,
    chaosSurgeKind: null,
    loadout,
    cosmetics: createCosmeticMotionState(),
    squintAmount: 0,
    deadEyesTimer: 0,
  };
}

export function applyPlayerLoadout(player: PlayerState, rawLoadout: PlayerLoadout): void {
  const fallback = player.id === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT;
  const next = sanitizeLoadout(rawLoadout, fallback);
  player.loadout = next;
  player.color = getColorDef(next.colorId).body;
}

/**
 * Recomputes physical size, Max HP, Block cooldown, dash charges, and extra air jumps
 * from the player's stacked ROUNDS cards. Anchors feet vertically so size changes stay grounded.
 */
export function applyPlayerCardStats(
  player: PlayerState,
  cards: readonly CardId[],
  resetHp = false
): void {
  player.cards = [...cards];
  const stats = computeCardStats(cards);

  const prevBottom = player.y + player.h;
  const prevCenterX = player.x + player.w * 0.5;
  player.w = Math.round(player.baseW * stats.sizeMult);
  player.h = Math.round(player.baseH * stats.sizeMult);
  player.x = prevCenterX - player.w * 0.5;
  player.y = prevBottom - player.h;

  const newMaxHp = Math.max(25, Math.round(PLAYER_MAX_HP * stats.maxHpMult));
  if (resetHp) {
    player.maxHp = newMaxHp;
    player.hp = newMaxHp;
  } else {
    const ratio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
    player.maxHp = newMaxHp;
    player.hp = Math.min(newMaxHp, Math.max(1, Math.round(newMaxHp * ratio)));
  }

  player.blockCooldownMax = BLOCK_BASE_COOLDOWN;
  player.dashChargesMax = 1 + stats.extraDashes;
  player.dashCharges = player.dashChargesMax;
  player.airJumpsMax = stats.extraJumps;
  player.airJumpsLeft = player.airJumpsMax;
  if (stats.aegisBubbleStacks > 0 && player.aegisRechargeTimer <= 0) {
    player.aegisReady = true;
  } else if (stats.aegisBubbleStacks === 0) {
    player.aegisReady = false;
    player.aegisRechargeTimer = 0;
  }
}

/**
 * Respawns a player cleanly back at their spawn point (preserves kills/deaths and stacked cards).
 */
export function respawnPlayer(player: PlayerState, arena: ArenaDef): void {
  const kills = player.kills;
  const deaths = player.deaths;
  const cards = [...player.cards];
  const loadout = { ...player.loadout };
  const fresh = createPlayer(arena, player.id, loadout);
  fresh.kills = kills;
  fresh.deaths = deaths;
  Object.assign(player, fresh);
  if (cards.length > 0) {
    applyPlayerCardStats(player, cards, true);
  }
}

/**
 * Resets a player completely including score counters and stacked cards (preserves loadout/drip).
 */
export function resetPlayer(player: PlayerState, arena: ArenaDef): void {
  const loadout = { ...player.loadout };
  Object.assign(player, createPlayer(arena, player.id, loadout));
}

/**
 * Ticks expressive eye blinking, widening, Block timer, slow/poison decay.
 * Returns poison damage tick if one occurred this frame.
 */
export function tickPlayerStatus(
  player: PlayerState,
  dt: number
): { poisonDamage: number; attackerId: 'p1' | 'p2' | null } {
  player.blockTimer = Math.max(0, player.blockTimer - dt);
  player.blockCooldownTimer = Math.max(0, player.blockCooldownTimer - dt);
  player.slowTimer = Math.max(0, player.slowTimer - dt);
  player.eyeWidenTimer = Math.max(0, player.eyeWidenTimer - dt);
  player.shieldChargeTimer = Math.max(0, player.shieldChargeTimer - dt);

  if (player.blinkActiveTimer > 0) {
    player.blinkActiveTimer = Math.max(0, player.blinkActiveTimer - dt);
  } else {
    player.blinkTimer -= dt;
    if (player.blinkTimer <= 0) {
      player.blinkActiveTimer = 0.11;
      player.blinkTimer = 2.6 + Math.random() * 2.4;
    }
  }

  const stats = computeCardStats(player.cards);
  if (stats.aegisBubbleStacks > 0 && !player.aegisReady) {
    player.aegisRechargeTimer = Math.max(0, player.aegisRechargeTimer - dt);
    if (player.aegisRechargeTimer === 0) {
      player.aegisReady = true;
    }
  }
  player.cloakTimer = Math.max(0, player.cloakTimer - dt);
  player.hotSwapTimer = Math.max(0, player.hotSwapTimer - dt);

  if (stats.chaosPulseStacks > 0 && player.alive) {
    if (player.chaosSurgeTimer > 0) {
      player.chaosSurgeTimer = Math.max(0, player.chaosSurgeTimer - dt);
      if (player.chaosSurgeTimer === 0) {
        player.chaosSurgeKind = null;
      }
    } else {
      player.chaosPulseTimer -= dt;
      if (player.chaosPulseTimer <= 0) {
        player.chaosPulseTimer = CHAOS_INTERVAL;
        player.chaosSurgeTimer = CHAOS_DURATION;
        const roll = Math.random();
        player.chaosSurgeKind = roll < 0.34 ? 'speed' : roll < 0.67 ? 'firerate' : 'lowg';
      }
    }
  }

  let poisonDamage = 0;
  let attackerId: 'p1' | 'p2' | null = null;
  if (player.poisonTimer > 0 && player.alive) {
    player.poisonTimer = Math.max(0, player.poisonTimer - dt);
    player.poisonTickTimer -= dt;
    if (player.poisonTickTimer <= 0) {
      player.poisonTickTimer = 0.4;
      poisonDamage = player.poisonDps * 0.4;
      attackerId = player.poisonAttackerId;
    }
  }

  return { poisonDamage, attackerId };
}

export function triggerAegisRecharge(player: PlayerState): void {
  player.aegisReady = false;
  player.aegisRechargeTimer = AEGIS_RECHARGE_TIME;
}

export function updatePlayerIdle(
  player: PlayerState,
  mouseWorldX: number,
  mouseWorldY: number,
  hasMouseMoved: boolean,
  dt: number
): void {
  player.breathPhase += dt * 2.5;
  player.scaleX = 1 + Math.sin(player.breathPhase) * 0.015;
  player.scaleY = 1 - Math.sin(player.breathPhase) * 0.015;

  const cx = player.x + player.w * 0.5;
  const cy = player.y + player.h * 0.44;
  if (hasMouseMoved) {
    player.targetAimAngle = Math.atan2(mouseWorldY - cy, mouseWorldX - cx);
    player.facing = mouseWorldX >= cx ? 1 : -1;
  } else {
    player.targetAimAngle = player.id === 'p2' ? Math.PI + 0.08 : -0.08;
  }
  player.aimAngle = dampAngle(player.aimAngle, player.targetAimAngle, 14, dt);
  updateWeaponSpring(player, dt);
}

export interface PlayerUpdateHooks {
  onCameraShake: (traumaAmount: number, dirX?: number, dirY?: number) => void;
  onCrosshairKick: (amount: number) => void;
  onDash?: (dirX: number, dirY: number) => void;
}

/**
 * Advances local player movement physics and dispatches kinetic FX & audio.
 */
export function updatePlayerMovement(
  player: PlayerState,
  input: PlayerInputFrame,
  arena: ArenaDef,
  effects: EffectsPool,
  sound: SoundEngine,
  hooks: PlayerUpdateHooks,
  dt: number,
  solidsOverride?: ArenaDef['solids'],
  gravityScale = 1,
  speedMult = 1,
  physicsMods?: { airControlMult?: number; wallJumpBoost?: number; spiderGrip?: boolean }
): PlayerEventType[] {
  const effectiveSpeedMult = speedMult * (player.slowTimer > 0 ? FROST_SLOW_MULT : 1);
  const events = stepPlayerPhysics(
    player,
    input,
    solidsOverride ?? arena.solids,
    PHYSICS,
    dt,
    gravityScale,
    effectiveSpeedMult,
    physicsMods
  );

  if (player.dashTimer > 0) {
    player.ghostSpawnTimer -= dt;
    if (player.ghostSpawnTimer <= 0) {
      effects.spawnGhost(player);
      player.ghostSpawnTimer = GHOST_SPAWN_INTERVAL;
    }
  }

  player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
  player.muzzleFlashTimer = Math.max(0, player.muzzleFlashTimer - dt);
  player.fireCooldownTimer = Math.max(0, player.fireCooldownTimer - dt);

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    switch (ev.type) {
      case 'jump':
        effects.spawnJumpDust(ev.x, ev.y, ev.fromCoyote);
        sound.playJump(ev.x, ev.y);
        break;

      case 'land': {
        const rawStrength = Math.min(1.3, Math.max(0.18, ev.impactSpeed / 880));
        player.scaleX = 1 + Math.min(0.42, 0.28 * rawStrength);
        player.scaleY = 1 - Math.min(0.36, 0.24 * rawStrength);
        effects.spawnLandDust(ev.x, ev.y, ev.impactSpeed);
        sound.playLand(ev.impactSpeed, ev.x, ev.y);
        if (ev.impactSpeed > 340) {
          hooks.onCameraShake(rawStrength * 0.26, 0, 1);
        }
        break;
      }

      case 'wall_slide':
        effects.spawnWallSlideSparks(ev.x, ev.y, ev.side);
        sound.playWallSlideSpark(ev.x, ev.y);
        break;

      case 'wall_jump':
        effects.spawnWallJumpBurst(ev.x, ev.y, ev.side);
        sound.playWallJump(ev.x, ev.y);
        hooks.onCameraShake(0.12, -ev.side, -0.5);
        break;

      case 'dash':
        kickWeaponSpring(player, 0.65);
        effects.spawnGhost(player, 0.28);
        effects.spawnDashBurst(
          ev.x,
          ev.y,
          ev.dirX,
          ev.dirY,
          getColorDef(player.loadout?.colorId).dashTint
        );
        sound.playDash(ev.x, ev.y);
        hooks.onCameraShake(0.26, ev.dirX, ev.dirY);
        hooks.onCrosshairKick(0.9);
        hooks.onDash?.(ev.dirX, ev.dirY);
        break;

      case 'dash_ready':
        effects.spawnDashReadySpark(ev.x, ev.y);
        sound.playDashReady(ev.x, ev.y);
        break;

      case 'step':
        effects.spawnStepDust(ev.x, ev.y, ev.facing);
        sound.playStep(ev.x, ev.y);
        break;

      case 'wall_bump':
        effects.spawnWallBump(ev.x, ev.y, ev.side, ev.impactSpeed);
        if (ev.impactSpeed > 420) {
          hooks.onCameraShake(0.14, ev.side, 0);
        }
        break;

      case 'dash_end':
        break;
    }
  }

  return events;
}
