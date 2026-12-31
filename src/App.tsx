/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { AudioControls } from './components/AudioControls';
import { CardDraftOverlay } from './components/CardDraftOverlay';
import { CustomizeModal } from './components/CustomizeModal';
import { MatchOverlays, MatchScoreboard } from './components/MatchOverlays';
import { OnlineLobby } from './components/OnlineLobby';
import { DEFAULT_AUDIO_VOLUME } from './game/audio';
import {
  DEFAULT_P1_LOADOUT,
  getColorDef,
  loadSavedLoadout,
  saveLoadout,
  type PlayerLoadout,
} from './game/cosmetics';
import { GameEngine } from './game/engine';
import { DEFAULT_MAP_ID, getMapEntry, MAP_CATALOG } from './game/maps';
import {
  buildInviteLink,
  formatConnectionStatus,
  getPingQuality,
  parseRoomCodeFromSearch,
  sanitizeRoomCode,
} from './game/net';
import type { ConnectionStatus, DraftTarget, HudState, LobbyView, MapId } from './game/types';
import { getWeaponDef } from './game/weapons';

const DEFAULT_MAP_ENTRY = getMapEntry(DEFAULT_MAP_ID);

const INITIAL_HUD: HudState = {
  mode: 'title',
  matchType: 'solo',
  netRole: 'offline',
  muted: false,
  volume: DEFAULT_AUDIO_VOLUME,
  mapId: DEFAULT_MAP_ENTRY.id,
  mapName: DEFAULT_MAP_ENTRY.name,
  mapPrimaryColor: DEFAULT_MAP_ENTRY.theme.primaryNeon,
  autoRotate: false,
  weaponId: null,
  weaponName: 'Unarmed',
  ammo: 0,
  magSize: 0,
  reloading: false,
  hp: 100,
  maxHp: 100,
  alive: true,
  p1Kills: 0,
  p2Kills: 0,
  connectedPeer: false,
  roomCode: '',
  pingMs: null,
  peerDisconnectedNotice: false,
  onlineLobbyActive: false,
  localPlayerId: 'p1',
  matchEnabled: false,
  roundsToWin: 3,
  roundNumber: 1,
  p1Wins: 0,
  p2Wins: 0,
  matchPhase: 'live',
  countdownStep: 0,
  lastWinnerId: null,
  matchWinnerId: null,
  pipPulsePlayerId: null,
  wipeProgress: 0,
  rematchRequestedByPeer: false,
  rematchSentByLocal: false,
  draftTarget: 'winner',
  draftPickerId: null,
  draftChoices: [],
  draftHoveredIndex: null,
  draftSelectedIndex: null,
  p1Cards: [],
  p2Cards: [],
  blocking: false,
  blockCooldownRatio: 1,
  empowered: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const netRoleRef = useRef<HudState['netRole']>('offline');

  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [lobbyView, setLobbyView] = useState<LobbyView>('main');
  const [hostMode, setHostMode] = useState<'coop' | 'pvp'>('coop');
  const [hostDraftTarget, setHostDraftTarget] = useState<DraftTarget>('winner');
  const [joinCode, setJoinCode] = useState('');
  const [netStatus, setNetStatus] = useState<ConnectionStatus>('idle');
  const [netError, setNetError] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [relayOnly, setRelayOnly] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vector_relay_only') === '1';
    } catch {
      return false;
    }
  });
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [localLoadout, setLocalLoadout] = useState<PlayerLoadout>(() =>
    loadSavedLoadout(DEFAULT_P1_LOADOUT)
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    const initialMap = params.get('map');
    const inviteCode = parseRoomCodeFromSearch(window.location.search);

    const engine = new GameEngine({
      onHudChange: (nextHud) => {
        netRoleRef.current = nextHud.netRole;
        setHud(nextHud);
        if (nextHud.customizePreviewOpen) {
          setCustomizeOpen(true);
          if (nextHud.localLoadout) setLocalLoadout(nextHud.localLoadout);
        }
        if (nextHud.onlineLobbyActive && nextHud.mode === 'title') {
          setLobbyView('online_lobby');
        }
      },
      onNetStatusChange: (status, err, code) => {
        setNetStatus(status);
        setNetError(err || '');
        if (code !== undefined) setRoomCode(code);
      },
      onPeerConnected: () => {
        setCustomizeOpen(false);
        setLobbyView('online_lobby');
      },
      onPeerDisconnected: () => {
        setLobbyView((prev) => {
          if (prev !== 'online_lobby') return prev;
          return netRoleRef.current === 'client' ? 'join' : 'host';
        });
      },
    });
    engineRef.current = engine;

    const unmount = engine.mount(canvas, autostart, initialMap);

    // 1-click invite link support (`?room=XXXX`): auto-open Join view and connect immediately
    if (inviteCode && !autostart && !params.get('preview')) {
      setJoinCode(inviteCode);
      setLobbyView('join');
      setNetError('');
      engine.joinGame(inviteCode, relayOnly);
    }

    return () => {
      unmount();
      engineRef.current = null;
    };
  }, []);

  const handleSolo = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    setLobbyView('main');
    setNetError('');
    engineRef.current?.startSolo();
  };

  const handleRelayToggle = (next: boolean) => {
    setRelayOnly(next);
    try {
      localStorage.setItem('vector_relay_only', next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    engineRef.current?.setRelayOnly(next);
    // If host is still waiting in lobby with no peer yet, recreate peer immediately with new ICE policy
    if (lobbyView === 'host' && !hud.connectedPeer && !hud.onlineLobbyActive) {
      setNetError('');
      setCopied(false);
      const code = engineRef.current?.hostGame(hostMode, next) ?? '';
      setRoomCode(code);
    }
  };

  const handleOpenHost = () => {
    setNetError('');
    setCopied(false);
    setLobbyView('host');
    const code = engineRef.current?.hostGame(hostMode, relayOnly) ?? '';
    setRoomCode(code);
  };

  const handleHostModeToggle = (next: 'coop' | 'pvp') => {
    setHostMode(next);
    engineRef.current?.setHostMatchType(next);
  };

  const handleDraftTargetToggle = (next: DraftTarget) => {
    setHostDraftTarget(next);
    engineRef.current?.setDraftTarget(next);
  };

  const handleSelectMap = (mapId: MapId) => {
    engineRef.current?.selectMap(mapId);
  };

  const handleCycleMap = (dir: -1 | 1) => {
    const idx = MAP_CATALOG.findIndex((m) => m.id === hud.mapId);
    const nextIdx = (idx + dir + MAP_CATALOG.length) % MAP_CATALOG.length;
    engineRef.current?.selectMap(MAP_CATALOG[nextIdx].id);
  };

  const handleToggleAutoRotate = () => {
    engineRef.current?.setAutoRotate(!hud.autoRotate);
  };

  const handleNextMap = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.nextMap();
  };

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    if (await copyTextSafe(roomCode)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleCopyInviteLink = async () => {
    const code = roomCode || hud.roomCode;
    if (!code) return;
    const url = buildInviteLink(window.location.origin, window.location.pathname, code);
    if (await copyTextSafe(url)) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const handleRandomLobbyMap = () => {
    const others = MAP_CATALOG.filter((m) => m.id !== hud.mapId);
    const pool = others.length > 0 ? others : MAP_CATALOG;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    engineRef.current?.selectMap(pick.id);
  };

  const handleStartOnlineMatch = () => {
    engineRef.current?.startOnlineMatch();
  };

  const handleOpenJoin = () => {
    setNetError('');
    setNetStatus('idle');
    setLobbyView('join');
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setNetError('');
    engineRef.current?.joinGame(joinCode, relayOnly);
  };

  const handleCancelSubLobby = () => {
    engineRef.current?.cancelLobbyNetwork();
    setLobbyView('main');
    setNetError('');
    setRoomCode('');
    setNetStatus('idle');
  };

  const handleTogglePause = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.togglePause();
  };

  const handleRestart = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.restartMatch();
  };

  const handleToggleMute = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.toggleMute();
  };

  const handleVolumeChange = (volume: number) => {
    engineRef.current?.setVolume(volume);
  };

  const handleUiHover = () => {
    engineRef.current?.playUiHover();
  };

  const handleResume = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.resume();
  };

  const handleReturnTitle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    setLobbyView('main');
    setRoomCode('');
    setNetError('');
    engineRef.current?.returnToTitle();
  };

  const handleRematch = () => {
    engineRef.current?.requestRematch();
  };

  const handleLoadoutChange = (next: PlayerLoadout) => {
    setLocalLoadout(next);
    saveLoadout(next);
    engineRef.current?.setLocalLoadout(next);
  };

  const localColorDef = getColorDef(localLoadout.colorId);
  const localHudAccent =
    localLoadout.colorId === 'obsidian-matte' ? '#F8FAFC' : localColorDef.rim;

  const weaponDef = getWeaponDef(hud.weaponId);
  const activeMapEntry = getMapEntry(hud.mapId);
  const isDefeatFinale =
    hud.matchEnabled &&
    hud.matchPhase === 'match_over' &&
    hud.matchWinnerId !== null &&
    hud.matchWinnerId !== hud.localPlayerId;

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0E0C0B]">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        tabIndex={0}
        aria-label="Vector multiplayer platformer shooter arena"
        className={`block w-full h-full outline-none transition-[filter] duration-500 ${
          hud.mode === 'playing' && hud.matchPhase !== 'match_over'
            ? 'cursor-hidden-canvas'
            : 'cursor-default'
        } ${isDefeatFinale ? 'grayscale contrast-110 brightness-75' : ''}`}
      />

      {/* Minimalist Startup Lobby Overlay (no backdrop-blur over active Canvas2D) */}
      {hud.mode === 'title' && (
        <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-between px-6 py-7">
          {/* Top-right compact audio control */}
          <div className="fixed top-5 right-5 z-20">
            <AudioControls
              volume={hud.volume}
              muted={hud.muted}
              accentColor={hud.mapPrimaryColor}
              onVolumeChange={handleVolumeChange}
              onToggleMute={handleToggleMute}
              onUiHover={handleUiHover}
              testIdPrefix="lobby-audio"
            />
          </div>

          <div className="mt-2 sm:mt-5 flex flex-col items-center gap-5 w-full max-w-[760px]">
            <h1 className="sr-only">Vector</h1>
            <svg
              viewBox="0 0 292 70"
              className="w-[220px] sm:w-[268px] h-auto select-none"
              aria-hidden="true"
            >
              <polygon
                points="10,12 24,12 37,44 50,12 62,12 42,56 32,56"
                fill="#f5f6fa"
              />
              <polygon points="31,12 43,12 37,25" fill={hud.mapPrimaryColor} />
              <text
                x="68"
                y="54"
                fill="#f5f6fa"
                fontFamily="Bricolage Grotesque, system-ui, sans-serif"
                fontSize="52"
                fontWeight="700"
                letterSpacing="5"
              >
                ECTOR
              </text>
              <line
                x1="70"
                y1="65"
                x2="256"
                y2="65"
                stroke="rgba(245, 246, 250, 0.24)"
                strokeWidth="1.5"
              />
              <rect x="262" y="63" width="18" height="4" fill={hud.mapPrimaryColor} />
            </svg>

            {/* Primary 3-button Lobby Selector + 10-Map Selector */}
            {lobbyView === 'main' && !hud.onlineLobbyActive && (
              <div className="pointer-events-auto flex flex-col items-center gap-4 w-full">
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    data-start="true"
                    onClick={handleSolo}
                    className="cursor-pointer w-[148px] py-2.5 bg-[#f5f6fa] text-[#111116] text-xs font-semibold tracking-[0.14em] uppercase rounded-sm hover:bg-[#e2e8f0] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
                  >
                    Solo Test
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenHost}
                    className="cursor-pointer w-[148px] py-2.5 bg-[#121218]/92 border text-[#e2e8f0] text-xs font-semibold tracking-[0.14em] uppercase rounded-sm hover:text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
                    style={{ borderColor: `${hud.mapPrimaryColor}88` }}
                  >
                    Host Game
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenJoin}
                    className="cursor-pointer w-[148px] py-2.5 bg-[#121218]/92 border border-white/22 text-[#e2e8f0] text-xs font-semibold tracking-[0.14em] uppercase rounded-sm hover:border-white/45 hover:text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
                  >
                    Join Game
                  </button>
                  <button
                    type="button"
                    data-testid="lobby-customize-btn"
                    onClick={() => setCustomizeOpen(true)}
                    className="cursor-pointer w-[148px] py-2.5 bg-[#121218]/92 border text-[#f1f5f9] text-xs font-semibold tracking-[0.14em] uppercase rounded-sm hover:text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap inline-flex items-center justify-center gap-2"
                    style={{ borderColor: `${localHudAccent}88` }}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border shrink-0"
                      style={{
                        backgroundColor: localColorDef.body,
                        borderColor: localColorDef.rim,
                      }}
                      aria-hidden="true"
                    />
                    Customize
                  </button>
                </div>

                {/* Restrained 10-Map Arena Selector */}
                <section
                  aria-label="Arena Map Selector"
                  className="w-full max-w-[720px] bg-[#0e0f14]/88 border border-white/14 rounded-sm p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2 h-2 shrink-0"
                        style={{ backgroundColor: hud.mapPrimaryColor }}
                        aria-hidden="true"
                      />
                      <span
                        data-testid="active-map-name"
                        className="text-xs font-semibold uppercase tracking-[0.14em] text-[#f5f6fa] whitespace-nowrap"
                      >
                        {String(activeMapEntry.index).padStart(2, '0')} · {activeMapEntry.name}
                      </span>
                      <span className="hidden sm:inline text-[11px] text-[#94a3b8] truncate">
                        {activeMapEntry.tagline}
                      </span>
                    </div>

                    <button
                      type="button"
                      data-testid="auto-rotate-toggle"
                      aria-pressed={hud.autoRotate}
                      onClick={handleToggleAutoRotate}
                      className="cursor-pointer shrink-0 flex items-center gap-2 px-2.5 py-1 rounded-sm border text-[10px] font-mono-hud uppercase tracking-[0.12em] transition-colors whitespace-nowrap"
                      style={{
                        borderColor: hud.autoRotate ? hud.mapPrimaryColor : 'rgba(255,255,255,0.16)',
                        color: hud.autoRotate ? '#f5f6fa' : '#94a3b8',
                        backgroundColor: hud.autoRotate ? `${hud.mapPrimaryColor}22` : 'transparent',
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5"
                        style={{
                          backgroundColor: hud.autoRotate ? hud.mapPrimaryColor : '#475569',
                        }}
                        aria-hidden="true"
                      />
                      Random / Rotate: {hud.autoRotate ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {MAP_CATALOG.map((entry) => {
                      const active = entry.id === hud.mapId;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          data-map-id={entry.id}
                          aria-pressed={active}
                          onClick={() => handleSelectMap(entry.id)}
                          className="cursor-pointer group flex items-center gap-2 px-2.5 py-2 rounded-sm border text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
                          style={{
                            borderColor: active ? entry.theme.primaryNeon : 'rgba(255,255,255,0.10)',
                            backgroundColor: active
                              ? `${entry.theme.primaryNeon}1f`
                              : 'rgba(18,18,24,0.72)',
                          }}
                        >
                          <span
                            className="w-2 h-2 shrink-0"
                            style={{ backgroundColor: entry.theme.primaryNeon }}
                            aria-hidden="true"
                          />
                          <span
                            className={`text-[11px] font-medium truncate leading-tight ${
                              active ? 'text-[#f8fafc]' : 'text-[#a3abbe] group-hover:text-[#e2e8f0]'
                            }`}
                          >
                            {entry.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* Host Room Panel (PeerJS 4-char code + 1-click Invite Link + Co-op / PvP toggle) */}
            {lobbyView === 'host' && !hud.onlineLobbyActive && (
              <div className="pointer-events-auto w-full max-w-[356px] bg-[#16161e]/95 border border-white/18 p-5 rounded-sm flex flex-col items-center gap-4">
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#94a3b8]">
                    Room Code
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="cursor-pointer font-mono-hud text-[10px] uppercase tracking-[0.1em] text-[#cbd5e1] hover:text-white transition-colors"
                  >
                    {copied ? 'Code Copied' : 'Copy Code'}
                  </button>
                </div>

                <div className="w-full flex items-stretch gap-2">
                  <div
                    data-testid="room-code"
                    className="font-mono-hud flex-1 py-2.5 text-center text-3xl font-medium tracking-[0.32em] text-[#f5f6fa] bg-[#111116] border border-white/12 rounded-sm select-text"
                  >
                    {roomCode || '----'}
                  </div>
                  <button
                    type="button"
                    data-testid="copy-invite-link-btn"
                    onClick={handleCopyInviteLink}
                    disabled={!roomCode}
                    className="cursor-pointer px-3 bg-[#111116] border border-[#22d3ee]/50 text-[#22d3ee] hover:bg-[#22d3ee]/14 hover:text-[#a5f3fc] disabled:opacity-40 text-[10px] font-mono-hud font-semibold uppercase tracking-[0.1em] rounded-sm transition-colors leading-tight max-w-[116px]"
                  >
                    {linkCopied ? 'Link Copied!' : 'Copy Invite Link'}
                  </button>
                </div>

                {/* Mode Segmented Toggle */}
                <div className="w-full grid grid-cols-2 gap-1 p-1 bg-[#111116] border border-white/10 rounded-sm">
                  <button
                    type="button"
                    onClick={() => handleHostModeToggle('coop')}
                    className={`cursor-pointer py-1.5 text-[11px] font-medium rounded-sm transition-colors ${
                      hostMode === 'coop'
                        ? 'bg-[#252534] text-[#f5f6fa]'
                        : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                    }`}
                  >
                    Co-op vs Bots
                  </button>
                  <button
                    type="button"
                    onClick={() => handleHostModeToggle('pvp')}
                    className={`cursor-pointer py-1.5 text-[11px] font-medium rounded-sm transition-colors ${
                      hostMode === 'pvp'
                        ? 'bg-[#252534] text-[#f5f6fa]'
                        : 'text-[#8f96aa] hover:text-[#e2e8f0]'
                    }`}
                  >
                    1v1 PvP
                  </button>
                </div>

                {/* ROUNDS Card Draft Target Toggle (1v1 PvP) */}
                {hostMode === 'pvp' && (
                  <div className="w-full flex items-center justify-between gap-2 px-2 py-1.5 bg-[#111116] border border-white/10 rounded-sm">
                    <span className="font-mono-hud text-[10px] uppercase tracking-[0.12em] text-[#94a3b8]">
                      Draft For
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="draft-target-winner"
                        onClick={() => handleDraftTargetToggle('winner')}
                        className={`cursor-pointer px-2 py-0.5 text-[10px] font-mono-hud uppercase tracking-[0.1em] rounded-sm transition-colors ${
                          hostDraftTarget === 'winner'
                            ? 'bg-[#22d3ee]/20 text-[#22d3ee] border border-[#22d3ee]/60'
                            : 'text-[#8f96aa] border border-transparent hover:text-[#e2e8f0]'
                        }`}
                      >
                        Winner
                      </button>
                      <button
                        type="button"
                        data-testid="draft-target-loser"
                        onClick={() => handleDraftTargetToggle('loser')}
                        className={`cursor-pointer px-2 py-0.5 text-[10px] font-mono-hud uppercase tracking-[0.1em] rounded-sm transition-colors ${
                          hostDraftTarget === 'loser'
                            ? 'bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/60'
                            : 'text-[#8f96aa] border border-transparent hover:text-[#e2e8f0]'
                        }`}
                      >
                        Loser
                      </button>
                    </div>
                  </div>
                )}

                {/* Compact Host Map Switcher */}
                <div className="w-full flex items-center justify-between gap-2 px-2 py-1.5 bg-[#111116] border border-white/10 rounded-sm">
                  <button
                    type="button"
                    aria-label="Previous map"
                    onClick={() => handleCycleMap(-1)}
                    className="cursor-pointer w-6 h-6 flex items-center justify-center text-[#94a3b8] hover:text-white"
                  >
                    &lt;
                  </button>
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 shrink-0"
                      style={{ backgroundColor: hud.mapPrimaryColor }}
                      aria-hidden="true"
                    />
                    <span className="text-[11px] font-medium text-[#f5f6fa] truncate">
                      {hud.mapName}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Next map"
                    onClick={() => handleCycleMap(1)}
                    className="cursor-pointer w-6 h-6 flex items-center justify-center text-[#94a3b8] hover:text-white"
                  >
                    &gt;
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleAutoRotate}
                  className="cursor-pointer font-mono-hud text-[10px] uppercase tracking-[0.12em] text-[#94a3b8] hover:text-[#f5f6fa] transition-colors"
                >
                  Auto-Rotate: {hud.autoRotate ? 'On' : 'Off'}
                </button>

                <label
                  data-testid="host-relay-toggle-label"
                  className="cursor-pointer w-full flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#111116] border border-white/10 rounded-sm hover:border-white/25 transition-colors"
                >
                  <span className="font-mono-hud text-[10px] uppercase tracking-[0.08em] text-[#cbd5e1]">
                    Strict Network Mode (Relay)
                  </span>
                  <input
                    type="checkbox"
                    data-testid="host-relay-checkbox"
                    checked={relayOnly}
                    onChange={(e) => handleRelayToggle(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#22d3ee] cursor-pointer shrink-0"
                  />
                </label>

                <p
                  className={`font-mono-hud text-[11px] text-center ${
                    netStatus === 'error'
                      ? 'text-[#fb7185]'
                      : netStatus === 'connected'
                        ? 'text-[#4ade80]'
                        : 'text-[#94a3b8]'
                  }`}
                >
                  {formatConnectionStatus(netStatus, netError)}
                </p>

                {netStatus === 'error' && (
                  <button
                    type="button"
                    onClick={handleOpenHost}
                    className="cursor-pointer w-full py-2 bg-[#fb7185]/18 border border-[#fb7185]/60 text-[11px] font-mono-hud uppercase tracking-[0.12em] text-[#fda4af] rounded-sm hover:bg-[#fb7185]/28 transition-colors"
                  >
                    Retry
                  </button>
                )}

                <div className="w-full flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen(true)}
                    className="cursor-pointer flex-1 py-2 bg-[#111116] border border-white/14 text-[11px] font-medium uppercase tracking-[0.12em] text-[#e2e8f0] rounded-sm hover:border-white/35 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span
                      className="w-2 h-2 rounded-full border"
                      style={{
                        backgroundColor: localColorDef.body,
                        borderColor: localColorDef.rim,
                      }}
                      aria-hidden="true"
                    />
                    Loadout
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelSubLobby}
                    className="cursor-pointer flex-1 py-2 text-xs text-[#94a3b8] hover:text-[#f5f6fa] transition-colors"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {/* Join Room Panel */}
            {lobbyView === 'join' && !hud.onlineLobbyActive && (
              <form
                onSubmit={handleJoinSubmit}
                className="pointer-events-auto w-full max-w-[300px] bg-[#16161e]/95 border border-white/18 p-5 rounded-sm flex flex-col items-center gap-3.5"
              >
                <label
                  htmlFor="join-code-input"
                  className="w-full text-[11px] font-medium uppercase tracking-[0.14em] text-[#94a3b8]"
                >
                  Enter 4-Character Code
                </label>

                <input
                  id="join-code-input"
                  type="text"
                  autoFocus
                  value={joinCode}
                  onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                  placeholder="ABCD"
                  className="font-mono-hud w-full py-2.5 text-center text-2xl font-medium tracking-[0.35em] uppercase text-[#f5f6fa] bg-[#111116] border border-white/20 rounded-sm outline-none focus:border-[#22d3ee]"
                />

                <label
                  data-testid="join-relay-toggle-label"
                  className="cursor-pointer w-full flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#111116] border border-white/10 rounded-sm hover:border-white/25 transition-colors"
                >
                  <span className="font-mono-hud text-[10px] uppercase tracking-[0.08em] text-[#cbd5e1]">
                    Strict Network Mode (Relay)
                  </span>
                  <input
                    type="checkbox"
                    data-testid="join-relay-checkbox"
                    checked={relayOnly}
                    onChange={(e) => handleRelayToggle(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#22d3ee] cursor-pointer shrink-0"
                  />
                </label>

                {netStatus === 'error' && (
                  <p
                    data-testid="join-status-msg"
                    className="font-mono-hud text-[11px] text-[#fb7185] text-center"
                  >
                    {formatConnectionStatus('error', netError)}
                  </p>
                )}
                {netStatus === 'connecting' && (
                  <p
                    data-testid="join-status-msg"
                    className={`font-mono-hud text-[11px] text-center ${
                      netError.toLowerCase().includes('retry')
                        ? 'text-[#facc15]'
                        : 'text-[#22d3ee]'
                    }`}
                  >
                    {formatConnectionStatus('connecting', netError)}
                  </p>
                )}
                {netStatus === 'connected' && (
                  <p
                    data-testid="join-status-msg"
                    className="font-mono-hud text-[11px] text-[#4ade80] text-center"
                  >
                    {formatConnectionStatus('connected')}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={joinCode.length !== 4 || netStatus === 'connecting'}
                  className="cursor-pointer w-full py-2.5 bg-[#22d3ee] text-[#111116] text-xs font-semibold uppercase tracking-[0.14em] rounded-sm hover:bg-[#67e8f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {netStatus === 'error' ? 'Retry' : 'Connect'}
                </button>

                <div className="w-full flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen(true)}
                    className="cursor-pointer flex-1 py-1.5 bg-[#111116] border border-white/14 text-[11px] font-medium uppercase tracking-[0.12em] text-[#e2e8f0] rounded-sm hover:border-white/35 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span
                      className="w-2 h-2 rounded-full border"
                      style={{
                        backgroundColor: localColorDef.body,
                        borderColor: localColorDef.rim,
                      }}
                      aria-hidden="true"
                    />
                    Loadout
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelSubLobby}
                    className="cursor-pointer flex-1 py-1.5 text-xs text-[#94a3b8] hover:text-[#f5f6fa] transition-colors"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}

            {/* Online Pre-Match Lobby (Side-by-side customized ROUNDS characters + Ping + Host Start) */}
            {(lobbyView === 'online_lobby' || hud.onlineLobbyActive) && (
              <OnlineLobby
                hud={hud}
                isHost={hud.netRole === 'host'}
                roomCode={roomCode || hud.roomCode}
                linkCopied={linkCopied}
                onCopyInviteLink={handleCopyInviteLink}
                onSelectMap={handleSelectMap}
                onRandomMap={handleRandomLobbyMap}
                onToggleMode={handleHostModeToggle}
                onToggleDraftTarget={handleDraftTargetToggle}
                onOpenCustomize={() => setCustomizeOpen(true)}
                onStartMatch={handleStartOnlineMatch}
                onLeave={handleCancelSubLobby}
              />
            )}
          </div>

          <p className="font-mono-hud text-[11px] text-[#9ea5b7] tracking-wide text-center whitespace-nowrap">
            <span>A/D Move</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>Space/W Jump</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>Shift Dash</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>RMB/F Block</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>LMB Shoot</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>R Reload</span>
            <span className="mx-2 text-[#474d5f]" aria-hidden="true">·</span>
            <span>E Pickup</span>
          </p>
        </div>
      )}

      {/* Minimal Playing HUD */}
      {hud.mode === 'playing' && (
        <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4 sm:p-5">
          {/* Top-center First-to-3 Scoreboard for 1v1 PvP duels */}
          {hud.matchEnabled && <MatchScoreboard hud={hud} />}

          {/* Top bar: minimal score counter left, square utility icons right */}
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-4">
              {hud.matchType === 'solo' ? (
                <div className="flex items-baseline gap-2">
                  <span className="font-mono-hud text-xl font-semibold text-[#f5f6fa] leading-none">
                    {hud.p1Kills}
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-[#94a3b8]">
                    Kills
                  </span>
                </div>
              ) : hud.matchEnabled ? (
                <div className="flex items-center gap-2 font-mono-hud text-[11px] uppercase tracking-[0.14em] text-[#94a3b8]">
                  <span>First to {hud.roundsToWin}</span>
                </div>
              ) : (
                <div className="flex items-center gap-3 font-mono-hud text-sm">
                  <span className="text-[#f5f6fa] font-semibold">
                    P1 {hud.p1Kills}
                  </span>
                  <span className="text-[#474d5f]" aria-hidden="true">/</span>
                  <span className="text-[#22d3ee] font-semibold">
                    P2 {hud.p2Kills}
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#8f96aa] ml-1">
                    Co-op
                  </span>
                </div>
              )}

              {hud.roomCode && (
                <span className="font-mono-hud text-[11px] text-[#8f96aa]">
                  Room {hud.roomCode}
                </span>
              )}

              {(hud.connectedPeer || hud.pingMs !== null) && (
                <span
                  data-testid="hud-ping-indicator"
                  className="font-mono-hud text-[10px] uppercase tracking-[0.1em] px-1.5 py-0.5 rounded-sm bg-[#12131a]/85 border border-white/12 tabular-nums"
                  style={{
                    color:
                      hud.pingMs === null
                        ? '#94a3b8'
                        : getPingQuality(hud.pingMs) === 'good'
                          ? '#4ade80'
                          : getPingQuality(hud.pingMs) === 'fair'
                            ? '#facc15'
                            : '#fb7185',
                  }}
                >
                  {hud.pingMs !== null ? `PING: ${hud.pingMs}ms` : 'PING: --ms'}
                </span>
              )}

              <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-white/15">
                <span
                  className="w-1.5 h-1.5 shrink-0"
                  style={{ backgroundColor: hud.mapPrimaryColor }}
                  aria-hidden="true"
                />
                <span className="font-mono-hud text-[11px] text-[#cbd5e1] tracking-wide">
                  {hud.mapName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <AudioControls
                volume={hud.volume}
                muted={hud.muted}
                accentColor={hud.mapPrimaryColor}
                onVolumeChange={handleVolumeChange}
                onToggleMute={handleToggleMute}
                onUiHover={handleUiHover}
                testIdPrefix="hud-audio"
              />

              <button
                type="button"
                tabIndex={-1}
                onClick={handleRestart}
                aria-label="Restart match"
                title="Restart Match"
                className="pointer-events-auto cursor-pointer w-9 h-9 flex items-center justify-center rounded-sm bg-[#181820]/85 border border-white/15 text-[#cbd5e1] hover:text-[#f5f6fa] hover:border-white/35 transition-colors duration-150"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={handleTogglePause}
                aria-label="Pause"
                title="Pause (Esc)"
                className="pointer-events-auto cursor-pointer w-9 h-9 flex items-center justify-center rounded-sm bg-[#181820]/85 border border-white/15 text-[#cbd5e1] hover:text-[#f5f6fa] hover:border-white/35 transition-colors duration-150"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
                  <rect x="6" y="5" width="4" height="14" />
                  <rect x="14" y="5" width="4" height="14" />
                </svg>
              </button>
            </div>
          </div>

          {/* Bottom edge: compact HP left, equipped weapon & ammo right */}
          <div className="flex items-end justify-between">
            <div className="flex items-center gap-3">
              <div className="w-24 h-1.5 bg-white/12 overflow-hidden">
                <div
                  className="h-full transition-transform duration-100 origin-left"
                  style={{
                    backgroundColor: localHudAccent,
                    transform: `scaleX(${Math.max(0, hud.hp / hud.maxHp)})`,
                  }}
                />
              </div>
              <span className="font-mono-hud text-xs text-[#cbd5e1]">
                {hud.alive
                  ? `${hud.hp} HP`
                  : hud.matchEnabled
                    ? 'Eliminated'
                    : 'Respawning'}
              </span>
            </div>

            <div className="flex items-baseline gap-2.5">
              {weaponDef ? (
                <>
                  <span
                    className="text-[11px] uppercase tracking-[0.12em] font-medium"
                    style={{ color: weaponDef.accent }}
                  >
                    {hud.reloading ? 'Reloading' : weaponDef.name}
                  </span>
                  <span className="font-mono-hud text-lg font-semibold text-[#f5f6fa] leading-none">
                    {hud.ammo}/{hud.magSize}
                  </span>
                </>
              ) : (
                <span className="font-mono-hud text-[11px] text-[#94a3b8]">
                  Unarmed · Press E on pedestal
                </span>
              )}
            </div>
          </div>

          <MatchOverlays
            hud={hud}
            onRematch={handleRematch}
            onMainMenu={() => {
              setLobbyView('main');
              setRoomCode('');
              setNetError('');
              engineRef.current?.returnToTitle();
            }}
          />

          <CardDraftOverlay
            hud={hud}
            onHoverCard={(idx) => engineRef.current?.hoverDraftCard(idx)}
            onPickCard={(idx, cardId) => engineRef.current?.pickDraftCard(idx, cardId)}
          />

          {/* Graceful mid-match disconnect banner */}
          {hud.peerDisconnectedNotice && (
            <div
              role="alert"
              data-testid="peer-disconnected-banner"
              className="pointer-events-auto fixed top-18 left-1/2 -translate-x-1/2 z-40 flex items-center gap-4 px-5 py-3 bg-[#151216]/95 border border-[#fb7185]/70 rounded-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-2 h-2 bg-[#fb7185] shrink-0" aria-hidden="true" />
                <span className="font-mono-hud text-xs uppercase tracking-[0.14em] text-[#fecdd3] whitespace-nowrap">
                  Opponent Disconnected
                </span>
              </div>
              <button
                type="button"
                data-testid="disconnect-return-lobby-btn"
                onClick={handleReturnTitle}
                className="cursor-pointer px-3 py-1.5 bg-[#fb7185] text-[#111116] text-[10px] font-mono-hud font-semibold uppercase tracking-[0.12em] rounded-sm hover:bg-[#fda4af] transition-colors whitespace-nowrap"
              >
                Return to Lobby
              </button>
            </div>
          )}
        </div>
      )}

      {/* Focused Pause Modal */}
      {hud.mode === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="fixed inset-0 flex items-center justify-center bg-[#09090d]/72 px-6"
        >
          <div className="w-full max-w-[300px] bg-[#17171f] border border-white/18 p-7 flex flex-col items-center gap-5 rounded-sm shadow-2xl">
            <div className="flex flex-col items-center gap-1.5">
              <h2
                id="pause-title"
                className="text-xl font-semibold tracking-wider uppercase text-[#f5f6fa]"
              >
                Paused
              </h2>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-1.5 h-1.5"
                  style={{ backgroundColor: hud.mapPrimaryColor }}
                  aria-hidden="true"
                />
                <span className="font-mono-hud text-[11px] text-[#94a3b8]">
                  {hud.mapName}
                </span>
              </div>
            </div>

            <div className="w-full flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResume}
                className="cursor-pointer w-full py-2.5 bg-[#f5f6fa] text-[#111116] text-sm font-semibold tracking-wide rounded-sm hover:bg-[#dbeafe] transition-colors duration-150"
              >
                Resume
              </button>
              <button
                type="button"
                data-testid="pause-next-map"
                onClick={handleNextMap}
                className="cursor-pointer w-full py-2.5 bg-transparent border text-[#f5f6fa] text-sm font-medium tracking-wide rounded-sm hover:bg-white/5 transition-colors duration-150"
                style={{ borderColor: `${hud.mapPrimaryColor}88` }}
              >
                Next Map
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="cursor-pointer w-full py-2.5 bg-transparent border border-white/20 text-[#e2e8f0] text-sm font-medium tracking-wide rounded-sm hover:border-white/40 hover:text-white transition-colors duration-150"
              >
                Restart Match
              </button>
              <button
                type="button"
                onClick={handleReturnTitle}
                className="cursor-pointer w-full py-2 text-[#94a3b8] text-sm font-medium tracking-wide hover:text-[#f5f6fa] transition-colors duration-150"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
      {customizeOpen && (
        <CustomizeModal
          loadout={localLoadout}
          onChange={handleLoadoutChange}
          onClose={() => setCustomizeOpen(false)}
        />
      )}
    </main>
  );
}
