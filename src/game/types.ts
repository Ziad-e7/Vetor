/**
 * Shared types for the minimalist 2D platformer shooter & 10-map PeerJS arena.
 */
import type { CardId } from './cards';
import type { CosmeticMotionState, PlayerLoadout } from './cosmetics';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PlatformKind = 'floor' | 'wall' | 'ceiling' | 'platform' | 'cover';

export interface SolidSurface extends Rect {
  id: string;
  kind: PlatformKind;
  /** Optional alternate trim accent (secondary vs primary neon trim) */
  accentRole?: 'primary' | 'secondary';
}

export type MapId =
  | 'copper-foundry'
  | 'cyan-overpass'
  | 'velvet-arcade'
  | 'rust-silo'
  | 'moss-reactor'
  | 'amber-cathedral'
  | 'neon-docks'
  | 'static-lab'
  | 'sunset-quarry'
  | 'void-nexus';

export type AtmosphereKind =
  | 'embers'
  | 'neon_rain'
  | 'arcade_glints'
  | 'ash_updraft'
  | 'spores'
  | 'incense'
  | 'harbor_mist'
  | 'static_sparks'
  | 'canyon_dust'
  | 'void_motes';

export interface MapTheme {
  bg: string;
  vignetteTint: string;
  gridMinor: string;
  gridMajor: string;
  platformFill: string;
  coverFill: string;
  primaryNeon: string;
  secondaryAccent: string;
  moteColor: string;
  atmosphere: AtmosphereKind;
}

export type WeaponId =
  | 'heavy'
  | 'light'
  | 'fast'
  | 'shotgun'
  | 'railgun'
  | 'sawblade'
  | 'sticky'
  | 'boomerang'
  | 'vortex'
  | 'tesla'
  | 'pulse'
  | 'minigun'
  | 'laser'
  | 'harpoon'
  | 'mortar';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortLabel: string;
  accent: string;
  magSize: number;
  damage: number;
  fireInterval: number;
  reloadTime: number;
  spreadRad: number;
  recoilSpeed: number;
  knockbackSpeed: number;
  tracerWidth: number;
  tracerLife: number;
  shakeAmount: number;
  muzzleOffset: number;
  automatic: boolean;
  magWidth: number;
  magHeight: number;
  // Extended 15-weapon mechanics (all optional for backward compat)
  pellets?: number;
  projectileSpeed?: number;
  gravityScale?: number;
  bounces?: number;
  bulletRadius?: number;
  projectileLife?: number;
  chargeTime?: number;
  spinUpTime?: number;
  burstCount?: number;
  burstInterval?: number;
  reverseKnockback?: boolean;
  isHitscanBeam?: boolean;
  pierceWalls?: number;
  beamBounces?: number;
  chainRange?: number;
  isSawblade?: boolean;
  isSticky?: boolean;
  isBoomerang?: boolean;
  isVortexOrb?: boolean;
  isClusterMortar?: boolean;
  clusterSplitCount?: number;
  stickyFuse?: number;
  microSlow?: boolean;
  isHarpoon?: boolean;
}

export interface PedestalSpawn {
  id: string;
  x: number;
  y: number;
  weaponId: WeaponId;
}

export interface PedestalState {
  id: string;
  x: number;
  y: number;
  weaponId: WeaponId;
  available: boolean;
  respawnTimer: number;
  respawnDuration: number;
  pulsePhase: number;
}

export interface BotAnchor {
  id: string;
  x: number;
  y: number;
  patrolHalfWidth: number;
}

export interface BotState {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  hitFlashTimer: number;
  anchorX: number;
  anchorY: number;
  patrolHalfWidth: number;
  patrolDir: 1 | -1;
  patrolSpeed: number;
  grounded: boolean;
  scaleX: number;
  scaleY: number;
  bobPhase: number;
}

