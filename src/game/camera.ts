import { damp } from './physics';
import type { BotState, CameraState, PlayerState, Vec2 } from './types';

export const CAMERA_CONFIG = {
  minZoom: 1.0,
  maxZoom: 1.4,
  soloDefaultZoom: 1.26,
  victoryRoundZoom: 1.42,
  victoryMatchZoom: 1.46,
  /** Generous world-space margin around the outer edges of framed players (each side). */
  padX: 285,
  padY: 255,
  /** Minimum bounding span so ultra-close duels stay breathable and readable. */
  minSpanX: 560,
  minSpanY: 380,
  /** In Solo mode, include up to 2 nearest living bots inside this radius. */
  soloBotFrameRadius: 780,
  soloMaxBots: 2,
  /** Frame-rate independent exponential smoothing speeds (zero PeerJS jitter). */
  posSmoothSpeed: 6.4,
  /** Zoom out faster when players dash apart; ease back in smoothly when closing distance. */
  zoomOutSpeed: 6.8,
  zoomInSpeed: 3.1,
  /** Smooth ramp speed for layered round-end / Grand Finale victory zoom. */
  victoryBlendSpeed: 4.4,
} as const;

export interface CameraViewportTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
  cssWidth: number;
  cssHeight: number;
}

export interface CameraFocusLayer {
  active: boolean;
  x: number;
  y: number;
  zoom: number;
  blend: number; // 0..1 smooth blend over the base camera
}

export function createCameraFocusLayer(
  worldWidth: number,
  worldHeight: number
): CameraFocusLayer {
  return {
    active: false,
    x: worldWidth * 0.5,
    y: worldHeight * 0.5,
    zoom: CAMERA_CONFIG.victoryRoundZoom,
    blend: 0,
  };
}

/**
 * Clamps a camera state neatly inside the arena world boundaries so the viewport
 * never exposes empty void outside the map walls. When zoomed all the way out
 * (or on aspect ratios wider/taller than the map), centers the arena smoothly.
 */
export function clampCameraToWorld(
  camera: CameraState,
  worldWidth: number,
  worldHeight: number,
  cssWidth: number,
  cssHeight: number
): CameraState {
  const safeZoom = Math.max(CAMERA_CONFIG.minZoom, Math.min(1.6, camera.zoom));
  const baseScale = Math.min(cssWidth / worldWidth, cssHeight / worldHeight) || 1;
  const halfViewW = cssWidth / (2 * baseScale * safeZoom);
  const halfViewH = cssHeight / (2 * baseScale * safeZoom);

  const clampedX =
    halfViewW * 2 >= worldWidth
      ? worldWidth * 0.5
      : Math.max(halfViewW, Math.min(worldWidth - halfViewW, camera.x));
  const clampedY =
    halfViewH * 2 >= worldHeight
      ? worldHeight * 0.5
      : Math.max(halfViewH, Math.min(worldHeight - halfViewH, camera.y));

  return { x: clampedX, y: clampedY, zoom: safeZoom };
}

/**
 * Computes a bounding box midpoint & padded auto-zoom covering an arbitrary set of entities.
 */
function framePoints(
  points: Vec2[],
  worldWidth: number,
  worldHeight: number,
  cssWidth: number,
  cssHeight: number,
  baseScale: number,
  verticalBias = -18
): { x: number; y: number; zoom: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5 + verticalBias;

  const spanX = Math.max(CAMERA_CONFIG.minSpanX, maxX - minX + CAMERA_CONFIG.padX * 2);
  const spanY = Math.max(CAMERA_CONFIG.minSpanY, maxY - minY + CAMERA_CONFIG.padY * 2);

  const viewWorldW = cssWidth / baseScale;
  const viewWorldH = cssHeight / baseScale;
  const fitZoom = Math.min(viewWorldW / spanX, viewWorldH / spanY);
  const zoom = Math.max(CAMERA_CONFIG.minZoom, Math.min(CAMERA_CONFIG.maxZoom, fitZoom));

  return {
    x: Math.max(0, Math.min(worldWidth, midX)),
    y: Math.max(0, Math.min(worldHeight, midY)),
    zoom,
  };
}

