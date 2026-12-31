import assert from 'node:assert/strict';
import test from 'node:test';
import { createArenaById } from './maps';
import { createPlayer } from './player';
import {
  createProjectile,
  stepProjectiles,
  traceMirrorLaser,
  traceRailgunBeam,
  traceTeslaBolt,
} from './projectiles';
import type { SolidSurface } from './types';
import { getWeaponDef, pickRandomWeaponId, WEAPON_LIST, WEAPONS } from './weapons';

const FLOOR_BOX: SolidSurface[] = [
  { id: 'floor', x: 0, y: 900, w: 1600, h: 50, kind: 'floor' },
  { id: 'ceil', x: 0, y: 0, w: 1600, h: 40, kind: 'ceiling' },
  { id: 'wall_l', x: 0, y: 0, w: 36, h: 950, kind: 'wall' },
  { id: 'wall_r', x: 1564, y: 0, w: 36, h: 950, kind: 'wall' },
];

test('15-weapon arsenal registry is complete and preserves core 3 weapons', () => {
  assert.equal(WEAPON_LIST.length, 15);
  assert.equal(new Set(WEAPON_LIST).size, 15);
  for (const id of WEAPON_LIST) {
    const def = getWeaponDef(id);
    assert.ok(def, `Missing def for ${id}`);
    assert.equal(def.id, id);
    assert.ok(def.shortLabel.length > 0);
    assert.ok(def.magSize >= 2);
    assert.ok(def.damage > 0);
    assert.ok(def.reloadTime > 0);
    assert.ok(def.accent.startsWith('#'));
  }
  // Core 3 preserved verbatim
  assert.equal(WEAPONS.heavy.magSize, 4);
  assert.equal(WEAPONS.heavy.damage, 100);
  assert.equal(WEAPONS.light.magSize, 10);
  assert.equal(WEAPONS.light.damage, 35);
  assert.equal(WEAPONS.fast.magSize, 24);
  assert.equal(WEAPONS.fast.damage, 20);
  // Signature special weapon counts
  assert.equal(WEAPONS.shotgun.pellets, 6);
  assert.equal(WEAPONS.railgun.magSize, 2);
  assert.equal(WEAPONS.railgun.chargeTime, 0.35);
  assert.equal(WEAPONS.minigun.magSize, 40);
  assert.equal(WEAPONS.minigun.spinUpTime, 0.25);
  assert.equal(WEAPONS.pulse.burstCount, 3);
  assert.equal(WEAPONS.sawblade.bounces, 5);
  assert.equal(WEAPONS.laser.beamBounces, 2);
  assert.equal(WEAPONS.harpoon.reverseKnockback, true);
  assert.equal(WEAPONS.mortar.clusterSplitCount, 3);
  assert.equal(WEAPONS.vortex.magSize, 2);
});

test('pickRandomWeaponId spans all 15 weapons and honors exclude', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 15; i++) {
    seen.add(pickRandomWeaponId(() => i / 15));
  }
  assert.equal(seen.size, 15);
  for (let i = 0; i < 40; i++) {
    const picked = pickRandomWeaponId(() => (i * 0.17) % 1, 'railgun');
    assert.notEqual(picked, 'railgun');
  }
});

test('sawblade bounces off walls with isSawblade clang event up to 5 times', () => {
  const wall: SolidSurface[] = [
    ...FLOOR_BOX,
    { id: 'mid_wall', x: 500, y: 200, w: 30, h: 400, kind: 'platform' },
  ];
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'sawblade',
      x: 470,
      y: 400,
      vx: 800,
      vy: 0,
      damage: 54,
      radius: 9.5,
      knockback: 310,
      color: '#f43f5e',
      bouncesLeft: 5,
      isSawblade: true,
    }),
  ];
  const events = stepProjectiles(projs, { solids: wall, players: [], bots: [], allowPvp: false }, 0.05);
  const bounce = events.find((e) => e.kind === 'bounce');
  assert.ok(bounce && bounce.kind === 'bounce');
  assert.equal(bounce.isSawblade, true);
  assert.equal(projs[0].bouncesLeft, 4);
  assert.ok(projs[0].vx < 0, 'Sawblade should reverse X velocity after wall bounce');
  assert.ok((projs[0].spinAngle ?? 0) > 0, 'Sawblade should spin continuously');
});

