import { useEffect, useRef } from 'react';
import { CARD_BY_ID, RARITY_COLOR, type CardId } from '../game/cards';
import { drawCharacterTrailsWorld, drawRoundsCharacter } from '../game/characterArt';
import {
  createCosmeticMotionState,
  DEFAULT_P1_LOADOUT,
  DEFAULT_P2_LOADOUT,
  getColorDef,
  stepCosmeticPhysics,
  type PlayerLoadout,
} from '../game/cosmetics';
import { getMatchFinaleCopy, getRoundBannerCopy, getRoundTrackerMeta } from '../game/match';
import type { HudState } from '../game/types';
import { CardIcon } from './CardIcon';

function MiniLoadoutAvatar({
  loadout,
  size = 24,
  radius = 7,
  facing = 1,
}: {
  loadout: PlayerLoadout;
  size?: number;
  radius?: number;
  facing?: 1 | -1;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const feetY = size * 0.85;
    const motion = createCosmeticMotionState();
    stepCosmeticPhysics(motion, cx, feetY - radius, radius, facing * 40, 0, facing, 1, 0.016, 0.3);
    drawCharacterTrailsWorld(ctx, loadout, motion, radius, 1);
    drawRoundsCharacter({
      ctx,
      cx,
      feetY,
      r: radius,
      loadout,
      cosmetics: motion,
      aimAngle: facing === 1 ? -0.04 : Math.PI + 0.04,
      facing,
      time: 0.3,
    });
  }, [loadout, size, radius, facing]);

  return (
    <canvas
      ref={ref}
      style={{ width: size, height: size }}
      className="block shrink-0"
      aria-hidden="true"
    />
  );
}

interface MatchOverlaysProps {
  hud: HudState;
  onRematch: () => void;
  onMainMenu: () => void;
}

/**
 * Sharp slanted fighting-game round win slot (parallelogram bar angled toward center).
 * Animates a crisp neon fill pop + shockwave flare on round win.
 */
function RoundSlot({
  filled,
  color,
  pulsing,
  side,
  isNextMatchPoint,
}: {
  filled: boolean;
  color: string;
  pulsing: boolean;
  side: 'left' | 'right';
  isNextMatchPoint: boolean;
}) {
  const skewClass = side === 'left' ? '-skew-x-[22deg]' : 'skew-x-[22deg]';

  return (
    <span
      className={`relative inline-flex items-center justify-center w-[18px] h-[11px] sm:w-[22px] sm:h-[12px] ${skewClass}`}
      aria-hidden="true"
    >
      {/* Shockwave flare burst on newly earned round win */}
      {pulsing && (
        <span
          className="anim-slot-flare pointer-events-none absolute inset-0 border"
          style={{
            borderColor: color,
            boxShadow: `0 0 12px ${color}`,
          }}
        />
      )}

      {/* Main angled bar */}
      <span
        className={`relative block w-full h-full border-[1.5px] transition-colors duration-200 ${
          pulsing ? 'anim-slot-fill' : ''
        }`}
        style={{
          borderColor: filled
            ? color
            : isNextMatchPoint
              ? `${color}99`
              : 'rgba(255, 255, 255, 0.22)',
          backgroundColor: filled ? color : 'rgba(6, 7, 11, 0.84)',
          boxShadow: filled
            ? `0 0 8px ${color}99, inset 0 1px 0 rgba(255,255,255,0.42)`
            : isNextMatchPoint
              ? `0 0 6px ${color}44`
              : 'inset 0 1px 2px rgba(0,0,0,0.55)',
        }}
      >
        {filled && (
          <span
            className="absolute inset-x-0 top-0 h-[35%] opacity-40"
            style={{ backgroundColor: '#ffffff' }}
          />
        )}
      </span>
    </span>
  );
}