/**
 * Computes the target base dynamic camera framing (Smash Bros / ROUNDS style):
 * - In `title` mode: shows the entire spacious map centered at zoom 1.0.
 * - In `2-player` mode (both living): frames both players using their midpoint and
 *   a padded bounding box clamped between `minZoom` (1.0) and `maxZoom` (1.40).
 * - In `solo` mode: frames the player together with up to 2 nearest living active bots
 *   inside engagement range, blended subtly with cursor aim lookahead.
 * - Always clamps the resulting camera cleanly inside arena boundaries.
 */
export function computeCameraTarget(
  worldWidth: number,
  worldHeight: number,
  cssWidth: number,
  cssHeight: number,
  isTitle: boolean,
  localPlayer: PlayerState,
  remotePlayer: PlayerState | null,
  mouseWorld: Vec2,
  focusTarget?: { x: number; y: number; zoom: number } | null,
  bots?: readonly BotState[]
): CameraState {
  if (isTitle) {
    return { x: worldWidth * 0.5, y: worldHeight * 0.5, zoom: CAMERA_CONFIG.minZoom };
  }

  const baseScale = Math.min(cssWidth / worldWidth, cssHeight / worldHeight) || 1;
  const localCx = localPlayer.x + localPlayer.w * 0.5;
  const localCy = localPlayer.y + localPlayer.h * 0.5;

  let desired: CameraState;

  if (focusTarget) {
    desired = {
      x: focusTarget.x,
      y: focusTarget.y - 16,
      zoom: focusTarget.zoom,
    };
  } else if (remotePlayer && remotePlayer.alive && localPlayer.alive) {
    const remCx = remotePlayer.x + remotePlayer.w * 0.5;
    const remCy = remotePlayer.y + remotePlayer.h * 0.5;
    desired = framePoints(
      [
        { x: localCx, y: localCy },
        { x: remCx, y: remCy },
      ],
      worldWidth,
      worldHeight,
      cssWidth,
      cssHeight,
      baseScale,
      -20
    );
  } else if (remotePlayer && remotePlayer.alive && !localPlayer.alive) {
    // Keep surviving remote player framed cleanly if local player is eliminated
    const remCx = remotePlayer.x + remotePlayer.w * 0.5;
    const remCy = remotePlayer.y + remotePlayer.h * 0.5;
    desired = {
      x: remCx,
      y: remCy - 16,
      zoom: CAMERA_CONFIG.soloDefaultZoom,
    };
  } else {
    // Solo mode: frame the player + nearest active bots within engagement range
    const nearbyBots: Vec2[] = [];
    if (bots && bots.length > 0 && localPlayer.alive) {
      const scored: Array<{ dist: number; x: number; y: number }> = [];
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        if (!b.alive) continue;
        const bx = b.x + b.w * 0.5;
        const by = b.y + b.h * 0.5;
        const dist = Math.hypot(bx - localCx, by - localCy);
        if (dist <= CAMERA_CONFIG.soloBotFrameRadius) {
          scored.push({ dist, x: bx, y: by });
        }
      }
      scored.sort((a, b) => a.dist - b.dist);
      for (let i = 0; i < Math.min(CAMERA_CONFIG.soloMaxBots, scored.length); i++) {
        nearbyBots.push({ x: scored[i].x, y: scored[i].y });
      }
    }

    const aimDx = Math.max(-220, Math.min(220, mouseWorld.x - localCx));
    const aimDy = Math.max(-140, Math.min(140, mouseWorld.y - localCy));

    if (nearbyBots.length > 0) {
      const framed = framePoints(
        [{ x: localCx, y: localCy }, ...nearbyBots],
        worldWidth,
        worldHeight,
        cssWidth,
        cssHeight,
        baseScale,
        -16
      );
      desired = {
        x: framed.x + aimDx * 0.14,
        y: framed.y + aimDy * 0.12,
        zoom: framed.zoom,
      };
    } else {
      desired = {
        x: localCx + aimDx * 0.24,
        y: localCy + aimDy * 0.2 - 14,
        zoom: CAMERA_CONFIG.soloDefaultZoom,
      };
    }
  }

  return clampCameraToWorld(desired, worldWidth, worldHeight, cssWidth, cssHeight);
}

