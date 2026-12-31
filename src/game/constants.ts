import type { PhysicsConfig } from './types';

/**
 * Minimalist dark arena core palette tokens.
 * Map-specific backgrounds, grid tints, and gloomy neon trims come from `src/game/maps.ts`.
 */
export const PALETTE = {
  bg: '#111116',
  gridMinor: 'rgba(255, 255, 255, 0.03)',
  gridMajor: 'rgba(255, 255, 255, 0.065)',
  gridCross: 'rgba(255, 255, 255, 0.11)',

  platformFill: '#1b1b24',
  platformFillDeep: '#16161e',
  coverFill: '#1f1f2b',
  platformTopHighlight: '#272735',
  platformBorder: 'rgba(220, 226, 242, 0.22)',
  platformTopEdge: 'rgba(235, 240, 252, 0.44)',
  coverBorder: 'rgba(220, 226, 242, 0.3)',
  platformNotch: 'rgba(220, 226, 242, 0.14)',

  player1: '#f5f6fa',
  player1Rim: '#cbd5e1',
  player2: '#22d3ee',
  player2Rim: '#a5f3fc',
  bot: '#fb7185',
  botRim: '#fda4af',
  visor: '#111116',

  weaponHeavy: '#fbbf24',
  weaponLight: '#e2e8f0',
  weaponFast: '#67e8f9',
  weaponDark: '#334155',

  aimArc: 'rgba(245, 246, 250, 0.22)',
  dashBarTrack: 'rgba(255, 255, 255, 0.14)',
  dashBarFill: '#7dd3fc',
  dashBarReady: '#f5f6fa',

  dust: '#cbd5e1',
  dustBright: '#f1f5f9',
  dashParticle: '#bae6fd',
  spark: '#fef08a',

  crosshair: '#f5f6fa',
  crosshairShadow: 'rgba(17, 17, 22, 0.88)',
  crosshairDash: '#7dd3fc',
  crosshairReload: '#fbbf24',
} as const;

/** Spacious world dimensions for flanking, dash chains, and strategic knockback. */
export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 950;

export const PHYSICS: PhysicsConfig = {
  playerWidth: 26,
  playerHeight: 40,

  maxRunSpeed: 435,
  groundAccel: 4050,
  groundDecel: 3650,
  groundTurnAccel: 5600,
  airAccel: 2750,
  airDecel: 1250,
  apexSpeedBoost: 1.09,

  gravityRise: 2300,
  gravityFall: 3150,
  apexGravityMultiplier: 0.62,
  apexVelocityThreshold: 95,
  maxFallSpeed: 1080,

  jumpVelocity: 880,
  jumpCutMultiplier: 0.44,
  jumpCutMinVelocity: -170,
  coyoteTime: 0.105,
  jumpBufferTime: 0.125,
  cornerCorrectionPx: 9,

  dashSpeed: 1010,
  dashDuration: 0.16,
  dashCooldown: 0.56,
  dashBufferTime: 0.09,
  dashEndMomentumX: 0.58,
  dashEndMomentumYUp: 0.46,
  dashEndMaxFallY: 220,

  airDrag: 1.15,
  groundFriction: 9.5,
  wallSlideMaxSpeed: 155,
  wallSlideFriction: 1950,
  wallJumpVelX: 430,
  wallJumpVelY: 830,
  wallJumpLockTime: 0.11,
  wallCoyoteTime: 0.115,

  aimSmoothRate: 30,
};

export const PLAYER_MAX_HP = 100;
export const PLAYER_RESPAWN_TIME = 1.65;
export const BOT_MAX_HP = 100;
export const BOT_WIDTH = 28;
export const BOT_HEIGHT = 38;
export const BOT_RESPAWN_TIME = 2.2;
export const PEDESTAL_RESPAWN_TIME = 4.0;
export const PEDESTAL_PICKUP_RADIUS = 56;

// ROUNDS Block & Diegetic Combat Constants
export const BLOCK_DURATION = 0.35;
export const BLOCK_BASE_COOLDOWN = 3.5;
export const BLOCK_RADIUS = 44;
export const BLOCK_SHOCKWAVE_RADIUS = 132;
export const BLOCK_ECHO_DELAY = 0.8;
export const HEAL_FIELD_DURATION = 2.0;
export const HEAL_FIELD_RADIUS = 88;
export const VORTEX_DURATION = 1.5;
export const VORTEX_RADIUS = 230;
export const TIMED_BOMB_DELAY = 0.8;
export const EXPLOSION_RADIUS = 76;
export const POISON_DURATION = 2.5;
export const FROST_SLOW_DURATION = 1.5;
export const FROST_SLOW_MULT = 0.6;
export const AEGIS_RECHARGE_TIME = 6.0;
export const CLOAK_DURATION = 1.5;
export const HOT_SWAP_DURATION = 2.5;
export const CHAOS_INTERVAL = 4.0;
export const CHAOS_DURATION = 2.0;
export const GRAVITY_SHOT_DURATION = 1.0;
export const GRAVITY_SHOT_RADIUS = 175;
export const BLINK_DASH_DISTANCE = 200;
export const DASH_DEFLECT_RADIUS = 96;
export const RELOAD_SHOCKWAVE_RADIUS = 115;

export const PARTICLE_POOL_SIZE = 240;
export const GHOST_POOL_SIZE = 24;
export const TRACER_POOL_SIZE = 48;
export const MAG_POOL_SIZE = 16;
export const CASING_POOL_SIZE = 48;
export const SHARD_POOL_SIZE = 48;
export const PROJECTILE_POOL_SIZE = 96;
export const AMBIENT_MOTE_COUNT = 38;
export const GHOST_SPAWN_INTERVAL = 0.022;
export const GHOST_LIFETIME = 0.24;
export const MAX_DT = 0.05;