test('sticky grenade sticks with 0.9s fuse, emits beeps, and detonates', () => {
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'sticky',
      x: 1545,
      y: 400,
      vx: 800,
      vy: 0,
      damage: 72,
      radius: 6.2,
      knockback: 410,
      color: '#fb7185',
      stickyFuseOverride: 0.9,
      gravityScale: 0.78,
    }),
  ];
  const stickEvents = stepProjectiles(projs, { solids: FLOOR_BOX, players: [], bots: [], allowPvp: false }, 0.05);
  assert.ok(stickEvents.some((e) => e.kind === 'stick'));
  assert.equal(projs[0].stuck, true);
  assert.ok(Math.abs(projs[0].stickTimer - 0.9) < 0.01);

  let beepCount = 0;
  let exploded = false;
  for (let i = 0; i < 22; i++) {
    const evs = stepProjectiles(projs, { solids: FLOOR_BOX, players: [], bots: [], allowPvp: false }, 0.05);
    beepCount += evs.filter((e) => e.kind === 'sticky_beep').length;
    if (evs.some((e) => e.kind === 'explode')) {
      exploded = true;
      break;
    }
  }
  assert.ok(beepCount >= 2, `Expected multiple sticky beeps, got ${beepCount}`);
  assert.equal(exploded, true);
  assert.equal(projs.length, 0);
});

test('boomerang disc decelerates, transitions to return phase, and curves back toward shooter', () => {
  const arena = createArenaById('void');
  const p1 = createPlayer(arena, 'p1');
  p1.x = 300;
  p1.y = 400;
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'boomerang',
      x: 340,
      y: 420,
      vx: 1020,
      vy: 0,
      damage: 46,
      radius: 9,
      knockback: 290,
      color: '#2dd4bf',
      boomerangOwner: 'p1',
      originX: 313,
      originY: 420,
    }),
  ];
  for (let i = 0; i < 20; i++) {
    stepProjectiles(projs, { solids: FLOOR_BOX, players: [p1], bots: [], allowPvp: true }, 0.025);
  }
  assert.equal(projs[0].boomerangPhase, 'return');
  // Continue stepping until it curves back toward shooter X
  let reachedLeft = false;
  for (let i = 0; i < 30; i++) {
    stepProjectiles(projs, { solids: FLOOR_BOX, players: [p1], bots: [], allowPvp: true }, 0.025);
    if (projs.length === 0 || projs[0].vx < 0) {
      reachedLeft = true;
      break;
    }
  }
  assert.equal(reachedLeft, true, 'Boomerang must curve back toward shooter');
});

test('vortex orb pulls enemy player and bullets inward before popping', () => {
  const arena = createArenaById('void');
  const p2 = createPlayer(arena, 'p2');
  p2.x = 700;
  p2.y = 400;
  p2.vx = 0;
  p2.vy = 0;
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'vortex',
      x: 600,
      y: 420,
      vx: 20,
      vy: 0,
      damage: 62,
      radius: 11.5,
      knockback: 480,
      color: '#c084fc',
      life: 0.25,
      isVortexOrb: true,
    }),
    createProjectile({
      ownerId: 'p2',
      weaponId: 'light',
      x: 660,
      y: 420,
      vx: 0,
      vy: 0,
      damage: 20,
      radius: 4,
      knockback: 100,
      color: '#fff',
    }),
  ];
  stepProjectiles(projs, { solids: FLOOR_BOX, players: [p2], bots: [], allowPvp: true }, 0.05);
  assert.ok(p2.vx < 0, 'Enemy to the right should be pulled left toward vortex orb');
  assert.ok(projs[1].vx < 0, 'Bullet to the right should be pulled inward toward vortex orb');

  let popped = false;
  for (let i = 0; i < 8; i++) {
    const evs = stepProjectiles(projs, { solids: FLOOR_BOX, players: [p2], bots: [], allowPvp: true }, 0.05);
    if (evs.some((e) => e.kind === 'explode' && e.color === '#c084fc')) {
      popped = true;
      break;
    }
  }
  assert.equal(popped, true);
});

