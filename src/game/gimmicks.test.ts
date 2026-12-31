import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGimmickBulletHit,
  applyGimmicksSync,
  createGimmicksForMap,
  getConveyorPushAt,
  getEffectiveSolids,
  getGravityScaleAt,
  getPendulumRect,
  getStaticCacheSolids,
  serializeGimmicks,
  stepGimmicks,
  traceShotWithGimmicks,
} from './gimmicks';
import { PHYSICS } from './constants';
import { createArenaById, MAP_CATALOG } from './maps';
import { stepPlayerPhysics } from './physics';
import { createPlayer } from './player';

const NEUTRAL_INPUT = {
  moveX: 0 as const,
  moveY: 0 as const,
  jumpHeld: false,
  jumpPressed: false,
  jumpReleased: false,
  dashPressed: false,
  blockPressed: false,
  shootHeld: false,
  shootPressed: false,
  reloadPressed: false,
  pickupPressed: false,
  mouseWorld: { x: 800, y: 450 },
  hasMouseMoved: false,
};

test('every map defines a unique atmosphere and active signature gimmick', () => {
  const atmospheres = new Set(MAP_CATALOG.map((m) => m.build().theme.atmosphere));
  assert.equal(atmospheres.size, 10);

  for (const entry of MAP_CATALOG) {
    const arena = entry.build();
    const g = createGimmicksForMap(arena);
    const totalGimmicks =
      g.movingPlatforms.length +
      g.hazardPits.length +
      g.jumpPads.length +
      g.conveyors.length +
      g.portals.length +
      g.windTunnels.length +
      g.lowGravFields.length +
      g.destructibles.length +
      g.crates.length +
      g.barrels.length +
      g.lasers.length +
      g.crumblers.length +
      (g.pendulum ? 1 : 0);
    assert.ok(totalGimmicks >= 1, `${entry.id} must have at least one signature gimmick`);
  }
});

test('Copper Foundry: moving platform carries grounded player and lava pit kills', () => {
  const arena = createArenaById('copper-foundry');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const mp = g.movingPlatforms[0];

  // Place player squarely on top of the left lift
  p.x = mp.x + 20;
  p.y = mp.y - p.h;
  p.grounded = true;
  p.alive = true;

  // Step from time 0 so lift starts at startY and moves upward
  stepGimmicks(g, arena, p, null, [], 0.016, true);
  const startY = mp.y;
  p.y = mp.y - p.h;
  p.grounded = true;
  stepGimmicks(g, arena, p, null, [], 0.5, true);
  assert.notEqual(mp.y, startY);
  assert.ok(Math.abs(p.y + p.h - mp.y) < 1, 'grounded player should ride vertically with moving platform');

  // Touch molten pit -> lava_kill event
  const pit = g.hazardPits[0];
  p.x = pit.x + 40;
  p.y = pit.y - 4;
  p.grounded = false;
  const events = stepGimmicks(g, arena, p, null, [], 0.016, true);
  assert.ok(events.some((e) => e.type === 'lava_kill' && e.target === 'player'));
});

test('Cyan Overpass: jump pad launches skyward and conveyor pushes horizontally', () => {
  const arena = createArenaById('cyan-overpass');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');

  const pad = g.jumpPads[0];
  p.x = pad.x + 10;
  p.y = pad.y - p.h + 4;
  p.vy = 0;
  const events = stepGimmicks(g, arena, p, null, [], 0.016, true);
  assert.ok(events.some((e) => e.type === 'jump_pad'));
  assert.equal(p.vy, pad.launchVy);
  assert.equal(p.grounded, false);

  const conv = g.conveyors[0];
  p.x = conv.x + 60;
  p.y = conv.y - p.h;
  p.grounded = true;
  p.dashTimer = 0;
  const prevX = p.x;
  assert.equal(getConveyorPushAt(g, p.x, p.y, p.w, p.h), conv.pushSpeed);
  stepGimmicks(g, arena, p, null, [], 0.1, true);
  assert.ok(p.x > prevX + 10, 'conveyor should push grounded player right');
});