/**
 * Steps the base camera using frame-rate independent exponential smoothing.
 * Zooms out faster when players dash apart, and eases in gently when closing distance.
 * Optionally clamps the damped state so it never exposes void outside arena walls.
 */
export function stepCamera(
  current: CameraState,
  target: CameraState,
  dt: number,
  bounds?: { worldWidth: number; worldHeight: number; cssWidth: number; cssHeight: number }
): void {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  current.x = damp(current.x, target.x, CAMERA_CONFIG.posSmoothSpeed, safeDt);
  current.y = damp(current.y, target.y, CAMERA_CONFIG.posSmoothSpeed, safeDt);

  const zoomSpeed =
    target.zoom < current.zoom ? CAMERA_CONFIG.zoomOutSpeed : CAMERA_CONFIG.zoomInSpeed;
  current.zoom = damp(current.zoom, target.zoom, zoomSpeed, safeDt);

  if (bounds) {
    const clamped = clampCameraToWorld(
      current,
      bounds.worldWidth,
      bounds.worldHeight,
      bounds.cssWidth,
      bounds.cssHeight
    );
    current.x = clamped.x;
    current.y = clamped.y;
    current.zoom = clamped.zoom;
  }
}

/**
 * Smoothly updates the layered victory focus override without mutating the base camera.
 */
export function stepCameraFocusLayer(
  layer: CameraFocusLayer,
  activeTarget: { x: number; y: number; zoom: number } | null,
  dt: number
): void {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  if (activeTarget) {
    layer.active = true;
    layer.x = damp(layer.x, activeTarget.x, CAMERA_CONFIG.posSmoothSpeed, safeDt);
    layer.y = damp(layer.y, activeTarget.y - 16, CAMERA_CONFIG.posSmoothSpeed, safeDt);
    layer.zoom = damp(layer.zoom, activeTarget.zoom, CAMERA_CONFIG.zoomInSpeed + 1.2, safeDt);
    layer.blend = damp(layer.blend, 1, CAMERA_CONFIG.victoryBlendSpeed, safeDt);
  } else {
    layer.active = false;
    layer.blend = damp(layer.blend, 0, CAMERA_CONFIG.victoryBlendSpeed * 1.4, safeDt);
    if (layer.blend < 0.004) layer.blend = 0;
  }
}

/**
 * Composes base camera + optional victory focus layer, clamped cleanly inside arena bounds.
 */
export function composeCamera(
  base: CameraState,
  focusLayer: CameraFocusLayer,
  worldWidth: number,
  worldHeight: number,
  cssWidth: number,
  cssHeight: number
): CameraState {
  const t = Math.max(0, Math.min(1, focusLayer.blend));
  if (t <= 0.0001) {
    return clampCameraToWorld(base, worldWidth, worldHeight, cssWidth, cssHeight);
  }
  const blended: CameraState = {
    x: base.x + (focusLayer.x - base.x) * t,
    y: base.y + (focusLayer.y - base.y) * t,
    zoom: base.zoom + (focusLayer.zoom - base.zoom) * t,
  };
  return clampCameraToWorld(blended, worldWidth, worldHeight, cssWidth, cssHeight);
}

/**
 * Converts a camera state + viewport CSS dimensions into canvas transform metrics.
 */
export function cameraToViewportTransform(
  camera: CameraState,
  worldWidth: number,
  worldHeight: number,
  cssWidth: number,
  cssHeight: number
): CameraViewportTransform {
  const baseScale = Math.min(cssWidth / worldWidth, cssHeight / worldHeight) || 1;
  const scale = baseScale * camera.zoom;
  const offsetX = cssWidth * 0.5 - camera.x * scale;
  const offsetY = cssHeight * 0.5 - camera.y * scale;
  return { offsetX, offsetY, scale, cssWidth, cssHeight };
}

/**
 * Exact inverse of `cameraToViewportTransform`: maps a canvas-local CSS pointer position
 * into world coordinates at any zoom level.
 */
export function screenPointToWorld(
  localX: number,
  localY: number,
  transform: CameraViewportTransform
): Vec2 {
  const scale = transform.scale || 1;
  return {
    x: (localX - transform.offsetX) / scale,
    y: (localY - transform.offsetY) / scale,
  };
}
