// Pure, DOM-free Roguelike Ability Registry, Fisher-Yates deck shuffling, and modifier stacking.

export type CardRarity = 'common' | 'rare' | 'chaos';

export type CardId =
  // [BALLISTICS & WEAPONS]
  | 'ricochet-master'
  | 'split-shot'
  | 'smart-curve'
  | 'heavy-slug'
  | 'explosive-tips'
  | 'sleight-of-hand'
  | 'drum-mag'
  | 'bullet-hose'
  | 'vampire-rounds'
  | 'ghost-piercer'
  // [MOVEMENT & PHYSICS]
  | 'double-dash'
  | 'low-g-boots'
  | 'triple-jump'
  | 'blink-dash'
  | 'dash-deflect'
  | 'overclocked-legs'
  | 'micro-frame'
  | 'titan-plating'
  | 'recoil-rocket'
  | 'spider-grip'
  // [TACTICAL & CHAOS]
  | 'aegis-bubble'
  | 'ghost-cloak'
  | 'gravity-shots'
  | 'cryo-rounds'
  | 'knockback-king'
  | 'golden-finale'
  | 'second-wind'
  | 'static-thorns'
  | 'hot-swap'
  | 'chaos-pulse';

export type CardCategory = 'ballistics' | 'movement' | 'tactical';

export interface CardDef {
  id: CardId;
  name: string;
  rarity: CardRarity;
  category: CardCategory;
  description: string;
}

export type AbilityDef = CardDef;

export const RARITY_COLOR: Record<CardRarity, string> = {
  common: '#22d3ee', // Cyan
  rare: '#f59e0b', // Amber Gold
  chaos: '#d946ef', // Gloomy Magenta
};

export const RARITY_LABEL: Record<CardRarity, string> = {
  common: 'COMMON',
  rare: 'RARE',
  chaos: 'CHAOS',
};

export const ABILITIES: readonly CardDef[] = [
  // [BALLISTICS & WEAPONS]
  {
    id: 'ricochet-master',
    name: 'Ricochet Master',
    rarity: 'common',
    category: 'ballistics',
    description: 'Bullets gain +3 extra wall bounces.',
  },
  {
    id: 'split-shot',
    name: 'Split Shot',
    rarity: 'rare',
    category: 'ballistics',
    description: 'Bullets split into 2 angled mini-projectiles on wall impact.',
  },
  {
    id: 'smart-curve',
    name: 'Smart Curve',
    rarity: 'chaos',
    category: 'ballistics',
    description: 'Bullets subtly curve toward the opponent mid-flight.',
  },
  {
    id: 'heavy-slug',
    name: 'Heavy Slug',
    rarity: 'rare',
    category: 'ballistics',
    description: '+50% bullet size, +40% damage, and heavy knockback.',
  },
  {
    id: 'explosive-tips',
    name: 'Explosive Tips',
    rarity: 'chaos',
    category: 'ballistics',
    description: 'Every shot triggers a small splash explosion on impact.',
  },
  {
    id: 'sleight-of-hand',
    name: 'Sleight of Hand',
    rarity: 'common',
    category: 'ballistics',
    description: '50% faster reload speed + reload emits a mini shockwave.',
  },
  {
    id: 'drum-mag',
    name: 'Drum Mag',
    rarity: 'common',
    category: 'ballistics',
    description: '+60% magazine capacity on all weapons.',
  },
  {
    id: 'bullet-hose',
    name: 'Bullet Hose',
    rarity: 'rare',
    category: 'ballistics',
    description: '+35% fire rate with slight chaotic spread.',
  },
  {
    id: 'vampire-rounds',
    name: 'Vampire Rounds',
    rarity: 'rare',
    category: 'ballistics',
    description: 'Hits heal you for 30% of damage dealt.',
  },
  {
    id: 'ghost-piercer',
    name: 'Ghost Piercer',
    rarity: 'chaos',
    category: 'ballistics',
    description: 'Bullets phase through 1 solid wall or platform.',
  },

  // [MOVEMENT & PHYSICS]
  {
    id: 'double-dash',
    name: 'Double Dash',
    rarity: 'rare',
    category: 'movement',
    description: 'Gain 2 dash charges instead of 1.',
  },
  {
    id: 'low-g-boots',
    name: 'Low-G Boots',
    rarity: 'common',
    category: 'movement',
    description: '35% lower personal gravity and enhanced air control.',
  },
  {
    id: 'triple-jump',
    name: 'Triple Jump',
    rarity: 'rare',
    category: 'movement',
    description: 'Gain an extra mid-air jump with a neon pulse ring.',
  },
  {
    id: 'blink-dash',
    name: 'Blink Dash',
    rarity: 'chaos',
    category: 'movement',
    description: 'Dash teleports through walls and lasers in a flash.',
  },
  {
    id: 'dash-deflect',
    name: 'Dash Deflect',
    rarity: 'rare',
    category: 'movement',
    description: 'Dashing emits a shockwave that reflects enemy bullets.',
  },
  {
    id: 'overclocked-legs',
    name: 'Overclocked Legs',
    rarity: 'common',
    category: 'movement',
    description: '+30% movement speed and stronger wall-jump kicks.',
  },
  {
    id: 'micro-frame',
    name: 'Micro Frame',
    rarity: 'rare',
    category: 'movement',
    description: 'Shrink your hitbox and body by 25% for dodging.',
  },
  {
    id: 'titan-plating',
    name: 'Titan Plating',
    rarity: 'common',
    category: 'movement',
    description: '+40% max HP and 50% resistance to knockback.',
  },
  {
    id: 'recoil-rocket',
    name: 'Recoil Rocket',
    rarity: 'chaos',
    category: 'movement',
    description: '2.2x weapon recoil—shoot downward to rocket across.',
  },
  {
    id: 'spider-grip',
    name: 'Spider Grip',
    rarity: 'common',
    category: 'movement',
    description: 'Zero downward wall-slide speed + instant wall-launch.',
  },

  // [TACTICAL & CHAOS]
  {
    id: 'aegis-bubble',
    name: 'Aegis Bubble',
    rarity: 'rare',
    category: 'tactical',
    description: 'Regenerating 1-hit energy shield (recharges every 6s).',
  },
  {
    id: 'ghost-cloak',
    name: 'Ghost Cloak',
    rarity: 'rare',
    category: 'tactical',
    description: 'Turn 85% invisible for 1.5s after every dash.',
  },
  {
    id: 'gravity-shots',
    name: 'Gravity Shots',
    rarity: 'chaos',
    category: 'tactical',
    description: 'Impacts spawn a 1s mini-vortex that pulls enemies in.',
  },
  {
    id: 'cryo-rounds',
    name: 'Cryo Rounds',
    rarity: 'common',
    category: 'tactical',
    description: 'Hits slow the enemy by 40% for 1.5s.',
  },
  {
    id: 'knockback-king',
    name: 'Knockback King',
    rarity: 'rare',
    category: 'tactical',
    description: '2x physical knockback dealt to enemies on hit.',
  },
  {
    id: 'golden-finale',
    name: 'Golden Finale',
    rarity: 'rare',
    category: 'tactical',
    description: 'Last bullet in your mag deals 2.2x damage in gold.',
  },
  {
    id: 'second-wind',
    name: 'Second Wind',
    rarity: 'chaos',
    category: 'tactical',
    description: 'Once per round, survive a fatal hit at 15 HP with a burst.',
  },
  {
    id: 'static-thorns',
    name: 'Static Thorns',
    rarity: 'common',
    category: 'tactical',
    description: 'Taking damage zaps the attacker back for 25% damage.',
  },
  {
    id: 'hot-swap',
    name: 'Hot Swap',
    rarity: 'common',
    category: 'tactical',
    description: 'Picking up a weapon grants +45% fire rate for 2.5s.',
  },
  {
    id: 'chaos-pulse',
    name: 'Chaos Pulse',
    rarity: 'chaos',
    category: 'tactical',
    description: 'Every 4s, gain a random 2s Speed, Fire Rate, or Low-G surge.',
  },
];