export interface ArenaDef {
  id: MapId;
  name: string;
  tagline: string;
  theme: MapTheme;
  width: number;
  height: number;
  spawn: Vec2;
  spawnP1: Vec2;
  spawnP2: Vec2;
  solids: SolidSurface[];
  pedestals: PedestalSpawn[];
  botAnchors: BotAnchor[];
}

export interface CameraState {
  x: number; // world center X
  y: number; // world center Y
  zoom: number; // multiplier on top of base fit scale
}

// --- Dynamic Arena Gimmick Types (10 Unique Signature Mechanics) ---

export interface MovingPlatformState extends Rect {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  speed: number; // cycles per second (radians/s)
  phase: number;
  vx: number;
  vy: number;
  accentRole: 'primary' | 'secondary';
}

export interface HazardPitState extends Rect {
  id: string;
  color: string;
}

export interface JumpPadState extends Rect {
  id: string;
  launchVy: number;
  bounceFlash: number; // 0..1 animation decay
}

export interface ConveyorBeltState extends Rect {
  id: string;
  solidId: string;
  pushSpeed: number; // signed horizontal speed px/s
}

export interface PortalNode {
  x: number;
  y: number;
  rx: number;
  ry: number;
  color: string;
  exitDirX: number;
}

export interface PortalPairState {
  id: string;
  a: PortalNode;
  b: PortalNode;
  flashA: number;
  flashB: number;
}

export interface WindTunnelState extends Rect {
  id: string;
  liftAccel: number;
  maxUpSpeed: number;
  bulletCurve: number;
}

export interface LowGravFieldState {
  id: string;
  cx: number;
  cy: number;
  radius: number;
  gravityScale: number; // e.g. 0.40 = 60% reduction
  knockbackBoost: number; // e.g. 1.45
}

export interface DestructibleBlockState extends Rect {
  id: string;
  solidId: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlash: number;
  accentRole: 'primary' | 'secondary';
}

export interface PhysicsCrateState extends Rect {
  id: string;
  vx: number;
  vy: number;
  grounded: boolean;
  hitFlash: number;
}

export interface ExplosiveBarrelState extends Rect {
  id: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  fuseTimer: number; // >0 when chain-reacting about to blow
  hitFlash: number;
  blastRadius: number;
}

export type LaserPhase = 'idle' | 'warning' | 'firing';

export interface LaserBeamState {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cycleOffset: number;
  idleDuration: number;
  warningDuration: number;
  fireDuration: number;
  phase: LaserPhase;
  phaseProgress: number; // 0..1 within current phase
  timer: number;
}

export type CrumblePhase = 'solid' | 'shaking' | 'broken';

export interface CrumblingPlatformState extends Rect {
  id: string;
  solidId: string;
  phase: CrumblePhase;
  timer: number;
  shakeDuration: number;
  respawnDuration: number;
  accentRole: 'primary' | 'secondary';
}

export interface PendulumState {
  id: string;
  pivotX: number;
  pivotY: number;
  length: number;
  blockW: number;
  blockH: number;
  angle: number; // radians from straight down
  angVel: number;
  hitFlash: number;
  // Computed world center of wrecking block
  bx: number;
  by: number;
  vx: number;
  vy: number;
}

export interface MapGimmicksState {
  mapId: MapId;
  time: number;
  movingPlatforms: MovingPlatformState[];
  hazardPits: HazardPitState[];
  jumpPads: JumpPadState[];
  conveyors: ConveyorBeltState[];
  portals: PortalPairState[];
  windTunnels: WindTunnelState[];
  lowGravFields: LowGravFieldState[];
  destructibles: DestructibleBlockState[];
  crates: PhysicsCrateState[];
  barrels: ExplosiveBarrelState[];
  lasers: LaserBeamState[];
  crumblers: CrumblingPlatformState[];
  pendulum: PendulumState | null;
  // IDs of static arena solids replaced dynamically by destructibles/crumblers
  replacedSolidIds: string[];
}

