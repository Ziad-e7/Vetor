import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlegroundArena } from './arena';
import { PHYSICS } from './constants';
import { computeDashDirection, dampAngle, stepPlayerPhysics } from './physics';
import { createPlayer } from './player';
import type { PlayerInputFrame } from './types';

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

test('arena has floor, walls, ceiling, cover blocks, and 7 floating platforms', () => {
  const arena = createBattlegroundArena();
  assert.equal(arena.width, 1600);
  assert.equal(arena.height, 950);
  const platforms = arena.solids.filter((s) => s.kind === 'platform');
  assert.equal(platforms.length, 7);
  assert.equal(arena.solids.filter((s) => s.kind === 'cover').length, 4);
  assert.ok(arena.solids.some((s) => s.kind === 'floor'));
  assert.ok(arena.solids.some((s) => s.kind === 'ceiling'));
  assert.equal(arena.solids.filter((s) => s.kind === 'wall').length, 2);
});

test('idle player stays stably grounded on spawn with zero drift', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  const startX = player.x;
  const startY = player.y;

  for (let i = 0; i < 120; i++) {
    stepPlayerPhysics(player, emptyInput(), arena.solids, PHYSICS, DT);
  }

  assert.equal(player.grounded, true);
  assert.equal(player.x, startX);
  assert.equal(player.y, startY);
  assert.equal(player.vx, 0);
  assert.equal(player.vy, 0);
});

test('horizontal movement accelerates crisply and decelerates cleanly', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  const startX = player.x;

  // Hold right for 0.3s
  for (let i = 0; i < 18; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
  }
  assert.ok(player.vx > PHYSICS.maxRunSpeed * 0.9, 'player should rapidly approach max run speed');
  assert.ok(player.x > startX + 60);

  // Release right and verify snappy stop
  for (let i = 0; i < 12; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 0 }), arena.solids, PHYSICS, DT);
  }
  assert.equal(player.vx, 0, 'player should come to a crisp stop');
});

test('variable jump height: tapping jumps significantly lower than holding', () => {
  const arena = createBattlegroundArena();
  const tapPlayer = createPlayer(arena);
  const holdPlayer = createPlayer(arena);
  const startY = tapPlayer.y;

  let tapPeakY = startY;
  let holdPeakY = startY;

  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(
      tapPlayer,
      emptyInput({
        jumpPressed: i === 0,
        jumpHeld: i < 4,
        jumpReleased: i === 4,
      }),
      arena.solids,
      PHYSICS,
      DT
    );
    tapPeakY = Math.min(tapPeakY, tapPlayer.y);

    stepPlayerPhysics(
      holdPlayer,
      emptyInput({
        jumpPressed: i === 0,
        jumpHeld: true,
      }),
      arena.solids,
      PHYSICS,
      DT
    );
    holdPeakY = Math.min(holdPeakY, holdPlayer.y);
  }

  const tapHeight = startY - tapPeakY;
  const holdHeight = startY - holdPeakY;
  assert.ok(holdHeight > 140 && holdHeight < 190, `expected hold jump ~160px, got ${holdHeight}`);
  assert.ok(tapHeight < holdHeight * 0.7, `expected tap (${tapHeight}) << hold (${holdHeight})`);
});

test('coyote time allows jumping within 100ms after walking off a ledge', () => {
  const arena = createBattlegroundArena();
  const lowLeft = arena.solids.find((s) => s.id === 'cf-tunnel-l')!;
  const player = createPlayer(arena);
  // Position player just off the right edge of cf-tunnel-l, starting grounded
  player.x = lowLeft.x + lowLeft.w - player.w * 0.5;
  player.y = lowLeft.y - player.h;
  player.grounded = true;
  player.coyoteTimer = PHYSICS.coyoteTime;

  // Step off edge cleanly for 4 frames (~66ms, inside 105ms coyote grace)
  player.x = lowLeft.x + lowLeft.w + 4;
  for (let i = 0; i < 4; i++) {
    stepPlayerPhysics(player, emptyInput(), arena.solids, PHYSICS, DT);
  }
  assert.equal(player.grounded, false);
  assert.ok(player.coyoteTimer > 0);

  // Trigger jump while airborne in coyote window
  const events = stepPlayerPhysics(
    player,
    emptyInput({ jumpPressed: true, jumpHeld: true }),
    arena.solids,
    PHYSICS,
    DT
  );
  const jumpEvent = events.find((e) => e.type === 'jump');
  assert.ok(jumpEvent, 'coyote jump should trigger successfully');
  assert.equal(jumpEvent.fromCoyote, true);
  assert.ok(player.vy < -700);
});