// Backward-compatible aliases
export const CARDS = ABILITIES;

export const CARD_BY_ID: Record<CardId, CardDef> = ABILITIES.reduce(
  (acc, card) => {
    acc[card.id] = card;
    return acc;
  },
  {} as Record<CardId, CardDef>
);
export const ABILITY_BY_ID = CARD_BY_ID;

export const ALL_CARD_IDS: readonly CardId[] = ABILITIES.map((c) => c.id);

export function createShuffledDeck(rng: () => number = Math.random): CardId[] {
  const deck = [...ALL_CARD_IDS];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

/**
 * Draws `count` unique abilities from the front of `deck`, returning the drawn cards
 * and the remaining deck so no ability ever repeats within a match.
 */
export function drawDraftChoices(
  deck: readonly CardId[],
  count = 3
): { choices: CardId[]; remaining: CardId[] } {
  const source = deck.length >= count ? deck : createShuffledDeck();
  return {
    choices: source.slice(0, count),
    remaining: source.slice(count),
  };
}

export interface PlayerCardStats {
  // Ballistics
  extraBounces: number;
  splitShotStacks: number;
  homingStacks: number;
  bulletSizeMult: number;
  damageMult: number;
  knockbackMult: number;
  explosiveStacks: number;
  reloadMult: number;
  reloadShockwaveStacks: number;
  magCapacityMult: number;
  fireRateMult: number;
  spreadAdd: number;
  lifesteal: number;
  wallPierce: number;
  // Movement & Physics
  extraDashes: number;
  gravityMult: number;
  airControlMult: number;
  extraJumps: number;
  blinkDash: boolean;
  dashDeflectStacks: number;
  speedMult: number;
  wallJumpBoost: number;
  sizeMult: number;
  maxHpMult: number;
  knockbackResistMult: number;
  recoilMult: number;
  spiderGrip: boolean;
  // Tactical & Chaos
  aegisBubbleStacks: number;
  ghostCloakStacks: number;
  gravityShotStacks: number;
  cryoStacks: number;
  goldenFinaleStacks: number;
  secondWindCharges: number;
  staticThornsRatio: number;
  hotSwapStacks: number;
  chaosPulseStacks: number;
}

export function createDefaultCardStats(): PlayerCardStats {
  return {
    extraBounces: 0,
    splitShotStacks: 0,
    homingStacks: 0,
    bulletSizeMult: 1,
    damageMult: 1,
    knockbackMult: 1,
    explosiveStacks: 0,
    reloadMult: 1,
    reloadShockwaveStacks: 0,
    magCapacityMult: 1,
    fireRateMult: 1,
    spreadAdd: 0,
    lifesteal: 0,
    wallPierce: 0,
    extraDashes: 0,
    gravityMult: 1,
    airControlMult: 1,
    extraJumps: 0,
    blinkDash: false,
    dashDeflectStacks: 0,
    speedMult: 1,
    wallJumpBoost: 1,
    sizeMult: 1,
    maxHpMult: 1,
    knockbackResistMult: 1,
    recoilMult: 1,
    spiderGrip: false,
    aegisBubbleStacks: 0,
    ghostCloakStacks: 0,
    gravityShotStacks: 0,
    cryoStacks: 0,
    goldenFinaleStacks: 0,
    secondWindCharges: 0,
    staticThornsRatio: 0,
    hotSwapStacks: 0,
    chaosPulseStacks: 0,
  };
}

export function computeCardStats(cardIds: readonly CardId[]): PlayerCardStats {
  const s = createDefaultCardStats();
  for (const id of cardIds) {
    switch (id) {
      case 'ricochet-master':
        s.extraBounces += 3;
        break;
      case 'split-shot':
        s.splitShotStacks += 1;
        break;
      case 'smart-curve':
        s.homingStacks += 1;
        break;
      case 'heavy-slug':
        s.bulletSizeMult *= 1.5;
        s.damageMult *= 1.4;
        s.knockbackMult *= 1.45;
        break;
      case 'explosive-tips':
        s.explosiveStacks += 1;
        break;
      case 'sleight-of-hand':
        s.reloadMult *= 0.5;
        s.reloadShockwaveStacks += 1;
        break;
      case 'drum-mag':
        s.magCapacityMult *= 1.6;
        break;
      case 'bullet-hose':
        s.fireRateMult *= 1.35;
        s.spreadAdd += 0.085;
        break;
      case 'vampire-rounds':
        s.lifesteal += 0.3;
        break;
      case 'ghost-piercer':
        s.wallPierce += 1;
        break;
      case 'double-dash':
        s.extraDashes += 1;
        break;
      case 'low-g-boots':
        s.gravityMult *= 0.65;
        s.airControlMult *= 1.4;
        break;
      case 'triple-jump':
        s.extraJumps += 1;
        break;
      case 'blink-dash':
        s.blinkDash = true;
        break;
      case 'dash-deflect':
        s.dashDeflectStacks += 1;
        break;
      case 'overclocked-legs':
        s.speedMult *= 1.3;
        s.wallJumpBoost *= 1.22;
        break;
      case 'micro-frame':
        s.sizeMult *= 0.75;
        break;
      case 'titan-plating':
        s.maxHpMult *= 1.4;
        s.knockbackResistMult *= 0.5;
        break;
      case 'recoil-rocket':
        s.recoilMult *= 2.2;
        break;
      case 'spider-grip':
        s.spiderGrip = true;
        break;
      case 'aegis-bubble':
        s.aegisBubbleStacks += 1;
        break;
      case 'ghost-cloak':
        s.ghostCloakStacks += 1;
        break;
      case 'gravity-shots':
        s.gravityShotStacks += 1;
        break;
      case 'cryo-rounds':
        s.cryoStacks += 1;
        break;
      case 'knockback-king':
        s.knockbackMult *= 2.0;
        break;
      case 'golden-finale':
        s.goldenFinaleStacks += 1;
        break;
      case 'second-wind':
        s.secondWindCharges += 1;
        break;
      case 'static-thorns':
        s.staticThornsRatio += 0.25;
        break;
      case 'hot-swap':
        s.hotSwapStacks += 1;
        break;
      case 'chaos-pulse':
        s.chaosPulseStacks += 1;
        break;
    }
  }

  // Safe gameplay clamps
  s.reloadMult = Math.max(0.22, Math.min(2.5, s.reloadMult));
  s.gravityMult = Math.max(0.35, Math.min(1.0, s.gravityMult));
  s.sizeMult = Math.max(0.56, Math.min(1.3, s.sizeMult));
  s.maxHpMult = Math.max(0.5, Math.min(4.5, s.maxHpMult));
  s.speedMult = Math.max(0.7, Math.min(2.2, s.speedMult));
  s.knockbackResistMult = Math.max(0.18, Math.min(1.0, s.knockbackResistMult));
  s.recoilMult = Math.max(1.0, Math.min(4.0, s.recoilMult));
  s.lifesteal = Math.min(0.95, s.lifesteal);
  s.staticThornsRatio = Math.min(0.9, s.staticThornsRatio);
  return s;
}
