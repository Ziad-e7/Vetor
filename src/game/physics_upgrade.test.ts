import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlegroundArena } from './arena';
import {
  computeRecoilImpulse,
  computeRicochetDirection,
  isGlancingHit,
} from './combat';
import { PHYSICS } from './constants';
import { createGimmicksForMap, traceShotWithGimmicks } from './gimmicks';
import { EffectsPool } from './particles';
import {
  detectWallContact,
  kickWeaponSpring,
  stepPlayerPhysics,
  updateWeaponSpring,
} from './physics';
import { createPlayer } from './player';
import type { PlayerInputFrame } from './types';
import { WEAPONS } from './weapons';

function emptyInput(overrides: Partial<PlayerInputFrame> = {}): PlayerInputFrame {
  return {
    moveX: 0,
    moveY: 0,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    dashPressed: false,
    blockPressed: false,
    shootHeld: false,
    shootPressed: false,
    reloadPressed: false,
    pickupPressed: false,
    mouseWorld: { x: 800, y: 360 },
    hasMouseMoved: false,
    ...overrides,
  };
}

const DT = 1 / 60;

test('momentum conservation: air drag decays high knockback/dash velocity smoothly even with no input', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  player.x = 600;
  player.y = 300;
  player.grounded = false;
  player.coyoteTimer = 0;
  player.vx = 760;

  stepPlayerPhysics(player, emptyInput({ moveX: 0 }), arena.solids, PHYSICS, DT);
  assert.ok(player.vx > 700 && player.vx < 760, `expected smooth exponential air drag, got ${player.vx}`);

  // Compare after 10 airborne frames vs ground deceleration
  const airPlayer = createPlayer(arena);
  airPlayer.x = 600;
  airPlayer.y = 300;
  airPlayer.grounded = false;
  airPlayer.vx = 680;
  for (let i = 0; i < 10; i++) {
    stepPlayerPhysics(airPlayer, emptyInput({ moveX: 0 }), arena.solids, PHYSICS, DT);
  }

  const groundPlayer = createPlayer(arena);
  groundPlayer.vx = 680;
  for (let i = 0; i < 10; i++) {
    stepPlayerPhysics(groundPlayer, emptyInput({ moveX: 0 }), arena.solids, PHYSICS, DT);
  }

  assert.ok(
    Math.abs(airPlayer.vx) > Math.abs(groundPlayer.vx) * 2.5,
    `expected air (${airPlayer.vx}) to conserve far more momentum than ground (${groundPlayer.vx})`
  );
});

test('dynamic body lean tilts into velocity and inverts sharply when braking hard', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);

  // Run right steadily
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
  }
  assert.ok(player.tiltAngle > 0.05, `expected positive forward lean while running right, got ${player.tiltAngle}`);

  // Hard reverse/brake left while moving right fast
  for (let i = 0; i < 4; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: -1 }), arena.solids, PHYSICS, DT);
  }
  assert.equal(player.isBraking, true);
  assert.ok(player.tiltAngle < 0, `expected backward lean inversion while hard-braking, got ${player.tiltAngle}`);
});

test('wall-slide caps descent speed with sparks and wall-jump kicks outward with lock timer', () => {
  const arena = createBattlegroundArena();
  const rightWall = arena.solids.find((s) => s.id === 'wall-right')!;
  const player = createPlayer(arena);
  player.x = rightWall.x - player.w;
  player.y = 320;
  player.grounded = false;
  player.coyoteTimer = 0;
  player.vy = 520;

  assert.equal(detectWallContact(player, arena.solids), 1);

  let sawSlideEvent = false;
  for (let i = 0; i < 12; i++) {
    const events = stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
    if (events.some((e) => e.type === 'wall_slide')) sawSlideEvent = true;
  }

  assert.equal(player.wallSliding, true);
  assert.ok(player.vy <= PHYSICS.wallSlideMaxSpeed + 0.01, `wall slide should cap vy (${player.vy})`);
  assert.equal(sawSlideEvent, true, 'wall slide should emit friction spark events');

  // Execute wall-jump while still holding toward the right wall
  const jEvents = stepPlayerPhysics(
    player,
    emptyInput({ moveX: 1, jumpPressed: true, jumpHeld: true }),
    arena.solids,
    PHYSICS,
    DT
  );
  const wj = jEvents.find((e) => e.type === 'wall_jump');
  assert.ok(wj, 'should emit wall_jump event');
  assert.equal(wj.side, 1);
  assert.ok(player.vx < -300, `expected crisp leftward kick, got ${player.vx}`);
  assert.ok(player.vy < -750, `expected crisp upward kick, got ${player.vy}`);
  assert.ok((player.wallJumpLockTimer ?? 0) > 0, 'wall jump should apply brief lock window');
});

test('mid-air downward Heavy recoil applies full opposing boost vs grounded damping', () => {
  const downwardAngle = Math.PI * 0.5;
  const groundedRecoil = computeRecoilImpulse(downwardAngle, WEAPONS.heavy.recoilSpeed, true);
  const airborneRecoil = computeRecoilImpulse(downwardAngle, WEAPONS.heavy.recoilSpeed, false);

  assert.ok(airborneRecoil.y < -WEAPONS.heavy.recoilSpeed, `expected strong upward boost in air, got ${airborneRecoil.y}`);
  assert.ok(
    Math.abs(airborneRecoil.y) > Math.abs(groundedRecoil.y) * 2.5,
    'airborne vertical recoil must far exceed grounded vertical recoil'
  );
});

