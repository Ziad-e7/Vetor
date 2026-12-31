import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlegroundArena } from './arena';
import {
  ABILITIES,
  ALL_CARD_IDS,
  CARDS,
  computeCardStats,
  createShuffledDeck,
  drawDraftChoices,
  RARITY_COLOR,
} from './cards';
import {
  AEGIS_RECHARGE_TIME,
  BLOCK_BASE_COOLDOWN,
  BLOCK_RADIUS,
  BLOCK_SHOCKWAVE_RADIUS,
  PHYSICS,
  FROST_SLOW_MULT,
  GRAVITY_SHOT_DURATION,
  GRAVITY_SHOT_RADIUS,
  VORTEX_RADIUS,
} from './constants';
import {
  confirmDraftPick,
  createInitialMatchState,
  registerRoundWin,
  resetStateForRematch,
  setDraftHover,
  stepMatchState,
} from './match';
import { stepPlayerPhysics } from './physics';
import {
  applyPlayerCardStats,
  createPlayer,
  tickPlayerStatus,
  triggerAegisRecharge,
} from './player';
import {
  createProjectile,
  createZoneEffect,
  deflectProjectilesInRadius,
  stepProjectiles,
  stepZones,
} from './projectiles';
import type { PlayerInputFrame, SolidSurface } from './types';

function makeInput(overrides: Partial<PlayerInputFrame> = {}): PlayerInputFrame {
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
    mouseWorld: { x: 600, y: 220 },
    hasMouseMoved: false,
    ...overrides,
  };
}

test('ABILITIES registry contains all 30 unique abilities across 3 categories with valid rarities', () => {
  assert.equal(ABILITIES.length, 30);
  assert.equal(CARDS.length, 30);
  assert.equal(new Set(ALL_CARD_IDS).size, 30);

  const byCat = { ballistics: 0, movement: 0, tactical: 0 };
  for (const card of ABILITIES) {
    assert.ok(card.name.length > 0);
    assert.ok(card.description.length > 0);
    assert.ok(RARITY_COLOR[card.rarity]);
    byCat[card.category] += 1;
  }
  assert.equal(byCat.ballistics, 10);
  assert.equal(byCat.movement, 10);
  assert.equal(byCat.tactical, 10);
  assert.equal(RARITY_COLOR.common, '#22d3ee');
  assert.equal(RARITY_COLOR.rare, '#f59e0b');
  assert.equal(RARITY_COLOR.chaos, '#d946ef');
});

test('Fisher-Yates deck draws 30 unique abilities with zero repeats across 10 drafts', () => {
  let deck = createShuffledDeck();
  const seen = new Set<string>();
  for (let i = 0; i < 10; i++) {
    const { choices, remaining } = drawDraftChoices(deck, 3);
    assert.equal(choices.length, 3);
    for (const c of choices) {
      assert.equal(seen.has(c), false, `duplicate ability drawn: ${c}`);
      seen.add(c);
    }
    deck = remaining;
  }
  assert.equal(seen.size, 30);
  assert.equal(deck.length, 0);
});

