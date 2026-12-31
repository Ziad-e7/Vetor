// Pure, DOM-free Character Customization ("Loadout / Drip") registry,
// localStorage persistence, and secondary bounce/ribbon/cape/tendril/propeller physics.

import type { Vec2 } from './types';

export type ColorId =
  | 'crisp-white'
  | 'electric-cyan'
  | 'coral-crimson'
  | 'warm-copper'
  | 'acid-lime'
  | 'gloomy-magenta'
  | 'solar-amber'
  | 'deep-violet'
  | 'mint-pulse'
  | 'obsidian-matte'
  | 'rose-gold'
  | 'ice-blue';

export type FaceId =
  // Minimal / Cool
  | 'classic'
  | 'focused'
  | 'chill'
  | 'cyclops'
  // Crazy / Unhinged
  | 'psycho-grin'
  | 'spiral'
  | 'twitchy'
  | 'angry-x'
  | 'derp'
  | 'glitch-led'
  // Creepy / Dark
  | 'hollow-void'
  | 'spider'
  | 'stitched'
  | 'shadow-smile'
  | 'skull'
  | 'cracked-mask';

export type HatId =
  // Original 12
  | 'none'
  | 'neon-crown'
  | 'cyber-halo'
  | 'oni-horns'
  | 'tactical-visor'
  | 'street-beanie'
  | 'outlaw-hat'
  | 'shinobi-bandana'
  | 'top-hat'
  | 'apex-cap'
  | 'mystic-cone'
  | 'signal-antenna'
  // Creepy 4
  | 'floating-eye'
  | 'broken-halo'
  | 'void-tentacles'
  | 'crown-of-thorns'
  // Crazy / Funny 5
  | 'propeller-cap'
  | 'traffic-cone'
  | 'flaming-mohawk'
  | 'jester-hat'
  | 'tin-foil'
  // Cool / Minimal 3
  | 'samurai-kabuto'
  | 'cat-ears'
  | 'mini-ufo';

export type OutfitId =
  // Original 10
  | 'classic'
  | 'cape'
  | 'tactical-vest'
  | 'cyber-collar'
  | 'tuxedo-bowtie'
  | 'ronin-sash'
  | 'mecha-plating'
  | 'street-hoodie'
  | 'hazard-stripes'
  | 'void-aura'
  // Creepy 6
  | 'shadow-tendrils'
  | 'stitched-doll'
  | 'glitch-static'
  | 'ribcage'
  | 'mummy-wrap'
  | 'cracked-core'
  // Crazy / Wild 4
  | 'tesla-coils'
  | 'radioactive'
  | 'caution-tape'
  | 'chroma-shift'
  // Cool / Minimal 2
  | 'cyber-circuit'
  | 'orbiting-moons';

export type CosmeticVibe = 'minimal' | 'crazy' | 'creepy';

export interface ColorDef {
  id: ColorId;
  name: string;
  body: string;
  highlight: string;
  rim: string;
  dashTint: string;
  eyeColor: string;
  pupilGlint: string;
  accentDark: string;
}

export interface FaceDef {
  id: FaceId;
  name: string;
  vibe: CosmeticVibe;
}

export interface HatDef {
  id: HatId;
  name: string;
  vibe: CosmeticVibe;
  tall?: boolean;
}

export interface OutfitDef {
  id: OutfitId;
  name: string;
  vibe: CosmeticVibe;
}

export interface PlayerLoadout {
  colorId: ColorId;
  faceId: FaceId;
  hatId: HatId;
  outfitId: OutfitId;
}

export interface CosmeticMotionState {
  hatOffsetY: number;
  hatVelY: number;
  hatTilt: number;
  antennaAngle: number;
  antennaVel: number;
  propellerAngle: number;
  jesterSwing: number;
  jesterVel: number;
  capePoints: Vec2[];
  ribbonA: Vec2[];
  ribbonB: Vec2[];
  shadowTrails: [Vec2[], Vec2[], Vec2[]];
  mummyStrip: Vec2[];
  initialized: boolean;
}

export const LOADOUT_STORAGE_KEY = 'vector_loadout_v1';

