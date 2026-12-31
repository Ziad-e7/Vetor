import { BOT_HEIGHT, PHYSICS, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import type { ArenaDef, AtmosphereKind, MapId, MapTheme, PedestalSpawn, SolidSurface, BotAnchor } from './types';

const WALL_T = 36;
const CEIL_H = 26;
const FLOOR_H = 66;
const FLOOR_Y = WORLD_HEIGHT - FLOOR_H; // 884

function arenaShell(): SolidSurface[] {
  return [
    { id: 'floor', kind: 'floor', x: 0, y: FLOOR_Y, w: WORLD_WIDTH, h: FLOOR_H },
    { id: 'ceiling', kind: 'ceiling', x: 0, y: 0, w: WORLD_WIDTH, h: CEIL_H },
    { id: 'wall-left', kind: 'wall', x: 0, y: 0, w: WALL_T, h: WORLD_HEIGHT },
    { id: 'wall-right', kind: 'wall', x: WORLD_WIDTH - WALL_T, y: 0, w: WALL_T, h: WORLD_HEIGHT },
  ];
}

function makeTheme(
  bg: string,
  primaryNeon: string,
  secondaryAccent: string,
  platformFill: string,
  coverFill: string,
  atmosphere: AtmosphereKind
): MapTheme {
  return {
    bg,
    vignetteTint: hexMixAlpha(primaryNeon, 0.08),
    gridMinor: 'rgba(255, 255, 255, 0.025)',
    gridMajor: hexMixAlpha(primaryNeon, 0.075),
    platformFill,
    coverFill,
    primaryNeon,
    secondaryAccent,
    moteColor: primaryNeon,
    atmosphere,
  };
}

function hexMixAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface MapCatalogEntry {
  id: MapId;
  index: number;
  name: string;
  tagline: string;
  theme: MapTheme;
  build: () => ArenaDef;
}

function makeMap(
  id: MapId,
  index: number,
  name: string,
  tagline: string,
  theme: MapTheme,
  extraSolids: SolidSurface[],
  pedestals: PedestalSpawn[],
  botAnchors: BotAnchor[],
  spawnP1X: number,
  spawnP1Y: number = FLOOR_Y - PHYSICS.playerHeight,
  spawnP2X: number = WORLD_WIDTH - spawnP1X - PHYSICS.playerWidth,
  spawnP2Y: number = spawnP1Y
): MapCatalogEntry {
  return {
    id,
    index,
    name,
    tagline,
    theme,
    build: () => ({
      id,
      name,
      tagline,
      theme,
      width: WORLD_WIDTH,
      height: WORLD_HEIGHT,
      spawn: { x: spawnP1X, y: spawnP1Y },
      spawnP1: { x: spawnP1X, y: spawnP1Y },
      spawnP2: { x: spawnP2X, y: spawnP2Y },
      solids: [...arenaShell(), ...extraSolids],
      pedestals,
      botAnchors,
    }),
  };
}

/**
 * 10 unique, spacious (1600x950) balanced arenas with restrained "gloomy neon" trims.
 */
export const MAP_CATALOG: MapCatalogEntry[] = [
  // 1. COPPER FOUNDRY — Wide central pit, elevated center bridge, twin side towers, low flank tunnels
  makeMap(
    'copper-foundry',
    1,
    'Copper Foundry',
    'Moving lifts over a molten hazard pit',
    makeTheme('#0E0C0B', '#D97724', '#00A8B5', '#191513', '#211B17', 'embers'),
    [
      // Low flank decks creating tunnel passages underneath (tunnel clearance = 104px)
      { id: 'cf-tunnel-l', kind: 'platform', x: 180, y: 740, w: 300, h: 24, accentRole: 'secondary' },
      { id: 'cf-tunnel-r', kind: 'platform', x: 1120, y: 740, w: 300, h: 24, accentRole: 'secondary' },
      // Twin side towers
      { id: 'cf-tower-l-mid', kind: 'platform', x: 130, y: 580, w: 220, h: 22 },
      { id: 'cf-tower-r-mid', kind: 'platform', x: 1250, y: 580, w: 220, h: 22 },
      { id: 'cf-tower-l-top', kind: 'platform', x: 200, y: 420, w: 190, h: 20, accentRole: 'secondary' },
      { id: 'cf-tower-r-top', kind: 'platform', x: 1210, y: 420, w: 190, h: 20, accentRole: 'secondary' },
      // Elevated central bridge over the wide pit
      { id: 'cf-bridge', kind: 'platform', x: 540, y: 530, w: 520, h: 24 },
      // Tactical bridge cover + pit dividers
      { id: 'cf-cover-l', kind: 'cover', x: 590, y: 472, w: 26, h: 58 },
      { id: 'cf-cover-r', kind: 'cover', x: 984, y: 472, w: 26, h: 58 },
      { id: 'cf-pit-l', kind: 'cover', x: 540, y: FLOOR_Y - 54, w: 26, h: 54, accentRole: 'secondary' },
      { id: 'cf-pit-r', kind: 'cover', x: 1034, y: FLOOR_Y - 54, w: 26, h: 54, accentRole: 'secondary' },
    ],
    [
      { id: 'cf-p1', x: 165, y: FLOOR_Y, weaponId: 'light' },
      { id: 'cf-p2', x: 1435, y: FLOOR_Y, weaponId: 'light' },
      { id: 'cf-mid', x: 800, y: 530, weaponId: 'heavy' },
      { id: 'cf-bot', x: 330, y: 740, weaponId: 'fast' },
    ],
    [
      { id: 'cf-b1', x: 240, y: 580, patrolHalfWidth: 70 },
      { id: 'cf-b2', x: 1360, y: 580, patrolHalfWidth: 70 },
      { id: 'cf-b3', x: 700, y: 530, patrolHalfWidth: 58 },
      { id: 'cf-b4', x: 900, y: 530, patrolHalfWidth: 58 },
    ],
    86
  ),

  // 2. CYAN OVERPASS — Long multi-tier highway bridges with vertical jump-gaps & sniper perches
  makeMap(
    'cyan-overpass',
    2,
    'Cyan Overpass',
    'Jump pads & highway conveyor decks',
    makeTheme('#0C1214', '#00D4FF', '#6E7F34', '#131C20', '#1A262B', 'neon_rain'),
    [
      // Lower highway deck split by center vertical drop gap
      { id: 'co-hwy-l1', kind: 'platform', x: 140, y: 726, w: 460, h: 22 },
      { id: 'co-hwy-r1', kind: 'platform', x: 1000, y: 726, w: 460, h: 22 },
      // Mid continuous overpass spans
      { id: 'co-hwy-l2', kind: 'platform', x: 320, y: 572, w: 380, h: 22, accentRole: 'secondary' },
      { id: 'co-hwy-r2', kind: 'platform', x: 900, y: 572, w: 380, h: 22, accentRole: 'secondary' },
      // Upper center crosswalk
      { id: 'co-top-mid', kind: 'platform', x: 640, y: 422, w: 320, h: 20 },
      // High sniper perches on both ends
      { id: 'co-sniper-l', kind: 'platform', x: 80, y: 318, w: 220, h: 20, accentRole: 'secondary' },
      { id: 'co-sniper-r', kind: 'platform', x: 1300, y: 318, w: 220, h: 20, accentRole: 'secondary' },
      // Guardrail cover walls on lower highway
      { id: 'co-cov-l', kind: 'cover', x: 540, y: 672, w: 24, h: 54 },
      { id: 'co-cov-r', kind: 'cover', x: 1036, y: 672, w: 24, h: 54 },
    ],
    [
      { id: 'co-p1', x: 240, y: 726, weaponId: 'light' },
      { id: 'co-p2', x: 1360, y: 726, weaponId: 'light' },
      { id: 'co-mid', x: 800, y: 422, weaponId: 'heavy' },
      { id: 'co-low', x: 800, y: FLOOR_Y, weaponId: 'fast' },
    ],
    [
      { id: 'co-b1', x: 460, y: 572, patrolHalfWidth: 85 },
      { id: 'co-b2', x: 1140, y: 572, patrolHalfWidth: 85 },
      { id: 'co-b3', x: 190, y: 318, patrolHalfWidth: 65 },
      { id: 'co-b4', x: 1410, y: 318, patrolHalfWidth: 65 },
    ],
    76
  ),

  // 3. VELVET ARCADE — Open arena with staggered floating islands for mid-air dashing
  makeMap(
    'velvet-arcade',
    3,
    'Velvet Arcade',
    'Linked portals warp players & bullets',
    makeTheme('#130B16', '#D63384', '#E6B422', '#201326', '#2B1933', 'arcade_glints'),
    [
      // Staggered outer/inner floating arcade islands
      { id: 'va-l1', kind: 'platform', x: 180, y: 734, w: 190, h: 20 },
      { id: 'va-r1', kind: 'platform', x: 1230, y: 734, w: 190, h: 20 },
      { id: 'va-c1', kind: 'platform', x: 690, y: 690, w: 220, h: 20, accentRole: 'secondary' },
      { id: 'va-l2', kind: 'platform', x: 420, y: 576, w: 200, h: 20, accentRole: 'secondary' },
      { id: 'va-r2', kind: 'platform', x: 980, y: 576, w: 200, h: 20, accentRole: 'secondary' },
      { id: 'va-l3', kind: 'platform', x: 160, y: 452, w: 180, h: 20 },
      { id: 'va-r3', kind: 'platform', x: 1260, y: 452, w: 180, h: 20 },
      { id: 'va-top', kind: 'platform', x: 670, y: 392, w: 260, h: 20, accentRole: 'secondary' },
      { id: 'va-l4', kind: 'platform', x: 420, y: 274, w: 170, h: 18 },
      { id: 'va-r4', kind: 'platform', x: 1010, y: 274, w: 170, h: 18 },
    ],
    [
      { id: 'va-p1', x: 275, y: 734, weaponId: 'light' },
      { id: 'va-p2', x: 1325, y: 734, weaponId: 'light' },
      { id: 'va-mid', x: 800, y: 690, weaponId: 'fast' },
      { id: 'va-top', x: 800, y: 392, weaponId: 'heavy' },
    ],
    [
      { id: 'va-b1', x: 520, y: 576, patrolHalfWidth: 65 },
      { id: 'va-b2', x: 1080, y: 576, patrolHalfWidth: 65 },
      { id: 'va-b3', x: 250, y: 452, patrolHalfWidth: 55 },
      { id: 'va-b4', x: 1350, y: 452, patrolHalfWidth: 55 },
    ],
    92
  ),

  // 4. RUST SILO — Tall vertical shaft with alternating ledges and high-risk Heavy at the apex
  makeMap(
    'rust-silo',
    4,
    'Rust Silo',
    'Central updraft lifts players & curves fire',
    makeTheme('#121010', '#E05A2B', '#C9B828', '#1F1B1A', '#292321', 'ash_updraft'),
    [
      // Left & right structural silo bulkhead walls framing the vertical climb
      { id: 'rs-wall-l', kind: 'cover', x: 290, y: 340, w: 30, h: 390 },
      { id: 'rs-wall-r', kind: 'cover', x: 1280, y: 340, w: 30, h: 390 },
      // Alternating climbing ledges inside the shaft
      { id: 'rs-l1', kind: 'platform', x: 320, y: 742, w: 220, h: 20 },
      { id: 'rs-r1', kind: 'platform', x: 1060, y: 742, w: 220, h: 20 },
      { id: 'rs-c1', kind: 'platform', x: 640, y: 632, w: 320, h: 20, accentRole: 'secondary' },
      { id: 'rs-l2', kind: 'platform', x: 320, y: 506, w: 230, h: 20 },
      { id: 'rs-r2', kind: 'platform', x: 1050, y: 506, w: 230, h: 20 },
      { id: 'rs-c2', kind: 'platform', x: 630, y: 374, w: 340, h: 20, accentRole: 'secondary' },
      // Apex high-risk Heavy pedestal platform
      { id: 'rs-apex', kind: 'platform', x: 690, y: 224, w: 220, h: 22 },
      // Outer flank launch pads
      { id: 'rs-out-l', kind: 'platform', x: 70, y: 616, w: 180, h: 20, accentRole: 'secondary' },
      { id: 'rs-out-r', kind: 'platform', x: 1350, y: 616, w: 180, h: 20, accentRole: 'secondary' },
    ],
    [
      { id: 'rs-p1', x: 420, y: 742, weaponId: 'light' },
      { id: 'rs-p2', x: 1180, y: 742, weaponId: 'light' },
      { id: 'rs-mid', x: 800, y: 632, weaponId: 'fast' },
      { id: 'rs-apex', x: 800, y: 224, weaponId: 'heavy' },
    ],
    [
      { id: 'rs-b1', x: 435, y: 506, patrolHalfWidth: 70 },
      { id: 'rs-b2', x: 1165, y: 506, patrolHalfWidth: 70 },
      { id: 'rs-b3', x: 800, y: 374, patrolHalfWidth: 110 },
      { id: 'rs-b4', x: 800, y: FLOOR_Y, patrolHalfWidth: 140 },
    ],
    108
  ),

  // 5. MOSS REACTOR — Central enclosed core with 4 entryways (top/bottom/left/right) & wide outer catwalks
  makeMap(
    'moss-reactor',
    5,
    'Moss Reactor',
    'Low-gravity core for floaty aerial duels',
    makeTheme('#0B120E', '#8FA832', '#38BDF8', '#141F18', '#1C2B22', 'spores'),
    [
      // Central reactor core walls leaving wide top, bottom, left, right entry gaps
      { id: 'mr-core-bot-l', kind: 'platform', x: 560, y: 642, w: 150, h: 22 },
      { id: 'mr-core-bot-r', kind: 'platform', x: 890, y: 642, w: 150, h: 22 },
      { id: 'mr-core-top-l', kind: 'platform', x: 560, y: 356, w: 150, h: 22 },
      { id: 'mr-core-top-r', kind: 'platform', x: 890, y: 356, w: 150, h: 22 },
      { id: 'mr-core-side-lt', kind: 'cover', x: 560, y: 378, w: 22, h: 76 },
      { id: 'mr-core-side-lb', kind: 'cover', x: 560, y: 566, w: 22, h: 76 },
      { id: 'mr-core-side-rt', kind: 'cover', x: 1018, y: 378, w: 22, h: 76 },
      { id: 'mr-core-side-rb', kind: 'cover', x: 1018, y: 566, w: 22, h: 76 },
      // Inner core floating platform
      { id: 'mr-core-inner', kind: 'platform', x: 700, y: 516, w: 200, h: 20, accentRole: 'secondary' },
      // Wide outer catwalks
      { id: 'mr-cat-l1', kind: 'platform', x: 110, y: 726, w: 300, h: 22, accentRole: 'secondary' },
      { id: 'mr-cat-r1', kind: 'platform', x: 1190, y: 726, w: 300, h: 22, accentRole: 'secondary' },
      { id: 'mr-cat-l2', kind: 'platform', x: 130, y: 506, w: 300, h: 22 },
      { id: 'mr-cat-r2', kind: 'platform', x: 1170, y: 506, w: 300, h: 22 },
      { id: 'mr-cat-top', kind: 'platform', x: 640, y: 214, w: 320, h: 20, accentRole: 'secondary' },
    ],
    [
      { id: 'mr-p1', x: 240, y: 726, weaponId: 'light' },
      { id: 'mr-p2', x: 1360, y: 726, weaponId: 'light' },
      { id: 'mr-core', x: 800, y: 516, weaponId: 'heavy' },
      { id: 'mr-top', x: 800, y: 214, weaponId: 'fast' },
    ],
    [
      { id: 'mr-b1', x: 280, y: 506, patrolHalfWidth: 95 },
      { id: 'mr-b2', x: 1320, y: 506, patrolHalfWidth: 95 },
      { id: 'mr-b3', x: 635, y: 356, patrolHalfWidth: 42 },
      { id: 'mr-b4', x: 965, y: 356, patrolHalfWidth: 42 },
    ],
    80
  ),

  // 6. AMBER CATHEDRAL — Grand symmetrical hall with tall pillar cover walls & arched upper walkways
  makeMap(
    'amber-cathedral',
    6,
    'Amber Cathedral',
    'Destructible pillars shatter mid-fight',
    makeTheme('#140F0C', '#D49A3A', '#E8E2D5', '#211A15', '#2A211B', 'incense'),
    [
      // Tall symmetrical nave pillars (hard sightline blockers)
      { id: 'ac-pil-l1', kind: 'cover', x: 400, y: FLOOR_Y - 190, w: 32, h: 190 },
      { id: 'ac-pil-r1', kind: 'cover', x: 1168, y: FLOOR_Y - 190, w: 32, h: 190 },
      { id: 'ac-pil-l2', kind: 'cover', x: 640, y: FLOOR_Y - 105, w: 28, h: 105, accentRole: 'secondary' },
      { id: 'ac-pil-r2', kind: 'cover', x: 932, y: FLOOR_Y - 105, w: 28, h: 105, accentRole: 'secondary' },
      // Tiered choir balconies & high nave arches
      { id: 'ac-bal-l', kind: 'platform', x: 110, y: 690, w: 250, h: 22 },
      { id: 'ac-bal-r', kind: 'platform', x: 1240, y: 690, w: 250, h: 22 },
      { id: 'ac-arch-l', kind: 'platform', x: 250, y: 520, w: 240, h: 22, accentRole: 'secondary' },
      { id: 'ac-arch-r', kind: 'platform', x: 1110, y: 520, w: 240, h: 22, accentRole: 'secondary' },
      { id: 'ac-arch-mid', kind: 'platform', x: 560, y: 422, w: 480, h: 24 },
      { id: 'ac-crown', kind: 'platform', x: 690, y: 274, w: 220, h: 20, accentRole: 'secondary' },
    ],
    [
      { id: 'ac-p1', x: 210, y: FLOOR_Y, weaponId: 'light' },
      { id: 'ac-p2', x: 1390, y: FLOOR_Y, weaponId: 'light' },
      { id: 'ac-mid', x: 800, y: FLOOR_Y, weaponId: 'heavy' },
      { id: 'ac-arch', x: 800, y: 422, weaponId: 'fast' },
    ],
    [
      { id: 'ac-b1', x: 370, y: 520, patrolHalfWidth: 75 },
      { id: 'ac-b2', x: 1230, y: 520, patrolHalfWidth: 75 },
      { id: 'ac-b3', x: 690, y: 422, patrolHalfWidth: 90 },
      { id: 'ac-b4', x: 910, y: 422, patrolHalfWidth: 90 },
    ],
    88
  ),

  // 7. NEON DOCKS — Split-level blocky shipping containers with open aerial space above
  makeMap(
    'neon-docks',
    7,
    'Neon Docks',
    'Pushable crates & chain-reacting barrels',
    makeTheme('#0A0F18', '#0EA5A4', '#E04F5F', '#141D2B', '#1B273A', 'harbor_mist'),
    [
      // Wide lower shipping container blocks
      { id: 'nd-box-l1', kind: 'cover', x: 220, y: FLOOR_Y - 110, w: 210, h: 110 },
      { id: 'nd-box-r1', kind: 'cover', x: 1170, y: FLOOR_Y - 110, w: 210, h: 110 },
      { id: 'nd-box-mid', kind: 'cover', x: 695, y: FLOOR_Y - 96, w: 210, h: 96, accentRole: 'secondary' },
      // Stacked upper container blocks creating split-level lanes
      { id: 'nd-box-l2', kind: 'cover', x: 460, y: FLOOR_Y - 224, w: 170, h: 86, accentRole: 'secondary' },
      { id: 'nd-box-r2', kind: 'cover', x: 970, y: FLOOR_Y - 224, w: 170, h: 86, accentRole: 'secondary' },
      // Overhead crane gantries leaving wide aerial fighting room
      { id: 'nd-crane-l', kind: 'platform', x: 180, y: 430, w: 260, h: 20 },
      { id: 'nd-crane-r', kind: 'platform', x: 1160, y: 430, w: 260, h: 20 },
      { id: 'nd-crane-c', kind: 'platform', x: 680, y: 380, w: 240, h: 20, accentRole: 'secondary' },
    ],
    [
      { id: 'nd-p1', x: 325, y: FLOOR_Y - 110, weaponId: 'light' },
      { id: 'nd-p2', x: 1275, y: FLOOR_Y - 110, weaponId: 'light' },
      { id: 'nd-mid', x: 800, y: FLOOR_Y - 96, weaponId: 'heavy' },
      { id: 'nd-top', x: 800, y: 380, weaponId: 'fast' },
    ],
    [
      { id: 'nd-b1', x: 545, y: FLOOR_Y - 224, patrolHalfWidth: 50 },
      { id: 'nd-b2', x: 1055, y: FLOOR_Y - 224, patrolHalfWidth: 50 },
      { id: 'nd-b3', x: 310, y: 430, patrolHalfWidth: 80 },
      { id: 'nd-b4', x: 1290, y: 430, patrolHalfWidth: 80 },
    ],
    96
  ),

  // 8. STATIC LAB — Clean geometric grid of small platforms with central sightline blockers
  makeMap(
    'static-lab',
    8,
    'Static Lab',
    'Timed laser grids force constant dashing',
    makeTheme('#101216', '#8B5CF6', '#67E8F9', '#191C23', '#222630', 'static_sparks'),
    [
      // Geometric grid of compact test platforms (row 1 = 736, row 2 = 576, row 3 = 416)
      { id: 'sl-r1-l', kind: 'platform', x: 200, y: 736, w: 170, h: 18 },
      { id: 'sl-r1-cl', kind: 'platform', x: 480, y: 736, w: 170, h: 18, accentRole: 'secondary' },
      { id: 'sl-r1-cr', kind: 'platform', x: 950, y: 736, w: 170, h: 18, accentRole: 'secondary' },
      { id: 'sl-r1-r', kind: 'platform', x: 1230, y: 736, w: 170, h: 18 },
      { id: 'sl-r2-l', kind: 'platform', x: 340, y: 576, w: 170, h: 18, accentRole: 'secondary' },
      { id: 'sl-r2-c', kind: 'platform', x: 715, y: 576, w: 170, h: 18 },
      { id: 'sl-r2-r', kind: 'platform', x: 1090, y: 576, w: 170, h: 18, accentRole: 'secondary' },
      { id: 'sl-r3-l', kind: 'platform', x: 200, y: 416, w: 170, h: 18 },
      { id: 'sl-r3-r', kind: 'platform', x: 1230, y: 416, w: 170, h: 18 },
      { id: 'sl-r3-c', kind: 'platform', x: 670, y: 396, w: 260, h: 18, accentRole: 'secondary' },
      // Central sightline blocker baffles
      { id: 'sl-baffle-lo', kind: 'cover', x: 786, y: FLOOR_Y - 120, w: 28, h: 120 },
      { id: 'sl-baffle-hi', kind: 'cover', x: 786, y: 466, w: 28, h: 110, accentRole: 'secondary' },
    ],
    [
      { id: 'sl-p1', x: 285, y: 736, weaponId: 'light' },
      { id: 'sl-p2', x: 1315, y: 736, weaponId: 'light' },
      { id: 'sl-mid', x: 800, y: 396, weaponId: 'heavy' },
      { id: 'sl-bot', x: 565, y: 736, weaponId: 'fast' },
    ],
    [
      { id: 'sl-b1', x: 425, y: 576, patrolHalfWidth: 50 },
      { id: 'sl-b2', x: 1175, y: 576, patrolHalfWidth: 50 },
      { id: 'sl-b3', x: 285, y: 416, patrolHalfWidth: 50 },
      { id: 'sl-b4', x: 1315, y: 416, patrolHalfWidth: 50 },
    ],
    84
  ),

  // 9. SUNSET QUARRY — Terraced canyon steps rising from wide low center floor to high outer cliffs
  makeMap(
    'sunset-quarry',
    9,
    'Sunset Quarry',
    'Crumbling ledges collapse & regenerate',
    makeTheme('#160E0D', '#C85A32', '#E09F3E', '#241816', '#30201C', 'canyon_dust'),
    [
      // Left rising canyon terraces
      { id: 'sq-l1', kind: 'platform', x: 380, y: 748, w: 210, h: 24, accentRole: 'secondary' },
      { id: 'sq-l2', kind: 'platform', x: 210, y: 604, w: 230, h: 24 },
      { id: 'sq-l3', kind: 'platform', x: 66, y: 454, w: 230, h: 24, accentRole: 'secondary' },
      { id: 'sq-l4', kind: 'platform', x: 160, y: 304, w: 210, h: 22 },
      // Right rising canyon terraces
      { id: 'sq-r1', kind: 'platform', x: 1010, y: 748, w: 210, h: 24, accentRole: 'secondary' },
      { id: 'sq-r2', kind: 'platform', x: 1160, y: 604, w: 230, h: 24 },
      { id: 'sq-r3', kind: 'platform', x: 1304, y: 454, w: 230, h: 24, accentRole: 'secondary' },
      { id: 'sq-r4', kind: 'platform', x: 1230, y: 304, w: 210, h: 22 },
      // Central low rock cover & high cross bridge
      { id: 'sq-cov-c', kind: 'cover', x: 760, y: FLOOR_Y - 58, w: 80, h: 58 },
      { id: 'sq-bridge', kind: 'platform', x: 630, y: 492, w: 340, h: 22, accentRole: 'secondary' },
    ],
    [
      { id: 'sq-p1', x: 485, y: 748, weaponId: 'light' },
      { id: 'sq-p2', x: 1115, y: 748, weaponId: 'light' },
      { id: 'sq-mid', x: 800, y: FLOOR_Y - 58, weaponId: 'heavy' },
      { id: 'sq-top', x: 800, y: 492, weaponId: 'fast' },
    ],
    [
      { id: 'sq-b1', x: 325, y: 604, patrolHalfWidth: 70 },
      { id: 'sq-b2', x: 1275, y: 604, patrolHalfWidth: 70 },
      { id: 'sq-b3', x: 180, y: 454, patrolHalfWidth: 70 },
      { id: 'sq-b4', x: 1420, y: 454, patrolHalfWidth: 70 },
    ],
    140
  ),

  // 10. VOID NEXUS — Pure minimalist competitive arena (wide floor, 3 clean platforms, pure sightlines)
  makeMap(
    'void-nexus',
    10,
    'Void Nexus',
    'Swinging wrecking pendulum blocks fire',
    makeTheme('#0D0D11', '#E2E8F0', '#F59E0B', '#181820', '#20202A', 'void_motes'),
    [
      { id: 'vn-l', kind: 'platform', x: 240, y: 678, w: 280, h: 20 },
      { id: 'vn-r', kind: 'platform', x: 1080, y: 678, w: 280, h: 20 },
      { id: 'vn-c', kind: 'platform', x: 600, y: 506, w: 400, h: 22, accentRole: 'secondary' },
    ],
    [
      { id: 'vn-p1', x: 380, y: 678, weaponId: 'light' },
      { id: 'vn-p2', x: 1220, y: 678, weaponId: 'light' },
      { id: 'vn-mid', x: 800, y: 506, weaponId: 'heavy' },
      { id: 'vn-floor', x: 800, y: FLOOR_Y, weaponId: 'fast' },
    ],
    [
      { id: 'vn-b1', x: 380, y: 678, patrolHalfWidth: 95 },
      { id: 'vn-b2', x: 1220, y: 678, patrolHalfWidth: 95 },
      { id: 'vn-b3', x: 690, y: 506, patrolHalfWidth: 65 },
      { id: 'vn-b4', x: 910, y: 506, patrolHalfWidth: 65 },
    ],
    112
  ),
];

export const DEFAULT_MAP_ID: MapId = 'copper-foundry';

export function getMapEntry(id: MapId | string | null | undefined): MapCatalogEntry {
  return MAP_CATALOG.find((m) => m.id === id) ?? MAP_CATALOG[0];
}

export function createArenaById(id: MapId | string | null | undefined): ArenaDef {
  return getMapEntry(id).build();
}

export function pickNextMapId(currentId: MapId, random: boolean): MapId {
  if (MAP_CATALOG.length <= 1) return currentId;
  if (random) {
    const candidates = MAP_CATALOG.filter((m) => m.id !== currentId);
    return candidates[Math.floor(Math.random() * candidates.length)].id;
  }
  const idx = MAP_CATALOG.findIndex((m) => m.id === currentId);
  return MAP_CATALOG[(idx + 1) % MAP_CATALOG.length].id;
}

export function getBotSpawnTopY(anchor: BotAnchor): number {
  return anchor.y - BOT_HEIGHT;
}