test('jump buffering fires immediately upon touching down', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  // Start slightly above floor and falling
  player.y = arena.spawn.y - 24;
  player.vy = 400;
  player.grounded = false;
  player.coyoteTimer = 0;

  let jumped = false;
  for (let i = 0; i < 10; i++) {
    const events = stepPlayerPhysics(
      player,
      emptyInput({ jumpPressed: i === 0, jumpHeld: true }),
      arena.solids,
      PHYSICS,
      DT
    );
    if (events.some((e) => e.type === 'jump')) {
      jumped = true;
      break;
    }
  }
  assert.equal(jumped, true, 'buffered jump should fire immediately upon landing');
  assert.ok(player.vy < -700);
});

test('dash direction prefers held WASD vector and falls back to mouse cursor', () => {
  // WASD held overrides mouse direction
  const wasdDir = computeDashDirection(100, 100, -1, -1, 500, 100, 1);
  assert.ok(Math.abs(wasdDir.x - -Math.SQRT1_2) < 1e-4);
  assert.ok(Math.abs(wasdDir.y - -Math.SQRT1_2) < 1e-4);

  // No movement key held -> dashes straight toward mouse
  const mouseDir = computeDashDirection(100, 100, 0, 0, 100, 0, 1);
  assert.ok(Math.abs(mouseDir.x) < 1e-4);
  assert.ok(Math.abs(mouseDir.y - -1) < 1e-4);
});

test('dash suspends gravity, preserves exit momentum, and enforces cooldown', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  // Place in open center air
  player.x = 600;
  player.y = 320;
  player.grounded = false;
  player.coyoteTimer = 0;

  // Dash straight right while airborne
  const startEvents = stepPlayerPhysics(
    player,
    emptyInput({ moveX: 1, dashPressed: true }),
    arena.solids,
    PHYSICS,
    DT
  );
  assert.ok(startEvents.some((e) => e.type === 'dash'));
  const dashStartY = player.y;
  const dashStartX = player.x;

  // During dash frames, gravity must stay suspended (y stays constant)
  for (let i = 0; i < 6; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
    assert.equal(player.y, dashStartY, 'gravity should be suspended during horizontal dash');
  }
  assert.ok(player.x > dashStartX + 95);

  // Trying to dash immediately while on cooldown must be ignored
  const blockedEvents = stepPlayerPhysics(
    player,
    emptyInput({ moveX: -1, dashPressed: true }),
    arena.solids,
    PHYSICS,
    DT
  );
  assert.ok(!blockedEvents.some((e) => e.type === 'dash'));

  // Run out the dash duration and verify smooth preserved exit momentum
  for (let i = 0; i < 6; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
  }
  assert.equal(player.dashTimer, 0);
  assert.ok(player.vx > PHYSICS.maxRunSpeed, 'dash exit should smoothly preserve extra momentum');
});

test('high-speed dash never tunnels through arena boundary walls', () => {
  const arena = createBattlegroundArena();
  const player = createPlayer(arena);
  const rightWall = arena.solids.find((s) => s.id === 'wall-right')!;
  player.x = rightWall.x - player.w - 30;
  player.y = 500;

  stepPlayerPhysics(player, emptyInput({ moveX: 1, dashPressed: true }), arena.solids, PHYSICS, DT);
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(player, emptyInput({ moveX: 1 }), arena.solids, PHYSICS, DT);
  }
  assert.ok(player.x + player.w <= rightWall.x + 0.001, 'player must stop flush against right wall');
});

test('dampAngle wraps cleanly across +/- PI via shortest arc', () => {
  const start = Math.PI - 0.1;
  const target = -Math.PI + 0.1;
  const next = dampAngle(start, target, 20, 0.05);
  // Crossing the seam goes past PI / wraps toward -PI instead of swinging back through 0
  assert.ok(Math.abs(next) > 2.8, `expected angle near ±PI, got ${next}`);
});
