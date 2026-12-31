import { createArenaById, DEFAULT_MAP_ID, getBotSpawnTopY } from './maps';
import type { ArenaDef } from './types';

export { createArenaById, DEFAULT_MAP_ID, getBotSpawnTopY, MAP_CATALOG, getMapEntry, pickNextMapId } from './maps';

/**
 * Default arena factory used by tests and fallback boot paths.
 */
export function createBattlegroundArena(): ArenaDef {
  return createArenaById(DEFAULT_MAP_ID);
}

/**
 * Projects the grounded contact shadow vertically down onto the nearest walkable surface.
 */
export function findGroundShadowY(
  arena: ArenaDef,
  left: number,
  right: number,
  feetY: number
): number | null {
  let closestY: number | null = null;
  for (let i = 0; i < arena.solids.length; i++) {
    const s = arena.solids[i];
    if (s.kind === 'ceiling' || s.kind === 'wall') continue;
    if (right <= s.x + 2 || left >= s.x + s.w - 2) continue;
    if (s.y >= feetY - 2) {
      if (closestY === null || s.y < closestY) {
        closestY = s.y;
      }
    }
  }
  return closestY;
}
