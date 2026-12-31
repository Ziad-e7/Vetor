import { useEffect, useRef } from 'react';
import { Dices, Link2, Check } from 'lucide-react';
import { drawCharacterTrailsWorld, drawRoundsCharacter } from '../game/characterArt';
import {
  createCosmeticMotionState,
  DEFAULT_P1_LOADOUT,
  DEFAULT_P2_LOADOUT,
  getColorDef,
  isTallHat,
  stepCosmeticPhysics,
  type PlayerLoadout,
} from '../game/cosmetics';
import { getMapEntry, MAP_CATALOG } from '../game/maps';
import { getPingQuality } from '../game/net';
import type { DraftTarget, HudState, MapId } from '../game/types';

interface CharacterStageProps {
  label: string;
  sublabel: string;
  loadout: PlayerLoadout;
  facing: 1 | -1;
  accentColor: string;
  isLocal: boolean;
}

/**
 * Live animated Canvas2D preview of a player's ROUNDS character inside the Online Pre-Match Lobby.
 * Eyes subtly track the mouse cursor with breathing & secondary hat/cape/ribbon physics.
 */
function CharacterStage({
  label,
  sublabel,
  loadout,
  facing,
  accentColor,
  isLocal,
}: CharacterStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadoutRef = useRef<PlayerLoadout>(loadout);
  loadoutRef.current = loadout;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 148;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motion = createCosmeticMotionState();
    let pointerX = facing === 1 ? size * 0.78 : size * 0.22;
    let pointerY = size * 0.56;
    let t = facing === 1 ? 0 : 1.7;
    let rafId = 0;
    let last = performance.now();

    const onMove = (ev: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerX = ev.clientX - rect.left;
      pointerY = ev.clientY - rect.top;
    };
    window.addEventListener('mousemove', onMove);

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      t += dt;

      const cur = loadoutRef.current;
      const tall = isTallHat(cur.hatId);
      const r = tall ? 25 : 28;
      const cx = size * 0.5;
      const baseFeetY = tall ? size * 0.85 : size * 0.81;
      const breathe = Math.sin(t * 2.6) * 2.4;
      const scaleY = 1 + Math.sin(t * 2.6) * 0.025;
      const scaleX = 1 / Math.sqrt(scaleY);

      const aimAngle = Math.atan2(pointerY - (baseFeetY - r + breathe), pointerX - cx);
      const effFacing: 1 | -1 = Math.cos(aimAngle) >= 0 ? 1 : -1;

      stepCosmeticPhysics(
        motion,
        cx,
        baseFeetY - r + breathe,
        r,
        effFacing * 18,
        Math.cos(t * 2.6) * 14,
        effFacing,
        scaleY,
        dt,
        t
      );

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      // Subtle grounded shadow ellipse
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, baseFeetY + 2, r * 0.88, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      drawCharacterTrailsWorld(ctx, cur, motion, r, 1);
      drawRoundsCharacter({
        ctx,
        cx,
        feetY: baseFeetY + breathe,
        r,
        loadout: cur,
        cosmetics: motion,
        scaleX,
        scaleY,
        aimAngle,
        facing: effFacing,
        time: t,
      });

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMove);
    };
  }, [facing]);

  const colorDef = getColorDef(loadout.colorId);

  return (
    <div
      className="flex flex-col items-center gap-1.5 px-3 py-3 rounded-sm bg-[#0f1016]/90 border min-w-[172px]"
      style={{ borderColor: isLocal ? `${accentColor}77` : 'rgba(255,255,255,0.12)' }}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="w-2 h-2 rounded-full border shrink-0"
          style={{ backgroundColor: colorDef.body, borderColor: colorDef.rim }}
          aria-hidden="true"
        />
        <span className="font-mono-hud text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f5f6fa]">
          {label}
        </span>
      </div>
      <span className="font-mono-hud text-[9px] uppercase tracking-[0.14em] text-[#8f96aa]">
        {sublabel}
      </span>
      <canvas
        ref={canvasRef}
        style={{ width: 148, height: 148 }}
        className="block pointer-events-none"
        aria-label={`${label} character preview`}
      />
    </div>
  );
}

interface OnlineLobbyProps {
  hud: HudState;
  isHost: boolean;
  roomCode: string;
  linkCopied: boolean;
  onCopyInviteLink: () => void;
  onSelectMap: (mapId: MapId) => void;
  onRandomMap: () => void;
  onToggleMode: (mode: 'coop' | 'pvp') => void;
  onToggleDraftTarget: (target: DraftTarget) => void;
  onOpenCustomize: () => void;
  onStartMatch: () => void;
  onLeave: () => void;
}