test('ability modifier stacking combines ballistics, movement, and tactical buffs accurately', () => {
  const stats = computeCardStats([
    'ricochet-master',
    'split-shot',
    'smart-curve',
    'heavy-slug',
    'explosive-tips',
    'sleight-of-hand',
    'drum-mag',
    'bullet-hose',
    'vampire-rounds',
    'ghost-piercer',
    'double-dash',
    'low-g-boots',
    'triple-jump',
    'blink-dash',
    'dash-deflect',
    'overclocked-legs',
    'micro-frame',
    'titan-plating',
    'recoil-rocket',
    'spider-grip',
    'aegis-bubble',
    'ghost-cloak',
    'gravity-shots',
    'cryo-rounds',
    'knockback-king',
    'golden-finale',
    'second-wind',
    'static-thorns',
    'hot-swap',
    'chaos-pulse',
  ]);

  assert.equal(stats.extraBounces, 3);
  assert.equal(stats.splitShotStacks, 1);
  assert.equal(stats.homingStacks, 1);
  assert.ok(Math.abs(stats.bulletSizeMult - 1.5) < 1e-6);
  assert.ok(Math.abs(stats.damageMult - 1.4) < 1e-6);
  assert.ok(Math.abs(stats.knockbackMult - 2.9) < 1e-6); // 1.45 * 2.0
  assert.equal(stats.explosiveStacks, 1);
  assert.ok(Math.abs(stats.reloadMult - 0.5) < 1e-6);
  assert.equal(stats.reloadShockwaveStacks, 1);
  assert.ok(Math.abs(stats.magCapacityMult - 1.6) < 1e-6);
  assert.ok(Math.abs(stats.fireRateMult - 1.35) < 1e-6);
  assert.ok(stats.spreadAdd > 0);
  assert.ok(Math.abs(stats.lifesteal - 0.3) < 1e-6);
  assert.equal(stats.wallPierce, 1);

  assert.equal(stats.extraDashes, 1);
  assert.ok(Math.abs(stats.gravityMult - 0.65) < 1e-6);
  assert.ok(Math.abs(stats.airControlMult - 1.4) < 1e-6);
  assert.equal(stats.extraJumps, 1);
  assert.equal(stats.blinkDash, true);
  assert.equal(stats.dashDeflectStacks, 1);
  assert.ok(Math.abs(stats.speedMult - 1.3) < 1e-6);
  assert.ok(Math.abs(stats.wallJumpBoost - 1.22) < 1e-6);
  assert.ok(Math.abs(stats.sizeMult - 0.75) < 1e-6);
  assert.ok(Math.abs(stats.maxHpMult - 1.4) < 1e-6);
  assert.ok(Math.abs(stats.knockbackResistMult - 0.5) < 1e-6);
  assert.ok(Math.abs(stats.recoilMult - 2.2) < 1e-6);
  assert.equal(stats.spiderGrip, true);

  assert.equal(stats.aegisBubbleStacks, 1);
  assert.equal(stats.ghostCloakStacks, 1);
  assert.equal(stats.gravityShotStacks, 1);
  assert.equal(stats.cryoStacks, 1);
  assert.equal(stats.goldenFinaleStacks, 1);
  assert.equal(stats.secondWindCharges, 1);
  assert.ok(Math.abs(stats.staticThornsRatio - 0.25) < 1e-6);
  assert.equal(stats.hotSwapStacks, 1);
  assert.equal(stats.chaosPulseStacks, 1);
});

test('applyPlayerCardStats applies Titan Plating, Micro Frame (foot-anchored), Double Dash, Triple Jump, and Aegis Bubble', () => {
  const arena = createBattlegroundArena();
  const p = createPlayer(arena, 'p1');
  const feetY = p.y + p.h;
  const baseW = p.w;
  p.hp = 50; // 50%

  applyPlayerCardStats(
    p,
    ['titan-plating', 'micro-frame', 'double-dash', 'triple-jump', 'aegis-bubble', 'second-wind'],
    false
  );

  assert.equal(p.maxHp, 140);
  assert.equal(p.hp, 70);
  assert.ok(p.w < baseW, 'micro-frame shrinks width');
  assert.ok(Math.abs(p.y + p.h - feetY) < 1e-6, 'feet remain anchored on scale change');
  assert.equal(p.blockCooldownMax, BLOCK_BASE_COOLDOWN);
  assert.equal(p.dashChargesMax, 2);
  assert.equal(p.airJumpsMax, 1);
  assert.equal(p.aegisReady, true);
  assert.equal(p.phoenixUsedThisRound, false);
});