export interface GimmickSyncPayload {
  time: number;
  destructibles: Array<{ id: string; hp: number; alive: boolean }>;
  crates: Array<{ id: string; x: number; y: number; vx: number; vy: number }>;
  barrels: Array<{ id: string; hp: number; alive: boolean; fuseTimer: number }>;
  crumblers: Array<{ id: string; phase: CrumblePhase; timer: number }>;
  pendulum: { angle: number; angVel: number } | null;
}

export interface LightPulse {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  color: string;
  age: number;
  life: number;
  intensity: number;
}

export type GameMode = 'title' | 'playing' | 'paused';
export type MatchType = 'solo' | 'coop' | 'pvp';
export type DraftTarget = 'winner' | 'loser';
export type MatchPhase =
  | 'countdown'
  | 'live'
  | 'round_end'
  | 'draft'
  | 'wipe_out'
  | 'wipe_hold'
  | 'wipe_in'
  | 'match_over';

export interface MatchRoundState {
  enabled: boolean;
  roundsToWin: number;
  roundNumber: number;
  p1Wins: number;
  p2Wins: number;
  phase: MatchPhase;
  phaseTimer: number;
  countdownStep: number; // 3, 2, 1, or 0 for FIGHT!
  lastWinnerId: 'p1' | 'p2' | null;
  matchWinnerId: 'p1' | 'p2' | null;
  elimX: number;
  elimY: number;
  wipeProgress: number; // 0 = open, 1 = fully covered
  rematchRequestedByPeer: boolean;
  rematchSentByLocal: boolean;
  pipPulsePlayerId: 'p1' | 'p2' | null;
  // ROUNDS Card Draft state
  draftEnabled: boolean;
  draftTarget: DraftTarget;
  draftPickerId: 'p1' | 'p2' | null;
  draftChoices: CardId[];
  draftHoveredIndex: number | null;
  draftSelectedIndex: number | null;
  draftDeck: CardId[];
  p1Cards: CardId[];
  p2Cards: CardId[];
}

export type NetRole = 'offline' | 'host' | 'client';
export type LobbyView = 'main' | 'host' | 'join' | 'online_lobby' | 'customize';
export type ConnectionStatus = 'idle' | 'creating' | 'waiting' | 'connecting' | 'connected' | 'error';

export interface PhysicsConfig {
  playerWidth: number;
  playerHeight: number;

  maxRunSpeed: number;
  groundAccel: number;
  groundDecel: number;
  groundTurnAccel: number;
  airAccel: number;
  airDecel: number;
  apexSpeedBoost: number;

  gravityRise: number;
  gravityFall: number;
  apexGravityMultiplier: number;
  apexVelocityThreshold: number;
  maxFallSpeed: number;

  jumpVelocity: number;
  jumpCutMultiplier: number;
  jumpCutMinVelocity: number;
  coyoteTime: number;
  jumpBufferTime: number;
  cornerCorrectionPx: number;

  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  dashBufferTime: number;
  dashEndMomentumX: number;
  dashEndMomentumYUp: number;
  dashEndMaxFallY: number;

  airDrag: number;
  groundFriction: number;
  wallSlideMaxSpeed: number;
  wallSlideFriction: number;
  wallJumpVelX: number;
  wallJumpVelY: number;
  wallJumpLockTime: number;
  wallCoyoteTime: number;

  aimSmoothRate: number;
}

export interface PlayerInputFrame {
  moveX: number;
  moveY: number;
  jumpHeld: boolean;
  jumpPressed: boolean;
  jumpReleased: boolean;
  dashPressed: boolean;
  blockPressed: boolean;
  shootHeld: boolean;
  shootPressed: boolean;
  reloadPressed: boolean;
  pickupPressed: boolean;
  mouseWorld: Vec2;
  hasMouseMoved: boolean;
}

export interface PlayerState {
  id: 'p1' | 'p2';
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;