test('spring-damped weapon weight lags smoothly behind mouse flicks and kicks back on fire', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  player.aimAngle = 0;
  player.weaponAngle = 0;
  player.weaponAngVel = 0;

  // Sudden 90-degree mouse flick
  player.aimAngle = Math.PI * 0.5;
  updateWeaponSpring(player, DT);
  assert.ok((player.weaponAngle ?? 0) > 0 && (player.weaponAngle ?? 0) < Math.PI * 0.5, 'weapon should lag behind flick');

  // Settle after ~0.35s
  for (let i = 0; i < 24; i++) updateWeaponSpring(player, DT);
  assert.ok(Math.abs((player.weaponAngle ?? 0) - Math.PI * 0.5) < 0.08, 'weapon spring should converge cleanly');

  // Kickback spring on shot
  kickWeaponSpring(player, 1.5);
  assert.ok((player.weaponKickPos ?? 0) > 0, 'firing should kick weapon backward');
  for (let i = 0; i < 30; i++) updateWeaponSpring(player, DT);
  assert.ok(Math.abs(player.weaponKickPos ?? 0) < 0.5, 'weapon kick should settle back to rest');
});

test('glancing ricochet detects shallow grazing hits, reflects cleanly, and skips steep hits', () => {
  // Grazing downward-right shot hitting horizontal floor normal (0, -1) at ~11°
  const shallowAngle = 0.2;
  const sx = Math.cos(shallowAngle);
  const sy = Math.sin(shallowAngle);
  assert.equal(isGlancingHit(sx, sy, 0, -1), true);
  const ref = computeRicochetDirection(sx, sy, 0, -1);
  assert.ok(ref.x > 0.9 && ref.y < -0.1, `expected upward-right reflection, got (${ref.x}, ${ref.y})`);

  // Steep downward shot (75°) should NOT ricochet
  const steepAngle = Math.PI * 0.42;
  assert.equal(isGlancingHit(Math.cos(steepAngle), Math.sin(steepAngle), 0, -1), false);

  // Full traceShotWithGimmicks produces 2 segments on shallow floor graze
  const arena = createBattlegroundArena();
  const gimmicks = createGimmicksForMap(arena);
  const shot = traceShotWithGimmicks(300, 840, 0.22, 1200, arena, gimmicks, [], 'heavy');
  assert.equal(shot.ricocheted, true);
  assert.equal(shot.segments.length, 2);
  assert.ok(shot.ricochetPoint);
  assert.ok(shot.dirY < 0, 'ricochet direction should bounce upward off floor');
});

test('shell casings inherit player velocity, bounce, and settle on floor', () => {
  const arena = createBattlegroundArena();
  const effects = new EffectsPool();
  let bounceCount = 0;
  effects.onCasingBounce = () => bounceCount++;

  effects.spawnShellCasing(400, 840, 0, 1, 380, -40, 'heavy', '#fbbf24');
  assert.equal(effects.countActiveCasings(), 1);
  const casing = effects.casings[0];
  assert.ok(casing.vx > 100, `casing should inherit forward player velocity, got ${casing.vx}`);

  for (let i = 0; i < 160; i++) {
    effects.update(DT, arena.solids);
  }
  assert.ok(bounceCount >= 1, 'casing should trigger bounce callback on floor hit');
  assert.equal(casing.settled, true, 'casing should settle cleanly onto the floor');
});

test('body shatter creates 6 physical segments inheriting velocity and bullet impulse', () => {
  const arena = createBattlegroundArena();
  const effects = new EffectsPool();
  effects.spawnBodyShatter(500, 820, 26, 40, '#f5f6fa', 220, -60, 1, 0, 420);

  assert.equal(effects.countActiveShards(), 6);
  const activeShards = effects.shards.filter((s) => s.active);
  assert.ok(activeShards.every((s) => s.vx > 150), 'all shards should inherit velocity + rightward bullet impulse');
  assert.ok(activeShards.some((s) => s.isVisor), 'shatter should include distinct visor head shard');

  // Step physics and verify shards bounce cleanly and stay above floor
  const floor = arena.solids.find((s) => s.kind === 'floor')!;
  for (let i = 0; i < 120; i++) {
    effects.update(DT, arena.solids);
  }
  for (const s of activeShards) {
    assert.ok(s.y + s.h * 0.5 <= floor.y + 4, 'shards must stay on top of floor surface');
  }
});

test('radial shockwave pushes nearby settled casings, mags, and body shards outward', () => {
  const effects = new EffectsPool();
  effects.spawnShellCasing(560, 880, 0, 1, 0, 0, 'heavy', '#fbbf24');
  effects.casings[0].vx = 0;
  effects.casings[0].vy = 0;
  effects.casings[0].settled = true;

  effects.spawnBodyShatter(460, 860, 26, 40, '#22d3ee', 0, 0, 0, 0, 0);
  const sh = effects.shards[0];
  sh.x = 450;
  sh.y = 880;
  sh.vx = 0;
  sh.vy = 0;
  sh.settled = true;

  effects.applyRadialImpulse(500, 880, 180, 500);
  assert.ok(effects.casings[0].vx > 120, 'right casing should be blasted rightward');
  assert.equal(effects.casings[0].settled, false, 'shockwave should wake settled casing');
  assert.ok(sh.vx < -120, 'left shard should be blasted leftward');
  assert.equal(sh.settled, false, 'shockwave should wake settled shard');
});