test('Spider Grip halts downward wall-slide and Overclocked Legs boosts wall-jump kick', () => {
  const arena = createBattlegroundArena();
  const wall: SolidSurface = { id: 'w', x: 300, y: 100, w: 30, h: 400, kind: 'wall' };

  const normalP = createPlayer(arena, 'p1');
  normalP.x = wall.x - normalP.w;
  normalP.y = 220;
  normalP.vx = 0;
  normalP.vy = 260;
  normalP.grounded = false;
  normalP.wallSlideDir = 1;

  const spiderP = createPlayer(arena, 'p2');
  spiderP.x = wall.x - spiderP.w;
  spiderP.y = 220;
  spiderP.vx = 0;
  spiderP.vy = 260;
  spiderP.grounded = false;
  spiderP.wallSlideDir = 1;

  const inputRight = makeInput({ moveX: 1 });

  stepPlayerPhysics(normalP, inputRight, [wall], PHYSICS, 1 / 60);
  stepPlayerPhysics(spiderP, inputRight, [wall], PHYSICS, 1 / 60, 1, 1, {
    spiderGrip: true,
  });
  assert.ok(normalP.vy > 0, 'normal player slides downward');
  assert.equal(spiderP.vy, 0, 'spider-grip player clings at 0 downward speed');

  // Test wall-jump boost
  const jumpInput = makeInput({ jumpPressed: true, jumpHeld: true });
  const boostedP = createPlayer(arena, 'p1');
  boostedP.x = wall.x - boostedP.w;
  boostedP.y = 220;
  boostedP.grounded = false;
  boostedP.coyoteTimer = 0;
  boostedP.lastWallDir = 1;
  boostedP.wallCoyoteTimer = 0.1;

  const baseJumpP = createPlayer(arena, 'p2');
  baseJumpP.x = wall.x - baseJumpP.w;
  baseJumpP.y = 220;
  baseJumpP.grounded = false;
  baseJumpP.coyoteTimer = 0;
  baseJumpP.lastWallDir = 1;
  baseJumpP.wallCoyoteTimer = 0.1;

  stepPlayerPhysics(baseJumpP, jumpInput, [wall], PHYSICS, 1 / 60);
  stepPlayerPhysics(boostedP, jumpInput, [wall], PHYSICS, 1 / 60, 1, 1, {
    wallJumpBoost: 1.22,
  });
  assert.ok(Math.abs(boostedP.vx) > Math.abs(baseJumpP.vx), 'wallJumpBoost increases kick speed');
});

test('Low-G Boots and Cryo Rounds 40% slow integrate cleanly with physics', () => {
  const arena = createBattlegroundArena();
  assert.equal(FROST_SLOW_MULT, 0.6);

  const lowGP = createPlayer(arena, 'p1');
  lowGP.x = 400;
  lowGP.y = 400;
  lowGP.grounded = false;
  lowGP.vx = 0;
  lowGP.vy = 0;

  const baseP = createPlayer(arena, 'p2');
  baseP.x = 400;
  baseP.y = 400;
  baseP.grounded = false;
  baseP.vx = 0;
  baseP.vy = 0;

  const slowedP = createPlayer(arena, 'p1');
  slowedP.x = 400;
  slowedP.y = 400;
  slowedP.grounded = false;
  slowedP.vx = 0;
  slowedP.vy = 0;

  const moveRight = makeInput({ moveX: 1 });
  stepPlayerPhysics(lowGP, moveRight, [], PHYSICS, 0.1, 0.65, 1, {
    airControlMult: 1.4,
  });
  stepPlayerPhysics(baseP, moveRight, [], PHYSICS, 0.1, 1, 1, { airControlMult: 1 });
  stepPlayerPhysics(slowedP, moveRight, [], PHYSICS, 0.1, 1, FROST_SLOW_MULT, {
    airControlMult: 1,
  });

  assert.ok(lowGP.vy < baseP.vy, 'Low-G Boots reduces gravity drop');
  assert.ok(lowGP.vx > baseP.vx, 'Low-G Boots enhances air control');
  assert.ok(slowedP.vx < baseP.vx, 'Cryo 40% slow reduces horizontal speed');
});

