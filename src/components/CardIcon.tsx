import type { CardId } from '../game/cards';

interface CardIconProps {
  id: CardId;
  color: string;
  size?: number;
  className?: string;
}

/**
 * Crisp geometric vector icons for all 30 Roguelike Ability Cards.
 * Zero external icon dependencies — matches Vector's sharp minimalist aesthetic.
 */
export function CardIcon({ id, color, size = 56, className = '' }: CardIconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      stroke={color}
      strokeWidth="2.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden="true"
    >
      {renderGlyph(id, color)}
    </svg>
  );
}

function renderGlyph(id: CardId, color: string) {
  switch (id) {
    case 'ricochet-master':
      return (
        <>
          <line x1="6" y1="38" x2="42" y2="38" />
          <polyline points="8,16 20,38 30,18 40,30" />
          <circle cx="40" cy="30" r="3" fill={color} />
        </>
      );

    case 'split-shot':
      return (
        <>
          <line x1="6" y1="24" x2="22" y2="24" />
          <line x1="22" y1="24" x2="39" y2="11" />
          <line x1="22" y1="24" x2="39" y2="37" />
          <circle cx="22" cy="24" r="3.5" fill={color} />
          <circle cx="40" cy="10" r="2.8" fill={color} />
          <circle cx="40" cy="38" r="2.8" fill={color} />
        </>
      );

    case 'smart-curve':
      return (
        <>
          <path d="M8 38 C10 14, 24 14, 34 18" />
          <polygon points="40,19 30,13 32,23" fill={color} stroke="none" />
          <circle cx="38" cy="10" r="4" strokeDasharray="3 2" />
          <circle cx="38" cy="10" r="1.4" fill={color} />
        </>
      );

    case 'heavy-slug':
      return (
        <>
          <path d="M12 16 H26 A10 8 0 0 1 26 32 H12 Z" fill={color} fillOpacity="0.22" />
          <line x1="6" y1="20" x2="10" y2="20" />
          <line x1="4" y1="24" x2="10" y2="24" />
          <line x1="6" y1="28" x2="10" y2="28" />
        </>
      );

    case 'explosive-tips':
      return (
        <>
          <polygon
            points="24,5 29,16 42,13 33,24 42,35 29,32 24,43 19,32 6,35 15,24 6,13 19,16"
            fill={color}
            fillOpacity="0.18"
          />
          <circle cx="24" cy="24" r="4.5" fill={color} />
        </>
      );

    case 'sleight-of-hand':
      return (
        <>
          <path d="M35 17 A13 13 0 1 0 36 28" />
          <polyline points="35,9 35,18 26,18" />
          <circle cx="24" cy="24" r="5" strokeDasharray="2 3" />
        </>
      );

    case 'drum-mag':
      return (
        <>
          <circle cx="24" cy="24" r="15" />
          <circle cx="24" cy="24" r="5" fill={color} fillOpacity="0.28" />
          <circle cx="24" cy="13" r="2.2" fill={color} />
          <circle cx="34" cy="19" r="2.2" fill={color} />
          <circle cx="34" cy="29" r="2.2" fill={color} />
          <circle cx="24" cy="35" r="2.2" fill={color} />
          <circle cx="14" cy="29" r="2.2" fill={color} />
          <circle cx="14" cy="19" r="2.2" fill={color} />
        </>
      );

    case 'bullet-hose':
      return (
        <>
          <line x1="6" y1="14" x2="36" y2="10" />
          <line x1="6" y1="22" x2="42" y2="20" />
          <line x1="6" y1="30" x2="38" y2="33" />
          <line x1="6" y1="37" x2="28" y2="41" />
          <circle cx="40" cy="20" r="2.5" fill={color} />
        </>
      );

    case 'vampire-rounds':
      return (
        <>
          <path d="M24 8 C14 21, 12 27, 12 31 A12 12 0 0 0 36 31 C36 27, 34 21, 24 8 Z" fill={color} fillOpacity="0.16" />
          <line x1="24" y1="24" x2="24" y2="34" />
          <line x1="19" y1="29" x2="29" y2="29" />
        </>
      );

    case 'ghost-piercer':
      return (
        <>
          <rect x="20" y="7" width="8" height="34" fill={color} fillOpacity="0.16" strokeDasharray="4 3" />
          <line x1="5" y1="24" x2="40" y2="24" />
          <polygon points="44,24 35,19 35,29" fill={color} stroke="none" />
        </>
      );

    case 'double-dash':
      return (
        <>
          <polyline points="8,14 21,24 8,34" />
          <polyline points="21,14 34,24 21,34" />
          <line x1="34" y1="24" x2="42" y2="24" />
        </>
      );

    case 'low-g-boots':
      return (
        <>
          <path d="M14 28 C14 20, 20 14, 24 9 C28 14, 34 20, 34 28" />
          <polyline points="16,32 24,25 32,32" />
          <line x1="14" y1="39" x2="34" y2="39" strokeDasharray="4 3" />
        </>
      );

    case 'triple-jump':
      return (
        <>
          <polyline points="12,35 24,24 36,35" />
          <polyline points="12,24 24,13 36,24" />
          <line x1="12" y1="41" x2="36" y2="41" opacity="0.55" />
        </>
      );

    case 'blink-dash':
      return (
        <>
          <circle cx="11" cy="24" r="5" strokeDasharray="3 2" />
          <circle cx="37" cy="24" r="6" fill={color} fillOpacity="0.25" />
          <polygon points="28,15 19,25 25,25 20,35 31,23 24,23" fill={color} stroke="none" />
        </>
      );

    case 'dash-deflect':
      return (
        <>
          <path d="M14 10 A16 16 0 0 1 14 38" strokeWidth="3" />
          <polyline points="38,16 24,24 38,32" />
          <circle cx="24" cy="24" r="3" fill={color} />
        </>
      );

    case 'overclocked-legs':
      return (
        <>
          <polyline points="10,13 20,24 10,35" />
          <polyline points="20,13 30,24 20,35" />
          <polyline points="30,13 40,24 30,35" />
        </>
      );

    case 'micro-frame':
      return (
        <>
          <rect x="8" y="8" width="32" height="32" strokeDasharray="4 4" opacity="0.55" />
          <circle cx="24" cy="24" r="7" fill={color} fillOpacity="0.25" />
          <polyline points="10,10 17,17" />
          <polyline points="38,38 31,31" />
        </>
      );

    case 'titan-plating':
      return (
        <>
          <polygon points="24,6 39,12 37,30 24,42 11,30 9,12" fill={color} fillOpacity="0.16" />
          <polygon points="24,14 32,18 31,28 24,34 17,28 16,18" />
        </>
      );

    case 'recoil-rocket':
      return (
        <>
          <polygon points="24,7 31,22 17,22" fill={color} fillOpacity="0.28" />
          <line x1="17" y1="26" x2="11" y2="40" />
          <line x1="24" y1="26" x2="24" y2="42" />
          <line x1="31" y1="26" x2="37" y2="40" />
        </>
      );

    case 'spider-grip':
      return (
        <>
          <line x1="12" y1="7" x2="12" y2="41" strokeWidth="3.5" />
          <circle cx="24" cy="24" r="6" fill={color} fillOpacity="0.24" />
          <polyline points="18,21 12,18" />
          <polyline points="18,27 12,30" />
          <polyline points="30,24 41,14" />
        </>
      );

    case 'aegis-bubble':
      return (
        <>
          <circle cx="24" cy="24" r="16" fill={color} fillOpacity="0.14" />
          <circle cx="24" cy="24" r="10" strokeDasharray="5 3" />
          <circle cx="24" cy="24" r="3.5" fill={color} />
        </>
      );

    case 'ghost-cloak':
      return (
        <>
          <path d="M13 38 V21 A11 11 0 0 1 35 21 V38 L30 33 L24 38 L18 33 Z" strokeDasharray="4 3" fill={color} fillOpacity="0.12" />
          <circle cx="20" cy="21" r="1.8" fill={color} />
          <circle cx="28" cy="21" r="1.8" fill={color} />
        </>
      );

    case 'gravity-shots':
      return (
        <>
          <circle cx="24" cy="24" r="5" fill={color} />
          <path d="M24 8 A16 16 0 0 1 40 24" />
          <path d="M24 40 A16 16 0 0 1 8 24" />
          <path d="M24 14 A10 10 0 0 0 14 24" />
          <path d="M24 34 A10 10 0 0 0 34 24" />
        </>
      );

    case 'cryo-rounds':
      return (
        <>
          <line x1="24" y1="6" x2="24" y2="42" />
          <line x1="9" y1="15" x2="39" y2="33" />
          <line x1="9" y1="33" x2="39" y2="15" />
          <polygon points="24,18 29,21 29,27 24,30 19,27 19,21" fill={color} fillOpacity="0.3" />
        </>
      );

    case 'knockback-king':
      return (
        <>
          <circle cx="14" cy="24" r="7" fill={color} fillOpacity="0.22" />
          <line x1="22" y1="24" x2="40" y2="24" />
          <polyline points="32,16 40,24 32,32" />
          <line x1="24" y1="14" x2="30" y2="14" opacity="0.65" />
          <line x1="24" y1="34" x2="30" y2="34" opacity="0.65" />
        </>
      );

    case 'golden-finale':
      return (
        <>
          <polygon points="24,6 29,18 42,19 32,27 35,40 24,33 13,40 16,27 6,19 19,18" fill={color} fillOpacity="0.22" />
          <circle cx="24" cy="24" r="3" fill={color} />
        </>
      );

    case 'second-wind':
      return (
        <>
          <path d="M24 39 L10 25 A8 8 0 0 1 24 15 A8 8 0 0 1 38 25 Z" fill={color} fillOpacity="0.16" />
          <polyline points="17,26 22,26 24,20 26,30 28,26 32,26" stroke="#ffffff" strokeWidth="2" />
        </>
      );

    case 'static-thorns':
      return (
        <>
          <polygon points="24,6 30,18 42,24 30,30 24,42 18,30 6,24 18,18" fill={color} fillOpacity="0.18" />
          <polygon points="26,14 19,25 25,25 21,34 30,22 24,22" fill={color} stroke="none" />
        </>
      );

    case 'hot-swap':
      return (
        <>
          <path d="M12 18 H34 L28 12" />
          <path d="M36 30 H14 L20 36" />
          <polygon points="25,18 20,25 24,25 22,31 28,23 24,23" fill={color} stroke="none" />
        </>
      );

    case 'chaos-pulse':
      return (
        <>
          <polygon points="24,6 39,15 39,33 24,42 9,33 9,15" fill={color} fillOpacity="0.14" />
          <polygon points="24,13 33,24 24,35 15,24" />
          <circle cx="24" cy="24" r="3" fill={color} />
        </>
      );
  }
}