export const COLOR_OPTIONS: readonly ColorDef[] = [
  {
    id: 'crisp-white',
    name: 'Crisp White',
    body: '#F1F5F9',
    highlight: '#FFFFFF',
    rim: '#CBD5E1',
    dashTint: '#E2E8F0',
    eyeColor: '#0F1016',
    pupilGlint: '#FFFFFF',
    accentDark: '#1E293B',
  },
  {
    id: 'electric-cyan',
    name: 'Electric Cyan',
    body: '#00D4FF',
    highlight: '#A5F3FC',
    rim: '#67E8F9',
    dashTint: '#00D4FF',
    eyeColor: '#0B1018',
    pupilGlint: '#E0F7FF',
    accentDark: '#0C2B3A',
  },
  {
    id: 'coral-crimson',
    name: 'Coral Crimson',
    body: '#F43F5E',
    highlight: '#FDA4AF',
    rim: '#FB7185',
    dashTint: '#F43F5E',
    eyeColor: '#12080C',
    pupilGlint: '#FFE4E6',
    accentDark: '#3B0D18',
  },
  {
    id: 'warm-copper',
    name: 'Warm Copper',
    body: '#E07A2B',
    highlight: '#FDBA74',
    rim: '#F59E0B',
    dashTint: '#E07A2B',
    eyeColor: '#140C07',
    pupilGlint: '#FFEDD5',
    accentDark: '#331A0A',
  },
  {
    id: 'acid-lime',
    name: 'Acid Lime',
    body: '#A3E635',
    highlight: '#D9F99D',
    rim: '#BEF264',
    dashTint: '#A3E635',
    eyeColor: '#111808',
    pupilGlint: '#F7FEE7',
    accentDark: '#23330B',
  },
  {
    id: 'gloomy-magenta',
    name: 'Gloomy Magenta',
    body: '#D946EF',
    highlight: '#F0ABFC',
    rim: '#E879F9',
    dashTint: '#D946EF',
    eyeColor: '#130816',
    pupilGlint: '#FAE8FF',
    accentDark: '#320E38',
  },
  {
    id: 'solar-amber',
    name: 'Solar Amber',
    body: '#FBBF24',
    highlight: '#FEF08A',
    rim: '#FDE047',
    dashTint: '#FBBF24',
    eyeColor: '#161106',
    pupilGlint: '#FEFCE8',
    accentDark: '#362707',
  },
  {
    id: 'deep-violet',
    name: 'Deep Violet',
    body: '#8B5CF6',
    highlight: '#C4B5FD',
    rim: '#A78BFA',
    dashTint: '#8B5CF6',
    eyeColor: '#0E0A1A',
    pupilGlint: '#EDE9FE',
    accentDark: '#231742',
  },
  {
    id: 'mint-pulse',
    name: 'Mint Pulse',
    body: '#2DD4BF',
    highlight: '#99F6E4',
    rim: '#5EEAD4',
    dashTint: '#2DD4BF',
    eyeColor: '#081413',
    pupilGlint: '#CCFBF1',
    accentDark: '#0F332E',
  },
  {
    id: 'obsidian-matte',
    name: 'Obsidian Matte',
    body: '#1E293B',
    highlight: '#334155',
    rim: '#F8FAFC',
    dashTint: '#E2E8F0',
    eyeColor: '#F8FAFC',
    pupilGlint: '#94A3B8',
    accentDark: '#090C12',
  },
  {
    id: 'rose-gold',
    name: 'Rose Gold',
    body: '#FB7185',
    highlight: '#FECDD3',
    rim: '#FDA4AF',
    dashTint: '#FB7185',
    eyeColor: '#180B0E',
    pupilGlint: '#FFF1F2',
    accentDark: '#3D151D',
  },
  {
    id: 'ice-blue',
    name: 'Ice Blue',
    body: '#7DD3FC',
    highlight: '#E0F2FE',
    rim: '#BAE6FD',
    dashTint: '#7DD3FC',
    eyeColor: '#0B131C',
    pupilGlint: '#F0F9FF',
    accentDark: '#162A3E',
  },
];