function MiniCardRow({
  cards,
  align,
}: {
  cards: CardId[];
  align: 'left' | 'right';
}) {
  if (cards.length === 0) return null;
  return (
    <div
      className={`flex flex-wrap items-center gap-1 max-w-[180px] sm:max-w-[216px] ${
        align === 'right' ? 'justify-end' : 'justify-start'
      }`}
    >
      {cards.map((id, idx) => {
        const def = CARD_BY_ID[id];
        if (!def) return null;
        const accent = RARITY_COLOR[def.rarity];
        return (
          <span
            key={`${id}-${idx}`}
            title={def.name}
            className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[2px] bg-[#0c0e12]/88 border"
            style={{
              borderColor: `${accent}88`,
              boxShadow: `0 0 5px ${accent}2a`,
            }}
          >
            <CardIcon id={id} color={accent} size={11} />
          </span>
        );
      })}
    </div>
  );
}

/**
 * Sharp SVG wing frame providing translucent dark-matte backing (`rgba(12, 14, 18, 0.72)`)
 * and razor-sharp 1.5px neon accent trims without clipping glow effects.
 */
function WingFrame({
  side,
  accentColor,
  highlighted,
}: {
  side: 'left' | 'right';
  accentColor: string;
  highlighted: boolean;
}) {
  const isLeft = side === 'left';
  return (
    <svg
      viewBox="0 0 220 40"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
    >
      <polygon
        points={isLeft ? '12,0.75 220,0.75 220,39.25 1,39.25' : '0,0.75 208,0.75 219,39.25 0,39.25'}
        fill="rgba(12, 14, 18, 0.72)"
      />
      {/* Subtle inner top sheen */}
      <line
        x1={isLeft ? 13 : 0}
        y1="2.2"
        x2={isLeft ? 220 : 207}
        y2="2.2"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="1"
      />
      {/* Razor-sharp 1.5px neon border trim (top, angled outer edge, bottom) */}
      <polyline
        points={
          isLeft
            ? '220,0.75 12,0.75 1,39.25 220,39.25'
            : '0,0.75 208,0.75 219,39.25 0,39.25'
        }
        fill="none"
        stroke={accentColor}
        strokeOpacity={highlighted ? 0.92 : 0.62}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
      {/* Crisp vertical accent bar on outer lower corner */}
      <line
        x1={isLeft ? 12 : 208}
        y1="0.75"
        x2={isLeft ? 1 : 219}
        y2="39.25"
        stroke={accentColor}
        strokeWidth="2.5"
        strokeOpacity={highlighted ? 1 : 0.85}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Symmetrical fighting-game / Shadow Fight-inspired top-center Round Tracker HUD.
 * Features a diamond center round emblem with Match Point glow pulse, mirrored dark-matte
 * player wings with live mini-portraits, 3 slanted neon round-win bars per player,
 * and compact stacked ability card icon rows neatly tucked beneath each wing.
 */
export function MatchScoreboard({ hud }: { hud: HudState }) {
  if (!hud.matchEnabled) return null;

  const p1Loadout = hud.p1Loadout ?? DEFAULT_P1_LOADOUT;
  const p2Loadout = hud.p2Loadout ?? DEFAULT_P2_LOADOUT;
  const p1Color =
    p1Loadout.colorId === 'obsidian-matte' ? '#F8FAFC' : getColorDef(p1Loadout.colorId).rim;
  const p2Color =
    p2Loadout.colorId === 'obsidian-matte' ? '#F8FAFC' : getColorDef(p2Loadout.colorId).rim;

  const meta = getRoundTrackerMeta({
    roundNumber: hud.roundNumber,
    roundsToWin: hud.roundsToWin,
    p1Wins: hud.p1Wins,
    p2Wins: hud.p2Wins,
    matchPhase: hud.matchPhase,
    localPlayerId: hud.localPlayerId,
    p1Color,
    p2Color,
    isOnline: hud.netRole !== 'offline',
  });

  // Render slots from center emblem outward so both wings mirror cleanly:
  // Left wing (P1): slot indices [2, 1, 0] left-to-right (0 sits right beside center)
  // Right wing (P2): slot indices [0, 1, 2] left-to-right (0 sits right beside center)
  const slotCount = hud.roundsToWin;
  const p1SlotOrder = Array.from({ length: slotCount }, (_, i) => slotCount - 1 - i);
  const p2SlotOrder = Array.from({ length: slotCount }, (_, i) => i);

  return (
    <div
      data-testid="match-scoreboard"
      className="pointer-events-none fixed top-2.5 sm:top-3.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center select-none"
    >
      {/* Main symmetrical fighting-game ribbon */}
      <div className="relative flex items-center justify-center">
        {/* LEFT WING (Player 1) */}
        <div
          data-testid="scoreboard-p1-wing"
          className="relative flex items-center justify-between gap-2.5 sm:gap-3 h-[38px] sm:h-[42px] w-[178px] sm:w-[222px] pl-3.5 pr-6 sm:pl-4 sm:pr-7 -mr-3"
          style={{
            filter: meta.p1MatchPoint ? `drop-shadow(0 0 8px ${p1Color}44)` : undefined,
          }}
        >
          <WingFrame side="left" accentColor={p1Color} highlighted={meta.p1MatchPoint} />

          {/* Portrait + Label */}
          <div className="relative z-10 flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div
              className="relative flex items-center justify-center w-[28px] h-[28px] rounded-full bg-[#090a0e]/95 border-[1.5px] shrink-0 overflow-hidden"
              style={{
                borderColor: p1Color,
                boxShadow: `0 0 6px ${p1Color}55`,
              }}
            >
              <MiniLoadoutAvatar loadout={p1Loadout} size={24} radius={7} facing={1} />
            </div>
            <div className="flex flex-col leading-none">
              <span
                className="font-mono-hud text-[11px] sm:text-xs font-bold tracking-[0.14em]"
                style={{ color: p1Color }}
              >
                P1
              </span>
              <span className="font-mono-hud text-[8px] tracking-[0.14em] uppercase text-[#94a3b8] mt-0.5">
                {meta.p1RoleTag}
              </span>
            </div>
          </div>

          {/* 3 Slanted Round-Win Slots (fill from center outward) */}
          <div className="relative z-10 flex items-center gap-1.5">
            {p1SlotOrder.map((slotIdx) => {
              const filled = slotIdx < hud.p1Wins;
              const pulsing = hud.pipPulsePlayerId === 'p1' && slotIdx === hud.p1Wins - 1;
              const isNextMatchPoint = meta.p1MatchPoint && slotIdx === hud.p1Wins;
              return (
                <RoundSlot
                  key={`p1-${slotIdx}`}
                  filled={filled}
                  color={p1Color}
                  pulsing={pulsing}
                  side="left"
                  isNextMatchPoint={isNextMatchPoint}
                />
              );
            })}
          </div>
        </div>

        {/* CENTER GEOMETRIC EMBLEM */}
        <div
          data-testid="scoreboard-center-emblem"
          className="relative z-20 flex items-center justify-center w-[46px] h-[46px] sm:w-[50px] sm:h-[50px] shrink-0"
        >
          {/* Ambient match-point aura ring */}
          {meta.isMatchPoint && (
            <span
              aria-hidden="true"
              className="anim-matchpoint-pulse absolute inset-[3px] rotate-45 border-[1.5px]"
              style={{
                borderColor: meta.matchPointColor,
                boxShadow: `0 0 14px ${meta.matchPointColor}88`,
              }}
            />
          )}

          {/* Crisp diamond crest backing */}
          <span
            aria-hidden="true"
            className="absolute inset-[5px] rotate-45 bg-[#0a0c10]/96 border-[1.5px] transition-colors duration-300"
            style={{
              borderColor: meta.isMatchPoint ? meta.matchPointColor : 'rgba(226, 232, 240, 0.42)',
              boxShadow: meta.isMatchPoint
                ? `0 0 12px ${meta.matchPointColor}55, inset 0 0 8px ${meta.matchPointColor}22`
                : '0 2px 10px rgba(0, 0, 0, 0.6)',
            }}
          />

          {/* Tiny horizontal accent ticks inside diamond */}
          <span
            aria-hidden="true"
            className="absolute top-[6px] left-1/2 -translate-x-1/2 w-1.5 h-[1.5px]"
            style={{
              backgroundColor: meta.isMatchPoint ? meta.matchPointColor : 'rgba(255,255,255,0.45)',
            }}
          />
          <span
            aria-hidden="true"
            className="absolute bottom-[6px] left-1/2 -translate-x-1/2 w-1.5 h-[1.5px]"
            style={{
              backgroundColor: meta.isMatchPoint ? meta.matchPointColor : 'rgba(255,255,255,0.45)',
            }}
          />

          {/* Round text */}
          <span
            className="relative z-10 font-mono-hud text-xs sm:text-[13px] font-bold tracking-[0.08em] leading-none"
            style={{
              color: meta.isMatchPoint ? meta.matchPointColor : '#f5f6fa',
            }}
          >
            {meta.centerLabel}
          </span>
        </div>

        {/* RIGHT WING (Player 2) */}
        <div
          data-testid="scoreboard-p2-wing"
          className="relative flex items-center justify-between gap-2.5 sm:gap-3 h-[38px] sm:h-[42px] w-[178px] sm:w-[222px] pl-6 pr-3.5 sm:pl-7 sm:pr-4 -ml-3"
          style={{
            filter: meta.p2MatchPoint ? `drop-shadow(0 0 8px ${p2Color}44)` : undefined,
          }}
        >
          <WingFrame side="right" accentColor={p2Color} highlighted={meta.p2MatchPoint} />

          {/* 3 Slanted Round-Win Slots (fill from center outward) */}
          <div className="relative z-10 flex items-center gap-1.5">
            {p2SlotOrder.map((slotIdx) => {
              const filled = slotIdx < hud.p2Wins;
              const pulsing = hud.pipPulsePlayerId === 'p2' && slotIdx === hud.p2Wins - 1;
              const isNextMatchPoint = meta.p2MatchPoint && slotIdx === hud.p2Wins;
              return (
                <RoundSlot
                  key={`p2-${slotIdx}`}
                  filled={filled}
                  color={p2Color}
                  pulsing={pulsing}
                  side="right"
                  isNextMatchPoint={isNextMatchPoint}
                />
              );
            })}
          </div>

          {/* Label + Portrait */}
          <div className="relative z-10 flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="flex flex-col items-end leading-none">
              <span
                className="font-mono-hud text-[11px] sm:text-xs font-bold tracking-[0.14em]"
                style={{ color: p2Color }}
              >
                P2
              </span>
              <span className="font-mono-hud text-[8px] tracking-[0.14em] uppercase text-[#94a3b8] mt-0.5">
                {meta.p2RoleTag}
              </span>
            </div>
            <div
              className="relative flex items-center justify-center w-[28px] h-[28px] rounded-full bg-[#090a0e]/95 border-[1.5px] shrink-0 overflow-hidden"
              style={{
                borderColor: p2Color,
                boxShadow: `0 0 6px ${p2Color}55`,
              }}
            >
              <MiniLoadoutAvatar loadout={p2Loadout} size={24} radius={7} facing={-1} />
            </div>
          </div>
        </div>
      </div>

      {/* Lower strip: tucked ability card icons flanking center MATCH POINT badge */}
      {(meta.isMatchPoint || hud.p1Cards.length > 0 || hud.p2Cards.length > 0) && (
        <div className="relative w-full grid grid-cols-[1fr_auto_1fr] items-start gap-2 pt-1 px-2">
          <div className="flex justify-start pl-1">
            <MiniCardRow cards={hud.p1Cards} align="left" />
          </div>

          <div className="flex justify-center min-w-[78px]">
            {meta.isMatchPoint && (
              <span
                data-testid="scoreboard-match-point"
                className="anim-matchpoint-tag px-2 py-[2px] bg-[#0a0c10]/90 border rounded-[1px] font-mono-hud text-[8px] sm:text-[9px] font-semibold uppercase tracking-[0.18em] whitespace-nowrap"
                style={{
                  borderColor: `${meta.matchPointColor}aa`,
                  color: meta.matchPointColor,
                  boxShadow: `0 0 10px ${meta.matchPointColor}44`,
                }}
              >
                Match Point
              </span>
            )}
          </div>

          <div className="flex justify-end pr-1">
            <MiniCardRow cards={hud.p2Cards} align="right" />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Full-screen cinematic overlays for Round-End banner, 3-2-1-FIGHT countdown,
 * geometric screen wipe transition, and Grand Final Victory / Defeat finale.
 */
export function MatchOverlays({
  hud,
  onRematch,
  onMainMenu,
}: MatchOverlaysProps) {
  if (!hud.matchEnabled) return null;

  const syntheticState = {
    enabled: true,
    roundsToWin: hud.roundsToWin,
    roundNumber: hud.roundNumber,
    p1Wins: hud.p1Wins,
    p2Wins: hud.p2Wins,
    phase: hud.matchPhase,
    phaseTimer: 0,
    countdownStep: hud.countdownStep,
    lastWinnerId: hud.lastWinnerId,
    matchWinnerId: hud.matchWinnerId,
    elimX: 0,
    elimY: 0,
    wipeProgress: hud.wipeProgress,
    rematchRequestedByPeer: hud.rematchRequestedByPeer,
    rematchSentByLocal: hud.rematchSentByLocal,
    pipPulsePlayerId: hud.pipPulsePlayerId,
    draftEnabled: true,
    draftTarget: hud.draftTarget,
    draftPickerId: hud.draftPickerId,
    draftChoices: hud.draftChoices,
    draftHoveredIndex: hud.draftHoveredIndex,
    draftSelectedIndex: hud.draftSelectedIndex,
    draftDeck: [],
    p1Cards: hud.p1Cards,
    p2Cards: hud.p2Cards,
  };

  const banner =
    hud.matchPhase === 'round_end'
      ? getRoundBannerCopy(syntheticState, hud.localPlayerId)
      : null;

  const finale =
    hud.matchPhase === 'match_over'
      ? getMatchFinaleCopy(syntheticState, hud.localPlayerId)
      : null;

  const showWipe =
    hud.matchPhase === 'wipe_out' ||
    hud.matchPhase === 'wipe_hold' ||
    hud.matchPhase === 'wipe_in';

  return (
    <>
      {/* 1. Sleek sharp-edged Round-End Banner */}
      {banner && (
        <div
          data-testid="round-end-banner"
          className="pointer-events-none fixed inset-0 flex items-center justify-center px-4"
        >
          <div
            className="anim-banner-in relative w-full max-w-[540px] bg-[#0b0c12]/90 border-y-2 py-5 px-8 flex flex-col items-center gap-1.5"
            style={{
              borderColor: banner.accentColor,
              boxShadow: `0 0 36px ${banner.accentColor}28`,
            }}
          >
            <div
              className="w-10 h-0.5 mb-0.5"
              style={{ backgroundColor: banner.accentColor }}
              aria-hidden="true"
            />
            <p className="font-mono-hud text-[11px] uppercase tracking-[0.28em] text-[#94a3b8]">
              {banner.subline}
            </p>
            <h2
              className="text-xl sm:text-2xl font-bold uppercase tracking-[0.16em] text-center whitespace-nowrap"
              style={{ color: banner.accentColor }}
            >
              {banner.headline}
            </h2>
          </div>
        </div>
      )}

      {/* 2. Snappy 3 - 2 - 1 - FIGHT Countdown */}
      {hud.matchPhase === 'countdown' && (
        <div
          data-testid="round-countdown"
          className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center gap-2"
        >
          <span className="font-mono-hud text-[11px] uppercase tracking-[0.28em] text-[#94a3b8]">
            Round {hud.roundNumber} · {hud.mapName}
          </span>
          <div
            key={`${hud.roundNumber}-${hud.countdownStep}`}
            className="anim-countdown-pop font-bold uppercase tracking-[0.14em] leading-none"
            style={{
              fontSize: hud.countdownStep === 0 ? '4.25rem' : '5.5rem',
              color: hud.countdownStep === 0 ? hud.mapPrimaryColor : '#f5f6fa',
              textShadow:
                hud.countdownStep === 0
                  ? `0 0 28px ${hud.mapPrimaryColor}88`
                  : '0 0 22px rgba(255,255,255,0.28)',
            }}
          >
            {hud.countdownStep === 0 ? 'FIGHT' : hud.countdownStep}
          </div>
        </div>
      )}

      {/* 3. Geometric Split Screen-Wipe Transition */}
      {showWipe && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden z-40"
        >
          <div
            className="absolute inset-y-0 left-0 w-1/2 bg-[#0b0c12] border-r-2"
            style={{
              borderColor: hud.mapPrimaryColor,
              transform: `translateX(${(hud.wipeProgress - 1) * 100}%)`,
            }}
          />
          <div
            className="absolute inset-y-0 right-0 w-1/2 bg-[#0b0c12] border-l-2"
            style={{
              borderColor: hud.mapPrimaryColor,
              transform: `translateX(${(1 - hud.wipeProgress) * 100}%)`,
            }}
          />
        </div>
      )}

      {/* 4. Grand Final VICTORY / DEFEAT Finale */}
      {finale && (
        <div
          data-testid="match-finale"
          role="dialog"
          aria-modal="true"
          aria-label={finale.title}
          className="pointer-events-auto fixed inset-0 z-30 flex flex-col items-center justify-center overflow-hidden px-6"
          style={{
            backgroundColor: finale.isWinner
              ? 'rgba(8, 10, 16, 0.56)'
              : 'rgba(14, 8, 11, 0.62)',
          }}
        >
          {/* Sleek diagonal light-slash across the dark backdrop for Winner */}
          {finale.isWinner && (
            <div
              aria-hidden="true"
              className="pointer-events-none anim-light-slash fixed w-[160vw] h-[180px]"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${finale.accentColor}00 18%, ${finale.accentColor}30 48%, #ffffff55 50%, ${finale.accentColor}26 52%, transparent 82%)`,
              }}
            />
          )}

          {/* Subtle horizontal scanline tint for Loser */}
          {!finale.isWinner && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 opacity-20"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(244,63,94,0.22) 4px)',
              }}
            />
          )}

          <div className="relative z-10 flex flex-col items-center gap-6">
            <div className="flex flex-col items-center gap-2">
              {hud.matchWinnerId && (
                <div className="mb-1">
                  <MiniLoadoutAvatar
                    loadout={
                      hud.matchWinnerId === 'p2'
                        ? hud.p2Loadout ?? DEFAULT_P2_LOADOUT
                        : hud.p1Loadout ?? DEFAULT_P1_LOADOUT
                    }
                    size={96}
                    radius={26}
                  />
                </div>
              )}
              <div
                className="w-16 h-0.5"
                style={{
                  backgroundColor: finale.isWinner
                    ? finale.accentColor
                    : '#f43f5e',
                }}
                aria-hidden="true"
              />
              <h1
                data-testid="finale-title"
                className={`text-5xl sm:text-7xl font-bold uppercase leading-none ${
                  finale.isWinner ? 'anim-finale-rise' : 'anim-defeat-glitch'
                }`}
                style={{
                  color: finale.isWinner ? finale.accentColor : '#f8fafc',
                  textShadow: finale.isWinner
                    ? `0 0 40px ${finale.accentColor}66`
                    : '0 0 28px rgba(244,63,94,0.4)',
                }}
              >
                {finale.title}
              </h1>

              {/* Final Score Display */}
              <div
                data-testid="finale-score"
                className="mt-2 font-mono-hud text-3xl sm:text-4xl font-semibold tracking-[0.22em] text-[#f5f6fa]"
              >
                <span
                  style={{
                    color: getColorDef((hud.p1Loadout ?? DEFAULT_P1_LOADOUT).colorId).rim,
                  }}
                >
                  {hud.p1Wins}
                </span>
                <span className="mx-3 text-[#475569]">—</span>
                <span
                  style={{
                    color: getColorDef((hud.p2Loadout ?? DEFAULT_P2_LOADOUT).colorId).rim,
                  }}
                >
                  {hud.p2Wins}
                </span>
              </div>

              <span className="font-mono-hud text-[11px] uppercase tracking-[0.22em] text-[#94a3b8]">
                First to {hud.roundsToWin}
              </span>
            </div>

            {/* Synchronized Post-Match Buttons */}
            <div className="flex flex-col sm:flex-row items-center gap-3 mt-1">
              <button
                type="button"
                data-testid="finale-rematch"
                onClick={onRematch}
                disabled={hud.netRole === 'client' && hud.rematchSentByLocal}
                className="cursor-pointer min-w-[184px] py-3 px-6 text-xs font-semibold uppercase tracking-[0.18em] rounded-sm transition-colors duration-150 disabled:opacity-55 disabled:cursor-default"
                style={{
                  backgroundColor: finale.isWinner
                    ? finale.accentColor
                    : '#f5f6fa',
                  color: '#0e0f14',
                }}
              >
                {hud.netRole === 'client' && hud.rematchSentByLocal
                  ? 'Waiting for Host'
                  : hud.rematchRequestedByPeer
                    ? 'Accept Rematch'
                    : 'Rematch'}
              </button>

              <button
                type="button"
                data-testid="finale-main-menu"
                onClick={onMainMenu}
                className="cursor-pointer min-w-[184px] py-3 px-6 bg-[#111218]/90 border border-white/25 text-[#e2e8f0] text-xs font-semibold uppercase tracking-[0.18em] rounded-sm hover:border-white/50 hover:text-white transition-colors duration-150"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