  facing: 1 | -1;
  grounded: boolean;
  onWall: -1 | 0 | 1;
  wallSliding?: boolean;
  wallSlideDir?: -1 | 0 | 1;
  wallCoyoteTimer?: number;
  lastWallDir?: -1 | 0 | 1;
  wallJumpLockTimer?: number;
  wallSlideSparkTimer?: number;
  isBraking?: boolean;

  coyoteTimer: number;
  jumpBufferTimer: number;
  isJumping: boolean;

  dashTimer: number;
  dashCooldownTimer: number;
  dashBufferTimer: number;
  dashDirX: number;
  dashDirY: number;
  ghostSpawnTimer: number;
  dashRechargeFlash: number;

  portalCooldownTimer?: number;
  inLowGrav?: boolean;

  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  hitFlashTimer: number;
  kills: number;
  deaths: number;

  weaponId: WeaponId | null;
  ammo: number;
  fireCooldownTimer: number;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  reloadStageTwoPlayed: boolean;
  muzzleFlashTimer: number;
  muzzleFlashAngle: number;
  muzzleFlashX: number;
  muzzleFlashY: number;
  nearbyPedestalId: string | null;
  // Special weapon charge / spin-up / burst runtime state
  railgunCharge?: number;
  minigunSpin?: number;
  burstShotsLeft?: number;
  burstTimer?: number;

  scaleX: number;
  scaleY: number;
  tiltAngle: number;
  walkDistance: number;
  stepTimer: number;
  breathPhase: number;

  aimAngle: number;
  targetAimAngle: number;
  aimRecoilKick: number;
  weaponAngle?: number;
  weaponAngVel?: number;
  weaponKickPos?: number;
  weaponKickVel?: number;

  // ROUNDS character, Block & stacked cards state
  cards: CardId[];
  blockTimer: number;
  blockCooldownTimer: number;
  blockCooldownMax: number;
  echoBlockTimer: number;
  empowered: boolean;
  dashCharges: number;
  dashChargesMax: number;
  airJumpsLeft: number;
  airJumpsMax: number;
  phoenixUsedThisRound: boolean;
  poisonTimer: number;
  poisonTickTimer: number;
  poisonDps: number;
  poisonAttackerId: 'p1' | 'p2' | null;
  slowTimer: number;
  blinkTimer: number;
  blinkActiveTimer: number;
  eyeWidenTimer: number;
  shieldChargeTimer: number;
  shieldChargeDirX: number;
  shieldChargeDirY: number;
  baseW: number;
  baseH: number;
  // Roguelike Ability runtime state
  aegisReady: boolean;
  aegisRechargeTimer: number;
  cloakTimer: number;
  hotSwapTimer: number;
  chaosPulseTimer: number;
  chaosSurgeTimer: number;
  chaosSurgeKind: 'speed' | 'firerate' | 'lowg' | null;
  // Customization ("Loadout / Drip") & ROUNDS polish state
  loadout: PlayerLoadout;
  cosmetics: CosmeticMotionState;
  squintAmount: number;
  deadEyesTimer: number;
}

export interface RemotePlayerTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  facing: 1 | -1;
  grounded: boolean;
  dashing: boolean;
  hp: number;
  alive: boolean;
  weaponId: WeaponId | null;
  ammo: number;
  reloading: boolean;
  kills: number;
  deaths: number;
  dashCooldownRatio: number;
  blocking: boolean;
  blockCooldownRatio: number;
  empowered: boolean;
  slowed: boolean;
  poisoned: boolean;
  aegisReady?: boolean;
  cloaked?: boolean;
  chaosSurgeKind?: 'speed' | 'firerate' | 'lowg' | null;
  loadout?: PlayerLoadout;
  lastReceivedAt: number;
}