export const FACE_OPTIONS: readonly FaceDef[] = [
  // Minimal / Cool (4)
  { id: 'classic', name: 'Classic', vibe: 'minimal' },
  { id: 'focused', name: 'Focused', vibe: 'minimal' },
  { id: 'chill', name: 'Chill', vibe: 'minimal' },
  { id: 'cyclops', name: 'Cyclops', vibe: 'minimal' },
  // Crazy / Unhinged (6)
  { id: 'psycho-grin', name: 'Psycho Grin', vibe: 'crazy' },
  { id: 'spiral', name: 'Spiral', vibe: 'crazy' },
  { id: 'twitchy', name: 'Twitchy', vibe: 'crazy' },
  { id: 'angry-x', name: 'Angry X', vibe: 'crazy' },
  { id: 'derp', name: 'Derp', vibe: 'crazy' },
  { id: 'glitch-led', name: 'Glitch LED', vibe: 'crazy' },
  // Creepy / Dark (6)
  { id: 'hollow-void', name: 'Hollow Void', vibe: 'creepy' },
  { id: 'spider', name: 'Spider', vibe: 'creepy' },
  { id: 'stitched', name: 'Stitched', vibe: 'creepy' },
  { id: 'shadow-smile', name: 'Shadow Smile', vibe: 'creepy' },
  { id: 'skull', name: 'Skull', vibe: 'creepy' },
  { id: 'cracked-mask', name: 'Cracked Mask', vibe: 'creepy' },
];

export const HAT_OPTIONS: readonly HatDef[] = [
  // Original 12
  { id: 'none', name: 'None', vibe: 'minimal' },
  { id: 'neon-crown', name: 'Neon Crown', vibe: 'minimal' },
  { id: 'cyber-halo', name: 'Cyber Halo', vibe: 'minimal', tall: true },
  { id: 'oni-horns', name: 'Oni Horns', vibe: 'creepy', tall: true },
  { id: 'tactical-visor', name: 'Tactical Visor', vibe: 'minimal' },
  { id: 'street-beanie', name: 'Street Beanie', vibe: 'minimal' },
  { id: 'outlaw-hat', name: 'Outlaw Hat', vibe: 'minimal' },
  { id: 'shinobi-bandana', name: 'Shinobi Bandana', vibe: 'minimal' },
  { id: 'top-hat', name: 'Top Hat', vibe: 'minimal', tall: true },
  { id: 'apex-cap', name: 'Apex Cap', vibe: 'minimal' },
  { id: 'mystic-cone', name: 'Mystic Cone', vibe: 'minimal', tall: true },
  { id: 'signal-antenna', name: 'Signal Antenna', vibe: 'minimal', tall: true },
  // Creepy 4
  { id: 'floating-eye', name: 'Floating Eye', vibe: 'creepy', tall: true },
  { id: 'broken-halo', name: 'Broken Halo', vibe: 'creepy', tall: true },
  { id: 'void-tentacles', name: 'Void Tentacles', vibe: 'creepy', tall: true },
  { id: 'crown-of-thorns', name: 'Crown of Thorns', vibe: 'creepy' },
  // Crazy / Funny 5
  { id: 'propeller-cap', name: 'Propeller Cap', vibe: 'crazy', tall: true },
  { id: 'traffic-cone', name: 'Traffic Cone', vibe: 'crazy', tall: true },
  { id: 'flaming-mohawk', name: 'Flaming Mohawk', vibe: 'crazy', tall: true },
  { id: 'jester-hat', name: 'Jester Hat', vibe: 'crazy', tall: true },
  { id: 'tin-foil', name: 'Tin Foil', vibe: 'crazy', tall: true },
  // Cool / Minimal 3
  { id: 'samurai-kabuto', name: 'Samurai Kabuto', vibe: 'minimal', tall: true },
  { id: 'cat-ears', name: 'Cat Ears', vibe: 'minimal' },
  { id: 'mini-ufo', name: 'Mini UFO', vibe: 'minimal', tall: true },
];

