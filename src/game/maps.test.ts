import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCameraTarget } from './camera';
import { BOT_HEIGHT, BOT_WIDTH, PHYSICS, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { createArenaById, MAP_CATALOG, pickNextMapId } from './maps';
import { rectsOverlap } from './physics';
import { createPlayer } from './player';

test('catalog contains all 10 unique spacious (1600x950) maps', () => {
  assert.equal(MAP_CATALOG.length, 10);
  const ids = new Set(MAP_CATALOG.map((m) => m.id));
  const names = new Set(MAP_CATALOG.map((m) => m.name));
  assert.equal(ids.size, 10);
  assert.equal(names.size, 10);

  for (const entry of MAP_CATALOG) {
    const arena = entry.build();
    assert.equal(arena.width, 1600);
    assert.equal(arena.height, 950);
    assert.ok(arena.pedestals.length >= 3 && arena.pedestals.length <= 4, `${entry.name} pedestal count`);
    assert.ok(arena.pedestals.some((p) => p.weaponId === 'heavy'), `${entry.name} must include a heavy weapon`);
    assert.ok(arena.botAnchors.length === 4, `${entry.name} bot anchor count`);
  }
});

test('all 10 maps have clear P1/P2 spawns, grounded pedestals, and unobstructed bots', () => {
  for (const entry of MAP_CATALOG) {
    const arena = entry.build();
    const p1Rect = {
      x: arena.spawnP1.x,
      y: arena.spawnP1.y,
      w: PHYSICS.playerWidth,
      h: PHYSICS.playerHeight,
    };
    const p2Rect = {
      x: arena.spawnP2.x,
      y: arena.spawnP2.y,
      w: PHYSICS.playerWidth,
      h: PHYSICS.playerHeight,
    };

    for (const s of arena.solids) {
      assert.equal(rectsOverlap(p1Rect, s), false, `${entry.name}: P1 overlaps ${s.id}`);
      assert.equal(rectsOverlap(p2Rect, s), false, `${entry.name}: P2 overlaps ${s.id}`);
    }

    // Verify open headroom (>= 120px) above both spawns
    const p1Head = { x: p1Rect.x, y: p1Rect.y - 110, w: p1Rect.w, h: 108 };
    const p2Head = { x: p2Rect.x, y: p2Rect.y - 110, w: p2Rect.w, h: 108 };
    for (const s of arena.solids) {
      assert.equal(rectsOverlap(p1Head, s), false, `${entry.name}: P1 headroom blocked by ${s.id}`);
      assert.equal(rectsOverlap(p2Head, s), false, `${entry.name}: P2 headroom blocked by ${s.id}`);
    }

    // Every weapon pedestal sits cleanly on top of a solid surface
    for (const ped of arena.pedestals) {
      const supported = arena.solids.some(
        (s) => s.kind !== 'ceiling' && Math.abs(s.y - ped.y) <= 1 && ped.x >= s.x + 12 && ped.x <= s.x + s.w - 12
      );
      assert.ok(supported, `${entry.name}: pedestal ${ped.id} must rest on a solid surface`);
    }

    // Every bot sits cleanly on top of a surface with no overlap
    for (const b of arena.botAnchors) {
      const bRect = {
        x: b.x - BOT_WIDTH * 0.5,
        y: b.y - BOT_HEIGHT,
        w: BOT_WIDTH,
        h: BOT_HEIGHT,
      };
      for (const s of arena.solids) {
        assert.equal(rectsOverlap(bRect, s), false, `${entry.name}: bot ${b.id} overlaps ${s.id}`);
      }
      const supported = arena.solids.some(
        (s) => s.kind !== 'ceiling' && Math.abs(s.y - b.y) <= 1 && b.x >= s.x + 10 && b.x <= s.x + s.w - 10
      );
      assert.ok(supported, `${entry.name}: bot ${b.id} must stand on a solid surface`);
    }
  }
});

test('pickNextMapId advances sequentially and avoids repeats in random mode', () => {
  const next = pickNextMapId('copper-foundry', false);
  assert.equal(next, 'cyan-overpass');
  const wrapped = pickNextMapId('void-nexus', false);
  assert.equal(wrapped, 'copper-foundry');

  for (let i = 0; i < 20; i++) {
    assert.notEqual(pickNextMapId('rust-silo', true), 'rust-silo');
  }
});

test('dynamic camera zooms in on solo player and zooms out when 2 players separate', () => {
  const arena = createArenaById('void-nexus');
  const p1 = createPlayer(arena, 'p1');
  const p2 = createPlayer(arena, 'p2');

  const titleCam = computeCameraTarget(WORLD_WIDTH, WORLD_HEIGHT, 1440, 900, true, p1, p2, {
    x: 800,
    y: 450,
  });
  assert.equal(titleCam.zoom, 1.0);
  assert.equal(titleCam.x, WORLD_WIDTH * 0.5);

  const soloCam = computeCameraTarget(WORLD_WIDTH, WORLD_HEIGHT, 1440, 900, false, p1, null, {
    x: p1.x + 200,
    y: p1.y,
  });
  assert.ok(soloCam.zoom > 1.05, 'solo camera should gently zoom in');

  const farP2Cam = computeCameraTarget(WORLD_WIDTH, WORLD_HEIGHT, 1440, 900, false, p1, p2, {
    x: p1.x,
    y: p1.y,
  });
  assert.ok(farP2Cam.zoom < soloCam.zoom, '2-player camera should zoom out when players are far apart');
  assert.ok(farP2Cam.zoom >= 1.0);
});
