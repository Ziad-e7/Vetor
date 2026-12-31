import { useEffect, useState, type MouseEvent } from 'react';
import { CARD_BY_ID, RARITY_COLOR, RARITY_LABEL, type CardId } from '../game/cards';
import type { HudState } from '../game/types';
import { CardIcon } from './CardIcon';

interface CardDraftOverlayProps {
  hud: HudState;
  onHoverCard: (index: number | null) => void;
  onPickCard: (index: number, cardId: CardId) => void;
}

interface TiltState {
  rx: number;
  ry: number;
}

/**
 * Full-screen minimalist Roguelike ABILITY DRAFT overlay.
 * Round picker chooses a card (click or press 1 / 2 / 3); opponent watches live in spectator mode.
 */
export function CardDraftOverlay({
  hud,
  onHoverCard,
  onPickCard,
}: CardDraftOverlayProps) {
  const [tilts, setTilts] = useState<Record<number, TiltState>>({});

  const pickerId = hud.draftPickerId ?? 'p1';
  const isLocalPicker =
    hud.netRole === 'offline' ? !hud.draftSpectatorPreview : hud.localPlayerId === pickerId;
  const isLocked = hud.draftSelectedIndex !== null;
  const pickerLabel = pickerId === 'p1' ? 'P1' : 'P2';
  const pickerColor = pickerId === 'p1' ? '#f5f6fa' : '#22d3ee';

  // Keyboard 1 / 2 / 3 quick-pick support for the active picker
  useEffect(() => {
    if (hud.matchPhase !== 'draft' || !isLocalPicker || isLocked) return;

    const handleKey = (e: KeyboardEvent) => {
      const idx =
        e.key === '1' ? 0 : e.key === '2' ? 1 : e.key === '3' ? 2 : -1;
      if (idx >= 0 && hud.draftChoices[idx]) {
        e.preventDefault();
        onPickCard(idx, hud.draftChoices[idx]);
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [hud.matchPhase, hud.draftChoices, isLocalPicker, isLocked, onPickCard]);

  if (hud.matchPhase !== 'draft' || hud.draftChoices.length === 0) return null;

  const handleMouseMove = (idx: number, e: MouseEvent<HTMLButtonElement>) => {
    if (!isLocalPicker || isLocked) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    setTilts((prev) => ({
      ...prev,
      [idx]: { rx: -ny * 12, ry: nx * 12 },
    }));
  };

  const resetTilt = (idx: number) => {
    setTilts((prev) => ({
      ...prev,
      [idx]: { rx: 0, ry: 0 },
    }));
  };

  return (
    <div
      data-testid="card-draft-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Ability Draft"
      className="fixed inset-0 z-30 flex flex-col items-center justify-center px-6 py-10 bg-[#08090e]/86"
    >
      {/* Minimal Header */}
      <div className="mb-8 flex flex-col items-center gap-2 text-center">
        <div className="flex items-center gap-2.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: pickerColor }}
            aria-hidden="true"
          />
          <span className="font-mono-hud text-[11px] uppercase tracking-[0.26em] text-[#94a3b8]">
            {isLocalPicker
              ? `ROUND ${hud.roundNumber} · ${pickerLabel} PICKS`
              : `OPPONENT IS CHOOSING AN UPGRADE...`}
          </span>
        </div>
        <h2
          className="text-3xl sm:text-4xl font-bold uppercase tracking-[0.14em]"
          style={{ color: pickerColor }}
        >
          {isLocked ? 'UPGRADE LOCKED' : 'ABILITY DRAFT'}
        </h2>
      </div>

      {/* 3 Dark Matte Floating Ability Cards */}
      <div
        className="w-full max-w-[920px] grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch"
        style={{ perspective: '1000px' }}
      >
        {hud.draftChoices.map((cardId, idx) => {
          const card = CARD_BY_ID[cardId];
          if (!card) return null;
          const accent = RARITY_COLOR[card.rarity];
          const isHovered = hud.draftHoveredIndex === idx;
          const isSelected = hud.draftSelectedIndex === idx;
          const isDimmed = isLocked && !isSelected;
          const tilt = tilts[idx] ?? { rx: 0, ry: 0 };

          return (
            <button
              key={`${cardId}-${idx}`}
              type="button"
              data-testid={`draft-card-${idx}`}
              disabled={!isLocalPicker || isLocked}
              onMouseEnter={() => {
                if (isLocalPicker && !isLocked) onHoverCard(idx);
              }}
              onMouseMove={(e) => handleMouseMove(idx, e)}
              onMouseLeave={() => {
                resetTilt(idx);
                if (isLocalPicker && !isLocked) onHoverCard(null);
              }}
              onClick={() => {
                if (isLocalPicker && !isLocked) onPickCard(idx, cardId);
              }}
              className={`group relative flex flex-col justify-between text-left min-h-[324px] p-6 rounded-sm bg-[#10121a] border-2 transition-all duration-150 ${
                isLocalPicker && !isLocked ? 'cursor-pointer' : 'cursor-default'
              } ${isSelected ? 'anim-card-lock' : 'anim-card-enter'} ${
                isDimmed ? 'opacity-28 scale-95' : 'opacity-100'
              }`}
              style={{
                animationDelay: isSelected ? '0ms' : `${idx * 65}ms`,
                borderColor: isSelected
                  ? '#ffffff'
                  : isHovered
                    ? accent
                    : `${accent}78`,
                boxShadow: isSelected
                  ? `0 0 42px ${accent}99, inset 0 0 26px ${accent}30`
                  : isHovered
                    ? `0 18px 34px rgba(0,0,0,0.55), 0 0 24px ${accent}4e`
                    : `0 10px 24px rgba(0,0,0,0.42), 0 0 12px ${accent}20`,
                transform: isSelected
                  ? 'translateY(-14px) scale(1.05)'
                  : isHovered
                    ? `translateY(-10px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
                    : 'translateY(0) rotateX(0deg) rotateY(0deg)',
              }}
            >
              {/* Top Row: Rarity & Key Hint */}
              <div className="flex items-center justify-between w-full">
                <span
                  className="font-mono-hud text-[10px] font-semibold uppercase tracking-[0.22em]"
                  style={{ color: accent }}
                >
                  {RARITY_LABEL[card.rarity]}
                </span>
                {isLocalPicker && !isLocked && (
                  <span className="font-mono-hud text-[10px] text-[#64748b] border border-white/14 px-1.5 py-0.5 rounded-sm">
                    {idx + 1}
                  </span>
                )}
                {!isLocalPicker && isHovered && !isLocked && (
                  <span
                    className="font-mono-hud text-[10px] uppercase tracking-[0.16em]"
                    style={{ color: pickerColor }}
                  >
                    {pickerLabel}
                  </span>
                )}
              </div>

              {/* Center Geometric Vector Icon */}
              <div className="my-5 flex items-center justify-center">
                <div
                  className="w-24 h-24 rounded-full flex items-center justify-center border transition-transform duration-150 group-hover:scale-105"
                  style={{
                    borderColor: `${accent}45`,
                    background: `radial-gradient(circle, ${accent}1f 0%, rgba(16,18,26,0) 72%)`,
                  }}
                >
                  <CardIcon id={card.id} color={accent} size={56} />
                </div>
              </div>

              {/* Bottom Bold Title & Punchy 1-Line Effect Description */}
              <div className="flex flex-col gap-3 w-full">
                <h3 className="text-lg font-bold uppercase tracking-[0.1em] text-[#f5f6fa] text-center leading-tight">
                  {card.name}
                </h3>

                <div
                  className="w-full h-px"
                  style={{ backgroundColor: `${accent}30` }}
                  aria-hidden="true"
                />

                <p className="font-mono-hud text-[11px] leading-relaxed text-[#cbd5e1] text-center min-h-[34px] flex items-center justify-center">
                  {card.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Concise Bottom Hint */}
      <p className="mt-7 font-mono-hud text-[11px] uppercase tracking-[0.2em] text-[#64748b]">
        {isLocalPicker && !isLocked
          ? 'CLICK A CARD OR PRESS 1 · 2 · 3'
          : isLocked
            ? 'LOADING NEXT ARENA...'
            : `SPECTATING ${pickerLabel}'S DRAFT`}
      </p>
    </div>
  );
}