export type PlayerEventType =
  | { type: 'jump'; x: number; y: number; fromCoyote: boolean }
  | { type: 'air_jump'; x: number; y: number }
  | { type: 'land'; x: number; y: number; impactSpeed: number }
  | { type: 'dash'; x: number; y: number; dirX: number; dirY: number }
  | { type: 'dash_end'; x: number; y: number }
  | { type: 'dash_ready'; x: number; y: number }
  | { type: 'step'; x: number; y: number; facing: 1 | -1 }
  | { type: 'wall_bump'; x: number; y: number; side: -1 | 1; impactSpeed: number }
  | { type: 'wall_slide'; x: number; y: number; side: -1 | 1 }
  | { type: 'wall_jump'; x: number; y: number; side: -1 | 1 }
  | { type: 'block'; x: number; y: number };

export interface Projectile {
  id: number;
  ownerId: 'p1' | 'p2';
  weaponId: WeaponId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  baseDamage: number;
  radius: number;
  baseRadius: number;
  knockback: number;
  color: string;
  age: number;
  life: number;
  distanceTraveled: number;
  bouncesLeft: number;
  wallPierceLeft: number;
  homingStrength: number;
  growStacks: number;
  explosiveStacks: number;
  poisonStacks: number;
  frostStacks: number;
  lifesteal: number;
  targetBounce: boolean;
  drillAmmo: boolean;
  timedDetonation: boolean;
  empowered: boolean;
  isRadarBolt: boolean;
  splitShotLeft?: number;
  gravityShot?: boolean;
  isGoldenFinale?: boolean;
  isMiniSplit?: boolean;
  // 15-weapon physics extensions
  gravityScale?: number;
  spinAngle?: number;
  isSawblade?: boolean;
  boomerangOwner?: 'p1' | 'p2';
  boomerangPhase?: 'out' | 'return';
  isVortexOrb?: boolean;
  reverseKnockback?: boolean;
  clusterSplitCount?: number;
  stickyFuseOverride?: number;
  microSlow?: boolean;
  isHarpoon?: boolean;
  originX?: number;
  originY?: number;
  // Sticky state for Timed Detonation / Sticky Launcher
  stuck: boolean;
  stickTimer: number;
  stuckTargetId: 'p1' | 'p2' | string | null;
  stuckOffsetX: number;
  stuckOffsetY: number;
  deflectedBy: Set<string>;
}

export interface BeamEffect {
  kind: 'railgun' | 'laser' | 'tesla' | 'harpoon_tether';
  points: Vec2[];
  color: string;
  width: number;
  age: number;
  life: number;
}

export interface ZoneEffect {
  id: number;
  kind: 'heal' | 'vortex';
  ownerId: 'p1' | 'p2';
  x: number;
  y: number;
  radius: number;
  age: number;
  life: number;
  color: string;
  tickTimer: number;
}

export interface TracerEffect {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Optional quadratic Bezier control point for curved wind-tunnel shots */
  cx?: number;
  cy?: number;
  width: number;
  color: string;
  age: number;
  life: number;
}

export interface EjectedMag {
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  color: string;
  age: number;
  life: number;
  bounced: boolean;
}

export interface ShellCasing {
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  color: string;
  age: number;
  life: number;
  bounced: boolean;
  settled: boolean;
}

export interface BodyShard {
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  color: string;
  accentColor: string;
  isVisor: boolean;
  age: number;
  life: number;
  settled: boolean;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  gravityScale: number;
  drag: number;
  color: string;
  alpha: number;
  shape: 'square' | 'diamond' | 'line' | 'ring';
  rotation: number;
  vRot: number;
}

export interface GhostFrame {
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  scaleX: number;
  scaleY: number;
  tiltAngle: number;
  aimAngle: number;
  facing: 1 | -1;
  color: string;
  age: number;
  life: number;
}

export interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