export const OUTFIT_OPTIONS: readonly OutfitDef[] = [
  // Original 10
  { id: 'classic', name: 'Classic Minimal', vibe: 'minimal' },
  { id: 'cape', name: 'Flowing Cape', vibe: 'minimal' },
  { id: 'tactical-vest', name: 'Tactical Vest', vibe: 'minimal' },
  { id: 'cyber-collar', name: 'Cyber Collar', vibe: 'minimal' },
  { id: 'tuxedo-bowtie', name: 'Tuxedo Bowtie', vibe: 'minimal' },
  { id: 'ronin-sash', name: 'Ronin Sash', vibe: 'minimal' },
  { id: 'mecha-plating', name: 'Mecha Plating', vibe: 'minimal' },
  { id: 'street-hoodie', name: 'Street Hoodie', vibe: 'minimal' },
  { id: 'hazard-stripes', name: 'Hazard Stripes', vibe: 'minimal' },
  { id: 'void-aura', name: 'Void Aura', vibe: 'creepy' },
  // Creepy 6
  { id: 'shadow-tendrils', name: 'Shadow Tendrils', vibe: 'creepy' },
  { id: 'stitched-doll', name: 'Stitched Doll', vibe: 'creepy' },
  { id: 'glitch-static', name: 'Glitch Static', vibe: 'creepy' },
  { id: 'ribcage', name: 'Ribcage', vibe: 'creepy' },
  { id: 'mummy-wrap', name: 'Mummy Wrap', vibe: 'creepy' },
  { id: 'cracked-core', name: 'Cracked Core', vibe: 'creepy' },
  // Crazy / Wild 4
  { id: 'tesla-coils', name: 'Tesla Coils', vibe: 'crazy' },
  { id: 'radioactive', name: 'Radioactive', vibe: 'crazy' },
  { id: 'caution-tape', name: 'Caution Tape', vibe: 'crazy' },
  { id: 'chroma-shift', name: 'Chroma Shift', vibe: 'crazy' },
  // Cool / Minimal 2
  { id: 'cyber-circuit', name: 'Cyber Circuit', vibe: 'minimal' },
  { id: 'orbiting-moons', name: 'Orbiting Moons', vibe: 'minimal' },
];

const COLOR_MAP: Record<ColorId, ColorDef> = COLOR_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ColorId, ColorDef>
);

const FACE_IDS = new Set<string>(FACE_OPTIONS.map((f) => f.id));
const HAT_IDS = new Set<string>(HAT_OPTIONS.map((h) => h.id));
const OUTFIT_IDS = new Set<string>(OUTFIT_OPTIONS.map((o) => o.id));
const TALL_HAT_IDS = new Set<string>(HAT_OPTIONS.filter((h) => h.tall).map((h) => h.id));

export function isTallHat(hatId: HatId): boolean {
  return TALL_HAT_IDS.has(hatId);
}

export const DEFAULT_P1_LOADOUT: PlayerLoadout = {
  colorId: 'crisp-white',
  faceId: 'classic',
  hatId: 'none',
  outfitId: 'classic',
};

export const DEFAULT_P2_LOADOUT: PlayerLoadout = {
  colorId: 'electric-cyan',
  faceId: 'classic',
  hatId: 'none',
  outfitId: 'classic',
};

export function getColorDef(colorId: ColorId | string | undefined): ColorDef {
  if (colorId && colorId in COLOR_MAP) {
    return COLOR_MAP[colorId as ColorId];
  }
  return COLOR_MAP['crisp-white'];
}

export function sanitizeLoadout(
  raw: unknown,
  fallback: PlayerLoadout = DEFAULT_P1_LOADOUT
): PlayerLoadout {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const colorId =
    typeof obj.colorId === 'string' && obj.colorId in COLOR_MAP
      ? (obj.colorId as ColorId)
      : fallback.colorId;
  const faceId =
    typeof obj.faceId === 'string' && FACE_IDS.has(obj.faceId)
      ? (obj.faceId as FaceId)
      : fallback.faceId;
  const hatId =
    typeof obj.hatId === 'string' && HAT_IDS.has(obj.hatId)
      ? (obj.hatId as HatId)
      : fallback.hatId;
  const outfitId =
    typeof obj.outfitId === 'string' && OUTFIT_IDS.has(obj.outfitId)
      ? (obj.outfitId as OutfitId)
      : fallback.outfitId;
  return { colorId, faceId, hatId, outfitId };
}

export function loadSavedLoadout(fallback: PlayerLoadout = DEFAULT_P1_LOADOUT): PlayerLoadout {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...fallback };
    }
    const raw = window.localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (!raw) return { ...fallback };
    return sanitizeLoadout(JSON.parse(raw), fallback);
  } catch {
    return { ...fallback };
  }
}

export function saveLoadout(loadout: PlayerLoadout): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(sanitizeLoadout(loadout)));
  } catch {
    // Ignore storage quota or sandbox errors cleanly
  }
}