test('reverse harpoon pulls hit player toward shooter and emits tether event', () => {
  const arena = createArenaById('void');
  const p1 = createPlayer(arena, 'p1');
  p1.x = 200;
  p1.y = 400;
  const p2 = createPlayer(arena, 'p2');
  p2.x = 520;
  p2.y = 400;
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'harpoon',
      x: 495,
      y: 420,
      vx: 1320,
      vy: 0,
      damage: 42,
      radius: 5.5,
      knockback: 740,
      color: '#22d3ee',
      reverseKnockback: true,
      isHarpoon: true,
      originX: p1.x + p1.w * 0.5,
      originY: p1.y + p1.h * 0.5,
    }),
  ];
  const evs = stepProjectiles(projs, { solids: FLOOR_BOX, players: [p1, p2], bots: [], allowPvp: true }, 0.04);
  const hit = evs.find((e) => e.kind === 'hit_player');
  assert.ok(hit && hit.kind === 'hit_player');
  assert.ok(hit.dirX < -0.5, 'Harpoon must reverse knockback toward p1 on the left');
  assert.ok(evs.some((e) => e.kind === 'harpoon_tether'));
});

test('cluster mortar splits into 3 mini-bomblets on floor impact', () => {
  const projs = [
    createProjectile({
      ownerId: 'p1',
      weaponId: 'mortar',
      x: 600,
      y: 880,
      vx: 80,
      vy: 600,
      damage: 58,
      radius: 7.4,
      knockback: 390,
      color: '#eab308',
      gravityScale: 0.96,
      clusterSplitCount: 3,
    }),
  ];
  const evs = stepProjectiles(projs, { solids: FLOOR_BOX, players: [], bots: [], allowPvp: false }, 0.05);
  const split = evs.find((e) => e.kind === 'cluster_split');
  assert.ok(split && split.kind === 'cluster_split');
  assert.equal(split.count, 3);
  assert.ok(evs.some((e) => e.kind === 'explode'));
});

test('railgun pierces 1 inner wall and hits player behind it', () => {
  const arena = createArenaById('void');
  const p2 = createPlayer(arena, 'p2');
  p2.x = 740;
  p2.y = 400;
  const solids: SolidSurface[] = [
    ...FLOOR_BOX,
    { id: 'inner_1', x: 560, y: 300, w: 30, h: 250, kind: 'platform' },
  ];
  const res = traceRailgunBeam(300, 420, 0, 1600, solids, [p2], [], 'p1', true, 1);
  assert.equal(res.wallPierces.length, 1);
  assert.equal(res.hitPlayers.length, 1);
  assert.equal(res.hitPlayers[0].playerId, 'p2');
  assert.ok(res.points[1].x > 1500, 'Beam should slice through 1 inner wall and reach outer wall');
});

test('mirror laser reflects cleanly up to 2 times off walls', () => {
  const res = traceMirrorLaser(800, 450, Math.PI * 0.25, 3200, FLOOR_BOX, [], [], 'p1', true, 2);
  assert.equal(res.bouncePoints.length, 2);
  assert.equal(res.points.length, 4); // origin + bounce1 + bounce2 + end
});

test('tesla arc snaps toward target in cone and chains to nearby second target', () => {
  const arena = createArenaById('void');
  const p2 = createPlayer(arena, 'p2');
  p2.x = 460;
  p2.y = 405;
  const bot = {
    id: 'b1',
    x: 540,
    y: 410,
    w: 28,
    h: 36,
    vx: 0,
    vy: 0,
    hp: 100,
    maxHp: 100,
    alive: true,
    respawnTimer: 0,
    hitFlashTimer: 0,
    anchorX: 540,
    anchorY: 446,
    patrolHalfWidth: 60,
    patrolDir: 1 as const,
    patrolSpeed: 40,
    grounded: true,
    scaleX: 1,
    scaleY: 1,
    bobPhase: 0,
  };
  const res = traceTeslaBolt(260, 420, 0.12, 380, FLOOR_BOX, [p2], [bot], 'p1', true);
  assert.equal(res.hitPlayers.length, 1);
  assert.equal(res.hitBots.length, 1);
  assert.ok(res.points.length >= 8, 'Tesla bolt should produce jagged multi-segment lightning');
});