/**
 * Minimalist gloomy-neon Online Pre-Match Lobby showing both players' synced ROUNDS
 * characters side-by-side, live Ping RTT, 1-click invite link, and Host match controls.
 */
export function OnlineLobby({
  hud,
  isHost,
  roomCode,
  linkCopied,
  onCopyInviteLink,
  onSelectMap,
  onRandomMap,
  onToggleMode,
  onToggleDraftTarget,
  onOpenCustomize,
  onStartMatch,
  onLeave,
}: OnlineLobbyProps) {
  const activeMap = getMapEntry(hud.mapId);
  const p1Loadout = hud.p1Loadout ?? DEFAULT_P1_LOADOUT;
  const p2Loadout = hud.p2Loadout ?? DEFAULT_P2_LOADOUT;
  const pingQuality = getPingQuality(hud.pingMs);
  const pingColor =
    pingQuality === 'good' ? '#4ade80' : pingQuality === 'fair' ? '#facc15' : '#fb7185';

  return (
    <div
      data-testid="online-lobby"
      className="pointer-events-auto w-full max-w-[660px] bg-[#13141c]/96 border border-white/18 rounded-sm p-5 flex flex-col gap-4"
    >
      {/* Header: Room Code + Copy Invite Link + Live Ping */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full bg-[#4ade80]"
            aria-hidden="true"
          />
          <span className="font-mono-hud text-xs font-semibold uppercase tracking-[0.16em] text-[#f5f6fa]">
            Room {roomCode}
          </span>
          <button
            type="button"
            data-testid="lobby-copy-invite-btn"
            onClick={onCopyInviteLink}
            className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#1b1d28] border border-[#22d3ee]/45 text-[10px] font-mono-hud uppercase tracking-[0.1em] text-[#22d3ee] hover:bg-[#22d3ee]/14 hover:text-[#a5f3fc] transition-colors whitespace-nowrap"
          >
            {linkCopied ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
            {linkCopied ? 'Link Copied!' : 'Copy Invite Link'}
          </button>
        </div>

        <div
          data-testid="online-lobby-ping"
          className="flex items-center gap-1.5 px-2 py-1 rounded-sm bg-[#0f1016] border border-white/12 font-mono-hud text-[10px] tracking-[0.1em] uppercase"
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: hud.pingMs !== null ? pingColor : '#64748b' }}
            aria-hidden="true"
          />
          <span style={{ color: hud.pingMs !== null ? pingColor : '#94a3b8' }}>
            {hud.pingMs !== null ? `PING: ${hud.pingMs}ms` : 'PING: --ms'}
          </span>
        </div>
      </div>

      {/* Side-by-side Live Synced ROUNDS Characters */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <CharacterStage
          label="Player 1"
          sublabel={isHost ? 'Host · You' : 'Host'}
          loadout={p1Loadout}
          facing={1}
          accentColor="#f5f6fa"
          isLocal={isHost}
        />

        <div className="flex flex-col items-center gap-1 px-2">
          <span className="font-mono-hud text-lg font-bold tracking-[0.22em] text-[#64748b]">
            VS
          </span>
          <span className="font-mono-hud text-[9px] uppercase tracking-[0.16em] text-[#94a3b8]">
            {hud.matchType === 'pvp' ? 'First to 3' : 'Co-op'}
          </span>
        </div>

        <CharacterStage
          label="Player 2"
          sublabel={!isHost ? 'Guest · You' : 'Connected'}
          loadout={p2Loadout}
          facing={-1}
          accentColor="#22d3ee"
          isLocal={!isHost}
        />
      </div>

      {/* Match Configuration (Host edits live, Guest sees live-synced mirror) */}
      <div className="bg-[#0e0f15] border border-white/10 rounded-sm p-3 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 shrink-0"
              style={{ backgroundColor: activeMap.theme.primaryNeon }}
              aria-hidden="true"
            />
            <span className="font-mono-hud text-[11px] font-semibold uppercase tracking-[0.12em] text-[#f5f6fa]">
              {activeMap.name}
            </span>
            {hud.autoRotate && (
              <span className="font-mono-hud text-[9px] uppercase tracking-[0.12em] text-[#22d3ee]">
                · Random
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isHost ? (
              <>
                <div className="flex p-0.5 bg-[#161822] border border-white/10 rounded-sm">
                  <button
                    type="button"
                    onClick={() => onToggleMode('pvp')}
                    className={`cursor-pointer px-2 py-1 text-[10px] font-mono-hud uppercase tracking-[0.1em] rounded-sm transition-colors ${
                      hud.matchType === 'pvp'
                        ? 'bg-[#252736] text-[#f5f6fa]'
                        : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                    }`}
                  >
                    1v1 PvP
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleMode('coop')}
                    className={`cursor-pointer px-2 py-1 text-[10px] font-mono-hud uppercase tracking-[0.1em] rounded-sm transition-colors ${
                      hud.matchType === 'coop'
                        ? 'bg-[#252736] text-[#f5f6fa]'
                        : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                    }`}
                  >
                    Co-op
                  </button>
                </div>

                {hud.matchType === 'pvp' && (
                  <div className="flex p-0.5 bg-[#161822] border border-white/10 rounded-sm">
                    <button
                      type="button"
                      onClick={() => onToggleDraftTarget('winner')}
                      className={`cursor-pointer px-2 py-1 text-[10px] font-mono-hud uppercase tracking-[0.08em] rounded-sm transition-colors ${
                        hud.draftTarget === 'winner'
                          ? 'bg-[#22d3ee]/20 text-[#22d3ee]'
                          : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                      }`}
                    >
                      Draft: Win
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDraftTarget('loser')}
                      className={`cursor-pointer px-2 py-1 text-[10px] font-mono-hud uppercase tracking-[0.08em] rounded-sm transition-colors ${
                        hud.draftTarget === 'loser'
                          ? 'bg-[#f59e0b]/20 text-[#f59e0b]'
                          : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                      }`}
                    >
                      Draft: Lose
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onRandomMap}
                  title="Pick random starting map"
                  className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-[#161822] border border-white/12 text-[10px] font-mono-hud uppercase tracking-[0.1em] text-[#cbd5e1] hover:border-white/30 hover:text-white transition-colors"
                >
                  <Dices className="w-3 h-3" />
                  Random
                </button>
              </>
            ) : (
              <span className="font-mono-hud text-[10px] uppercase tracking-[0.12em] text-[#94a3b8]">
                {hud.matchType === 'pvp'
                  ? `1v1 PvP · Draft For: ${hud.draftTarget.toUpperCase()}`
                  : 'Co-op vs Bots'}
              </span>
            )}
          </div>
        </div>

        {/* Compact 10-Map Picker for Host */}
        {isHost && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {MAP_CATALOG.map((entry) => {
              const active = entry.id === hud.mapId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectMap(entry.id)}
                  className="cursor-pointer flex items-center gap-1.5 px-2 py-1.5 rounded-sm border text-left transition-colors"
                  style={{
                    borderColor: active ? entry.theme.primaryNeon : 'rgba(255,255,255,0.09)',
                    backgroundColor: active
                      ? `${entry.theme.primaryNeon}1f`
                      : 'rgba(22,24,34,0.65)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 shrink-0"
                    style={{ backgroundColor: entry.theme.primaryNeon }}
                    aria-hidden="true"
                  />
                  <span
                    className={`text-[10px] font-medium truncate ${
                      active ? 'text-[#f8fafc]' : 'text-[#94a3b8] hover:text-[#e2e8f0]'
                    }`}
                  >
                    {entry.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCustomize}
            className="cursor-pointer px-4 py-2 bg-[#1b1d28] border border-white/16 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#e2e8f0] rounded-sm hover:border-white/35 hover:text-white transition-colors"
          >
            Loadout
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="cursor-pointer px-3 py-2 text-[11px] uppercase tracking-[0.1em] text-[#94a3b8] hover:text-[#fb7185] transition-colors"
          >
            Leave
          </button>
        </div>

        {isHost ? (
          <button
            type="button"
            data-testid="online-start-match-btn"
            onClick={onStartMatch}
            className="cursor-pointer px-6 py-2.5 bg-[#f5f6fa] text-[#111116] text-xs font-bold uppercase tracking-[0.16em] rounded-sm hover:bg-[#22d3ee] transition-colors"
          >
            Start Match
          </button>
        ) : (
          <div className="px-4 py-2 rounded-sm bg-[#161822] border border-white/10 font-mono-hud text-[11px] uppercase tracking-[0.12em] text-[#22d3ee]">
            Waiting for host to start...
          </div>
        )}
      </div>
    </div>
  );
}