export interface HudState {
  mode: GameMode;
  matchType: MatchType;
  netRole: NetRole;
  muted: boolean;
  volume: number;
  mapId: MapId;
  mapName: string;
  mapPrimaryColor: string;
  autoRotate: boolean;
  weaponId: WeaponId | null;
  weaponName: string;
  ammo: number;
  magSize: number;
  reloading: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
  p1Kills: number;
  p2Kills: number;
  connectedPeer: boolean;
  roomCode: string;
  pingMs: number | null;
  peerDisconnectedNotice: boolean;
  onlineLobbyActive: boolean;
  localPlayerId: 'p1' | 'p2';
  matchEnabled: boolean;
  roundsToWin: number;
  roundNumber: number;
  p1Wins: number;
  p2Wins: number;
  matchPhase: MatchPhase;
  countdownStep: number;
  lastWinnerId: 'p1' | 'p2' | null;
  matchWinnerId: 'p1' | 'p2' | null;
  pipPulsePlayerId: 'p1' | 'p2' | null;
  wipeProgress: number;
  rematchRequestedByPeer: boolean;
  rematchSentByLocal: boolean;
  // ROUNDS Card Draft & Block HUD
  draftTarget: DraftTarget;
  draftPickerId: 'p1' | 'p2' | null;
  draftChoices: CardId[];
  draftHoveredIndex: number | null;
  draftSelectedIndex: number | null;
  p1Cards: CardId[];
  p2Cards: CardId[];
  blocking: boolean;
  blockCooldownRatio: number;
  empowered: boolean;
  draftSpectatorPreview?: boolean;
  aegisReady?: boolean;
  cloaked?: boolean;
  chaosSurgeKind?: 'speed' | 'firerate' | 'lowg' | null;
  // Loadout / Drip
  localLoadout?: PlayerLoadout;
  p1Loadout?: PlayerLoadout;
  p2Loadout?: PlayerLoadout;
  customizePreviewOpen?: boolean;
}

export interface EngineSnapshot {
  mode: GameMode;
  matchType: MatchType;
  netRole: NetRole;
  muted: boolean;
  volume: number;
  mapId: MapId;
  mapName: string;
  autoRotate: boolean;
  worldWidth: number;
  worldHeight: number;
  cameraX: number;
  cameraY: number;
  cameraZoom: number;
  playerX: number;
  playerY: number;
  playerVx: number;
  playerVy: number;
  grounded: boolean;
  dashing: boolean;
  dashCooldownRatio: number;
  hp: number;
  alive: boolean;
  weaponId: WeaponId | null;
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadProgress: number;
  nearbyPedestalId: string | null;
  p1Kills: number;
  p2Kills: number;
  aliveBots: number;
  botsTotal: number;
  aimAngleDeg: number;
  mouseWorldX: number;
  mouseWorldY: number;
  activeGhosts: number;
  activeParticles: number;
  activeTracers: number;
  activeMags: number;
  activeCasings: number;
  activeShards: number;
  activeProjectiles: number;
  activeZones: number;
  wallSliding: boolean;
  blocking: boolean;
  blockCooldownRatio: number;
  empowered: boolean;
  p1Cards: CardId[];
  p2Cards: CardId[];
  draftChoices: CardId[];
  draftPickerId: 'p1' | 'p2' | null;
  gimmickSummary: {
    movingPlatforms: number;
    hazardPits: number;
    jumpPads: number;
    conveyors: number;
    portals: number;
    windTunnels: number;
    lowGravFields: number;
    intactDestructibles: number;
    crates: number;
    aliveBarrels: number;
    firingLasers: number;
    intactCrumblers: number;
    pendulumAngleDeg: number | null;
    inLowGrav: boolean;
  };
  matchState: {
    enabled: boolean;
    phase: MatchPhase;
    roundNumber: number;
    p1Wins: number;
    p2Wins: number;
    countdownStep: number;
    lastWinnerId: 'p1' | 'p2' | null;
    matchWinnerId: 'p1' | 'p2' | null;
  };
}