test('Velvet Arcade: portals warp both player and hitscan shots preserving velocity/angle', () => {
  const arena = createArenaById('velvet-arcade');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const pair = g.portals[0];

  p.x = pair.a.x - p.w * 0.5;
  p.y = pair.a.y - p.h * 0.5;
  p.vx = 280;
  p.vy = -120;
  const events = stepGimmicks(g, arena, p, null, [], 0.016, true);
  assert.ok(events.some((e) => e.type === 'portal_warp'));
  assert.ok(p.x > 1300, 'player should exit near right portal');
  assert.equal(p.vx, 280);
  assert.equal(p.vy, -120);
  assert.ok((p.portalCooldownTimer ?? 0) > 0);

  // Shooting straight left into portal A exits portal B going left
  const shot = traceShotWithGimmicks(pair.a.x + 120, pair.a.y, Math.PI, 900, arena, g, [], 'light');
  assert.equal(shot.warpedThroughPortal, true);
  assert.equal(shot.segments.length, 2);
  assert.ok(shot.segments[1].x1 > 1400);
});

test('Rust Silo: wind tunnel lifts players upward and curves fast projectiles', () => {
  const arena = createArenaById('rust-silo');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const wt = g.windTunnels[0];

  p.x = wt.x + wt.w * 0.5 - p.w * 0.5;
  p.y = wt.y + wt.h * 0.5;
  p.vy = 100;
  p.dashTimer = 0;
  stepGimmicks(g, arena, p, null, [], 0.1, true);
  assert.ok(p.vy < 0, 'updraft should lift player upward');

  const fastShot = traceShotWithGimmicks(wt.x - 100, wt.y + 200, 0, 700, arena, g, [], 'fast');
  assert.ok(fastShot.segments[0].cy !== undefined, 'fast shot crossing wind tunnel gets curve control point');
  const heavyShot = traceShotWithGimmicks(wt.x - 100, wt.y + 200, 0, 700, arena, g, [], 'heavy');
  assert.equal(heavyShot.segments[0].cy, undefined, 'heavy shot ignores wind curve');
});

test('Moss Reactor: low-gravity field reduces gravity by 60% and boosts knockback', () => {
  const arena = createArenaById('moss-reactor');
  const g = createGimmicksForMap(arena);
  const f = g.lowGravFields[0];

  const inside = getGravityScaleAt(g, f.cx, f.cy);
  assert.equal(inside.inLowGrav, true);
  assert.equal(inside.gravityScale, 0.4);
  assert.equal(inside.knockbackBoost, 1.45);

  const outside = getGravityScaleAt(g, 100, 100);
  assert.equal(outside.inLowGrav, false);
  assert.equal(outside.gravityScale, 1);

  const pNorm = createPlayer(arena, 'p1');
  const pLow = createPlayer(arena, 'p1');
  pNorm.x = pLow.x = f.cx;
  pNorm.y = pLow.y = f.cy;
  pNorm.grounded = pLow.grounded = false;
  pNorm.vy = pLow.vy = 0;

  stepPlayerPhysics(pNorm, NEUTRAL_INPUT, [], PHYSICS, 0.1, 1);
  stepPlayerPhysics(pLow, NEUTRAL_INPUT, [], PHYSICS, 0.1, inside.gravityScale);
  assert.ok(pLow.vy < pNorm.vy * 0.5, `expected low-grav vy (${pLow.vy}) < 50% of normal (${pNorm.vy})`);
});

test('Amber Cathedral: destructible cover cracks, shatters, and disappears from effective solids', () => {
  const arena = createArenaById('amber-cathedral');
  const g = createGimmicksForMap(arena);
  const d = g.destructibles[0];

  assert.ok(!getStaticCacheSolids(arena, g).some((s) => s.id === d.solidId));
  assert.ok(getEffectiveSolids(arena, g).some((s) => s.id === d.solidId));

  const crack = applyGimmickBulletHit(g, 'destructible', d.id, 30, 1, 0, d.x, d.y + 10, 100);
  assert.equal(crack?.type, 'block_crack');
  assert.equal(d.alive, true);

  const shatter = applyGimmickBulletHit(g, 'destructible', d.id, 200, 1, 0, d.x, d.y + 10, 100);
  assert.equal(shatter?.type, 'block_shatter');
  assert.equal(d.alive, false);
  assert.ok(!getEffectiveSolids(arena, g).some((s) => s.id === d.solidId));
});

