import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlegroundArena } from './arena';
import {
  computeKnockbackImpulse,
  computeRecoilImpulse,
  interpolateRemotePlayer,
  raycastRect,
  traceWeaponShot,
} from './combat';
import { sanitizeRoomCode } from './net';
import { createPlayer } from './player';
import { WEAPONS } from './weapons';

test('3 weapon classes match exact magazine, damage, and recoil/knockback hierarchy', () => {
  assert.equal(WEAPONS.heavy.magSize, 4);
  assert.equal(WEAPONS.heavy.damage, 100); // One-shot kill

  assert.equal(WEAPONS.light.magSize, 10);
  assert.equal(WEAPONS.light.damage, 35); // 3 shots to kill (105 >= 100)
  assert.ok(WEAPONS.light.damage * 2 < 100 && WEAPONS.light.damage * 3 >= 100);

  assert.equal(WEAPONS.fast.magSize, 24);
  assert.equal(WEAPONS.fast.damage, 20); // 5 shots to kill (100 >= 100)
  assert.ok(WEAPONS.fast.damage * 4 < 100 && WEAPONS.fast.damage * 5 >= 100);

  assert.ok(WEAPONS.heavy.fireInterval > WEAPONS.light.fireInterval);
  assert.ok(WEAPONS.light.fireInterval > WEAPONS.fast.fireInterval);
  assert.ok(WEAPONS.heavy.recoilSpeed > WEAPONS.light.recoilSpeed);
  assert.ok(WEAPONS.light.recoilSpeed > WEAPONS.fast.recoilSpeed);
  assert.ok(WEAPONS.heavy.knockbackSpeed > WEAPONS.light.knockbackSpeed);
  assert.ok(WEAPONS.light.knockbackSpeed > WEAPONS.fast.knockbackSpeed);
});

test('symmetrical battleground arena includes cover walls, pedestals, and bot anchors', () => {
  const arena = createBattlegroundArena();
  assert.equal(arena.width, 1600);
  assert.equal(arena.height, 950);
  assert.equal(arena.solids.filter((s) => s.kind === 'cover').length, 4);
  assert.equal(arena.solids.filter((s) => s.kind === 'platform').length, 7);
  assert.ok(arena.pedestals.some((p) => p.weaponId === 'heavy'));
  assert.ok(arena.pedestals.some((p) => p.weaponId === 'light'));
  assert.ok(arena.pedestals.some((p) => p.weaponId === 'fast'));
  assert.equal(arena.botAnchors.length, 4);

  // Confirm mirror symmetry of P1 & P2 spawns around x=800
  const p1Center = arena.spawnP1.x + 13;
  const p2Center = arena.spawnP2.x + 13;
  assert.equal(p1Center + p2Center, arena.width);
});

test('players always start unarmed', () => {
  const arena = createBattlegroundArena();
  const p1 = createPlayer(arena, 'p1');
  const p2 = createPlayer(arena, 'p2');
  assert.equal(p1.weaponId, null);
  assert.equal(p2.weaponId, null);
  assert.equal(p1.ammo, 0);
});

test('raycast cleanly detects hits and cover walls occlude targets behind them', () => {
  const wall = { id: 'cover', kind: 'cover' as const, x: 200, y: 100, w: 24, h: 80 };
  const botRect = { x: 300, y: 110, w: 28, h: 38 };

  // Shot directly blocked by cover wall
  const blocked = traceWeaponShot(100, 130, 0, 500, [wall], [
    { id: 'b1', kind: 'bot', rect: botRect },
  ]);
  assert.equal(blocked.hitKind, 'solid');
  assert.equal(blocked.hitId, 'cover');
  assert.equal(blocked.endX, 200);

  // Shot clearing top of cover wall hits the target bot
  const direct = raycastRect(100, 130, 400, 130, botRect);
  assert.ok(direct && direct.x === 300);
});

test('recoil pushes shooter backward and knockback pushes target forward with crisp vertical damping', () => {
  const rec = computeRecoilImpulse(0, WEAPONS.heavy.recoilSpeed);
  assert.equal(rec.x, -WEAPONS.heavy.recoilSpeed);

  const kb = computeKnockbackImpulse(1, 0, WEAPONS.heavy.knockbackSpeed);
  assert.equal(kb.x, WEAPONS.heavy.knockbackSpeed);
  assert.ok(kb.y < 0 && kb.y >= -130);
});

test('remote player interpolation smoothly blends small deltas and snaps on respawn', () => {
  const arena = createBattlegroundArena();
  const remote = createPlayer(arena, 'p2');
  const startX = remote.x;

  interpolateRemotePlayer(
    remote,
    {
      x: startX - 24,
      y: remote.y,
      vx: -100,
      vy: 0,
      aimAngle: Math.PI,
      facing: -1,
      grounded: true,
      dashing: false,
      hp: 100,
      alive: true,
      weaponId: 'light',
      ammo: 8,
      reloading: false,
      kills: 1,
      deaths: 0,
      dashCooldownRatio: 1,
      blocking: false,
      blockCooldownRatio: 1,
      empowered: false,
      slowed: false,
      poisoned: false,
      lastReceivedAt: 0,
    },
    1 / 60
  );

  // Should move partially toward target instead of teleporting
  assert.ok(remote.x < startX && remote.x > startX - 24);
  assert.equal(remote.weaponId, 'light');

  // Far jump (>180px) snaps instantaneously
  interpolateRemotePlayer(
    remote,
    {
      x: 150,
      y: remote.y,
      vx: 0,
      vy: 0,
      aimAngle: 0,
      facing: 1,
      grounded: true,
      dashing: false,
      hp: 100,
      alive: true,
      weaponId: null,
      ammo: 0,
      reloading: false,
      kills: 1,
      deaths: 1,
      dashCooldownRatio: 1,
      blocking: false,
      blockCooldownRatio: 1,
      empowered: false,
      slowed: false,
      poisoned: false,
      lastReceivedAt: 0,
    },
    1 / 60
  );
  assert.equal(remote.x, 150);
});

test('room code sanitizer enforces 4-character alphanumeric uppercase codes', () => {
  assert.equal(sanitizeRoomCode('ab-3!z9'), 'AB3Z');
  assert.equal(sanitizeRoomCode('xy7'), 'XY7');
});
