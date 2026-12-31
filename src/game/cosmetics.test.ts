import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlegroundArena } from './arena';
import {
  COLOR_OPTIONS,
  createCosmeticMotionState,
  DEFAULT_P1_LOADOUT,
  DEFAULT_P2_LOADOUT,
  FACE_OPTIONS,
  getColorDef,
  HAT_OPTIONS,
  OUTFIT_OPTIONS,
  randomizeLoadout,
  sanitizeLoadout,
  stepCosmeticPhysics,
} from './cosmetics';
import { applyPlayerLoadout, createPlayer, resetPlayer, respawnPlayer } from './player';

test('cosmetics registry contains 12 colors, 16 faces, 24 hats, and 22 outfits with curated hex palettes', () => {
  assert.equal(COLOR_OPTIONS.length, 12);
  assert.equal(FACE_OPTIONS.length, 16);
  assert.equal(HAT_OPTIONS.length, 24);
  assert.equal(OUTFIT_OPTIONS.length, 22);

  assert.equal(new Set(COLOR_OPTIONS.map((c) => c.id)).size, 12);
  assert.equal(new Set(FACE_OPTIONS.map((f) => f.id)).size, 16);
  assert.equal(new Set(HAT_OPTIONS.map((h) => h.id)).size, 24);
  assert.equal(new Set(OUTFIT_OPTIONS.map((o) => o.id)).size, 22);

  const expectedHex: Record<string, string> = {
    'crisp-white': '#F1F5F9',
    'electric-cyan': '#00D4FF',
    'coral-crimson': '#F43F5E',
    'warm-copper': '#E07A2B',
    'acid-lime': '#A3E635',
    'gloomy-magenta': '#D946EF',
    'solar-amber': '#FBBF24',
    'deep-violet': '#8B5CF6',
    'mint-pulse': '#2DD4BF',
    'obsidian-matte': '#1E293B',
    'rose-gold': '#FB7185',
    'ice-blue': '#7DD3FC',
  };
  for (const [id, hex] of Object.entries(expectedHex)) {
    assert.equal(getColorDef(id).body, hex, `color ${id} hex mismatch`);
  }
  assert.equal(getColorDef('obsidian-matte').rim, '#F8FAFC');
});

test('sanitizeLoadout validates all 4 fields and stays backward compatible when faceId is omitted', () => {
  assert.deepEqual(sanitizeLoadout(null, DEFAULT_P2_LOADOUT), DEFAULT_P2_LOADOUT);
  assert.deepEqual(
    sanitizeLoadout(
      { colorId: 'nope', faceId: 'bogus', hatId: 'invalid', outfitId: 123 },
      DEFAULT_P1_LOADOUT
    ),
    DEFAULT_P1_LOADOUT
  );
  // Legacy localStorage payload missing faceId falls back cleanly to classic
  assert.deepEqual(
    sanitizeLoadout({ colorId: 'solar-amber', hatId: 'neon-crown', outfitId: 'cape' }),
    { colorId: 'solar-amber', faceId: 'classic', hatId: 'neon-crown', outfitId: 'cape' }
  );
  assert.deepEqual(
    sanitizeLoadout({
      colorId: 'deep-violet',
      faceId: 'shadow-smile',
      hatId: 'floating-eye',
      outfitId: 'shadow-tendrils',
    }),
    {
      colorId: 'deep-violet',
      faceId: 'shadow-smile',
      hatId: 'floating-eye',
      outfitId: 'shadow-tendrils',
    }
  );
});

test('randomizeLoadout always returns valid IDs across all 4 categories', () => {
  const colors = new Set(COLOR_OPTIONS.map((c) => c.id));
  const faces = new Set(FACE_OPTIONS.map((f) => f.id));
  const hats = new Set(HAT_OPTIONS.map((h) => h.id));
  const outfits = new Set(OUTFIT_OPTIONS.map((o) => o.id));
  for (let i = 0; i < 60; i++) {
    const r = randomizeLoadout();
    assert.ok(colors.has(r.colorId));
    assert.ok(faces.has(r.faceId));
    assert.ok(hats.has(r.hatId));
    assert.ok(outfits.has(r.outfitId));
  }
});

test('applyPlayerLoadout updates visuals without changing hitbox dimensions and survives respawn/reset', () => {
  const arena = createBattlegroundArena();
  const p = createPlayer(arena, 'p1');
  const origW = p.w;
  const origH = p.h;

  applyPlayerLoadout(p, {
    colorId: 'gloomy-magenta',
    faceId: 'spider',
    hatId: 'jester-hat',
    outfitId: 'tesla-coils',
  });
  assert.equal(p.w, origW);
  assert.equal(p.h, origH);
  assert.equal(p.color, '#D946EF');

  respawnPlayer(p, arena);
  assert.equal(p.loadout.faceId, 'spider');
  assert.equal(p.loadout.hatId, 'jester-hat');
  assert.equal(p.loadout.outfitId, 'tesla-coils');
  assert.equal(p.w, origW);
  assert.equal(p.h, origH);

  resetPlayer(p, arena);
  assert.equal(p.loadout.colorId, 'gloomy-magenta');
  assert.equal(p.loadout.faceId, 'spider');
});

test('stepCosmeticPhysics updates hat lag, tilt, antenna, propeller spin, jester swing, cape, ribbons, shadow tendrils, and mummy strip', () => {
  const idle = createCosmeticMotionState();
  stepCosmeticPhysics(idle, 400, 300, 20, 0, 0, 1, 1, 0.016, 0.1);
  assert.equal(idle.initialized, true);
  assert.equal(idle.capePoints.length, 6);
  assert.equal(idle.ribbonA.length, 5);
  assert.equal(idle.ribbonB.length, 5);
  assert.equal(idle.shadowTrails.length, 3);
  assert.equal(idle.mummyStrip.length, 5);

  const fast = createCosmeticMotionState();
  stepCosmeticPhysics(fast, 400, 300, 20, 0, 0, 1, 1, 0.016, 0.1);

  for (let i = 0; i < 12; i++) {
    stepCosmeticPhysics(idle, 400, 300, 20, 0, 0, 1, 1, 0.016, 0.1 + i * 0.016);
    stepCosmeticPhysics(fast, 400 + i * 8, 300 + i * 10, 20, 520, 620, 1, 1.15, 0.016, 0.1 + i * 0.016);
  }
  assert.ok(fast.hatOffsetY < 0, 'falling causes hat upward lag');
  assert.ok(fast.hatTilt < 0, 'moving right tilts hat slightly backward');
  assert.ok(fast.antennaAngle < 0, 'moving right bends springy antenna backward');
  assert.ok(fast.propellerAngle > idle.propellerAngle, 'propeller spins faster when moving');
  assert.ok(fast.jesterSwing < 0, 'jester tips swing backward when moving right');
  assert.ok(fast.capePoints[5].x < fast.capePoints[0].x, 'cape trails behind moving player');
  assert.ok(fast.ribbonA[4].x < fast.ribbonA[0].x, 'bandana ribbon trails behind player');
  assert.ok(fast.shadowTrails[1][4].x < fast.shadowTrails[1][0].x, 'shadow tendrils trail behind moving player');
  assert.ok(fast.mummyStrip[4].x < fast.mummyStrip[0].x, 'mummy bandage trails behind moving player');
});