test('Block deflects enemy projectiles and Shockwave expands the deflection radius', () => {
  const arena = createBattlegroundArena();
  const p1 = createPlayer(arena, 'p1');
  p1.x = 500;
  p1.y = 400;
  const cx = p1.x + p1.w * 0.5;
  const cy = p1.y + p1.h * 0.5;

  const closeProj = createProjectile({
    ownerId: 'p2',
    weaponId: 'light',
    x: cx + BLOCK_RADIUS - 6,
    y: cy,
    vx: -500,
    vy: 0,
    damage: 20,
    knockback: 100,
    color: '#22d3ee',
  });
  const farProj = createProjectile({
    ownerId: 'p2',
    weaponId: 'light',
    x: cx + BLOCK_SHOCKWAVE_RADIUS - 20,
    y: cy,
    vx: -500,
    vy: 0,
    damage: 20,
    knockback: 100,
    color: '#22d3ee',
  });

  const normalEvents = deflectProjectilesInRadius([closeProj, farProj], p1, BLOCK_RADIUS, 'p1-n');
  assert.equal(normalEvents.length, 1);
  assert.equal(closeProj.ownerId, 'p1');
  assert.ok(closeProj.vx > 0, 'close bullet reflected away');
  assert.equal(farProj.ownerId, 'p2', 'far bullet untouched by base Block');

  const waveEvents = deflectProjectilesInRadius([closeProj, farProj], p1, BLOCK_SHOCKWAVE_RADIUS, 'p1-w');
  assert.equal(waveEvents.length, 1);
  assert.equal(farProj.ownerId, 'p1');
  assert.ok(farProj.vx > 0, 'far bullet reflected by Shockwave');
});

test('projectiles emit Split Shot on wall impact, spawn Gravity Vortex on impact, curve with Smart Curve, and pierce walls', () => {
  const arena = createBattlegroundArena();
  const p1 = createPlayer(arena, 'p1');
  const p2 = createPlayer(arena, 'p2');
  p1.x = 200;
  p1.y = 400;
  p2.x = 600;
  p2.y = 260;

  const innerWall: SolidSurface = {
    id: 'inner_wall',
    x: 400,
    y: 350,
    w: 24,
    h: 160,
    kind: 'cover',
  };

  // Split Shot emits split_shot event on wall hit
  const spProj = createProjectile({
    ownerId: 'p1',
    weaponId: 'light',
    x: 360,
    y: 420,
    vx: 600,
    vy: 0,
    damage: 15,
    knockback: 80,
    color: '#f59e0b',
    bouncesLeft: 1,
    splitShotLeft: 1,
  });
  const spEvents = stepProjectiles(
    [spProj],
    { solids: [innerWall], players: [p1, p2], bots: [], allowPvp: true },
    0.1
  );
  assert.ok(spEvents.some((e) => e.kind === 'split_shot'));
  assert.equal(spProj.splitShotLeft, 0);

  // Gravity Shots emits spawn_vortex on impact
  const gvProj = createProjectile({
    ownerId: 'p1',
    weaponId: 'heavy',
    x: 360,
    y: 420,
    vx: 600,
    vy: 0,
    damage: 20,
    knockback: 100,
    color: '#d946ef',
    gravityShot: true,
  });
  const gvEvents = stepProjectiles(
    [gvProj],
    { solids: [innerWall], players: [p1, p2], bots: [], allowPvp: true },
    0.1
  );
  assert.ok(gvEvents.some((e) => e.kind === 'spawn_vortex'));

  // Smart Curve steers gently toward opponent
  const scProj = createProjectile({
    ownerId: 'p1',
    weaponId: 'light',
    x: 260,
    y: 400,
    vx: 500,
    vy: 0,
    damage: 15,
    knockback: 80,
    color: '#d946ef',
    homingStrength: 4.2,
  });
  stepProjectiles([scProj], { solids: [], players: [p1, p2], bots: [], allowPvp: true }, 0.2);
  assert.ok(scProj.vy < 0, 'smart-curve steered upward toward p2');

  // Ghost Piercer phases through 1 solid wall
  const gpProj = createProjectile({
    ownerId: 'p1',
    weaponId: 'light',
    x: 360,
    y: 420,
    vx: 600,
    vy: 0,
    damage: 15,
    knockback: 80,
    color: '#d946ef',
    wallPierceLeft: 1,
  });
  const gpEvents = stepProjectiles(
    [gpProj],
    { solids: [innerWall], players: [p1, p2], bots: [], allowPvp: true },
    0.1
  );
  assert.ok(gpEvents.some((e) => e.kind === 'wall_pierce'));
  assert.equal(gpProj.wallPierceLeft, 0);
});