export type NetMessage =
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number }
  | {
      type: 'hello';
      matchType: MatchType;
      mapId: MapId;
      autoRotate: boolean;
      draftTarget?: DraftTarget;
      inLobby?: boolean;
      loadout?: PlayerLoadout;
    }
  | {
      type: 'lobby_settings';
      matchType: MatchType;
      mapId: MapId;
      autoRotate: boolean;
      draftTarget: DraftTarget;
    }
  | {
      type: 'start_match';
      matchType: MatchType;
      mapId: MapId;
      autoRotate: boolean;
      draftTarget: DraftTarget;
    }
  | { type: 'loadout'; playerId: 'p1' | 'p2'; loadout: PlayerLoadout }
  | { type: 'match_type'; matchType: MatchType }
  | { type: 'map_change'; mapId: MapId; autoRotate: boolean; restart?: boolean }
  | {
      type: 'player_state';
      id: 'p1' | 'p2';
      seq?: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      aimAngle: number;
      facing: 1 | -1;
      grounded: boolean;
      dashing: boolean;
      hp: number;
      alive: boolean;
      weaponId: WeaponId | null;
      ammo: number;
      reloading: boolean;
      kills: number;
      deaths: number;
      dashCooldownRatio: number;
      blocking?: boolean;
      blockCooldownRatio?: number;
      empowered?: boolean;
      slowed?: boolean;
      poisoned?: boolean;
      aegisReady?: boolean;
      cloaked?: boolean;
      chaosSurgeKind?: 'speed' | 'firerate' | 'lowg' | null;
      loadout?: PlayerLoadout;
    }
  | {
      type: 'shoot';
      id: 'p1' | 'p2';
      weaponId: WeaponId;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx?: number;
      cy?: number;
      angle: number;
      hitSurface: boolean;
      hitNormalX: number;
      hitNormalY: number;
      extraSegments?: Array<{ x1: number; y1: number; x2: number; y2: number; cx?: number; cy?: number }>;
      ricochetPoint?: { x: number; y: number; normalX: number; normalY: number };
      parentVx?: number;
      parentVy?: number;
    }
  | {
      type: 'damage_player';
      targetId: 'p1' | 'p2';
      attackerId: 'p1' | 'p2';
      damage: number;
      dirX: number;
      dirY: number;
      knockback: number;
    }
  | {
      type: 'bot_damage';
      botId: string;
      attackerId: 'p1' | 'p2';
      damage: number;
      dirX: number;
      dirY: number;
      knockback: number;
    }
  | {
      type: 'pickup';
      pedestalId: string;
      playerId: 'p1' | 'p2';
      weaponId: WeaponId;
    }
  | {
      type: 'pickup_request';
      pedestalId: string;
      playerId: 'p1' | 'p2';
    }
  | {
      type: 'pickup_confirm';
      pedestalId: string;
      playerId: 'p1' | 'p2';
      weaponId: WeaponId;
      respawnTimer: number;
    }
  | {
      type: 'projectiles_sync';
      projectiles: Array<{
        id: number;
        ownerId: 'p1' | 'p2';
        weaponId: WeaponId;
        x: number;
        y: number;
        vx: number;
        vy: number;
        radius: number;
        color: string;
        isSawblade?: boolean;
        boomerangOwner?: 'p1' | 'p2';
        boomerangPhase?: 'out' | 'return';
        isVortexOrb?: boolean;
      }>;
    }
  | {
      type: 'reload';
      playerId: 'p1' | 'p2';
      weaponId: WeaponId;
    }
  | {
      type: 'dash';
      playerId: 'p1' | 'p2';
      x: number;
      y: number;
      dirX: number;
      dirY: number;
    }
  | {
      type: 'gimmick_hit';
      kind: 'destructible' | 'crate' | 'barrel' | 'pendulum';
      id: string;
      damage: number;
      dirX: number;
      dirY: number;
      hitX: number;
      hitY: number;
      impulse: number;
    }
  | {
      type: 'gimmick_event';
      kind: 'barrel_explode' | 'block_shatter' | 'portal_warp' | 'jump_pad';
      x: number;
      y: number;
      color?: string;
    }
  | {
      type: 'gimmicks_sync';
      payload: GimmickSyncPayload;
    }
  | {
      type: 'bots_sync';
      bots: Array<{
        id: string;
        x: number;
        y: number;
        vx: number;
        vy: number;
        hp: number;
        alive: boolean;
        respawnTimer: number;
        hitFlashTimer: number;
        patrolDir: 1 | -1;
      }>;
    }
  | {
      type: 'pedestals_sync';
      pedestals: Array<{
        id: string;
        weaponId: WeaponId;
        available: boolean;
        respawnTimer: number;
      }>;
    }
  | { type: 'reset_match'; mapId: MapId }
  | {
      type: 'player_eliminated';
      victimId: 'p1' | 'p2';
      x: number;
      y: number;
      vx?: number;
      vy?: number;
      dirX?: number;
      dirY?: number;
    }
  | {
      type: 'round_end';
      roundNumber: number;
      winnerId: 'p1' | 'p2';
      p1Wins: number;
      p2Wins: number;
      elimX: number;
      elimY: number;
      isMatchOver: boolean;
    }
  | {
      type: 'round_wipe';
      nextMapId: MapId;
      roundNumber: number;
      p1Wins: number;
      p2Wins: number;
    }
  | {
      type: 'countdown_sync';
      step: number;
      roundNumber: number;
    }
  | { type: 'rematch_request' }
  | { type: 'rematch'; mapId: MapId }
  | { type: 'draft_target'; target: DraftTarget }
  | {
      type: 'draft_start';
      pickerId: 'p1' | 'p2';
      choices: CardId[];
      draftTarget: DraftTarget;
    }
  | { type: 'draft_hover'; index: number | null }
  | { type: 'draft_pick'; pickerId: 'p1' | 'p2'; index: number; cardId: CardId }
  | {
      type: 'block';
      playerId: 'p1' | 'p2';
      x: number;
      y: number;
      isEcho?: boolean;
      shockwave?: boolean;
      chargeDirX?: number;
      chargeDirY?: number;
    }
  | {
      type: 'zone_spawn';
      kind: 'heal' | 'vortex';
      ownerId: 'p1' | 'p2';
      x: number;
      y: number;
      radius: number;
      life: number;
      color: string;
    }
  | {
      type: 'projectile_spawn';
      ownerId: 'p1' | 'p2';
      weaponId: WeaponId;
      x: number;
      y: number;
      vx: number;
      vy: number;
      damage: number;
      radius: number;
      knockback: number;
      color: string;
      bouncesLeft: number;
      wallPierceLeft: number;
      homingStrength: number;
      growStacks: number;
      explosiveStacks: number;
      poisonStacks: number;
      frostStacks: number;
      lifesteal: number;
      targetBounce: boolean;
      drillAmmo: boolean;
      timedDetonation: boolean;
      empowered: boolean;
      isRadarBolt: boolean;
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
      life: number;
    }
  | {
      type: 'beam_fire';
      weaponId: WeaponId;
      kind: 'railgun' | 'laser' | 'tesla' | 'harpoon_tether';
      points: Vec2[];
      color: string;
      width: number;
      life: number;
    }
  | {
      type: 'phoenix_revive';
      playerId: 'p1' | 'p2';
      x: number;
      y: number;
      hp: number;
    }
  | {
      type: 'status_apply';
      targetId: 'p1' | 'p2';
      attackerId: 'p1' | 'p2';
      poisonStacks?: number;
      frostStacks?: number;
    }
  | {
      type: 'aegis_break';
      playerId: 'p1' | 'p2';
      x: number;
      y: number;
    }
  | {
      type: 'blink_dash';
      playerId: 'p1' | 'p2';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    };
