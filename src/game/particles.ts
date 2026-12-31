import {
  AMBIENT_MOTE_COUNT,
  CASING_POOL_SIZE,
  GHOST_LIFETIME,
  GHOST_POOL_SIZE,
  MAG_POOL_SIZE,
  PALETTE,
  PARTICLE_POOL_SIZE,
  SHARD_POOL_SIZE,
  TRACER_POOL_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { getColorDef } from './cosmetics';
import type {
  AmbientMote,
  AtmosphereKind,
  BodyShard,
  EjectedMag,
  GhostFrame,
  LightPulse,
  MapGimmicksState,
  Particle,
  PlayerState,
  ShellCasing,
  SolidSurface,
  TracerEffect,
  WeaponId,
} from './types';

const LIGHT_POOL_SIZE = 12;

/**
 * Zero-GC fixed-capacity pools for particles, dash afterimages, bullet tracers,
 * gravity-affected bouncing magazines, dynamic glow lights, and map-specific ambient particles.
 */
export class EffectsPool {
  public readonly particles: Particle[];
  public readonly ghosts: GhostFrame[];
  public readonly tracers: TracerEffect[];
  public readonly mags: EjectedMag[];
  public readonly casings: ShellCasing[];
  public readonly shards: BodyShard[];
  public readonly lights: LightPulse[];
  public readonly motes: AmbientMote[];

  private particleCursor = 0;
  private ghostCursor = 0;
  private tracerCursor = 0;
  private magCursor = 0;
  private casingCursor = 0;
  private shardCursor = 0;
  private lightCursor = 0;
  public onCasingBounce?: (x: number, y: number, impactSpeed: number) => void;

  constructor() {
    this.particles = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      age: 0,
      life: 0.3,
      gravityScale: 0,
      drag: 0,
      color: PALETTE.dust,
      alpha: 1,
      shape: 'square',
      rotation: 0,
      vRot: 0,
    }));

    this.ghosts = Array.from({ length: GHOST_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      w: 26,
      h: 40,
      scaleX: 1,
      scaleY: 1,
      tiltAngle: 0,
      aimAngle: 0,
      facing: 1,
      color: PALETTE.dashParticle,
      age: 0,
      life: GHOST_LIFETIME,
    }));

    this.tracers = Array.from({ length: TRACER_POOL_SIZE }, () => ({
      active: false,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      width: 2,
      color: PALETTE.player1,
      age: 0,
      life: 0.14,
    }));

    this.mags = Array.from({ length: MAG_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      w: 4,
      h: 8,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      color: PALETTE.weaponLight,
      age: 0,
      life: 2.0,
      bounced: false,
    }));

    this.casings = Array.from({ length: CASING_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      w: 5,
      h: 2.2,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      color: '#fbbf24',
      age: 0,
      life: 3.4,
      bounced: false,
      settled: false,
    }));

    this.shards = Array.from({ length: SHARD_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      color: PALETTE.player1,
      accentColor: PALETTE.visor,
      isVisor: false,
      age: 0,
      life: 3.6,
      settled: false,
    }));

    this.lights = Array.from({ length: LIGHT_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 90,
      color: '#f5f6fa',
      age: 0,
      life: 0.12,
      intensity: 0.25,
    }));

    this.motes = Array.from({ length: AMBIENT_MOTE_COUNT + 10 }, (_, i) => {
      const r1 = ((i * 9301 + 49297) % 233280) / 233280;
      const r2 = ((i * 4231 + 17321) % 233280) / 233280;
      const r3 = ((i * 7919 + 3313) % 233280) / 233280;
      return {
        x: 48 + r1 * (WORLD_WIDTH - 96),
        y: 40 + r2 * (WORLD_HEIGHT - 120),
        vx: (r3 - 0.5) * 14,
        vy: -5 - r1 * 8,
        size: 1.5 + r2 * 2,
        alpha: 0.1 + r3 * 0.15,
        phase: r1 * Math.PI * 2,
      };
    });
  }

  public clearDynamic(): void {
    for (let i = 0; i < this.particles.length; i++) this.particles[i].active = false;
    for (let i = 0; i < this.ghosts.length; i++) this.ghosts[i].active = false;
    for (let i = 0; i < this.tracers.length; i++) this.tracers[i].active = false;
    for (let i = 0; i < this.mags.length; i++) this.mags[i].active = false;
    for (let i = 0; i < this.casings.length; i++) this.casings[i].active = false;
    for (let i = 0; i < this.shards.length; i++) this.shards[i].active = false;
    for (let i = 0; i < this.lights.length; i++) this.lights[i].active = false;
  }

  public spawnLightPulse(
    x: number,
    y: number,
    radius: number,
    color: string,
    life = 0.14,
    intensity = 0.22
  ): void {
    const l = this.lights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    l.active = true;
    l.x = x;
    l.y = y;
    l.radius = radius;
    l.color = color;
    l.age = 0;
    l.life = life;
    l.intensity = intensity;
  }

  private allocParticle(): Particle {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.active = true;
    p.age = 0;
    return p;
  }

  public spawnGhost(player: PlayerState, life: number = GHOST_LIFETIME): void {
    const g = this.ghosts[this.ghostCursor];
    this.ghostCursor = (this.ghostCursor + 1) % this.ghosts.length;
    g.active = true;
    g.x = player.x;
    g.y = player.y;
    g.w = player.w;
    g.h = player.h;
    g.scaleX = player.scaleX;
    g.scaleY = player.scaleY;
    g.tiltAngle = player.tiltAngle;
    g.aimAngle = player.aimAngle;
    g.facing = player.facing;
    g.color = getColorDef(player.loadout?.colorId).dashTint;
    g.age = 0;
    g.life = life;
  }

  public spawnTracer(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
    color: string,
    life: number,
    cx?: number,
    cy?: number
  ): void {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    t.active = true;
    t.x1 = x1;
    t.y1 = y1;
    t.x2 = x2;
    t.y2 = y2;
    t.cx = cx;
    t.cy = cy;
    t.width = width;
    t.color = color;
    t.age = 0;
    t.life = life;
  }

  public spawnEjectedMag(
    x: number,
    y: number,
    w: number,
    h: number,
    facing: 1 | -1,
    color: string,
    parentVx = 0,
    parentVy = 0
  ): void {
    const m = this.mags[this.magCursor];
    this.magCursor = (this.magCursor + 1) % this.mags.length;
    m.active = true;
    m.x = x;
    m.y = y;
    m.w = w;
    m.h = h;
    m.vx = parentVx * 0.55 - facing * (45 + Math.random() * 55);
    m.vy = parentVy * 0.45 - 140 - Math.random() * 70;
    m.rotation = Math.random() * 0.5;
    m.vRot = -facing * (8 + Math.random() * 8);
    m.color = color;
    m.age = 0;
    m.life = 2.6;
    m.bounced = false;
  }

  /**
   * Ejects a physical spinning brass/neon shell casing inheriting player velocity.
   */
  public spawnShellCasing(
    x: number,
    y: number,
    aimAngle: number,
    facing: 1 | -1,
    parentVx: number,
    parentVy: number,
    weaponId: WeaponId,
    color: string
  ): void {
    const c = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;
    c.active = true;
    c.x = x;
    c.y = y;
    const isShell = weaponId === 'shotgun' || weaponId === 'mortar' || weaponId === 'sticky';
    const isHeavy = weaponId === 'heavy' || weaponId === 'minigun';
    c.w = isShell ? 7.2 : isHeavy ? 6.5 : weaponId === 'light' || weaponId === 'pulse' ? 4.8 : 3.8;
    c.h = isShell ? 3.5 : isHeavy ? 2.8 : 2.1;
    // Eject backward and slightly upward perpendicular to barrel axis
    const backX = -Math.cos(aimAngle);
    const backY = -Math.sin(aimAngle);
    const upX = -backY * facing;
    const upY = backX * facing;
    const speed = isHeavy ? 145 : weaponId === 'light' ? 130 : 165;
    c.vx = parentVx * 0.58 + backX * speed * (0.4 + Math.random() * 0.25) + upX * (35 + Math.random() * 35);
    c.vy = parentVy * 0.48 + backY * speed * 0.28 - (140 + Math.random() * 90);
    c.rotation = aimAngle + (Math.random() - 0.5) * 0.5;
    c.vRot = -facing * (12 + Math.random() * 14);
    c.color =
      weaponId === 'shotgun'
        ? '#ef4444'
        : isHeavy
          ? '#fbbf24'
          : weaponId === 'fast'
            ? '#67e8f9'
            : color;
    c.age = 0;
    c.life = 3.6;
    c.bounced = false;
    c.settled = false;
  }

  /**
   * Shatters an eliminated geometric body into 6 physical tumbling segments/shards
   * inheriting the body's velocity and the killing bullet's directional impulse.
   */
  public spawnBodyShatter(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    parentVx: number,
    parentVy: number,
    hitDirX: number,
    hitDirY: number,
    impulse = 420,
    accentColor = PALETTE.visor
  ): void {
    const pieces = [
      // Head / visor cap
      { ox: w * 0.5, oy: h * 0.16, pw: w * 0.88, ph: h * 0.26, visor: true, lift: -135 },
      // Upper left torso
      { ox: w * 0.28, oy: h * 0.46, pw: w * 0.46, ph: h * 0.34, visor: false, lift: -70 },
      // Upper right torso
      { ox: w * 0.72, oy: h * 0.46, pw: w * 0.46, ph: h * 0.34, visor: false, lift: -85 },
      // Core plate
      { ox: w * 0.5, oy: h * 0.62, pw: w * 0.52, ph: h * 0.22, visor: false, lift: -45 },
      // Left leg
      { ox: w * 0.28, oy: h * 0.86, pw: w * 0.4, ph: h * 0.28, visor: false, lift: -30 },
      // Right leg
      { ox: w * 0.72, oy: h * 0.86, pw: w * 0.4, ph: h * 0.28, visor: false, lift: -40 },
    ];

    const bulletScale = impulse * 0.55;
    for (let i = 0; i < pieces.length; i++) {
      const spec = pieces[i];
      const sh = this.shards[this.shardCursor];
      this.shardCursor = (this.shardCursor + 1) % this.shards.length;
      const spreadX = (spec.ox - w * 0.5) * 9 + (Math.random() - 0.5) * 140;
      const spreadY = (Math.random() - 0.5) * 110;
      sh.active = true;
      sh.x = x + spec.ox;
      sh.y = y + spec.oy;
      sh.w = spec.pw;
      sh.h = spec.ph;
      sh.vx = parentVx * 0.65 + hitDirX * bulletScale * (0.75 + Math.random() * 0.45) + spreadX;
      sh.vy = parentVy * 0.55 + hitDirY * bulletScale * 0.5 + spec.lift + spreadY;
      sh.rotation = (Math.random() - 0.5) * 0.35;
      sh.vRot = (Math.sign(hitDirX || (i % 2 === 0 ? 1 : -1)) * (6 + Math.random() * 11));
      sh.color = color;
      sh.accentColor = accentColor;
      sh.isVisor = spec.visor;
      sh.age = 0;
      sh.life = 3.8;
      sh.settled = false;
    }
  }

  /**
   * Applies radial physical shockwave impulse to nearby shell casings, ejected mags,
   * body shatter shards, and loose ambient burst particles.
   */
  public applyRadialImpulse(x: number, y: number, radius: number, strength: number): void {
    const rSq = radius * radius;

    const pushBody = (b: { active: boolean; x: number; y: number; vx: number; vy: number; vRot: number; settled?: boolean }, mult: number) => {
      if (!b.active) return;
      const dx = b.x - x;
      const dy = b.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq || dSq < 0.01) return;
      const d = Math.sqrt(dSq);
      const falloff = 1 - d / radius;
      const force = strength * falloff * mult;
      b.vx += (dx / d) * force;
      b.vy += (dy / d) * force - force * 0.38;
      b.vRot += (dx >= 0 ? 1 : -1) * falloff * 14;
      if ('settled' in b) b.settled = false;
    };

    for (let i = 0; i < this.casings.length; i++) pushBody(this.casings[i], 1.15);
    for (let i = 0; i < this.mags.length; i++) pushBody(this.mags[i], 0.85);
    for (let i = 0; i < this.shards.length; i++) pushBody(this.shards[i], 0.95);

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active || p.shape === 'ring') continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq || dSq < 0.01) continue;
      const d = Math.sqrt(dSq);
      const falloff = 1 - d / radius;
      const force = strength * falloff * 0.65;
      p.vx += (dx / d) * force;
      p.vy += (dy / d) * force - force * 0.15;
    }
  }

  public spawnHitSparks(
    x: number,
    y: number,
    normalX: number,
    normalY: number,
    color: string,
    count = 8
  ): void {
    const baseAngle = Math.atan2(normalY, normalX);
    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      const spread = (Math.random() - 0.5) * 1.4;
      const angle = baseAngle + spread;
      const speed = 110 + Math.random() * 290;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 20;
      p.size = i % 2 === 0 ? 3.2 : 2.1 + Math.random() * 1.5;
      p.life = 0.14 + Math.random() * 0.16;
      p.gravityScale = 0.35;
      p.drag = 5.2;
      p.color = i % 3 === 0 ? PALETTE.spark : color;
      p.alpha = 0.92;
      p.shape = i % 2 === 0 ? 'line' : 'diamond';
      p.rotation = angle;
      p.vRot = i % 2 === 0 ? 0 : (Math.random() - 0.5) * 10;
    }
  }

  public spawnKillBurst(x: number, y: number, color: string): void {
    for (let i = 0; i < 20; i++) {
      const p = this.allocParticle();
      const angle = (i / 20) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const speed = 110 + Math.random() * 310;
      p.x = x + (Math.random() - 0.5) * 12;
      p.y = y + (Math.random() - 0.5) * 16;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 45;
      p.size = 3 + Math.random() * 4.5;
      p.life = 0.32 + Math.random() * 0.28;
      p.gravityScale = 0.55;
      p.drag = 3.2;
      p.color = i % 4 === 0 ? '#ffffff' : color;
      p.alpha = 0.96;
      p.shape = i % 3 === 0 ? 'diamond' : 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 14;
    }
  }

  public spawnPickupBurst(x: number, y: number, color: string): void {
    for (let i = 0; i < 10; i++) {
      const p = this.allocParticle();
      const angle = (i / 10) * Math.PI * 2;
      const speed = 65 + Math.random() * 90;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 25;
      p.size = 2.6 + Math.random() * 2;
      p.life = 0.22 + Math.random() * 0.14;
      p.gravityScale = 0.1;
      p.drag = 5.5;
      p.color = color;
      p.alpha = 0.88;
      p.shape = 'diamond';
      p.rotation = angle;
      p.vRot = 6;
    }
  }

  public spawnJumpDust(x: number, y: number, fromCoyote: boolean): void {
    const count = fromCoyote ? 8 : 6;
    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      const spread = (i / (count - 1) - 0.5) * 2;
      p.x = x + spread * 9;
      p.y = y - 1;
      p.vx = spread * (70 + Math.random() * 85);
      p.vy = -20 - Math.random() * 75;
      p.size = 2.8 + Math.random() * 2.8;
      p.life = 0.24 + Math.random() * 0.16;
      p.gravityScale = 0.18;
      p.drag = 4.5;
      p.color = fromCoyote && i % 2 === 0 ? PALETTE.dashParticle : PALETTE.dust;
      p.alpha = 0.72;
      p.shape = 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 8;
    }
  }

  public spawnLandDust(x: number, y: number, impactSpeed: number): void {
    const intensity = Math.min(1.35, Math.max(0.22, impactSpeed / 880));
    const count = Math.round(5 + intensity * 12);
    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      const side = i % 2 === 0 ? 1 : -1;
      p.x = x + side * (2 + Math.random() * (11 + 8 * intensity));
      p.y = y - 1.5;
      p.vx = side * (68 + Math.random() * 215 * intensity);
      p.vy = -(22 + Math.random() * 98 * intensity);
      p.size = 2.5 + Math.random() * (3.6 * intensity + 1);
      p.life = 0.22 + Math.random() * 0.24;
      p.gravityScale = 0.32;
      p.drag = 4.9;
      p.color = Math.random() > 0.35 ? PALETTE.dust : PALETTE.dustBright;
      p.alpha = Math.min(0.95, 0.55 + intensity * 0.32);
      p.shape = Math.random() > 0.3 ? 'square' : 'diamond';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 10;
    }
  }

  public spawnWallSlideSparks(x: number, y: number, side: -1 | 1): void {
    for (let i = 0; i < 2; i++) {
      const p = this.allocParticle();
      p.x = x;
      p.y = y + (Math.random() - 0.5) * 6;
      p.vx = -side * (28 + Math.random() * 62);
      p.vy = -55 - Math.random() * 65;
      p.size = 2.0 + Math.random() * 1.6;
      p.life = 0.14 + Math.random() * 0.12;
      p.gravityScale = 0.45;
      p.drag = 4.5;
      p.color = i === 0 ? PALETTE.spark : PALETTE.dustBright;
      p.alpha = 0.85;
      p.shape = i === 0 ? 'line' : 'square';
      p.rotation = Math.atan2(p.vy, p.vx);
      p.vRot = 4;
    }
  }

  public spawnWallJumpBurst(x: number, y: number, side: -1 | 1): void {
    for (let i = 0; i < 9; i++) {
      const p = this.allocParticle();
      const spreadY = (Math.random() - 0.5) * 130;
      p.x = x - side * 1.5;
      p.y = y + (Math.random() - 0.5) * 18;
      p.vx = -side * (75 + Math.random() * 165);
      p.vy = spreadY - 45;
      p.size = 2.4 + Math.random() * 2.8;
      p.life = 0.22 + Math.random() * 0.16;
      p.gravityScale = 0.25;
      p.drag = 5.0;
      p.color = i % 3 === 0 ? PALETTE.dashParticle : PALETTE.dustBright;
      p.alpha = 0.82;
      p.shape = i % 2 === 0 ? 'diamond' : 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 10;
    }
  }

  public spawnRicochetSparks(x: number, y: number, normalX: number, normalY: number): void {
    const baseAngle = Math.atan2(normalY, normalX);
    for (let i = 0; i < 10; i++) {
      const p = this.allocParticle();
      const angle = baseAngle + (Math.random() - 0.5) * 1.7;
      const speed = 160 + Math.random() * 340;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = i % 2 === 0 ? 3.5 : 2.2;
      p.life = 0.16 + Math.random() * 0.16;
      p.gravityScale = 0.28;
      p.drag = 5.0;
      p.color = i % 2 === 0 ? '#fef08a' : '#ffffff';
      p.alpha = 0.96;
      p.shape = i % 3 === 0 ? 'diamond' : 'line';
      p.rotation = angle;
      p.vRot = 0;
    }
  }

  public spawnStepDust(x: number, y: number, facing: 1 | -1): void {
    for (let i = 0; i < 3; i++) {
      const p = this.allocParticle();
      p.x = x - facing * (5 + Math.random() * 6);
      p.y = y - 1.5;
      p.vx = -facing * (28 + Math.random() * 48);
      p.vy = -18 - Math.random() * 42;
      p.size = 2.2 + Math.random() * 2;
      p.life = 0.18 + Math.random() * 0.12;
      p.gravityScale = 0.16;
      p.drag = 5.5;
      p.color = PALETTE.dust;
      p.alpha = 0.45;
      p.shape = 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 6;
    }
  }

  public spawnWallBump(x: number, y: number, side: -1 | 1, impactSpeed: number): void {
    const intensity = Math.min(1, impactSpeed / 700);
    const count = Math.round(4 + intensity * 6);
    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      p.x = x - side * 2;
      p.y = y + (Math.random() - 0.5) * 20;
      p.vx = -side * (40 + Math.random() * 140 * intensity);
      p.vy = (Math.random() - 0.5) * 120;
      p.size = 2.5 + Math.random() * 2.5;
      p.life = 0.18 + Math.random() * 0.16;
      p.gravityScale = 0.2;
      p.drag = 6;
      p.color = PALETTE.dustBright;
      p.alpha = 0.65;
      p.shape = 'diamond';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 9;
    }
  }

  public spawnDashBurst(x: number, y: number, dirX: number, dirY: number, accent?: string): void {
    const baseAngle = Math.atan2(-dirY, -dirX);
    for (let i = 0; i < 16; i++) {
      const p = this.allocParticle();
      const spread = (Math.random() - 0.5) * 1.15;
      const angle = baseAngle + spread;
      const speed = 90 + Math.random() * 290;
      p.x = x - dirX * (6 + Math.random() * 8) + (Math.random() - 0.5) * 10;
      p.y = y - dirY * (6 + Math.random() * 8) + (Math.random() - 0.5) * 14;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = i % 3 === 0 ? 4.2 : 2.6 + Math.random() * 2;
      p.life = 0.2 + Math.random() * 0.22;
      p.gravityScale = 0;
      p.drag = 5.4;
      p.color = i % 2 === 0 ? accent ?? PALETTE.dashParticle : PALETTE.dustBright;
      p.alpha = 0.88;
      p.shape = i % 3 === 0 ? 'line' : 'diamond';
      p.rotation = angle;
      p.vRot = i % 3 === 0 ? 0 : (Math.random() - 0.5) * 8;
    }
  }

  public spawnDashReadySpark(x: number, y: number): void {
    for (let i = 0; i < 6; i++) {
      const p = this.allocParticle();
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      p.x = x + Math.cos(angle) * 10;
      p.y = y + Math.sin(angle) * 10;
      p.vx = Math.cos(angle) * 65;
      p.vy = Math.sin(angle) * 65;
      p.size = 2.4;
      p.life = 0.18;
      p.gravityScale = 0;
      p.drag = 6.5;
      p.color = PALETTE.dashParticle;
      p.alpha = 0.72;
      p.shape = 'diamond';
      p.rotation = angle;
      p.vRot = 4;
    }
  }

  public spawnShockwaveRing(x: number, y: number, color: string, size = 28, life = 0.28): void {
    const p = this.allocParticle();
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = size;
    p.life = life;
    p.gravityScale = 0;
    p.drag = 0;
    p.color = color;
    p.alpha = 0.85;
    p.shape = 'ring';
    p.rotation = 0;
    p.vRot = 0;
  }

  public spawnExplosionBurst(x: number, y: number, radius: number): void {
    this.spawnShockwaveRing(x, y, '#fb923c', radius * 0.55, 0.34);
    this.spawnShockwaveRing(x, y, '#fef08a', radius * 0.35, 0.22);
    this.spawnLightPulse(x, y, radius * 1.45, '#f97316', 0.34, 0.42);
    for (let i = 0; i < 32; i++) {
      const p = this.allocParticle();
      const angle = Math.random() * Math.PI * 2;
      const speed = 130 + Math.random() * 440;
      p.x = x + (Math.random() - 0.5) * 18;
      p.y = y + (Math.random() - 0.5) * 18;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 90;
      p.size = 4 + Math.random() * 6;
      p.life = 0.3 + Math.random() * 0.36;
      p.gravityScale = 0.48;
      p.drag = 2.8;
      p.color = i % 3 === 0 ? '#fef08a' : i % 2 === 0 ? '#fb923c' : '#ef4444';
      p.alpha = 0.96;
      p.shape = i % 4 === 0 ? 'line' : i % 2 === 0 ? 'diamond' : 'square';
      p.rotation = angle;
      p.vRot = (Math.random() - 0.5) * 14;
    }
  }

  public spawnDebrisBurst(x: number, y: number, w: number, h: number, color: string, count = 16): void {
    for (let i = 0; i < count; i++) {
      const p = this.allocParticle();
      p.x = x + Math.random() * w;
      p.y = y + Math.random() * h;
      p.vx = (Math.random() - 0.5) * 320;
      p.vy = -80 - Math.random() * 240;
      p.size = 4 + Math.random() * 5;
      p.life = 0.55 + Math.random() * 0.4;
      p.gravityScale = 1.15;
      p.drag = 1.2;
      p.color = i % 3 === 0 ? color : '#3f362d';
      p.alpha = 0.95;
      p.shape = 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 18;
    }
  }

  public spawnPortalBurst(x: number, y: number, color: string): void {
    this.spawnShockwaveRing(x, y, color, 26, 0.24);
    this.spawnLightPulse(x, y, 115, color, 0.22, 0.3);
    for (let i = 0; i < 14; i++) {
      const p = this.allocParticle();
      const angle = (i / 14) * Math.PI * 2;
      const speed = 80 + Math.random() * 140;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = 2.8 + Math.random() * 2.4;
      p.life = 0.24 + Math.random() * 0.16;
      p.gravityScale = 0;
      p.drag = 4.6;
      p.color = i % 2 === 0 ? '#ffffff' : color;
      p.alpha = 0.92;
      p.shape = 'diamond';
      p.rotation = angle;
      p.vRot = 8;
    }
  }

  public spawnLavaBurst(x: number, y: number): void {
    this.spawnLightPulse(x, y, 130, '#f97316', 0.26, 0.32);
    for (let i = 0; i < 18; i++) {
      const p = this.allocParticle();
      p.x = x + (Math.random() - 0.5) * 28;
      p.y = y;
      p.vx = (Math.random() - 0.5) * 240;
      p.vy = -120 - Math.random() * 260;
      p.size = 3 + Math.random() * 3.5;
      p.life = 0.35 + Math.random() * 0.28;
      p.gravityScale = 0.85;
      p.drag = 2.2;
      p.color = i % 3 === 0 ? '#fef08a' : '#f97316';
      p.alpha = 0.95;
      p.shape = i % 2 === 0 ? 'diamond' : 'square';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 12;
    }
  }

  /**
   * Crisp layered elimination shockwave for PvP round-ending kills.
   */
  public spawnRoundShockwave(x: number, y: number, color: string): void {
    this.spawnShockwaveRing(x, y, color, 118, 0.55);
    this.spawnShockwaveRing(x, y, '#ffffff', 68, 0.34);
    this.spawnLightPulse(x, y, 220, color, 0.32, 0.45);
    this.spawnKillBurst(x, y, color);
  }

  /**
   * Neon geometric confetti burst in the winning player's color for the Grand Final VICTORY screen.
   */
  public spawnVictoryConfetti(centerX: number, centerY: number, color: string): void {
    for (let i = 0; i < 42; i++) {
      const p = this.allocParticle();
      const angle = (Math.random() * Math.PI * 1.4) - Math.PI * 1.2;
      const speed = 170 + Math.random() * 520;
      p.x = centerX + (Math.random() - 0.5) * 160;
      p.y = centerY + (Math.random() - 0.5) * 80;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 140;
      p.size = 4.5 + Math.random() * 6.5;
      p.life = 1.6 + Math.random() * 1.1;
      p.gravityScale = 0.32;
      p.drag = 1.05;
      p.color = i % 3 === 0 ? '#ffffff' : i % 5 === 0 ? '#facc15' : color;
      p.alpha = 0.96;
      p.shape = i % 3 === 0 ? 'diamond' : i % 2 === 0 ? 'square' : 'line';
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 12;
    }
    this.spawnLightPulse(centerX, centerY, 280, color, 0.45, 0.36);
  }

  public update(
    dt: number,
    solids: readonly SolidSurface[],
    atmosphere: AtmosphereKind = 'void_motes',
    gimmicks?: MapGimmicksState
  ): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      if (p.shape === 'ring') continue;
      const dampFactor = Math.exp(-p.drag * dt);
      p.vx *= dampFactor;
      p.vy *= dampFactor;
      p.vy += p.gravityScale * 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
    }

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.age += dt;
      if (g.age >= g.life) g.active = false;
    }

    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.age += dt;
      if (t.age >= t.life) t.active = false;
    }

    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      if (!l.active) continue;
      l.age += dt;
      if (l.age >= l.life) l.active = false;
    }

    // Ejected magazines tumble with gravity, bounce off floors/platforms, and ride conveyors!
    for (let i = 0; i < this.mags.length; i++) {
      const m = this.mags[i];
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        continue;
      }

      const prevY = m.y;
      m.vy += 1280 * dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.rotation += m.vRot * dt;

      for (let sIdx = 0; sIdx < solids.length; sIdx++) {
        const s = solids[sIdx];
        if (s.kind === 'ceiling') continue;

        if (m.x >= s.x && m.x <= s.x + s.w) {
          if (m.vy > 0 && prevY + m.h * 0.5 <= s.y + 4 && m.y + m.h * 0.5 >= s.y) {
            m.y = s.y - m.h * 0.5;
            if (Math.abs(m.vy) > 120) {
              m.vy = -m.vy * 0.36;
              m.vx *= 0.62;
              m.vRot *= 0.5;
              m.bounced = true;
            } else {
              m.vy = 0;
              m.vx *= Math.exp(-8 * dt);
              m.vRot = 0;
              m.rotation = Math.round(m.rotation / (Math.PI * 0.5)) * (Math.PI * 0.5);
            }
            // Conveyor belts smoothly carry resting ejected magazines too!
            if (gimmicks && gimmicks.conveyors.length > 0) {
              for (let cIdx = 0; cIdx < gimmicks.conveyors.length; cIdx++) {
                const c = gimmicks.conveyors[cIdx];
                if (c.solidId === s.id) {
                  m.x += c.pushSpeed * dt;
                }
              }
            }
          }
        }
      }
    }

    // Physical shell casings: bounce off floors/walls with restitution, settle flat, ride conveyors
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        continue;
      }

      if (!c.settled) {
        const prevY = c.y;
        const prevX = c.x;
        c.vy += 1260 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.rotation += c.vRot * dt;

        for (let sIdx = 0; sIdx < solids.length; sIdx++) {
          const s = solids[sIdx];
          if (s.kind === 'ceiling') continue;

          // Wall bounce
          if (c.y >= s.y && c.y <= s.y + s.h) {
            if (c.vx > 0 && prevX <= s.x && c.x >= s.x) {
              c.x = s.x - 1;
              c.vx = -c.vx * 0.52;
              c.vRot *= -0.6;
            } else if (c.vx < 0 && prevX >= s.x + s.w && c.x <= s.x + s.w) {
              c.x = s.x + s.w + 1;
              c.vx = -c.vx * 0.52;
              c.vRot *= -0.6;
            }
          }

          // Floor / platform bounce
          if (c.x >= s.x && c.x <= s.x + s.w && c.vy > 0 && prevY <= s.y + 4 && c.y >= s.y - 1.5) {
            c.y = s.y - 1.5;
            if (Math.abs(c.vy) > 95) {
              if (!c.bounced) {
                c.bounced = true;
                this.onCasingBounce?.(c.x, c.y, Math.abs(c.vy));
              }
              c.vy = -c.vy * 0.46;
              c.vx *= 0.68;
              c.vRot *= 0.55;
            } else {
              c.vy = 0;
              c.vx *= Math.exp(-10 * dt);
              c.vRot = 0;
              c.rotation = Math.round(c.rotation / Math.PI) * Math.PI;
              if (Math.abs(c.vx) < 8) {
                c.vx = 0;
                c.settled = true;
              }
            }
          }
        }
      } else if (gimmicks && gimmicks.conveyors.length > 0) {
        for (let cIdx = 0; cIdx < gimmicks.conveyors.length; cIdx++) {
          const conv = gimmicks.conveyors[cIdx];
          if (c.x >= conv.x && c.x <= conv.x + conv.w && Math.abs(c.y - (conv.y - 1.5)) < 4) {
            c.x += conv.pushSpeed * dt;
          }
        }
      }
    }

    // Shattered player/bot body segments: tumble, bounce off solids with friction/restitution, ride conveyors
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.life) {
        sh.active = false;
        continue;
      }

      if (!sh.settled) {
        const prevY = sh.y;
        const prevX = sh.x;
        const halfH = sh.h * 0.5;
        const halfW = sh.w * 0.5;
        sh.vy += 1420 * dt;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.rotation += sh.vRot * dt;

        for (let sIdx = 0; sIdx < solids.length; sIdx++) {
          const s = solids[sIdx];
          if (s.kind === 'ceiling') continue;

          if (sh.y + halfH > s.y && sh.y - halfH < s.y + s.h) {
            if (sh.vx > 0 && prevX + halfW <= s.x + 2 && sh.x + halfW >= s.x) {
              sh.x = s.x - halfW;
              sh.vx = -sh.vx * 0.48;
              sh.vRot *= -0.65;
            } else if (sh.vx < 0 && prevX - halfW >= s.x + s.w - 2 && sh.x - halfW <= s.x + s.w) {
              sh.x = s.x + s.w + halfW;
              sh.vx = -sh.vx * 0.48;
              sh.vRot *= -0.65;
            }
          }

          if (sh.x + halfW >= s.x && sh.x - halfW <= s.x + s.w && sh.vy > 0 && prevY + halfH <= s.y + 6 && sh.y + halfH >= s.y) {
            sh.y = s.y - halfH;
            if (Math.abs(sh.vy) > 130) {
              sh.vy = -sh.vy * 0.38;
              sh.vx *= 0.66;
              sh.vRot *= 0.58;
            } else {
              sh.vy = 0;
              sh.vx *= Math.exp(-9 * dt);
              sh.vRot *= Math.exp(-12 * dt);
              sh.rotation = Math.round(sh.rotation / (Math.PI * 0.5)) * (Math.PI * 0.5);
              if (Math.abs(sh.vx) < 10) {
                sh.vx = 0;
                sh.vRot = 0;
                sh.settled = true;
              }
            }
          }
        }
      } else if (gimmicks && gimmicks.conveyors.length > 0) {
        for (let cIdx = 0; cIdx < gimmicks.conveyors.length; cIdx++) {
          const conv = gimmicks.conveyors[cIdx];
          if (sh.x >= conv.x && sh.x <= conv.x + conv.w && Math.abs(sh.y + sh.h * 0.5 - conv.y) < 6) {
            sh.x += conv.pushSpeed * dt;
          }
        }
      }
    }

    // Map-specific ambient atmospheric particle physics
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.phase += dt * 1.1;

      if (atmosphere === 'neon_rain' || atmosphere === 'harbor_mist') {
        const speedY = atmosphere === 'neon_rain' ? 320 : 185;
        const speedX = atmosphere === 'neon_rain' ? -72 : -26;
        m.x += speedX * dt;
        m.y += speedY * dt;
        if (m.y > WORLD_HEIGHT - 68) {
          m.y = 28;
          m.x = 40 + Math.random() * (WORLD_WIDTH - 80);
        }
      } else if (atmosphere === 'embers' || atmosphere === 'ash_updraft') {
        const boostY = atmosphere === 'ash_updraft' ? -72 : -36;
        m.x += (m.vx * 0.8 + Math.sin(m.phase * 1.8) * 14) * dt;
        m.y += (boostY - (i % 5) * 8) * dt;
        if (m.y < 28) {
          m.y = WORLD_HEIGHT - 76;
          m.x = atmosphere === 'embers' && i % 2 === 0
            ? 570 + Math.random() * 460
            : 48 + Math.random() * (WORLD_WIDTH - 96);
        }
      } else if (atmosphere === 'canyon_dust') {
        m.x += (58 + (i % 4) * 18) * dt;
        m.y += Math.sin(m.phase * 1.2) * 10 * dt;
      } else if (atmosphere === 'incense') {
        m.x += (10 + Math.sin(m.phase) * 8) * dt;
        m.y += (14 + (i % 3) * 6) * dt;
        if (m.y > WORLD_HEIGHT - 72) {
          m.y = 32;
          m.x = 48 + Math.random() * (WORLD_WIDTH - 96);
        }
      } else if (atmosphere === 'static_sparks') {
        m.x += Math.sin(m.phase * 4.5) * 18 * dt;
        m.y += (-18 - (i % 4) * 10) * dt;
        if (m.y < 30) {
          m.y = WORLD_HEIGHT - 78;
          m.x = 48 + Math.random() * (WORLD_WIDTH - 96);
        }
      } else {
        // spores, arcade_glints, void_motes
        m.x += (m.vx + Math.sin(m.phase) * 9) * dt;
        m.y += (m.vy * 0.7 + Math.cos(m.phase * 0.8) * 6) * dt;
        if (m.y < 30) {
          m.y = WORLD_HEIGHT - 80;
          m.x = 48 + Math.random() * (WORLD_WIDTH - 96);
        }
      }

      if (m.x < 38) m.x = WORLD_WIDTH - 46;
      if (m.x > WORLD_WIDTH - 38) m.x = 46;
    }
  }

  public countActiveParticles(): number {
    let n = 0;
    for (let i = 0; i < this.particles.length; i++) if (this.particles[i].active) n++;
    return n;
  }

  public countActiveGhosts(): number {
    let n = 0;
    for (let i = 0; i < this.ghosts.length; i++) if (this.ghosts[i].active) n++;
    return n;
  }

  public countActiveTracers(): number {
    let n = 0;
    for (let i = 0; i < this.tracers.length; i++) if (this.tracers[i].active) n++;
    return n;
  }

  public countActiveMags(): number {
    let n = 0;
    for (let i = 0; i < this.mags.length; i++) if (this.mags[i].active) n++;
    return n;
  }

  public countActiveCasings(): number {
    let n = 0;
    for (let i = 0; i < this.casings.length; i++) if (this.casings[i].active) n++;
    return n;
  }

  public countActiveShards(): number {
    let n = 0;
    for (let i = 0; i < this.shards.length; i++) if (this.shards[i].active) n++;
    return n;
  }
}