test('Gravity Vortex zone pulls enemy inward toward center', () => {
  const arena = createBattlegroundArena();
  const p1 = createPlayer(arena, 'p1');
  const p2 = createPlayer(arena, 'p2');
  p1.x = 500;
  p1.y = 400;
  p2.x = 620;
  p2.y = 400;
  p2.vx = 0;

  const vortexZone = createZoneEffect({
    kind: 'vortex',
    ownerId: 'p1',
    x: p1.x + p1.w * 0.5,
    y: p1.y + p1.h * 0.5,
    radius: Math.max(VORTEX_RADIUS, GRAVITY_SHOT_RADIUS),
    life: GRAVITY_SHOT_DURATION,
    color: '#d946ef',
  });
  const events = stepZones([vortexZone], [p1, p2], 0.05);
  assert.ok(events.some((e) => e.kind === 'vortex_pull' && e.playerId === 'p2'));
  assert.ok(p2.vx < 0, 'vortex pulled p2 leftward toward center');
});

test('tickPlayerStatus recharges Aegis Bubble after 6s, decays Cloak/HotSwap, and triggers Chaos Pulse surge', () => {
  const arena = createBattlegroundArena();
  const p = createPlayer(arena, 'p1');
  applyPlayerCardStats(p, ['aegis-bubble', 'chaos-pulse'], true);
  assert.equal(p.aegisReady, true);

  triggerAegisRecharge(p);
  assert.equal(p.aegisReady, false);
  p.cloakTimer = 0.5;
  p.hotSwapTimer = 0.5;
  p.chaosPulseTimer = 0.05;

  tickPlayerStatus(p, 0.2);
  assert.ok(Math.abs(p.cloakTimer - 0.3) < 1e-6);
  assert.ok(Math.abs(p.hotSwapTimer - 0.3) < 1e-6);
  assert.ok(p.chaosSurgeKind !== null, 'chaos pulse triggered a surge');

  tickPlayerStatus(p, AEGIS_RECHARGE_TIME);
  assert.equal(p.aegisReady, true, 'aegis recharged after 6s');
});

test('match draft phase targets winner vs loser, stacks picked abilities, and resets cleanly on rematch', () => {
  const winState = createInitialMatchState(true, false, true, 'winner');
  registerRoundWin(winState, 'p1', 400, 300);
  assert.equal(winState.phase, 'round_end');
  const winEvents = stepMatchState(winState, 3.0, true);
  assert.equal(winState.phase, 'draft');
  assert.equal(winState.draftPickerId, 'p1');
  assert.equal(winState.draftChoices.length, 3);
  assert.ok(winEvents.some((e) => e.type === 'start_draft' && e.pickerId === 'p1'));

  setDraftHover(winState, 1);
  assert.equal(winState.draftHoveredIndex, 1);
  const pickedCard = winState.draftChoices[1];
  assert.equal(confirmDraftPick(winState, 'p1', 1, pickedCard), true);
  assert.deepEqual(winState.p1Cards, [pickedCard]);

  const wipeEvents = stepMatchState(winState, 1.0, true);
  assert.ok(wipeEvents.some((e) => e.type === 'start_wipe'));
  assert.equal(winState.phase, 'wipe_out');

  const loseState = createInitialMatchState(true, false, true, 'loser');
  registerRoundWin(loseState, 'p1', 400, 300);
  stepMatchState(loseState, 3.0, true);
  assert.equal(loseState.phase, 'draft');
  assert.equal(loseState.draftPickerId, 'p2');

  resetStateForRematch(winState);
  assert.deepEqual(winState.p1Cards, []);
  assert.deepEqual(winState.p2Cards, []);
  assert.equal(winState.draftDeck.length, 30);
});