export function randomizeLoadout(rng: () => number = Math.random): PlayerLoadout {
  const cIdx = Math.floor(rng() * COLOR_OPTIONS.length);
  const fIdx = Math.floor(rng() * FACE_OPTIONS.length);
  const hIdx = Math.floor(rng() * HAT_OPTIONS.length);
  const oIdx = Math.floor(rng() * OUTFIT_OPTIONS.length);
  return {
    colorId: COLOR_OPTIONS[cIdx].id,
    faceId: FACE_OPTIONS[fIdx].id,
    hatId: HAT_OPTIONS[hIdx].id,
    outfitId: OUTFIT_OPTIONS[oIdx].id,
  };
}

export function createCosmeticMotionState(): CosmeticMotionState {
  const pts = (n: number): Vec2[] => Array.from({ length: n }, () => ({ x: 0, y: 0 }));
  return {
    hatOffsetY: 0,
    hatVelY: 0,
    hatTilt: 0,
    antennaAngle: 0,
    antennaVel: 0,
    propellerAngle: 0,
    jesterSwing: 0,
    jesterVel: 0,
    capePoints: pts(6),
    ribbonA: pts(5),
    ribbonB: pts(5),
    shadowTrails: [pts(5), pts(5), pts(5)],
    mummyStrip: pts(5),
    initialized: false,
  };
}

function stepChain(
  points: Vec2[],
  anchorX: number,
  anchorY: number,
  segLen: number,
  vx: number,
  vy: number,
  facing: 1 | -1,
  time: number,
  phase: number,
  gravityY: number,
  dt: number
): void {
  if (points.length === 0) return;
  points[0].x = anchorX;
  points[0].y = anchorY;

  const breezeX = -facing * 78 - vx * 0.34 + Math.sin(time * 5.2 + phase) * 24;
  const breezeY = gravityY - vy * 0.08 + Math.cos(time * 4.4 + phase) * 14;
  const floorClampY = anchorY + segLen * 1.15;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const weight = 0.78 + i * 0.14;
    const waveY = Math.sin(time * 6.2 - i * 0.95 + phase) * (segLen * 1.9);
    curr.x += breezeX * weight * dt;
    curr.y += (breezeY * weight + waveY) * dt;

    // Gentle soft floor clamp so cape/ribbons billow over platforms instead of flattening/stabbing
    if (curr.y > floorClampY && vy >= -40) {
      curr.y = floorClampY - (curr.y - floorClampY) * 0.15;
    }

    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.0001) {
      curr.x = prev.x + (dx / dist) * segLen;
      curr.y = prev.y + (dy / dist) * segLen;
    } else {
      curr.x = prev.x - facing * segLen;
      curr.y = prev.y;
    }
  }
}

/**
 * Steps secondary bounce, tilt, spring antenna, propeller spin, jester swing,
 * flowing cape, bandana ribbons, shadow tendrils, and trailing mummy bandage physics.
 */