test('Neon Docks: crates slide from impulse and explosive barrels chain-react', () => {
  const arena = createArenaById('neon-docks');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const crate = g.crates[0];
  const prevX = crate.x;

  applyGimmickBulletHit(g, 'crate', crate.id, 0, 1, 0, crate.x, crate.y + 10, 260);
  assert.ok(crate.vx > 100);
  stepGimmicks(g, arena, p, null, [], 0.1, true);
  assert.ok(crate.x > prevX);

  const b1 = g.barrels[0];
  const b2 = g.barrels[1];
  applyGimmickBulletHit(g, 'barrel', b1.id, 50, 1, 0, b1.x, b1.y, 100);
  assert.ok(b1.fuseTimer > 0);
  const ev1 = stepGimmicks(g, arena, p, null, [], 0.08, true);
  assert.ok(ev1.some((e) => e.type === 'barrel_explode' && e.id === b1.id));
  assert.equal(b1.alive, false);
  assert.ok(b2.fuseTimer > 0, 'nearby barrel should catch chain-reaction fuse');
});

test('Static Lab: laser beams cycle idle -> warning -> firing and kill player when active', () => {
  const arena = createArenaById('static-lab');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const l = g.lasers[0]; // cycleOffset 0, idle 2.2s, warn 1.2s, fire 0.8s

  p.x = 200;
  p.y = l.y1 - p.h * 0.5;
  p.alive = true;

  stepGimmicks(g, arena, p, null, [], 2.3, true);
  assert.equal(l.phase, 'warning');
  const evFire = stepGimmicks(g, arena, p, null, [], 1.3, true);
  assert.equal(l.phase, 'firing');
  assert.ok(evFire.some((e) => e.type === 'laser_kill' && e.target === 'player'));
});

test('Sunset Quarry: crumbling platform shakes 0.7s, drops, and regenerates 3.0s later', () => {
  const arena = createArenaById('sunset-quarry');
  const g = createGimmicksForMap(arena);
  const p = createPlayer(arena, 'p1');
  const c = g.crumblers[0];

  p.x = c.x + 20;
  p.y = c.y - p.h;
  p.grounded = true;
  p.alive = true;

  const evShake = stepGimmicks(g, arena, p, null, [], 0.02, true);
  assert.equal(c.phase, 'shaking');
  assert.ok(evShake.some((e) => e.type === 'crumble_shake'));

  const evBreak = stepGimmicks(g, arena, p, null, [], 0.75, true);
  assert.equal(c.phase, 'broken');
  assert.ok(evBreak.some((e) => e.type === 'crumble_break'));
  assert.ok(!getEffectiveSolids(arena, g).some((s) => s.id === c.solidId));

  const evRestore = stepGimmicks(g, arena, p, null, [], 3.05, true);
  assert.equal(c.phase, 'solid');
  assert.ok(evRestore.some((e) => e.type === 'crumble_restore'));
  assert.ok(getEffectiveSolids(arena, g).some((s) => s.id === c.solidId));
});

test('Void Nexus: swinging pendulum blocks bullets and gains angular velocity when shot', () => {
  const arena = createArenaById('void-nexus');
  const g = createGimmicksForMap(arena);
  const p = g.pendulum!;
  const rect = getPendulumRect(p);
  const prevVel = p.angVel;

  const hit = traceShotWithGimmicks(rect.x - 120, rect.y + rect.h * 0.5, 0, 500, arena, g, [], 'heavy');
  assert.equal(hit.hitKind, 'pendulum');

  const ev = applyGimmickBulletHit(g, 'pendulum', p.id, 0, 1, 0, rect.x, rect.y + rect.h * 0.5, 320);
  assert.equal(ev?.type, 'pendulum_bump');
  assert.notEqual(p.angVel, prevVel);
});

test('serializeGimmicks and applyGimmicksSync preserve dynamic state across peers', () => {
  const arenaHost = createArenaById('amber-cathedral');
  const host = createGimmicksForMap(arenaHost);
  const client = createGimmicksForMap(arenaHost);
  host.time = 4.25;
  host.destructibles[0].hp = 12;
  host.destructibles[1].alive = false;
  host.destructibles[1].hp = 0;

  const payload = serializeGimmicks(host);
  applyGimmicksSync(client, payload);

  assert.equal(client.time, 4.25);
  assert.equal(client.destructibles[0].hp, 12);
  assert.equal(client.destructibles[1].alive, false);
});
