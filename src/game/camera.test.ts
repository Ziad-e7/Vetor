import test from 'node:test';
import assert from 'node:assert/strict';
import { createArenaById } from './arena';
import {
  CAMERA_CONFIG,
  cameraToViewportTransform,
  clampCameraToWorld,
  composeCamera,
  computeCameraTarget,
  createCameraFocusLayer,
  screenPointToWorld,
  stepCamera,
  stepCameraFocusLayer,
} from './camera';
import { WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { createPlayer } from './player';
import type { BotState } from './types';

function makeBot(id: string, x: number, y: number, alive = true): BotState {
  return {
    id,
    x,
    y,
    w: 28,
    h: 28,
    vx: 0,
    vy: 0,
    hp: alive ? 100 : 0,
    maxHp: 100,
    alive,
    respawnTimer: 0,
    hitFlashTimer: 0,
    anchorX: x,
    anchorY: y,
    patrolHalfWidth: 40,
    patrolDir: 1,
    patrolSpeed: 60,
    grounded: true,
    scaleX: 1,
    scaleY: 1,
    bobPhase: 0,
  };
}

test('2-player dynamic camera tracks midpoint and clamps zoom between minZoom and maxZoom', () => {
  const arena = createArenaById('copper-foundry');
  const p1 = createPlayer(arena, 'p1');
  const p2 = createPlayer(arena, 'p2');

  // Very close quarters duel -> clamps cleanly at maxZoom (1.40x)
  p1.x = 760;
  p1.y = 460;
  p2.x = 840;
  p2.y = 460;
  const closeCam = computeCameraTarget(WORLD_WIDTH, WORLD_HEIGHT, 1280, 720, false, p1, p2, {
    x: 800,
    y: 460,
  });
  assert.equal(closeCam.zoom, CAMERA_CONFIG.maxZoom);
  assert.ok(Math.abs(closeCam.x - (800 + p1.w * 0.5)) < 2, 'midpoint X centers both players');

  // Opposite corners -> zooms all the way out to fit arena with zero void
  p1.x = 60;
  p1.y = 820;
  p2.x = 1500;
  p2.y = 120;
  const farCam = computeCameraTarget(WORLD_WIDTH, WORLD_HEIGHT, 1280, 720, false, p1, p2, {
    x: 800,
    y: 450,
  });
  assert.equal(farCam.zoom, CAMERA_CONFIG.minZoom);
  assert.equal(farCam.x, WORLD_WIDTH * 0.5, 'centers arena horizontally when fully zoomed out');
  assert.equal(farCam.y, WORLD_HEIGHT * 0.5, 'centers arena vertically when fully zoomed out');
});

test('solo camera frames player together with nearest active bots inside engagement range', () => {
  const arena = createArenaById('copper-foundry');
  const p1 = createPlayer(arena, 'p1');
  p1.x = 600;
  p1.y = 500;

  const bots: BotState[] = [
    makeBot('near', 920, 480, true),
    makeBot('dead', 650, 500, false),
    makeBot('far', 1500, 120, true),
  ];

  const soloNoBots = computeCameraTarget(
    WORLD_WIDTH,
    WORLD_HEIGHT,
    1280,
    720,
    false,
    p1,
    null,
    { x: p1.x + p1.w * 0.5, y: p1.y + p1.h * 0.5 },
    null,
    []
  );
  const soloWithBots = computeCameraTarget(
    WORLD_WIDTH,
    WORLD_HEIGHT,
    1280,
    720,
    false,
    p1,
    null,
    { x: p1.x + p1.w * 0.5, y: p1.y + p1.h * 0.5 },
    null,
    bots
  );

  assert.ok(soloWithBots.x > soloNoBots.x + 80, 'shifts smoothly toward nearest living bot');
  assert.ok(soloWithBots.zoom <= CAMERA_CONFIG.maxZoom && soloWithBots.zoom >= CAMERA_CONFIG.minZoom);
});

test('stepCamera zooms out faster than it zooms in and respects arena boundaries', () => {
  const outCam = { x: 800, y: 475, zoom: 1.4 };
  const inCam = { x: 800, y: 475, zoom: 1.0 };

  stepCamera(outCam, { x: 800, y: 475, zoom: 1.0 }, 0.1, {
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    cssWidth: 1280,
    cssHeight: 720,
  });
  stepCamera(inCam, { x: 800, y: 475, zoom: 1.4 }, 0.1, {
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    cssWidth: 1280,
    cssHeight: 720,
  });

  const outDelta = Math.abs(1.4 - outCam.zoom);
  const inDelta = Math.abs(inCam.zoom - 1.0);
  assert.ok(outDelta > inDelta, 'zoom-out reacts faster than zoom-in');

  // Extreme corner target clamps safely without showing void
  const clamped = clampCameraToWorld({ x: -500, y: 2500, zoom: 1.4 }, WORLD_WIDTH, WORLD_HEIGHT, 1280, 720);
  const baseScale = Math.min(1280 / WORLD_WIDTH, 720 / WORLD_HEIGHT);
  const halfW = 1280 / (2 * baseScale * 1.4);
  const halfH = 720 / (2 * baseScale * 1.4);
  assert.ok(Math.abs(clamped.x - halfW) < 0.01);
  assert.ok(Math.abs(clamped.y - (WORLD_HEIGHT - halfH)) < 0.01);
});

test('layered victory focus blends cleanly over base camera without mutating it', () => {
  const base = { x: 800, y: 475, zoom: 1.05 };
  const layer = createCameraFocusLayer(WORLD_WIDTH, WORLD_HEIGHT);

  for (let i = 0; i < 30; i++) {
    stepCameraFocusLayer(layer, { x: 1180, y: 520, zoom: CAMERA_CONFIG.victoryRoundZoom }, 0.03);
  }
  assert.ok(layer.blend > 0.9, 'victory focus smoothly ramps toward 1');
  assert.equal(base.zoom, 1.05, 'base camera remains untouched');

  const composed = composeCamera(base, layer, WORLD_WIDTH, WORLD_HEIGHT, 1280, 720);
  assert.ok(composed.zoom > 1.3, 'composed camera zooms smoothly toward winner');
  assert.ok(composed.x > base.x, 'composed camera shifts toward winner');

  for (let i = 0; i < 40; i++) {
    stepCameraFocusLayer(layer, null, 0.03);
  }
  assert.equal(layer.blend, 0, 'victory layer clears cleanly back to 0');
});

test('screenPointToWorld is exact inverse of cameraToViewportTransform at all zoom levels', () => {
  const samples = [
    { x: 800, y: 475, zoom: 1.0 },
    { x: 960, y: 580, zoom: 1.24 },
    { x: 640, y: 380, zoom: 1.4 },
  ];
  for (const cam of samples) {
    const tf = cameraToViewportTransform(cam, WORLD_WIDTH, WORLD_HEIGHT, 1280, 720);
    const targetWorld = { x: 742.5, y: 418.25 };
    const screenX = targetWorld.x * tf.scale + tf.offsetX;
    const screenY = targetWorld.y * tf.scale + tf.offsetY;
    const back = screenPointToWorld(screenX, screenY, tf);
    assert.ok(Math.abs(back.x - targetWorld.x) < 1e-6);
    assert.ok(Math.abs(back.y - targetWorld.y) < 1e-6);
  }
});