export function stepCosmeticPhysics(
  state: CosmeticMotionState,
  centerX: number,
  centerY: number,
  radius: number,
  vx: number,
  vy: number,
  facing: 1 | -1,
  squashY: number,
  dt: number,
  time: number
): void {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  if (safeDt <= 0) return;

  // 1. Hat spring-damped vertical bounce (slight upward lag when falling, squash on land)
  const targetHatY = Math.max(-7.5, Math.min(4.5, -vy * 0.0085 + (1 - squashY) * 8));
  const hatForce = (targetHatY - state.hatOffsetY) * 165;
  state.hatVelY = (state.hatVelY + hatForce * safeDt) * Math.exp(-11 * safeDt);
  state.hatOffsetY += state.hatVelY * safeDt;
  state.hatOffsetY = Math.max(-9, Math.min(5, state.hatOffsetY));

  // Hat tilt responds to horizontal velocity
  const targetHatTilt = Math.max(-0.28, Math.min(0.28, -vx * 0.00042));
  const tiltAlpha = 1 - Math.exp(-13 * safeDt);
  state.hatTilt += (targetHatTilt - state.hatTilt) * tiltAlpha;

  // 2. Springy Signal Antenna angle
  const targetAnt = Math.max(-0.65, Math.min(0.65, -vx * 0.0012 + Math.sin(time * 3.1) * 0.06));
  const antForce = (targetAnt - state.antennaAngle) * 135;
  state.antennaVel = (state.antennaVel + antForce * safeDt) * Math.exp(-6.2 * safeDt);
  state.antennaAngle += state.antennaVel * safeDt;

  // 3. Propeller cap spin speed scales directly with player movement/dash speed
  const speed = Math.hypot(vx, vy);
  state.propellerAngle += (6.5 + Math.min(28, speed * 0.055)) * safeDt;

  // 4. Bouncy Jester hat tip swing
  const targetJester = Math.max(
    -0.55,
    Math.min(0.55, -vx * 0.0009 - vy * 0.00025 + Math.sin(time * 4.1) * 0.08)
  );
  const jesterForce = (targetJester - state.jesterSwing) * 110;
  state.jesterVel = (state.jesterVel + jesterForce * safeDt) * Math.exp(-5.4 * safeDt);
  state.jesterSwing += state.jesterVel * safeDt;

  // 5. Flowing world-space chains
  const capeAnchorX = centerX - facing * radius * 0.58;
  const capeAnchorY = centerY + radius * 0.16;
  const ribbonAnchorX = centerX - facing * radius * 0.72;
  const ribbonAnchorY = centerY - radius * 0.42;
  const shadowAnchorX = centerX - facing * radius * 0.46;
  const mummyAnchorX = centerX - facing * radius * 0.62;
  const mummyAnchorY = centerY + radius * 0.34;

  const distJump =
    Math.hypot(
      state.capePoints[0].x - capeAnchorX,
      state.capePoints[0].y - capeAnchorY
    ) > radius * 9;

  if (!state.initialized || distJump) {
    for (let i = 0; i < state.capePoints.length; i++) {
      state.capePoints[i].x = capeAnchorX - facing * i * (radius * 0.34);
      state.capePoints[i].y = capeAnchorY + Math.sin(i * 0.7) * (radius * 0.08) + i * (radius * 0.08);
    }
    for (let i = 0; i < state.ribbonA.length; i++) {
      state.ribbonA[i].x = ribbonAnchorX - facing * i * (radius * 0.28);
      state.ribbonA[i].y = ribbonAnchorY + i * (radius * 0.05);
    }
    for (let i = 0; i < state.ribbonB.length; i++) {
      state.ribbonB[i].x = ribbonAnchorX - facing * i * (radius * 0.24);
      state.ribbonB[i].y = ribbonAnchorY + 2 + i * (radius * 0.1);
    }
    const yOffs = [-0.24, 0.06, 0.34];
    for (let t = 0; t < 3; t++) {
      const chain = state.shadowTrails[t];
      for (let i = 0; i < chain.length; i++) {
        chain[i].x = shadowAnchorX - facing * i * (radius * 0.36);
        chain[i].y = centerY + radius * yOffs[t] + Math.sin(i * 0.9 + t) * (radius * 0.1);
      }
    }
    for (let i = 0; i < state.mummyStrip.length; i++) {
      state.mummyStrip[i].x = mummyAnchorX - facing * i * (radius * 0.29);
      state.mummyStrip[i].y = mummyAnchorY + i * (radius * 0.06);
    }
    state.initialized = true;
    return;
  }

  stepChain(state.capePoints, capeAnchorX, capeAnchorY, radius * 0.32, vx, vy, facing, time, 0, 18, safeDt);
  stepChain(state.ribbonA, ribbonAnchorX, ribbonAnchorY, radius * 0.29, vx, vy, facing, time, 0.8, 10, safeDt);
  stepChain(state.ribbonB, ribbonAnchorX, ribbonAnchorY + 2.5, radius * 0.25, vx, vy, facing, time, 2.4, 20, safeDt);

  const shadowOffsets = [-0.26, 0.04, 0.32];
  const shadowGrav = [-14, 0, 16];
  for (let t = 0; t < 3; t++) {
    stepChain(
      state.shadowTrails[t],
      shadowAnchorX,
      centerY + radius * shadowOffsets[t],
      radius * 0.34,
      vx,
      vy,
      facing,
      time,
      t * 1.9,
      shadowGrav[t],
      safeDt
    );
  }

  stepChain(
    state.mummyStrip,
    mummyAnchorX,
    mummyAnchorY,
    radius * 0.28,
    vx,
    vy,
    facing,
    time,
    1.3,
    14,
    safeDt
  );
}
