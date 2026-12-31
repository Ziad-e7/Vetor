import { createArenaById, DEFAULT_MAP_ID, getBotSpawnTopY, pickNextMapId } from './arena';
import { SoundEngine } from './audio';
import {
  CAMERA_CONFIG,
  cameraToViewportTransform,
  composeCamera,
  computeCameraTarget,
  createCameraFocusLayer,
  stepCamera,
  stepCameraFocusLayer,
  type CameraFocusLayer,
} from './camera';
import { computeCardStats, type CardId } from './cards';
import {
  computeKnockbackImpulse,
  computeRecoilImpulse,
  interpolateRemotePlayer,
} from './combat';
import {
  applyGimmickBulletHit,
  applyGimmicksSync,
  createGimmicksForMap,
  getEffectiveSolids,
  getGravityScaleAt,
  serializeGimmicks,
  stepGimmicks,
  type GimmickEvent,
} from './gimmicks';
import {
  BLINK_DASH_DISTANCE,
  BLOCK_DURATION,
  BLOCK_RADIUS,
  BOT_HEIGHT,
  BOT_MAX_HP,
  BOT_RESPAWN_TIME,
  BOT_WIDTH,
  CLOAK_DURATION,
  DASH_DEFLECT_RADIUS,
  FROST_SLOW_DURATION,
  GRAVITY_SHOT_DURATION,
  GRAVITY_SHOT_RADIUS,
  HOT_SWAP_DURATION,
  MAX_DT,
  PEDESTAL_PICKUP_RADIUS,
  PEDESTAL_RESPAWN_TIME,
  PHYSICS,
  PLAYER_RESPAWN_TIME,
  POISON_DURATION,
  RELOAD_SHOCKWAVE_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import {
  applyRemoteRoundEnd,
  canRegisterElimination,
  confirmDraftPick,
  createInitialMatchState,
  getTimeScaleForMatch,
  isMatchInputLocked,
  registerRoundWin,
  resetStateForRematch,
  setDraftHover,
  startDraftPhase,
  startWipeForNextRound,
  stepMatchState,
} from './match';
import { InputManager, type ViewportTransform } from './input';
import { PeerNetManager } from './net';
import { EffectsPool } from './particles';
import { damp, kickWeaponSpring, rectsOverlap } from './physics';
import {
  applyPlayerCardStats,
  applyPlayerLoadout,
  createPlayer,
  resetPlayer,
  respawnPlayer,
  tickPlayerStatus,
  triggerAegisRecharge,
  updatePlayerIdle,
  updatePlayerMovement,
} from './player';
import {
  DEFAULT_P1_LOADOUT,
  DEFAULT_P2_LOADOUT,
  loadSavedLoadout,
  sanitizeLoadout,
  stepCosmeticPhysics,
  type PlayerLoadout,
} from './cosmetics';
import {
  createProjectile,
  createZoneEffect,
  deflectProjectilesInRadius,
  stepProjectiles,
  stepZones,
  traceMirrorLaser,
  traceRailgunBeam,
  traceTeslaBolt,
} from './projectiles';
import { renderGame } from './renderer';
import type {
  ArenaDef,
  BeamEffect,
  BotState,
  CameraState,
  ConnectionStatus,
  DraftTarget,
  EngineSnapshot,
  GameMode,
  HudState,
  MapGimmicksState,
  MapId,
  MatchRoundState,
  MatchType,
  NetMessage,
  NetRole,
  PedestalState,
  PlayerInputFrame,
  PlayerState,
  Projectile,
  RemotePlayerTarget,
  WeaponId,
  ZoneEffect,
} from './types';
import { getWeaponDef, pickRandomWeaponId, WEAPON_LIST, WEAPONS } from './weapons';

export interface EngineCallbacks {
  onHudChange?: (hud: HudState) => void;
  onNetStatusChange?: (status: ConnectionStatus, error?: string, roomCode?: string) => void;
  onPeerConnected?: () => void;
  onPeerDisconnected?: () => void;
}

export class GameEngine {
  private arena: ArenaDef;
  private gimmicks: MapGimmicksState;
  private currentMapId: MapId = DEFAULT_MAP_ID;
  private autoRotate = false;

  private readonly effects: EffectsPool;
  private readonly sound: SoundEngine;
  private readonly input: InputManager;
  private readonly net: PeerNetManager;

  private localPlayer: PlayerState;
  private remotePlayer: PlayerState | null = null;
  private remoteTarget: RemotePlayerTarget | null = null;
  private pedestals: PedestalState[] = [];
  private bots: BotState[] = [];
  private projectiles: Projectile[] = [];
  private zones: ZoneEffect[] = [];
  private beamEffects: BeamEffect[] = [];

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private detachInput: (() => void) | null = null;

  private mode: GameMode = 'title';
  private matchType: MatchType = 'solo';
  private netRole: NetRole = 'offline';
  private roomCode = '';
  private hostMatchType: MatchType = 'coop';
  private hostDraftTarget: DraftTarget = 'winner';
  private matchState: MatchRoundState = createInitialMatchState(false, false, false, 'winner');
  private pendingNextMapId: MapId | null = null;
  private confettiTimer = 0;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsedTime = 0;
  private stateSendAccum = 0;
  private botSyncAccum = 0;
  private gimmickSyncAccum = 0;
  private projSyncAccum = 0;
  private localStateSeq = 0;
  private lastRemoteSeq = -1;
  private pingMs: number | null = null;
  private peerDisconnectedNotice = false;
  private onlineLobbyActive = false;

  private cssWidth = WORLD_WIDTH;
  private cssHeight = WORLD_HEIGHT;
  private camera: CameraState = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };
  private victoryLayer: CameraFocusLayer = createCameraFocusLayer(WORLD_WIDTH, WORLD_HEIGHT);
  private effectiveCamera: CameraState = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };

  private trauma = 0;
  private kickX = 0;
  private kickY = 0;
  private crosshairKick = 0;

  private lastHudKey = '';
  private draftSpectatorPreview = false;
  private customizePreviewOpen = false;
  private localLoadout: PlayerLoadout = loadSavedLoadout(DEFAULT_P1_LOADOUT);
  private peerLoadout: PlayerLoadout = { ...DEFAULT_P2_LOADOUT };
  private pendingShatters: Array<{
    timer: number;
    player: PlayerState;
    dirX: number;
    dirY: number;
    knockback: number;
  }> = [];
  private callbacks: EngineCallbacks;

  private transform: ViewportTransform = {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    cssWidth: WORLD_WIDTH,
    cssHeight: WORLD_HEIGHT,
  };

  constructor(callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
    this.arena = createArenaById(this.currentMapId);
    this.gimmicks = createGimmicksForMap(this.arena);
    this.effects = new EffectsPool();
    this.sound = new SoundEngine();
    this.effects.onCasingBounce = (x, y, spd) => this.sound.playCasingClink(x, y, spd);

    this.localPlayer = createPlayer(this.arena, 'p1', this.localLoadout);
    this.initPedestals();
    this.initBots(true);

    this.net = new PeerNetManager({
      onStatusChange: (status, err) => {
        this.roomCode = this.net.getRoomCode();
        this.callbacks.onNetStatusChange?.(status, err, this.roomCode);
        this.emitHudIfChanged(true);
      },
      onPingUpdate: (ms) => {
        this.pingMs = ms;
        this.emitHudIfChanged(false);
      },
      onPeerConnected: (role) => {
        this.netRole = role;
        this.peerDisconnectedNotice = false;
        this.lastRemoteSeq = -1;
        this.onlineLobbyActive = true;
        if (role === 'host') {
          this.matchType = this.hostMatchType;
          this.localPlayer.id = 'p1';
          this.net.send({
            type: 'hello',
            matchType: this.matchType,
            mapId: this.currentMapId,
            autoRotate: this.autoRotate,
            draftTarget: this.hostDraftTarget,
            inLobby: true,
            loadout: this.localLoadout,
          });
        } else {
          this.localPlayer.id = 'p2';
          this.net.send({
            type: 'loadout',
            playerId: 'p2',
            loadout: this.localLoadout,
          });
        }
        this.callbacks.onPeerConnected?.();
        this.emitHudIfChanged(true);
      },
      onPeerDisconnected: () => {
        const wasPlaying = this.mode === 'playing' || this.mode === 'paused';
        this.remotePlayer = null;
        this.remoteTarget = null;
        this.onlineLobbyActive = false;
        this.pingMs = null;
        this.lastRemoteSeq = -1;
        if (wasPlaying) {
          this.peerDisconnectedNotice = true;
        }
        this.callbacks.onPeerDisconnected?.();
        this.emitHudIfChanged(true);
      },
      onMessage: (msg) => this.handleNetMessage(msg),
    });

    this.input = new InputManager({
      isPlaying: () => this.mode === 'playing',
      onPauseToggle: () => {
        if (this.mode === 'playing') this.setMode('paused');
        else if (this.mode === 'paused') this.setMode('playing');
      },
      onMuteToggle: () => this.toggleMute(),
      onFirstInteraction: () => this.sound.unlock(),
    });
  }

  private initPedestals(): void {
    this.pedestals = this.arena.pedestals.map((p, i) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      weaponId: pickRandomWeaponId(),
      available: true,
      respawnTimer: 0,
      respawnDuration: PEDESTAL_RESPAWN_TIME,
      pulsePhase: i * 1.15,
    }));
  }

  private initBots(enabled: boolean): void {
    if (!enabled) {
      this.bots = [];
      return;
    }
    this.bots = this.arena.botAnchors.map((a, i) => ({
      id: a.id,
      x: a.x - BOT_WIDTH * 0.5,
      y: getBotSpawnTopY(a),
      w: BOT_WIDTH,
      h: BOT_HEIGHT,
      vx: 0,
      vy: 0,
      hp: BOT_MAX_HP,
      maxHp: BOT_MAX_HP,
      alive: true,
      respawnTimer: 0,
      hitFlashTimer: 0,
      anchorX: a.x,
      anchorY: a.y,
      patrolHalfWidth: a.patrolHalfWidth,
      patrolDir: i % 2 === 0 ? 1 : -1,
      patrolSpeed: 42 + (i % 2) * 14,
      grounded: true,
      scaleX: 1,
      scaleY: 1,
      bobPhase: i * 1.7,
    }));
  }

  private loadMapInternal(mapId: MapId, includeBots: boolean): void {
    this.currentMapId = mapId;
    this.arena = createArenaById(mapId);
    this.gimmicks = createGimmicksForMap(this.arena);
    this.effects.clearDynamic();
    this.projectiles = [];
    this.zones = [];
    this.beamEffects = [];
    this.sound.clearFlybyVoices();
    this.initPedestals();
    this.initBots(includeBots);
    resetPlayer(this.localPlayer, this.arena);
    if (this.remotePlayer) resetPlayer(this.remotePlayer, this.arena);
    this.camera = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };
    this.victoryLayer = createCameraFocusLayer(WORLD_WIDTH, WORLD_HEIGHT);
    this.effectiveCamera = { ...this.camera };
    this.updateViewportTransform();
  }

  public mount(canvas: HTMLCanvasElement, autostartSolo = false, initialMapId?: string | null): () => void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.detachInput = this.input.attach(canvas);

    if (initialMapId) {
      const next = createArenaById(initialMapId);
      this.loadMapInternal(next.id, true);
    }

    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (canvas.parentElement) this.resizeObserver.observe(canvas.parentElement);

    const params = new URLSearchParams(window.location.search);
    const preview = params.get('preview');
    if (preview) {
      this.startPreviewMode(preview);
    } else if (autostartSolo) {
      this.startSolo();
    } else {
      this.setMode('title');
    }

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);

    return () => {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.net.disconnect();
      this.sound.clearFlybyVoices();
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.detachInput?.();
      this.detachInput = null;
      this.canvas = null;
      this.ctx = null;
      delete (window as unknown as { __VECTOR_STATE__?: () => EngineSnapshot }).__VECTOR_STATE__;
    };
  }

  private handleResize(): void {
    if (!this.canvas || !this.ctx) return;
    const parent = this.canvas.parentElement;
    this.cssWidth = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
    this.cssHeight = Math.max(1, parent ? parent.clientHeight : window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.cssWidth * dpr);
    this.canvas.height = Math.round(this.cssHeight * dpr);
    this.canvas.style.width = `${this.cssWidth}px`;
    this.canvas.style.height = `${this.cssHeight}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.updateViewportTransform();
  }

  private updateViewportTransform(): void {
    this.effectiveCamera = composeCamera(
      this.camera,
      this.victoryLayer,
      WORLD_WIDTH,
      WORLD_HEIGHT,
      this.cssWidth,
      this.cssHeight
    );
    this.transform = cameraToViewportTransform(
      this.effectiveCamera,
      WORLD_WIDTH,
      WORLD_HEIGHT,
      this.cssWidth,
      this.cssHeight
    );
    this.input.setTransform(this.transform);
  }

  // --- Map Selection & Rotation ---

  public selectMap(mapId: MapId): void {
    this.loadMapInternal(mapId, this.matchType !== 'pvp');
    if (this.netRole === 'host' && this.net.isConnected()) {
      if (this.onlineLobbyActive) {
        this.net.send({
          type: 'lobby_settings',
          matchType: this.hostMatchType,
          mapId,
          autoRotate: this.autoRotate,
          draftTarget: this.hostDraftTarget,
        });
      } else {
        this.net.send({
          type: 'map_change',
          mapId,
          autoRotate: this.autoRotate,
          restart: this.mode === 'playing' || this.mode === 'paused',
        });
      }
    }
    this.emitHudIfChanged(true);
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.netRole === 'host' && this.net.isConnected()) {
      if (this.onlineLobbyActive) {
        this.net.send({
          type: 'lobby_settings',
          matchType: this.hostMatchType,
          mapId: this.currentMapId,
          autoRotate: enabled,
          draftTarget: this.hostDraftTarget,
        });
      } else {
        this.net.send({
          type: 'map_change',
          mapId: this.currentMapId,
          autoRotate: enabled,
          restart: false,
        });
      }
    }
    this.emitHudIfChanged(true);
  }

  public nextMap(): void {
    this.sound.unlock();
    const nextId = pickNextMapId(this.currentMapId, this.autoRotate);
    this.startMatch(this.matchType, this.netRole, nextId);
    if (this.netRole === 'host' && this.net.isConnected()) {
      this.net.send({
        type: 'map_change',
        mapId: nextId,
        autoRotate: this.autoRotate,
        restart: true,
      });
    }
  }

  // --- Public Lobby & Match Actions ---

  public getLocalLoadout(): PlayerLoadout {
    return { ...this.localLoadout };
  }

  public setLocalLoadout(nextRaw: PlayerLoadout): void {
    const fallback = this.localPlayer.id === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT;
    this.localLoadout = sanitizeLoadout(nextRaw, fallback);
    applyPlayerLoadout(this.localPlayer, this.localLoadout);
    if (this.net.isConnected()) {
      this.net.send({
        type: 'loadout',
        playerId: this.localPlayer.id,
        loadout: this.localLoadout,
      });
    }
    this.emitHudIfChanged(true);
  }

  public startSolo(): void {
    this.sound.unlock();
    this.net.disconnect();
    this.netRole = 'offline';
    this.roomCode = '';
    const mapToLoad = this.autoRotate && this.mode === 'title' ? this.currentMapId : this.currentMapId;
    this.startMatch('solo', 'offline', mapToLoad);
  }

  public hostGame(matchType: MatchType, relayOnly?: boolean): string {
    this.sound.unlock();
    this.hostMatchType = matchType === 'pvp' ? 'pvp' : 'coop';
    const code = this.net.hostRoom(relayOnly);
    this.roomCode = code;
    this.netRole = 'host';
    return code;
  }

  public setRelayOnly(enabled: boolean): void {
    this.net.setRelayOnly(enabled);
  }

  public setHostMatchType(matchType: 'coop' | 'pvp'): void {
    this.hostMatchType = matchType;
    this.matchType = matchType;
    if (this.netRole === 'host' && this.net.isConnected()) {
      if (this.onlineLobbyActive) {
        this.net.send({
          type: 'lobby_settings',
          matchType,
          mapId: this.currentMapId,
          autoRotate: this.autoRotate,
          draftTarget: this.hostDraftTarget,
        });
      } else {
        this.net.send({ type: 'match_type', matchType });
        this.startMatch(matchType, 'host', this.currentMapId);
      }
    }
    this.emitHudIfChanged(true);
  }

  public setDraftTarget(target: DraftTarget): void {
    this.hostDraftTarget = target;
    this.matchState.draftTarget = target;
    if (this.netRole === 'host' && this.net.isConnected()) {
      if (this.onlineLobbyActive) {
        this.net.send({
          type: 'lobby_settings',
          matchType: this.hostMatchType,
          mapId: this.currentMapId,
          autoRotate: this.autoRotate,
          draftTarget: target,
        });
      } else {
        this.net.send({ type: 'draft_target', target });
      }
    }
    this.emitHudIfChanged(true);
  }

  /** Host clicks [START MATCH] from the Online Pre-Match Lobby to launch both peers in sync. */
  public startOnlineMatch(): void {
    if (this.netRole !== 'host' || !this.net.isConnected()) return;
    this.sound.unlock();
    this.onlineLobbyActive = false;
    this.peerDisconnectedNotice = false;
    const chosenMap = this.autoRotate
      ? pickNextMapId(this.currentMapId, true)
      : this.currentMapId;
    this.net.send({
      type: 'start_match',
      matchType: this.hostMatchType,
      mapId: chosenMap,
      autoRotate: this.autoRotate,
      draftTarget: this.hostDraftTarget,
    });
    this.startMatch(this.hostMatchType, 'host', chosenMap);
  }

  public hoverDraftCard(index: number | null): void {
    if (this.matchState.phase !== 'draft' || this.matchState.draftSelectedIndex !== null) return;
    if (this.matchState.draftHoveredIndex === index) return;
    setDraftHover(this.matchState, index);
    if (index !== null) {
      this.sound.playCardHover();
    }
    if (this.net.isConnected()) {
      this.net.send({ type: 'draft_hover', index });
    }
    this.emitHudIfChanged(true);
  }

  public pickDraftCard(index: number, cardId: CardId): void {
    if (this.matchState.phase !== 'draft' || this.matchState.draftSelectedIndex !== null) return;
    const pickerId = this.matchState.draftPickerId ?? 'p1';
    if (!confirmDraftPick(this.matchState, pickerId, index, cardId)) return;

    this.sound.playCardPick();
    const targetPlayer =
      this.localPlayer.id === pickerId
        ? this.localPlayer
        : this.remotePlayer && this.remotePlayer.id === pickerId
          ? this.remotePlayer
          : null;
    if (targetPlayer) {
      const cards = pickerId === 'p1' ? this.matchState.p1Cards : this.matchState.p2Cards;
      applyPlayerCardStats(targetPlayer, cards, true);
    }

    if (this.net.isConnected()) {
      this.net.send({ type: 'draft_pick', pickerId, index, cardId });
    }
    this.emitHudIfChanged(true);
  }

  public joinGame(code: string, relayOnly?: boolean): void {
    this.sound.unlock();
    this.netRole = 'client';
    this.net.joinRoom(code, relayOnly);
  }

  public cancelLobbyNetwork(): void {
    this.net.disconnect();
    this.netRole = 'offline';
    this.roomCode = '';
    this.pingMs = null;
    this.onlineLobbyActive = false;
    this.peerDisconnectedNotice = false;
    this.remotePlayer = null;
    this.remoteTarget = null;
    this.emitHudIfChanged(true);
  }

  public startMatch(matchType: MatchType, role: NetRole, mapId: MapId = this.currentMapId): void {
    this.matchType = matchType;
    this.netRole = role;
    this.currentMapId = mapId;
    this.arena = createArenaById(mapId);
    this.gimmicks = createGimmicksForMap(this.arena);

    this.effects.clearDynamic();
    this.initPedestals();
    this.initBots(matchType !== 'pvp');

    const localId: 'p1' | 'p2' = role === 'client' ? 'p2' : 'p1';
    const remoteId: 'p1' | 'p2' = localId === 'p1' ? 'p2' : 'p1';

    this.localPlayer = createPlayer(this.arena, localId, this.localLoadout);
    this.pendingShatters = [];
    if (role === 'offline') {
      this.remotePlayer = null;
      this.remoteTarget = null;
    } else {
      const peerFallback = remoteId === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT;
      this.remotePlayer = createPlayer(
        this.arena,
        remoteId,
        sanitizeLoadout(this.peerLoadout, peerFallback)
      );
      this.remoteTarget = null;
    }

    this.camera = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };
    this.victoryLayer = createCameraFocusLayer(WORLD_WIDTH, WORLD_HEIGHT);
    this.effectiveCamera = { ...this.camera };
    this.updateViewportTransform();

    this.projectiles = [];
    this.zones = [];
    this.matchState = createInitialMatchState(
      matchType === 'pvp',
      matchType === 'pvp',
      matchType === 'pvp',
      this.hostDraftTarget
    );
    this.pendingNextMapId = null;
    this.confettiTimer = 0;
    if (matchType === 'pvp') {
      this.sound.playCountdownTick(false);
    }

    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.crosshairKick = 0;
    this.setMode('playing');
  }

  /**
   * Resets the current round onto a new arena while keeping First-to-3 match scores & stacked cards intact.
   */
  private loadNextRoundArena(mapId: MapId): void {
    this.currentMapId = mapId;
    this.arena = createArenaById(mapId);
    this.gimmicks = createGimmicksForMap(this.arena);
    this.effects.clearDynamic();
    this.projectiles = [];
    this.zones = [];
    this.initPedestals();
    this.initBots(false);

    respawnPlayer(this.localPlayer, this.arena);
    applyPlayerCardStats(
      this.localPlayer,
      this.localPlayer.id === 'p1' ? this.matchState.p1Cards : this.matchState.p2Cards,
      true
    );
    if (this.remotePlayer) {
      respawnPlayer(this.remotePlayer, this.arena);
      applyPlayerCardStats(
        this.remotePlayer,
        this.remotePlayer.id === 'p1' ? this.matchState.p1Cards : this.matchState.p2Cards,
        true
      );
    }

    this.camera = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };
    this.victoryLayer = createCameraFocusLayer(WORLD_WIDTH, WORLD_HEIGHT);
    this.effectiveCamera = { ...this.camera };
    this.updateViewportTransform();
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.crosshairKick = 0;
    this.emitHudIfChanged(true);
  }

  public requestRematch(): void {
    this.sound.unlock();
    if (this.netRole === 'client' && this.net.isConnected()) {
      this.matchState.rematchSentByLocal = true;
      this.net.send({ type: 'rematch_request' });
      this.emitHudIfChanged(true);
      return;
    }

    const nextMapId = pickNextMapId(this.currentMapId, true);
    this.pendingNextMapId = nextMapId;
    resetStateForRematch(this.matchState);
    this.localPlayer.cards = [];
    if (this.remotePlayer) this.remotePlayer.cards = [];
    this.sound.playScreenWipe();
    if (this.netRole === 'host' && this.net.isConnected()) {
      this.net.send({ type: 'rematch', mapId: nextMapId });
    }
    this.emitHudIfChanged(true);
  }

  private startPreviewMode(preview: string): void {
    if (preview === 'customize') {
      this.customizePreviewOpen = true;
      this.localLoadout = {
        colorId: 'electric-cyan',
        faceId: 'psycho-grin',
        hatId: 'floating-eye',
        outfitId: 'shadow-tendrils',
      };
      applyPlayerLoadout(this.localPlayer, this.localLoadout);
      this.emitHudIfChanged(true);
      return;
    }
    this.startMatch('pvp', 'offline', this.currentMapId);
    // Spawn a crisp visual stand-in opponent so scoreboard/finale shots show both looks
    this.peerLoadout = {
      colorId: 'gloomy-magenta',
      faceId: 'spider',
      hatId: 'broken-halo',
      outfitId: 'ribcage',
    };
    this.remotePlayer = createPlayer(this.arena, 'p2', this.peerLoadout);
    this.remotePlayer.x = this.arena.spawnP2.x - 240;
    this.remotePlayer.y = this.arena.spawnP2.y;
    this.localPlayer.x = this.arena.spawnP1.x + 220;
    this.localPlayer.y = this.arena.spawnP1.y;

    if (preview === 'pvp') {
      this.matchState.phase = 'live';
      this.matchState.p1Wins = 1;
      this.matchState.p2Wins = 1;
      this.matchState.roundNumber = 3;
      this.matchState.countdownStep = 0;
      this.matchState.p1Cards = ['split-shot', 'double-dash'];
      this.matchState.p2Cards = ['cryo-rounds', 'vampire-rounds'];
    } else if (preview === 'matchpoint') {
      this.matchState.phase = 'live';
      this.matchState.p1Wins = 2;
      this.matchState.p2Wins = 1;
      this.matchState.roundNumber = 4;
      this.matchState.countdownStep = 0;
      this.matchState.pipPulsePlayerId = 'p1';
      this.matchState.p1Cards = ['ricochet-master', 'double-dash', 'titan-plating'];
      this.matchState.p2Cards = ['cryo-rounds', 'aegis-bubble'];
      this.pingMs = 34;
    } else if (preview === 'countdown') {
      this.matchState.phase = 'countdown';
      this.matchState.p1Wins = 2;
      this.matchState.p2Wins = 1;
      this.matchState.roundNumber = 4;
      this.matchState.countdownStep = 2;
      this.matchState.phaseTimer = 99;
    } else if (preview === 'round_end') {
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 2;
      this.matchState.p1Wins = 1;
      this.matchState.p2Wins = 0;
      this.remotePlayer.alive = false;
      registerRoundWin(this.matchState, 'p1', this.remotePlayer.x, this.remotePlayer.y);
      this.matchState.phaseTimer = 99;
      this.effects.spawnRoundShockwave(this.remotePlayer.x, this.remotePlayer.y, '#22d3ee');
    } else if (preview === 'victory') {
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 4;
      this.matchState.p1Wins = 2;
      this.matchState.p2Wins = 1;
      this.remotePlayer.alive = false;
      registerRoundWin(this.matchState, 'p1', this.remotePlayer.x, this.remotePlayer.y);
      this.effects.spawnVictoryConfetti(this.localPlayer.x + 20, this.localPlayer.y - 60, '#f5f6fa');
    } else if (preview === 'defeat') {
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 4;
      this.matchState.p1Wins = 1;
      this.matchState.p2Wins = 2;
      this.localPlayer.alive = false;
      registerRoundWin(this.matchState, 'p2', this.localPlayer.x, this.localPlayer.y);
    } else if (preview === 'close') {
      // Close-quarters duel framing preview (verifies ~1.40x auto-zoom & midpoint tracking)
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 3;
      this.matchState.p1Wins = 2;
      this.matchState.p2Wins = 2;
      this.localPlayer.x = 710;
      this.localPlayer.y = 438;
      this.localPlayer.weaponId = 'heavy';
      this.localPlayer.ammo = 4;
      this.localPlayer.aimAngle = -0.05;
      this.remotePlayer.x = 890;
      this.remotePlayer.y = 438;
      this.remotePlayer.weaponId = 'light';
      this.remotePlayer.ammo = 6;
      this.remotePlayer.aimAngle = Math.PI + 0.05;
      const target = computeCameraTarget(
        WORLD_WIDTH,
        WORLD_HEIGHT,
        this.cssWidth,
        this.cssHeight,
        false,
        this.localPlayer,
        this.remotePlayer,
        this.input.getMouseWorld(),
        null,
        this.bots
      );
      this.camera = { ...target };
      this.updateViewportTransform();
    } else if (preview === 'weapons') {
      // Showcase all 15 weapons arranged cleanly across the arena pedestals for visual inspection
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 1;
      this.localPlayer.x = 180;
      this.localPlayer.y = 780;
      this.localPlayer.weaponId = 'railgun';
      this.localPlayer.ammo = 2;
      this.localPlayer.railgunCharge = 0.22;
      this.remotePlayer.x = 1390;
      this.remotePlayer.y = 780;
      this.remotePlayer.weaponId = 'sawblade';
      this.remotePlayer.ammo = 5;
      this.pedestals = WEAPON_LIST.map((wId, idx) => {
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        return {
          id: `preview_ped_${wId}`,
          x: 240 + col * 280,
          y: 280 + row * 210,
          weaponId: wId,
          available: true,
          respawnTimer: 0,
          respawnDuration: PEDESTAL_RESPAWN_TIME,
          pulsePhase: idx * 0.45,
        };
      });
      // Also showcase live projectiles: spinning sawblade, boomerang chakram, vortex orb, harpoon bolt
      this.projectiles.push(
        createProjectile({
          ownerId: 'p1',
          weaponId: 'sawblade',
          x: 520,
          y: 160,
          vx: 0,
          vy: 0,
          damage: 54,
          radius: 10,
          knockback: 310,
          color: WEAPONS.sawblade.accent,
          isSawblade: true,
        }),
        createProjectile({
          ownerId: 'p1',
          weaponId: 'boomerang',
          x: 700,
          y: 160,
          vx: 0,
          vy: 0,
          damage: 46,
          radius: 10,
          knockback: 290,
          color: WEAPONS.boomerang.accent,
          boomerangOwner: 'p1',
        }),
        createProjectile({
          ownerId: 'p1',
          weaponId: 'vortex',
          x: 900,
          y: 160,
          vx: 0,
          vy: 0,
          damage: 62,
          radius: 12,
          knockback: 480,
          color: WEAPONS.vortex.accent,
          isVortexOrb: true,
        })
      );
      this.beamEffects.push({
        kind: 'laser',
        points: [
          { x: 1020, y: 120 },
          { x: 1180, y: 195 },
          { x: 1340, y: 120 },
        ],
        color: WEAPONS.laser.accent,
        width: 3,
        age: 0,
        life: 99,
      });
      this.camera = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5, zoom: 1.0 };
      this.updateViewportTransform();
    } else if (preview === 'rounds') {
      this.localLoadout = {
        colorId: 'electric-cyan',
        faceId: 'glitch-led',
        hatId: 'mini-ufo',
        outfitId: 'tesla-coils',
      };
      applyPlayerLoadout(this.localPlayer, this.localLoadout);
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 2;
      this.matchState.p1Wins = 1;
      this.matchState.p2Wins = 0;
      this.matchState.p1Cards = ['ricochet-master', 'aegis-bubble'];
      this.matchState.p2Cards = ['heavy-slug'];
      applyPlayerCardStats(this.localPlayer, this.matchState.p1Cards, true);
      applyPlayerCardStats(this.remotePlayer, this.matchState.p2Cards, true);
      this.localPlayer.weaponId = 'heavy';
      this.localPlayer.ammo = 4;
      this.localPlayer.hp = 82;
      this.localPlayer.aegisReady = true;
      this.localPlayer.aimAngle = -0.18;
      this.localPlayer.chaosSurgeKind = 'speed';
      this.localPlayer.chaosSurgeTimer = 1.8;
      this.remotePlayer.weaponId = 'light';
      this.remotePlayer.ammo = 6;
      this.remotePlayer.hp = 64;
      this.remotePlayer.blockCooldownTimer = 1.4;
      this.remotePlayer.aimAngle = Math.PI + 0.14;
      this.zones.push(
        createZoneEffect({
          kind: 'vortex',
          ownerId: 'p1',
          x: (this.localPlayer.x + this.remotePlayer.x) * 0.5 + 40,
          y: this.localPlayer.y - 35,
          radius: GRAVITY_SHOT_RADIUS,
          life: 99,
          color: '#d946ef',
        })
      );
      this.projectiles.push(
        createProjectile({
          ownerId: 'p1',
          weaponId: 'heavy',
          x: (this.localPlayer.x + this.remotePlayer.x) * 0.5 - 90,
          y: this.localPlayer.y - 10,
          vx: 1120,
          vy: -40,
          damage: 45,
          radius: 8.2,
          knockback: 260,
          color: '#facc15',
          isGoldenFinale: true,
        })
      );
    } else if (preview === 'draft' || preview === 'draft_spectator') {
      this.draftSpectatorPreview = preview === 'draft_spectator';
      this.matchState.phase = 'live';
      this.matchState.roundNumber = 2;
      this.matchState.p1Wins = 1;
      this.matchState.p2Wins = 0;
      this.matchState.p1Cards = ['ricochet-master', 'aegis-bubble'];
      this.matchState.p2Cards = ['double-dash'];
      startDraftPhase(this.matchState, preview === 'draft_spectator' ? 'p2' : 'p1', [
        'explosive-tips',
        'heavy-slug',
        'ricochet-master',
      ]);
      this.matchState.draftHoveredIndex = 1;
    } else if (preview === 'online_lobby') {
      this.setMode('title');
      this.netRole = 'host';
      this.roomCode = 'X7K9';
      this.matchType = 'pvp';
      this.hostMatchType = 'pvp';
      this.hostDraftTarget = 'winner';
      this.pingMs = 42;
      this.onlineLobbyActive = true;
      this.peerLoadout = { ...DEFAULT_P2_LOADOUT };
    }
    this.emitHudIfChanged(true);
  }

  public restartMatch(): void {
    this.sound.unlock();
    const nextMapId = this.autoRotate ? pickNextMapId(this.currentMapId, true) : this.currentMapId;
    if (this.netRole === 'host' && this.net.isConnected()) {
      this.net.send({ type: 'reset_match', mapId: nextMapId });
    }
    this.startMatch(this.matchType, this.netRole, nextMapId);
  }

  public returnToTitle(): void {
    this.net.disconnect();
    this.netRole = 'offline';
    this.roomCode = '';
    this.pingMs = null;
    this.onlineLobbyActive = false;
    this.peerDisconnectedNotice = false;
    this.matchType = 'solo';
    this.matchState = createInitialMatchState(false, false);
    this.pendingNextMapId = null;
    this.remotePlayer = null;
    this.remoteTarget = null;
    this.loadMapInternal(this.currentMapId, true);
    this.setMode('title');
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    document.body.dataset.state = mode;
    this.input.clearAll();
    if (mode !== 'playing') {
      this.sound.clearFlybyVoices();
      this.sound.setSlowMotion(1);
    }
    if (mode === 'playing') this.canvas?.focus?.();
    this.emitHudIfChanged(true);
  }

  public resume(): void {
    this.sound.unlock();
    if (this.mode === 'paused') this.setMode('playing');
  }

  public togglePause(): void {
    if (this.mode === 'playing') this.setMode('paused');
    else if (this.mode === 'paused') this.setMode('playing');
  }

  public toggleMute(): void {
    this.sound.unlock();
    this.sound.toggleMute();
    this.emitHudIfChanged(true);
  }

  public setVolume(volume: number): void {
    this.sound.unlock();
    this.sound.setVolume(volume);
    this.emitHudIfChanged(true);
  }

  public playUiHover(): void {
    this.sound.unlock();
    this.sound.playUiHover();
  }

  public playUiClick(): void {
    this.sound.unlock();
    this.sound.playUiClick();
  }

  // --- Network Message Handling ---

  private handleNetMessage(msg: NetMessage): void {
    switch (msg.type) {
      case 'ping':
      case 'pong':
        // Handled directly inside PeerNetManager heartbeat
        break;

      case 'hello':
        this.matchType = msg.matchType;
        this.hostMatchType = msg.matchType === 'pvp' ? 'pvp' : 'coop';
        this.autoRotate = msg.autoRotate;
        if (msg.draftTarget) {
          this.hostDraftTarget = msg.draftTarget;
          this.matchState.draftTarget = msg.draftTarget;
        }
        if (msg.loadout) {
          this.peerLoadout = sanitizeLoadout(msg.loadout, DEFAULT_P1_LOADOUT);
        }
        if (msg.inLobby) {
          this.onlineLobbyActive = true;
          this.loadMapInternal(msg.mapId, msg.matchType !== 'pvp');
          this.setMode('title');
        } else {
          this.onlineLobbyActive = false;
          this.startMatch(msg.matchType, 'client', msg.mapId);
        }
        break;

      case 'lobby_settings':
        this.matchType = msg.matchType;
        this.hostMatchType = msg.matchType === 'pvp' ? 'pvp' : 'coop';
        this.autoRotate = msg.autoRotate;
        this.hostDraftTarget = msg.draftTarget;
        this.matchState.draftTarget = msg.draftTarget;
        this.currentMapId = msg.mapId;
        this.loadMapInternal(msg.mapId, msg.matchType !== 'pvp');
        this.emitHudIfChanged(true);
        break;

      case 'start_match':
        this.onlineLobbyActive = false;
        this.peerDisconnectedNotice = false;
        this.matchType = msg.matchType;
        this.hostMatchType = msg.matchType === 'pvp' ? 'pvp' : 'coop';
        this.autoRotate = msg.autoRotate;
        this.hostDraftTarget = msg.draftTarget;
        this.matchState.draftTarget = msg.draftTarget;
        this.startMatch(msg.matchType, this.netRole, msg.mapId);
        break;

      case 'loadout': {
        const clean = sanitizeLoadout(
          msg.loadout,
          msg.playerId === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT
        );
        this.peerLoadout = clean;
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          applyPlayerLoadout(this.remotePlayer, clean);
        }
        this.emitHudIfChanged(true);
        break;
      }

      case 'match_type':
        this.matchType = msg.matchType;
        this.startMatch(msg.matchType, this.netRole, this.currentMapId);
        break;

      case 'map_change':
        this.autoRotate = msg.autoRotate;
        if (msg.restart) {
          this.startMatch(this.matchType, this.netRole, msg.mapId);
        } else {
          this.loadMapInternal(msg.mapId, this.matchType !== 'pvp');
          this.emitHudIfChanged(true);
        }
        break;

      case 'reset_match':
        this.startMatch(this.matchType, this.netRole, msg.mapId);
        break;

      case 'player_state':
        if (this.remotePlayer && msg.id === this.remotePlayer.id) {
          if (msg.seq !== undefined && msg.seq <= this.lastRemoteSeq) break;
          if (msg.seq !== undefined) this.lastRemoteSeq = msg.seq;
          this.remoteTarget = {
            x: msg.x,
            y: msg.y,
            vx: msg.vx,
            vy: msg.vy,
            aimAngle: msg.aimAngle,
            facing: msg.facing,
            grounded: msg.grounded,
            dashing: msg.dashing,
            hp: msg.hp,
            alive: msg.alive,
            weaponId: msg.weaponId,
            ammo: msg.ammo,
            reloading: msg.reloading,
            kills: msg.kills,
            deaths: msg.deaths,
            dashCooldownRatio: msg.dashCooldownRatio,
            blocking: Boolean(msg.blocking),
            blockCooldownRatio: msg.blockCooldownRatio ?? 1,
            empowered: Boolean(msg.empowered),
            slowed: Boolean(msg.slowed),
            poisoned: Boolean(msg.poisoned),
            aegisReady: Boolean(msg.aegisReady),
            cloaked: Boolean(msg.cloaked),
            chaosSurgeKind: msg.chaosSurgeKind ?? null,
            lastReceivedAt: performance.now(),
          };
          this.remotePlayer.blockTimer = msg.blocking ? Math.max(this.remotePlayer.blockTimer, 0.12) : 0;
          this.remotePlayer.empowered = Boolean(msg.empowered);
          this.remotePlayer.slowTimer = msg.slowed ? 0.15 : 0;
          this.remotePlayer.poisonTimer = msg.poisoned ? 0.15 : 0;
          this.remotePlayer.aegisReady = Boolean(msg.aegisReady);
          this.remotePlayer.cloakTimer = msg.cloaked ? 0.15 : 0;
          this.remotePlayer.chaosSurgeKind = msg.chaosSurgeKind ?? null;
          if (msg.loadout) {
            const clean = sanitizeLoadout(
              msg.loadout,
              this.remotePlayer.id === 'p2' ? DEFAULT_P2_LOADOUT : DEFAULT_P1_LOADOUT
            );
            this.peerLoadout = clean;
            applyPlayerLoadout(this.remotePlayer, clean);
          }
          this.emitHudIfChanged(false);
        }
        break;

      case 'shoot': {
        const def = WEAPONS[msg.weaponId];
        this.effects.spawnTracer(
          msg.x1,
          msg.y1,
          msg.x2,
          msg.y2,
          def.tracerWidth,
          def.accent,
          def.tracerLife,
          msg.cx,
          msg.cy
        );
        if (msg.extraSegments) {
          for (const seg of msg.extraSegments) {
            this.effects.spawnTracer(seg.x1, seg.y1, seg.x2, seg.y2, def.tracerWidth, def.accent, def.tracerLife, seg.cx, seg.cy);
          }
        }
        if (msg.ricochetPoint) {
          this.effects.spawnRicochetSparks(
            msg.ricochetPoint.x,
            msg.ricochetPoint.y,
            msg.ricochetPoint.normalX,
            msg.ricochetPoint.normalY
          );
          this.sound.playRicochetPing(msg.ricochetPoint.x, msg.ricochetPoint.y);
        }
        this.effects.spawnLightPulse(msg.x1, msg.y1, def.id === 'heavy' ? 140 : 95, def.accent, 0.12, 0.24);
        if (msg.hitSurface) {
          this.effects.spawnHitSparks(msg.x2, msg.y2, msg.hitNormalX, msg.hitNormalY, def.accent, 6);
          this.effects.spawnLightPulse(msg.x2, msg.y2, 65, def.accent, 0.1, 0.18);
        }
        if (this.remotePlayer && msg.id === this.remotePlayer.id) {
          this.remotePlayer.muzzleFlashTimer = 0.04;
          this.remotePlayer.muzzleFlashX = msg.x1;
          this.remotePlayer.muzzleFlashY = msg.y1;
          this.remotePlayer.muzzleFlashAngle = msg.angle;
          this.remotePlayer.aimRecoilKick = 1;
          kickWeaponSpring(this.remotePlayer, def.id === 'heavy' ? 1.55 : def.id === 'light' ? 0.8 : 0.45);
          const bx = this.remotePlayer.x + this.remotePlayer.w * 0.5 + Math.cos(msg.angle) * 12;
          const by = this.remotePlayer.y + this.remotePlayer.h * 0.44 + Math.sin(msg.angle) * 12;
          this.effects.spawnShellCasing(
            bx,
            by,
            msg.angle,
            this.remotePlayer.facing,
            msg.parentVx ?? this.remotePlayer.vx,
            msg.parentVy ?? this.remotePlayer.vy,
            def.id,
            def.accent
          );
        }
        if (def.id === 'heavy') {
          this.effects.applyRadialImpulse(msg.x1, msg.y1, 165, 290);
        }
        this.sound.playShoot(msg.weaponId, 0.72, msg.x1, msg.y1);
        break;
      }

      case 'damage_player':
        if (msg.targetId === this.localPlayer.id && this.localPlayer.alive) {
          this.applyDamageToLocalPlayer(msg.damage, msg.dirX, msg.dirY, msg.knockback, msg.attackerId);
        } else if (this.remotePlayer && msg.targetId === this.remotePlayer.id) {
          this.remotePlayer.hitFlashTimer = 0.07;
        }
        break;

      case 'bot_damage':
        if (this.netRole === 'host') {
          this.applyDamageToBot(msg.botId, msg.attackerId, msg.damage, msg.dirX, msg.dirY, msg.knockback);
        }
        break;

      case 'pickup': {
        const ped = this.pedestals.find((p) => p.id === msg.pedestalId);
        if (ped && ped.available) {
          ped.available = false;
          ped.respawnTimer = ped.respawnDuration;
          this.effects.spawnPickupBurst(ped.x, ped.y - 22, WEAPONS[ped.weaponId].accent);
        }
        break;
      }

      case 'pickup_request': {
        // Host authoritatively validates pedestal availability and confirms weapon pickup
        if (this.netRole !== 'host') break;
        const ped = this.pedestals.find((p) => p.id === msg.pedestalId);
        if (ped && ped.available) {
          const weaponId = ped.weaponId;
          ped.available = false;
          ped.respawnTimer = ped.respawnDuration;
          this.effects.spawnPickupBurst(ped.x, ped.y - 22, WEAPONS[weaponId].accent);
          this.net.send({
            type: 'pickup_confirm',
            pedestalId: ped.id,
            playerId: msg.playerId,
            weaponId,
            respawnTimer: ped.respawnTimer,
          });
        }
        break;
      }

      case 'pickup_confirm': {
        const ped = this.pedestals.find((p) => p.id === msg.pedestalId);
        if (ped) {
          if (ped.available) {
            this.effects.spawnPickupBurst(ped.x, ped.y - 22, WEAPONS[msg.weaponId].accent);
          }
          ped.available = false;
          ped.respawnTimer = msg.respawnTimer;
        }
        if (msg.playerId === this.localPlayer.id && this.localPlayer.alive) {
          this.applyLocalWeaponEquip(msg.weaponId);
        }
        break;
      }

      case 'projectiles_sync': {
        if (this.netRole !== 'client') break;
        for (const sp of msg.projectiles) {
          // Match by weapon/owner/nearest active projectile for smooth internet trajectory correction
          let best: Projectile | null = null;
          let bestDist = 140;
          for (let i = 0; i < this.projectiles.length; i++) {
            const localP = this.projectiles[i];
            if (localP.weaponId !== sp.weaponId || localP.ownerId !== sp.ownerId) continue;
            const d = Math.hypot(localP.x - sp.x, localP.y - sp.y);
            if (d < bestDist) {
              bestDist = d;
              best = localP;
            }
          }
          if (best) {
            best.x += (sp.x - best.x) * 0.42;
            best.y += (sp.y - best.y) * 0.42;
            best.vx = sp.vx;
            best.vy = sp.vy;
            if (sp.boomerangPhase) best.boomerangPhase = sp.boomerangPhase;
          }
        }
        break;
      }

      case 'reload': {
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          const def = WEAPONS[msg.weaponId];
          this.effects.spawnEjectedMag(
            this.remotePlayer.x + this.remotePlayer.w * 0.5,
            this.remotePlayer.y + this.remotePlayer.h * 0.48,
            def.magWidth,
            def.magHeight,
            this.remotePlayer.facing,
            def.accent,
            this.remotePlayer.vx,
            this.remotePlayer.vy
          );
        }
        break;
      }

      case 'dash': {
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          this.effects.spawnGhost(this.remotePlayer, 0.25);
          this.effects.spawnDashBurst(msg.x, msg.y, msg.dirX, msg.dirY, this.remotePlayer.color);
          this.effects.applyRadialImpulse(msg.x, msg.y, 120, 210);
        }
        break;
      }

      case 'bots_sync':
        if (this.netRole === 'client') {
          for (const sb of msg.bots) {
            const b = this.bots.find((x) => x.id === sb.id);
            if (!b) continue;
            if (b.alive && !sb.alive) {
              this.effects.spawnKillBurst(b.x + b.w * 0.5, b.y + b.h * 0.5, '#fb7185');
              this.effects.spawnBodyShatter(b.x, b.y, b.w, b.h, '#fb7185', b.vx, b.vy, Math.sign(sb.vx || 1), -0.25, 360);
              this.sound.playKill(b.x + b.w * 0.5, b.y + b.h * 0.5);
            }
            b.x = damp(b.x, sb.x, 20, 1 / 25);
            b.y = damp(b.y, sb.y, 20, 1 / 25);
            b.vx = sb.vx;
            b.vy = sb.vy;
            b.hp = sb.hp;
            b.alive = sb.alive;
            b.respawnTimer = sb.respawnTimer;
            b.hitFlashTimer = sb.hitFlashTimer;
            b.patrolDir = sb.patrolDir;
          }
        }
        break;

      case 'pedestals_sync':
        if (this.netRole === 'client') {
          for (const sp of msg.pedestals) {
            const p = this.pedestals.find((x) => x.id === sp.id);
            if (p) {
              p.weaponId = sp.weaponId;
              p.available = sp.available;
              p.respawnTimer = sp.respawnTimer;
            }
          }
        }
        break;

      case 'gimmick_hit':
        if (this.netRole === 'host') {
          const ev = applyGimmickBulletHit(
            this.gimmicks,
            msg.kind,
            msg.id,
            msg.damage,
            msg.dirX,
            msg.dirY,
            msg.hitX,
            msg.hitY,
            msg.impulse
          );
          if (ev) this.dispatchGimmickEvent(ev);
        }
        break;

      case 'gimmick_event':
        if (msg.kind === 'barrel_explode') {
          this.effects.spawnExplosionBurst(msg.x, msg.y, 195);
          this.effects.applyRadialImpulse(msg.x, msg.y, 290, 680);
          this.sound.playExplosion(msg.x, msg.y);
          this.addShake(0.65, 0, -1);
        } else if (msg.kind === 'block_shatter') {
          this.effects.spawnDebrisBurst(msg.x, msg.y, 28, 120, msg.color ?? '#D49A3A', 18);
          this.sound.playBlockShatter(msg.x, msg.y);
        } else if (msg.kind === 'portal_warp') {
          this.effects.spawnPortalBurst(msg.x, msg.y, msg.color ?? '#D63384');
          this.sound.playPortalWarp(msg.x, msg.y);
        } else if (msg.kind === 'jump_pad') {
          this.effects.spawnShockwaveRing(msg.x, msg.y, '#00D4FF', 34, 0.24);
          this.sound.playJumpPad(msg.x, msg.y);
        }
        break;

      case 'gimmicks_sync':
        if (this.netRole === 'client') {
          applyGimmicksSync(this.gimmicks, msg.payload);
        }
        break;

      case 'player_eliminated':
        if (this.netRole === 'host' && canRegisterElimination(this.matchState)) {
          if (this.remotePlayer && msg.victimId === this.remotePlayer.id) {
            this.remotePlayer.alive = false;
            this.remotePlayer.deadEyesTimer = 0.16;
            this.pendingShatters.push({
              timer: 0.16,
              player: this.remotePlayer,
              dirX: msg.dirX ?? 0,
              dirY: msg.dirY ?? -0.4,
              knockback: 440,
            });
          }
          this.resolvePvpElimination(msg.victimId, msg.x, msg.y);
        }
        break;

      case 'round_end':
        if (this.netRole === 'client') {
          applyRemoteRoundEnd(this.matchState, msg);
          this.triggerRoundEndVisuals(msg.winnerId, msg.elimX, msg.elimY, msg.isMatchOver);
          this.emitHudIfChanged(true);
        }
        break;

      case 'round_wipe':
        if (this.netRole === 'client') {
          this.pendingNextMapId = msg.nextMapId;
          startWipeForNextRound(this.matchState, msg.roundNumber, msg.p1Wins, msg.p2Wins);
          this.sound.playScreenWipe();
          this.emitHudIfChanged(true);
        }
        break;

      case 'countdown_sync':
        if (this.netRole === 'client') {
          this.matchState.roundNumber = msg.roundNumber;
          this.matchState.countdownStep = msg.step;
          this.matchState.phase = 'countdown';
          this.sound.playCountdownTick(msg.step === 0);
          this.emitHudIfChanged(true);
        }
        break;

      case 'rematch_request':
        if (this.netRole === 'host') {
          this.matchState.rematchRequestedByPeer = true;
          this.emitHudIfChanged(true);
        }
        break;

      case 'rematch':
        if (this.netRole === 'client') {
          this.pendingNextMapId = msg.mapId;
          resetStateForRematch(this.matchState);
          this.localPlayer.cards = [];
          if (this.remotePlayer) this.remotePlayer.cards = [];
          this.sound.playScreenWipe();
          this.emitHudIfChanged(true);
        }
        break;

      case 'draft_target':
        if (this.netRole === 'client') {
          this.matchState.draftTarget = msg.target;
          this.emitHudIfChanged(true);
        }
        break;

      case 'draft_start':
        if (this.netRole === 'client') {
          this.matchState.draftTarget = msg.draftTarget;
          startDraftPhase(this.matchState, msg.pickerId, msg.choices);
          this.emitHudIfChanged(true);
        }
        break;

      case 'draft_hover':
        if (this.matchState.phase === 'draft') {
          setDraftHover(this.matchState, msg.index);
          if (msg.index !== null) this.sound.playCardHover();
          this.emitHudIfChanged(true);
        }
        break;

      case 'draft_pick':
        if (confirmDraftPick(this.matchState, msg.pickerId, msg.index, msg.cardId)) {
          this.sound.playCardPick();
          const targetPlayer =
            this.localPlayer.id === msg.pickerId
              ? this.localPlayer
              : this.remotePlayer && this.remotePlayer.id === msg.pickerId
                ? this.remotePlayer
                : null;
          if (targetPlayer) {
            const cards = msg.pickerId === 'p1' ? this.matchState.p1Cards : this.matchState.p2Cards;
            applyPlayerCardStats(targetPlayer, cards, true);
          }
          this.emitHudIfChanged(true);
        }
        break;

      case 'block':
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          this.remotePlayer.blockTimer = BLOCK_DURATION;
          this.remotePlayer.eyeWidenTimer = 0.25;
          this.sound.playBlock(msg.x, msg.y);
          this.effects.spawnShockwaveRing(
            msg.x,
            msg.y,
            this.remotePlayer.color,
            BLOCK_RADIUS + 14,
            0.28
          );
          deflectProjectilesInRadius(
            this.projectiles,
            this.remotePlayer,
            BLOCK_RADIUS,
            `net_${msg.playerId}_${Date.now()}`
          );
        }
        break;

      case 'zone_spawn':
        this.zones.push(
          createZoneEffect({
            kind: msg.kind,
            ownerId: msg.ownerId,
            x: msg.x,
            y: msg.y,
            radius: msg.radius,
            life: msg.life,
            color: msg.color,
          })
        );
        if (msg.kind === 'vortex') this.sound.playVortex(msg.x, msg.y);
        break;

      case 'projectile_spawn':
        this.projectiles.push(createProjectile(msg));
        if (!msg.isRadarBolt) {
          this.sound.playShoot(msg.weaponId, 0.65, msg.x, msg.y);
          this.effects.spawnLightPulse(msg.x, msg.y, 110, msg.color, 0.11, 0.2);
        }
        break;

      case 'beam_fire':
        this.beamEffects.push({
          kind: msg.kind,
          points: msg.points,
          color: msg.color,
          width: msg.width,
          age: 0,
          life: msg.life,
        });
        if (msg.kind !== 'harpoon_tether') {
          const origin = msg.points[0];
          this.sound.playShoot(msg.weaponId, 0.68, origin?.x, origin?.y);
        }
        break;

      case 'phoenix_revive':
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          this.remotePlayer.hp = msg.hp;
          this.remotePlayer.alive = true;
          this.effects.spawnExplosionBurst(msg.x, msg.y, 120);
          this.effects.spawnShockwaveRing(msg.x, msg.y, '#fbbf24', 120, 0.42);
          this.sound.playPhoenixRevive(msg.x, msg.y);
        }
        break;

      case 'status_apply':
        if (msg.targetId === this.localPlayer.id && this.localPlayer.alive) {
          if (msg.poisonStacks) {
            this.localPlayer.poisonTimer = POISON_DURATION;
            this.localPlayer.poisonDps = 10 * msg.poisonStacks;
            this.localPlayer.poisonAttackerId = msg.attackerId;
          }
          if (msg.frostStacks) {
            this.localPlayer.slowTimer = FROST_SLOW_DURATION;
          }
        }
        break;

      case 'aegis_break':
        this.effects.spawnShockwaveRing(msg.x, msg.y, '#f59e0b', 64, 0.32);
        this.effects.spawnHitSparks(msg.x, msg.y, 0, -1, '#fde68a', 12);
        this.sound.playBlockDeflect(msg.x, msg.y);
        if (this.remotePlayer && msg.playerId === this.remotePlayer.id) {
          this.remotePlayer.aegisReady = false;
        }
        break;

      case 'blink_dash':
        this.effects.spawnPortalBurst(msg.x1, msg.y1, '#d946ef');
        this.effects.spawnPortalBurst(msg.x2, msg.y2, '#22d3ee');
        this.sound.playPortalWarp(msg.x2, msg.y2);
        break;
    }
  }

  private resolvePvpElimination(victimId: 'p1' | 'p2', elimX: number, elimY: number): void {
    const winnerId: 'p1' | 'p2' = victimId === 'p1' ? 'p2' : 'p1';
    if (!registerRoundWin(this.matchState, winnerId, elimX, elimY)) return;

    const isMatchOver = this.matchState.phase === 'match_over';
    if (this.net.isConnected()) {
      this.net.send({
        type: 'round_end',
        roundNumber: this.matchState.roundNumber,
        winnerId,
        p1Wins: this.matchState.p1Wins,
        p2Wins: this.matchState.p2Wins,
        elimX,
        elimY,
        isMatchOver,
      });
    }

    this.triggerRoundEndVisuals(winnerId, elimX, elimY, isMatchOver);
    this.emitHudIfChanged(true);
  }

  private triggerRoundEndVisuals(
    winnerId: 'p1' | 'p2',
    elimX: number,
    elimY: number,
    isMatchOver: boolean
  ): void {
    const loserColor = winnerId === 'p1' ? '#22d3ee' : '#f5f6fa';
    const winnerColor = winnerId === 'p1' ? '#f5f6fa' : '#22d3ee';
    const isLocalWinner = this.localPlayer.id === winnerId;

    this.effects.spawnRoundShockwave(elimX, elimY, loserColor);
    this.effects.applyRadialImpulse(elimX, elimY, 260, 520);
    this.addShake(isMatchOver ? 0.65 : 0.45, 0, -1);

    if (isMatchOver) {
      if (isLocalWinner) {
        const wx = this.localPlayer.x + this.localPlayer.w * 0.5;
        const wy = this.localPlayer.y + this.localPlayer.h * 0.5;
        this.effects.spawnVictoryConfetti(wx, wy, winnerColor);
        this.sound.playVictoryChord();
        this.confettiTimer = 1.6;
      } else {
        this.sound.playDefeatDrop();
      }
      this.input.clearAll();
    } else {
      if (isLocalWinner) {
        this.sound.playRoundWinChime();
      } else {
        this.sound.playRoundLoseTone();
      }
    }
  }

  // --- Combat, Pedestals, Reload & Bot Simulation ---

  private updatePedestals(dt: number): void {
    const px = this.localPlayer.x + this.localPlayer.w * 0.5;
    const py = this.localPlayer.y + this.localPlayer.h * 0.5;
    let closestId: string | null = null;
    let closestDist = PEDESTAL_PICKUP_RADIUS;

    for (let i = 0; i < this.pedestals.length; i++) {
      const ped = this.pedestals[i];
      if (!ped.available) {
        ped.respawnTimer = Math.max(0, ped.respawnTimer - dt);
        if (ped.respawnTimer === 0 && this.netRole !== 'client') {
          ped.weaponId = pickRandomWeaponId(Math.random, ped.weaponId);
          ped.available = true;
          this.effects.spawnPickupBurst(ped.x, ped.y - 22, WEAPONS[ped.weaponId].accent);
          if (this.netRole === 'host' && this.net.isConnected()) {
            this.net.send({
              type: 'pedestals_sync',
              pedestals: this.pedestals.map((p) => ({
                id: p.id,
                weaponId: p.weaponId,
                available: p.available,
                respawnTimer: p.respawnTimer,
              })),
            });
          }
        }
        continue;
      }

      if (this.localPlayer.alive) {
        const d = Math.hypot(px - ped.x, py - (ped.y - 20));
        if (d < closestDist) {
          closestDist = d;
          closestId = ped.id;
        }
      }
    }

    this.localPlayer.nearbyPedestalId = closestId;
  }

  private getEffectiveMagSize(player: PlayerState): number {
    const def = getWeaponDef(player.weaponId);
    if (!def) return 0;
    const stats = computeCardStats(player.cards);
    return Math.max(1, Math.round(def.magSize * stats.magCapacityMult));
  }

  private applyLocalWeaponEquip(weaponId: WeaponId): void {
    const def = WEAPONS[weaponId];
    const stats = computeCardStats(this.localPlayer.cards);
    this.localPlayer.weaponId = weaponId;
    this.localPlayer.ammo = Math.max(1, Math.round(def.magSize * stats.magCapacityMult));
    this.localPlayer.reloading = false;
    this.localPlayer.reloadTimer = 0;
    this.localPlayer.fireCooldownTimer = 0.08;
    this.localPlayer.railgunCharge = 0;
    this.localPlayer.minigunSpin = 0;
    this.localPlayer.burstShotsLeft = 0;
    this.localPlayer.burstTimer = 0;
    this.localPlayer.nearbyPedestalId = null;

    if (stats.hotSwapStacks > 0) {
      this.localPlayer.hotSwapTimer = HOT_SWAP_DURATION;
      this.effects.spawnShockwaveRing(
        this.localPlayer.x + this.localPlayer.w * 0.5,
        this.localPlayer.y + this.localPlayer.h * 0.5,
        '#f59e0b',
        56,
        0.25
      );
    }
    this.emitHudIfChanged(true);
  }

  private tryPickupWeapon(): void {
    const pedId = this.localPlayer.nearbyPedestalId;
    if (!pedId || !this.localPlayer.alive) return;
    const ped = this.pedestals.find((p) => p.id === pedId);
    if (!ped || !ped.available) return;

    const def = WEAPONS[ped.weaponId];
    // Client sends authoritative pickup request to Host with optimistic visual feedback
    if (this.netRole === 'client' && this.net.isConnected()) {
      this.applyLocalWeaponEquip(ped.weaponId);
      ped.available = false;
      ped.respawnTimer = ped.respawnDuration;
      this.effects.spawnPickupBurst(ped.x, ped.y - 22, def.accent);
      this.sound.playPickup(ped.x, ped.y - 22);
      this.net.send({
        type: 'pickup_request',
        pedestalId: ped.id,
        playerId: this.localPlayer.id,
      });
      return;
    }

    this.applyLocalWeaponEquip(ped.weaponId);
    ped.available = false;
    ped.respawnTimer = ped.respawnDuration;

    this.effects.spawnPickupBurst(ped.x, ped.y - 22, def.accent);
    this.sound.playPickup(ped.x, ped.y - 22);

    if (this.net.isConnected()) {
      this.net.send({
        type: 'pickup_confirm',
        pedestalId: ped.id,
        playerId: this.localPlayer.id,
        weaponId: ped.weaponId,
        respawnTimer: ped.respawnTimer,
      });
    }
  }

  private startReload(): void {
    const p = this.localPlayer;
    const def = getWeaponDef(p.weaponId);
    if (!def || p.reloading || !p.alive) return;
    const magSize = this.getEffectiveMagSize(p);
    if (p.ammo >= magSize) return;

    const stats = computeCardStats(p.cards);
    const reloadDur = Math.max(0.18, def.reloadTime * stats.reloadMult);

    p.reloading = true;
    p.reloadDuration = reloadDur;
    p.reloadTimer = reloadDur;
    p.reloadStageTwoPlayed = false;
    p.railgunCharge = 0;
    p.minigunSpin = 0;
    p.burstShotsLeft = 0;
    p.burstTimer = 0;

    const cx = p.x + p.w * 0.5 + Math.cos(p.aimAngle) * 14;
    const cy = p.y + p.h * 0.44 + Math.sin(p.aimAngle) * 14;
    this.effects.spawnEjectedMag(cx, cy, def.magWidth, def.magHeight, p.facing, def.accent, p.vx, p.vy);
    this.sound.playReloadEject(cx, cy);

    // Sleight of Hand emits a mini shockwave on reload
    if (stats.reloadShockwaveStacks > 0) {
      const pcx = p.x + p.w * 0.5;
      const pcy = p.y + p.h * 0.5;
      this.effects.spawnShockwaveRing(pcx, pcy, '#22d3ee', RELOAD_SHOCKWAVE_RADIUS, 0.28);
      this.effects.applyRadialImpulse(pcx, pcy, RELOAD_SHOCKWAVE_RADIUS + 40, 290);
      deflectProjectilesInRadius(this.projectiles, p, RELOAD_SHOCKWAVE_RADIUS, `rld_${Date.now()}`);
    }

    if (this.net.isConnected()) {
      this.net.send({ type: 'reload', playerId: p.id, weaponId: def.id });
    }
    this.emitHudIfChanged(true);
  }

  private updateReload(dt: number): void {
    const p = this.localPlayer;
    if (!p.reloading) return;
    const def = getWeaponDef(p.weaponId);
    if (!def) {
      p.reloading = false;
      return;
    }

    p.reloadTimer = Math.max(0, p.reloadTimer - dt);
    if (p.reloadTimer === 0) {
      p.reloading = false;
      p.ammo = this.getEffectiveMagSize(p);
      this.sound.playReloadSnap(p.x + p.w * 0.5, p.y + p.h * 0.5);
      this.crosshairKick = Math.min(1, this.crosshairKick + 0.35);
      this.emitHudIfChanged(true);
    }
  }

  private triggerBlock(isEcho = false): void {
    const p = this.localPlayer;
    if (!p.alive) return;
    if (!isEcho && p.blockCooldownTimer > 0) return;

    const cx = p.x + p.w * 0.5;
    const cy = p.y + p.h * 0.5;

    p.blockTimer = BLOCK_DURATION;
    p.eyeWidenTimer = 0.28;
    if (!isEcho) {
      p.blockCooldownTimer = p.blockCooldownMax;
    }

    const deflectRadius = BLOCK_RADIUS;
    const deflected = deflectProjectilesInRadius(
      this.projectiles,
      p,
      deflectRadius,
      `${p.id}_${Date.now()}_${isEcho ? 'e' : 'm'}`
    );
    if (deflected.length > 0) {
      this.sound.playBlockDeflect(cx, cy);
      this.addShake(0.24, 0, 0);
      for (const ev of deflected) {
        if (ev.kind === 'deflect') {
          this.effects.spawnHitSparks(ev.x, ev.y, 0, -1, p.color, 9);
        }
      }
    }

    this.sound.playBlock(cx, cy);
    this.effects.spawnShockwaveRing(cx, cy, p.color, deflectRadius + 10, 0.26);
    this.effects.spawnLightPulse(cx, cy, deflectRadius + 40, p.color, 0.14, 0.22);
    this.effects.applyRadialImpulse(cx, cy, 140, 210);

    if (this.net.isConnected()) {
      this.net.send({
        type: 'block',
        playerId: p.id,
        x: cx,
        y: cy,
        isEcho,
        shockwave: false,
      });
    }
    this.emitHudIfChanged(true);
  }

  private applyBeamHits(
    res: ReturnType<typeof traceRailgunBeam>,
    ownerId: 'p1' | 'p2',
    damage: number,
    knockback: number,
    color: string,
    microSlow = false,
    lifesteal = 0
  ): void {
    for (let i = 0; i < res.wallPierces.length; i++) {
      const wp = res.wallPierces[i];
      this.effects.spawnHitSparks(wp.x, wp.y, 0, -1, color, 10);
      this.effects.spawnShockwaveRing(wp.x, wp.y, color, 28, 0.2);
    }
    for (let i = 0; i < res.bouncePoints.length; i++) {
      const bp = res.bouncePoints[i];
      this.effects.spawnRicochetSparks(bp.x, bp.y, bp.normalX, bp.normalY);
      this.sound.playRicochetPing(bp.x, bp.y);
    }
    for (let i = 0; i < res.hitBots.length; i++) {
      const hb = res.hitBots[i];
      this.effects.spawnHitSparks(hb.x, hb.y, -hb.dirX, -hb.dirY, color, 10);
      this.sound.playHitTick();
      if (lifesteal > 0 && this.localPlayer.alive) {
        this.localPlayer.hp = Math.min(this.localPlayer.maxHp, this.localPlayer.hp + damage * lifesteal);
      }
      if (this.netRole === 'client') {
        this.net.send({
          type: 'bot_damage',
          botId: hb.botId,
          attackerId: ownerId,
          damage,
          dirX: hb.dirX,
          dirY: hb.dirY,
          knockback,
        });
      } else {
        this.applyDamageToBot(hb.botId, ownerId, damage, hb.dirX, hb.dirY, knockback);
      }
    }
    for (let i = 0; i < res.hitPlayers.length; i++) {
      const hpHit = res.hitPlayers[i];
      this.effects.spawnHitSparks(hpHit.x, hpHit.y, -hpHit.dirX, -hpHit.dirY, color, 12);
      this.sound.playHitTick();
      if (this.remotePlayer && hpHit.playerId === this.remotePlayer.id) {
        this.remotePlayer.hitFlashTimer = 0.08;
        this.remotePlayer.eyeWidenTimer = 0.28;
        this.net.send({
          type: 'damage_player',
          targetId: hpHit.playerId,
          attackerId: ownerId,
          damage,
          dirX: hpHit.dirX,
          dirY: hpHit.dirY,
          knockback,
        });
        if (microSlow) {
          this.net.send({
            type: 'status_apply',
            targetId: hpHit.playerId,
            attackerId: ownerId,
            frostStacks: 1,
          });
        }
        if (lifesteal > 0 && this.localPlayer.alive) {
          this.localPlayer.hp = Math.min(this.localPlayer.maxHp, this.localPlayer.hp + damage * lifesteal);
        }
      }
    }
  }

  private tryShoot(
    input: PlayerInputFrame,
    dt = 1 / 60,
    effectiveSolids: ArenaDef['solids'] = this.arena.solids
  ): void {
    const p = this.localPlayer;
    const def = getWeaponDef(p.weaponId);
    if (!def || !p.alive || p.reloading) return;

    // Handle active Pulse Burst follow-up shots automatically
    let isBurstFollowUp = false;
    if ((p.burstShotsLeft ?? 0) > 0) {
      p.burstTimer = (p.burstTimer ?? 0) - dt;
      if ((p.burstTimer ?? 0) <= 0 && p.ammo > 0) {
        isBurstFollowUp = true;
        p.burstShotsLeft = (p.burstShotsLeft ?? 1) - 1;
        p.burstTimer = def.burstInterval ?? 0.068;
      } else if (p.ammo <= 0) {
        p.burstShotsLeft = 0;
        this.startReload();
        return;
      } else {
        return;
      }
    }

    // Railgun 0.35s charge-up laser sight before firing hyper-beam
    if (def.chargeTime && def.chargeTime > 0 && !isBurstFollowUp) {
      if (p.fireCooldownTimer > 0) return;
      if (p.ammo <= 0) {
        if (input.shootPressed) this.startReload();
        return;
      }
      if (input.shootHeld) {
        const prev = p.railgunCharge ?? 0;
        if (prev === 0) this.sound.playRailgunCharge(p.x + p.w * 0.5, p.y + p.h * 0.5);
        p.railgunCharge = prev + dt;
        if (p.railgunCharge < def.chargeTime) return;
        p.railgunCharge = 0;
      } else {
        p.railgunCharge = Math.max(0, (p.railgunCharge ?? 0) - dt * 3);
        return;
      }
    } else if (def.spinUpTime && def.spinUpTime > 0) {
      // Minigun 0.25s spin-up before relentless dart stream
      if (input.shootHeld) {
        p.minigunSpin = Math.min(def.spinUpTime, (p.minigunSpin ?? 0) + dt);
        if (p.minigunSpin < def.spinUpTime) return;
      } else {
        p.minigunSpin = Math.max(0, (p.minigunSpin ?? 0) - dt * 1.4);
        return;
      }
      if (p.fireCooldownTimer > 0) return;
    } else if (!isBurstFollowUp) {
      const trigger = def.automatic ? input.shootHeld : input.shootPressed;
      if (!trigger) return;
      if (p.fireCooldownTimer > 0) return;
    }

    if (p.ammo <= 0) {
      this.startReload();
      return;
    }

    const stats = computeCardStats(p.cards);
    const isLastBullet = p.ammo === 1;
    const isGoldenFinale = isLastBullet && stats.goldenFinaleStacks > 0;
    const hotSwapMult = p.hotSwapTimer > 0 ? 1.45 : 1;
    const chaosRateMult = p.chaosSurgeKind === 'firerate' ? 1.4 : 1;
    const effFireRateMult = stats.fireRateMult * hotSwapMult * chaosRateMult;

    // Trigger burst follow-ups on initial Pulse shot
    if (def.burstCount && def.burstCount > 1 && !isBurstFollowUp) {
      p.burstShotsLeft = Math.min(def.burstCount - 1, p.ammo - 1);
      p.burstTimer = def.burstInterval ?? 0.068;
    }

    p.ammo -= 1;
    p.fireCooldownTimer = isBurstFollowUp ? 0 : Math.max(0.05, def.fireInterval / effFireRateMult);
    p.aimRecoilKick = 1;
    kickWeaponSpring(
      p,
      def.id === 'railgun' || def.id === 'shotgun'
        ? 2.0
        : def.id === 'heavy' || def.id === 'mortar'
          ? 1.65
          : def.id === 'light' || def.id === 'pulse'
            ? 0.85
            : 0.45
    );

    const cx = p.x + p.w * 0.5;
    const cy = p.y + p.h * 0.5;
    const bodyR = Math.min(p.w, p.h) * 0.58;
    const muzzleDist = bodyR + 10 + def.muzzleOffset;
    const muzzleX = cx + Math.cos(p.aimAngle) * muzzleDist;
    const muzzleY = cy + Math.sin(p.aimAngle) * muzzleDist;
    const breechX = cx + Math.cos(p.aimAngle) * 14;
    const breechY = cy + Math.sin(p.aimAngle) * 14;

    if (!def.isHitscanBeam && !def.isBoomerang && !def.isSawblade && !def.isHarpoon) {
      this.effects.spawnShellCasing(breechX, breechY, p.aimAngle, p.facing, p.vx, p.vy, def.id, def.accent);
    }

    const gravInfo = getGravityScaleAt(this.gimmicks, cx, cy);
    let dmg = def.damage * stats.damageMult;
    if (isGoldenFinale) dmg *= 2.2;
    const effKnockback = def.knockbackSpeed * stats.knockbackMult * gravInfo.knockbackBoost;
    const bulletColor = isGoldenFinale
      ? '#facc15'
      : stats.cryoStacks > 0
        ? '#38bdf8'
        : stats.gravityShotStacks > 0
          ? '#d946ef'
          : stats.explosiveStacks > 0
            ? '#fb923c'
            : def.accent;

    const players: PlayerState[] = this.remotePlayer ? [p, this.remotePlayer] : [p];

    // HITSCAN BEAM WEAPONS: Railgun, Mirror Laser, Tesla Arc
    if (def.isHitscanBeam) {
      const beamDamage = Math.max(6, Math.round(dmg * 10) / 10);
      let res: ReturnType<typeof traceRailgunBeam>;
      let beamKind: BeamEffect['kind'] = 'laser';
      let beamWidth = def.tracerWidth;
      let beamLife = def.tracerLife;

      if (def.id === 'railgun') {
        res = traceRailgunBeam(
          muzzleX,
          muzzleY,
          p.aimAngle,
          1900,
          effectiveSolids,
          players,
          this.bots,
          p.id,
          this.matchType === 'pvp',
          (def.pierceWalls ?? 1) + stats.wallPierce
        );
        beamKind = 'railgun';
        beamWidth = 8;
        beamLife = 0.34;
      } else if (def.id === 'laser') {
        res = traceMirrorLaser(
          muzzleX,
          muzzleY,
          p.aimAngle,
          1850,
          effectiveSolids,
          players,
          this.bots,
          p.id,
          this.matchType === 'pvp',
          (def.beamBounces ?? 2) + stats.extraBounces
        );
        beamKind = 'laser';
        beamWidth = 3.2;
        beamLife = 0.25;
      } else {
        res = traceTeslaBolt(
          muzzleX,
          muzzleY,
          p.aimAngle,
          def.chainRange ?? 380,
          effectiveSolids,
          players,
          this.bots,
          p.id,
          this.matchType === 'pvp'
        );
        beamKind = 'tesla';
        beamWidth = 3.0;
        beamLife = 0.16;
      }

      this.beamEffects.push({
        kind: beamKind,
        points: res.points,
        color: bulletColor,
        width: beamWidth,
        age: 0,
        life: beamLife,
      });
      if (this.net.isConnected()) {
        this.net.send({
          type: 'beam_fire',
          weaponId: def.id,
          kind: beamKind,
          points: res.points,
          color: bulletColor,
          width: beamWidth,
          life: beamLife,
        });
      }
      this.applyBeamHits(
        res,
        p.id,
        beamDamage,
        effKnockback,
        bulletColor,
        Boolean(def.microSlow),
        stats.lifesteal
      );
    } else {
      // PROJECTILE WEAPONS (single or multi-pellet shotgun)
      const baseSpeed = def.projectileSpeed ?? 1180;
      const pelletCount = def.pellets ?? 1;
      const totalSpread = def.spreadRad + stats.spreadAdd;
      const baseRad = def.bulletRadius ?? 4.5;
      const totalBounces = (def.bounces ?? 0) + stats.extraBounces;

      for (let pi = 0; pi < pelletCount; pi++) {
        const fanOffset =
          pelletCount > 1
            ? ((pi / (pelletCount - 1)) - 0.5) * totalSpread * 1.45 + (Math.random() - 0.5) * 0.04
            : (Math.random() * 2 - 1) * totalSpread;
        const angle = p.aimAngle + fanOffset;
        const spdJitter = pelletCount > 1 ? 0.88 + Math.random() * 0.24 : 1;
        const params = {
          ownerId: p.id,
          weaponId: def.id,
          x: muzzleX,
          y: muzzleY,
          vx: Math.cos(angle) * baseSpeed * spdJitter,
          vy: Math.sin(angle) * baseSpeed * spdJitter,
          damage: Math.max(4, Math.round(dmg * 10) / 10),
          radius: baseRad * stats.bulletSizeMult * (isGoldenFinale ? 1.25 : 1),
          knockback: effKnockback,
          color: bulletColor,
          life: def.projectileLife ?? 2.8,
          bouncesLeft: totalBounces,
          wallPierceLeft: stats.wallPierce,
          homingStrength: stats.homingStacks * 4.2,
          growStacks: 0,
          explosiveStacks: stats.explosiveStacks,
          poisonStacks: 0,
          frostStacks: stats.cryoStacks,
          lifesteal: stats.lifesteal,
          targetBounce: false,
          drillAmmo: false,
          timedDetonation: false,
          empowered: isGoldenFinale,
          isRadarBolt: false,
          splitShotLeft: stats.splitShotStacks,
          gravityShot: stats.gravityShotStacks > 0,
          isGoldenFinale,
          isMiniSplit: false,
          gravityScale: def.gravityScale ?? 0,
          isSawblade: def.isSawblade ?? false,
          boomerangOwner: def.isBoomerang ? p.id : undefined,
          isVortexOrb: def.isVortexOrb ?? false,
          reverseKnockback: def.reverseKnockback ?? false,
          clusterSplitCount: def.clusterSplitCount ?? 0,
          stickyFuseOverride: def.stickyFuse,
          microSlow: def.microSlow ?? false,
          isHarpoon: def.isHarpoon ?? false,
          originX: cx,
          originY: cy,
        };
        this.projectiles.push(createProjectile(params));
        if (this.net.isConnected()) {
          this.net.send({ type: 'projectile_spawn', ...params });
        }
      }
    }

    p.muzzleFlashTimer = 0.045;
    p.muzzleFlashAngle = p.aimAngle;
    p.muzzleFlashX = muzzleX;
    p.muzzleFlashY = muzzleY;

    this.effects.spawnLightPulse(
      muzzleX,
      muzzleY,
      def.id === 'heavy' || def.id === 'railgun' || def.id === 'shotgun' || isGoldenFinale ? 185 : 112,
      bulletColor,
      def.id === 'heavy' || def.id === 'railgun' ? 0.16 : 0.11,
      def.id === 'heavy' || def.id === 'railgun' ? 0.34 : 0.22
    );

    if (def.id === 'heavy' || def.id === 'shotgun' || def.id === 'railgun') {
      this.effects.applyRadialImpulse(muzzleX, muzzleY, 175, 320);
      for (let i = 0; i < this.gimmicks.crates.length; i++) {
        const cr = this.gimmicks.crates[i];
        const crx = cr.x + cr.w * 0.5;
        const cry = cr.y + cr.h * 0.5;
        const cd = Math.hypot(crx - muzzleX, cry - muzzleY);
        if (cd < 130 && cd > 0.1) {
          const push = (1 - cd / 130) * 145;
          cr.vx += ((crx - muzzleX) / cd) * push;
          cr.vy -= push * 0.25;
        }
      }
    }

    const recoilScale = gravInfo.knockbackBoost * stats.recoilMult * (p.grounded ? 0.9 : 1.08);
    const recoil = computeRecoilImpulse(p.aimAngle, def.recoilSpeed * recoilScale, p.grounded);
    p.vx += recoil.x;
    if (!p.grounded) {
      if (p.vy > 0 && recoil.y < -140) {
        p.vy = Math.min(p.vy * 0.42, 150) + recoil.y;
      } else {
        p.vy += recoil.y;
      }
    } else if (recoil.y < 0) {
      p.vy += recoil.y;
    }

    this.addShake(def.shakeAmount * (isGoldenFinale ? 1.35 : 1), -Math.cos(p.aimAngle), -Math.sin(p.aimAngle));
    this.crosshairKick = Math.min(
      1.45,
      this.crosshairKick +
        (def.id === 'heavy' || def.id === 'shotgun' || def.id === 'railgun'
          ? 1.15
          : def.id === 'light' || def.id === 'pulse'
            ? 0.52
            : 0.34)
    );
    this.sound.playShoot(def.id, 1, muzzleX, muzzleY);

    if (p.ammo === 0 && (p.burstShotsLeft ?? 0) === 0) this.startReload();
    else this.emitHudIfChanged(true);
  }

  private triggerExplosion(
    x: number,
    y: number,
    radius: number,
    damage: number,
    ownerId: 'p1' | 'p2',
    knockback: number,
    color: string
  ): void {
    this.effects.spawnExplosionBurst(x, y, radius);
    this.effects.spawnShockwaveRing(x, y, color, radius, 0.3);
    this.effects.applyRadialImpulse(x, y, radius * 1.4, knockback * 1.3);
    this.sound.playExplosion(x, y);
    this.addShake(0.42, 0, -1);

    // Damage local player if inside blast (reduced self-damage)
    if (this.localPlayer.alive) {
      const lcx = this.localPlayer.x + this.localPlayer.w * 0.5;
      const lcy = this.localPlayer.y + this.localPlayer.h * 0.5;
      const ld = Math.hypot(lcx - x, lcy - y);
      if (ld < radius) {
        const falloff = 1 - ld / radius;
        const selfMult = ownerId === this.localPlayer.id ? 0.32 : 1;
        const nx = (lcx - x) / Math.max(1, ld);
        const ny = (lcy - y) / Math.max(1, ld);
        this.applyDamageToLocalPlayer(
          Math.max(4, Math.round(damage * falloff * selfMult)),
          nx,
          ny,
          knockback * (0.4 + falloff * 0.8)
        );
      }
    }

    // Damage bots inside blast
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.alive) continue;
      const bx = b.x + b.w * 0.5;
      const by = b.y + b.h * 0.5;
      const bd = Math.hypot(bx - x, by - y);
      if (bd < radius) {
        const falloff = 1 - bd / radius;
        const nx = (bx - x) / Math.max(1, bd);
        const ny = (by - y) / Math.max(1, bd);
        this.applyDamageToBot(b.id, ownerId, Math.round(damage * (0.45 + 0.55 * falloff)), nx, ny, knockback);
      }
    }
  }

  private updateProjectilesAndZones(dt: number, effectiveSolids: ArenaDef['solids']): void {
    const players: PlayerState[] = this.remotePlayer
      ? [this.localPlayer, this.remotePlayer]
      : [this.localPlayer];

    // Step physical projectiles
    const pEvents = stepProjectiles(
      this.projectiles,
      {
        solids: effectiveSolids,
        players,
        bots: this.bots,
        destructibles: this.gimmicks.destructibles,
        crates: this.gimmicks.crates,
        barrels: this.gimmicks.barrels,
        pendulum: this.gimmicks.pendulum,
        windTunnels: this.gimmicks.windTunnels,
        portals: this.gimmicks.portals,
        allowPvp: this.matchType === 'pvp',
      },
      dt
    );

    for (let i = 0; i < pEvents.length; i++) {
      const ev = pEvents[i];
      switch (ev.kind) {
        case 'hit_solid':
          this.effects.spawnHitSparks(ev.x, ev.y, ev.normalX, ev.normalY, ev.color, 6);
          this.effects.spawnLightPulse(ev.x, ev.y, 58, ev.color, 0.09, 0.16);
          break;
        case 'bounce':
          this.effects.spawnRicochetSparks(ev.x, ev.y, ev.normalX, ev.normalY);
          this.effects.spawnLightPulse(ev.x, ev.y, 52, ev.targetBounced ? '#f59e0b' : ev.color, 0.09, 0.18);
          if (ev.isSawblade) this.sound.playSawbladeClang(ev.x, ev.y);
          else this.sound.playRicochetPing(ev.x, ev.y);
          break;
        case 'sticky_beep':
          this.sound.playStickyBeep(ev.x, ev.y);
          this.effects.spawnShockwaveRing(ev.x, ev.y, '#fb7185', 18, 0.16);
          break;
        case 'harpoon_tether':
          this.beamEffects.push({
            kind: 'harpoon_tether',
            points: [
              { x: ev.x1, y: ev.y1 },
              { x: ev.x2, y: ev.y2 },
            ],
            color: ev.color,
            width: 3,
            age: 0,
            life: 0.28,
          });
          break;
        case 'cluster_split': {
          const parent = ev.parent;
          const baseAng = Math.atan2(ev.normalY, ev.normalX);
          for (let ci = 0; ci < ev.count; ci++) {
            const offset = ((ci / Math.max(1, ev.count - 1)) - 0.5) * 1.45;
            const a = baseAng + offset;
            const spd = 280 + Math.random() * 140;
            this.projectiles.push(
              createProjectile({
                ownerId: parent.ownerId,
                weaponId: 'mortar',
                x: ev.x,
                y: ev.y,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd - 160,
                damage: Math.max(20, Math.round(parent.baseDamage * 0.55)),
                radius: 4.8,
                knockback: 260,
                color: '#facc15',
                life: 1.5,
                bouncesLeft: 2,
                gravityScale: 1.05,
                explosiveStacks: 1,
                isMiniSplit: true,
              })
            );
          }
          break;
        }
        case 'wall_pierce':
          this.effects.spawnHitSparks(ev.x, ev.y, 0, -1, ev.color, 7);
          break;
        case 'stick':
          this.effects.spawnHitSparks(ev.x, ev.y, 0, -1, '#fb7185', 5);
          break;
        case 'deflect':
          this.sound.playBlockDeflect(ev.x, ev.y);
          this.effects.spawnHitSparks(ev.x, ev.y, 0, -1, '#ffffff', 9);
          break;
        case 'portal_warp':
          this.effects.spawnPortalBurst(ev.x1, ev.y1, ev.color);
          this.effects.spawnPortalBurst(ev.x2, ev.y2, ev.color);
          this.sound.playPortalWarp(ev.x2, ev.y2);
          break;
        case 'explode':
          this.triggerExplosion(ev.x, ev.y, ev.radius, ev.damage, ev.ownerId, ev.knockback, ev.color);
          break;
        case 'spawn_vortex': {
          const vz = createZoneEffect({
            kind: 'vortex',
            ownerId: ev.ownerId,
            x: ev.x,
            y: ev.y,
            radius: GRAVITY_SHOT_RADIUS,
            life: GRAVITY_SHOT_DURATION,
            color: '#d946ef',
          });
          this.zones.push(vz);
          this.sound.playVortex(vz.x, vz.y);
          if (this.net.isConnected() && ev.ownerId === this.localPlayer.id) {
            this.net.send({
              type: 'zone_spawn',
              kind: 'vortex',
              ownerId: ev.ownerId,
              x: vz.x,
              y: vz.y,
              radius: vz.radius,
              life: vz.life,
              color: vz.color,
            });
          }
          break;
        }
        case 'split_shot': {
          const parent = ev.parent;
          const baseSpeed = Math.hypot(parent.vx, parent.vy) * 0.88;
          const dot = parent.vx * ev.normalX + parent.vy * ev.normalY;
          const rvx = parent.vx - 2 * dot * ev.normalX;
          const rvy = parent.vy - 2 * dot * ev.normalY;
          const reflAngle = Math.atan2(rvy, rvx);
          for (const offset of [-0.42, 0.42]) {
            const a = reflAngle + offset;
            this.projectiles.push(
              createProjectile({
                ownerId: parent.ownerId,
                weaponId: parent.weaponId,
                x: ev.x,
                y: ev.y,
                vx: Math.cos(a) * baseSpeed,
                vy: Math.sin(a) * baseSpeed,
                damage: Math.max(4, Math.round(parent.baseDamage * 0.5 * 10) / 10),
                radius: Math.max(2.6, parent.baseRadius * 0.72),
                knockback: parent.knockback * 0.65,
                color: '#f59e0b',
                life: 1.4,
                bouncesLeft: 1,
                lifesteal: parent.lifesteal,
                frostStacks: parent.frostStacks,
                isMiniSplit: true,
              })
            );
          }
          break;
        }
        case 'hit_destructible':
        case 'hit_crate':
        case 'hit_barrel':
        case 'hit_pendulum': {
          const kind =
            ev.kind === 'hit_destructible'
              ? 'destructible'
              : ev.kind === 'hit_crate'
                ? 'crate'
                : ev.kind === 'hit_barrel'
                  ? 'barrel'
                  : 'pendulum';
          this.effects.spawnHitSparks(ev.x, ev.y, -ev.dirX, -ev.dirY, '#fbbf24', 8);
          if (this.netRole !== 'client') {
            const ge = applyGimmickBulletHit(
              this.gimmicks,
              kind,
              ev.id,
              ev.damage,
              ev.dirX,
              ev.dirY,
              ev.x,
              ev.y,
              'impulse' in ev ? ev.impulse : 160
            );
            if (ge) this.dispatchGimmickEvent(ge);
          }
          break;
        }
        case 'hit_bot':
          this.effects.spawnHitSparks(ev.x, ev.y, -ev.dirX, -ev.dirY, '#fb7185', 9);
          if (ev.ownerId === this.localPlayer.id) {
            this.sound.playHitTick();
            if (ev.projectile.lifesteal > 0 && this.localPlayer.alive) {
              this.localPlayer.hp = Math.min(
                this.localPlayer.maxHp,
                this.localPlayer.hp + ev.damage * ev.projectile.lifesteal
              );
              this.sound.playHealPulse();
            }
            if (this.netRole === 'client') {
              this.net.send({
                type: 'bot_damage',
                botId: ev.botId,
                attackerId: ev.ownerId,
                damage: ev.damage,
                dirX: ev.dirX,
                dirY: ev.dirY,
                knockback: ev.knockback,
              });
            } else {
              this.applyDamageToBot(ev.botId, ev.ownerId, ev.damage, ev.dirX, ev.dirY, ev.knockback);
            }
          }
          break;
        case 'hit_player':
          this.effects.spawnHitSparks(ev.x, ev.y, -ev.dirX, -ev.dirY, ev.projectile.color, 11);
          if (ev.playerId === this.localPlayer.id && this.localPlayer.alive) {
            if (ev.projectile.poisonStacks > 0) {
              this.localPlayer.poisonTimer = POISON_DURATION;
              this.localPlayer.poisonDps = 10 * ev.projectile.poisonStacks;
              this.localPlayer.poisonAttackerId = ev.ownerId;
            }
            if (ev.projectile.frostStacks > 0) {
              this.localPlayer.slowTimer = FROST_SLOW_DURATION;
            }
            this.applyDamageToLocalPlayer(ev.damage, ev.dirX, ev.dirY, ev.knockback, ev.ownerId);
          } else if (ev.ownerId === this.localPlayer.id && this.remotePlayer) {
            this.remotePlayer.hitFlashTimer = 0.07;
            this.remotePlayer.eyeWidenTimer = 0.25;
            this.sound.playHitTick();
            if (ev.projectile.lifesteal > 0 && this.localPlayer.alive) {
              this.localPlayer.hp = Math.min(
                this.localPlayer.maxHp,
                this.localPlayer.hp + ev.damage * ev.projectile.lifesteal
              );
              this.sound.playHealPulse();
            }
            if (ev.projectile.poisonStacks > 0 || ev.projectile.frostStacks > 0) {
              this.net.send({
                type: 'status_apply',
                targetId: ev.playerId,
                attackerId: ev.ownerId,
                poisonStacks: ev.projectile.poisonStacks || undefined,
                frostStacks: ev.projectile.frostStacks || undefined,
              });
            }
          }
          break;
      }
    }

    // Step Healing Fields & Abyssal Countdown Vortexes
    const zEvents = stepZones(this.zones, players, dt);
    for (let i = 0; i < zEvents.length; i++) {
      const ze = zEvents[i];
      if (ze.kind === 'heal_tick' && ze.playerId === this.localPlayer.id && this.localPlayer.alive) {
        if (this.localPlayer.hp < this.localPlayer.maxHp) {
          this.localPlayer.hp = Math.min(this.localPlayer.maxHp, this.localPlayer.hp + ze.amount);
          this.effects.spawnHitSparks(ze.x, ze.y - 10, 0, -1, '#4ade80', 3);
          this.sound.playHealPulse();
        }
      }
    }

    // Shield Charge ramming knockback check
    if (this.localPlayer.shieldChargeTimer > 0 && this.remotePlayer && this.remotePlayer.alive && this.matchType === 'pvp') {
      if (rectsOverlap(this.localPlayer, this.remotePlayer)) {
        this.localPlayer.shieldChargeTimer = 0;
        this.net.send({
          type: 'damage_player',
          targetId: this.remotePlayer.id,
          attackerId: this.localPlayer.id,
          damage: 18,
          dirX: this.localPlayer.shieldChargeDirX,
          dirY: this.localPlayer.shieldChargeDirY - 0.35,
          knockback: 580,
        });
      }
    }
  }

  private dispatchGimmickEvent(ev: GimmickEvent): void {
    switch (ev.type) {
      case 'jump_pad':
        this.effects.spawnShockwaveRing(ev.x, ev.y, '#00D4FF', 34, 0.24);
        this.effects.spawnLightPulse(ev.x, ev.y, 95, '#00D4FF', 0.16, 0.24);
        this.sound.playJumpPad(ev.x, ev.y);
        this.addShake(0.18, 0, -1);
        if (this.net.isConnected()) {
          this.net.send({ type: 'gimmick_event', kind: 'jump_pad', x: ev.x, y: ev.y });
        }
        break;

      case 'lava_kill':
        if (ev.target === 'player' && ev.id === this.localPlayer.id && this.localPlayer.alive) {
          this.effects.spawnLavaBurst(ev.x, ev.y);
          this.sound.playLavaSizzle(ev.x, ev.y);
          this.applyDamageToLocalPlayer(100, 0, -1, 340);
        } else if (ev.target === 'bot') {
          this.effects.spawnLavaBurst(ev.x, ev.y);
          this.applyDamageToBot(ev.id, this.localPlayer.id, 100, 0, -1, 220);
        }
        break;

      case 'portal_warp':
        this.effects.spawnPortalBurst(ev.x, ev.y, ev.color);
        this.effects.spawnPortalBurst(ev.destX, ev.destY, ev.destColor);
        this.sound.playPortalWarp(ev.destX, ev.destY);
        if (this.net.isConnected()) {
          this.net.send({ type: 'gimmick_event', kind: 'portal_warp', x: ev.x, y: ev.y, color: ev.color });
        }
        break;

      case 'barrel_explode': {
        this.effects.spawnExplosionBurst(ev.x, ev.y, ev.radius);
        this.effects.applyRadialImpulse(ev.x, ev.y, ev.radius * 1.45, 700);
        this.sound.playExplosion(ev.x, ev.y);
        this.addShake(0.68, 0, -1);
        // Damage nearby local player
        const lcx = this.localPlayer.x + this.localPlayer.w * 0.5;
        const lcy = this.localPlayer.y + this.localPlayer.h * 0.5;
        const ld = Math.hypot(lcx - ev.x, lcy - ev.y);
        if (this.localPlayer.alive && ld < ev.radius) {
          const falloff = 1 - ld / ev.radius;
          const nx = (lcx - ev.x) / Math.max(1, ld);
          const ny = (lcy - ev.y) / Math.max(1, ld);
          this.applyDamageToLocalPlayer(Math.round(45 + 75 * falloff), nx, ny, 480 * falloff + 240);
        }
        // Damage nearby bots
        for (let i = 0; i < this.bots.length; i++) {
          const b = this.bots[i];
          if (!b.alive) continue;
          const bx = b.x + b.w * 0.5;
          const by = b.y + b.h * 0.5;
          const bd = Math.hypot(bx - ev.x, by - ev.y);
          if (bd < ev.radius) {
            const nx = (bx - ev.x) / Math.max(1, bd);
            const ny = (by - ev.y) / Math.max(1, bd);
            this.applyDamageToBot(b.id, this.localPlayer.id, 120, nx, ny, 520);
          }
        }
        // Knock nearby physics crates flying!
        for (let i = 0; i < this.gimmicks.crates.length; i++) {
          const cr = this.gimmicks.crates[i];
          const cx = cr.x + cr.w * 0.5;
          const cy = cr.y + cr.h * 0.5;
          const cd = Math.hypot(cx - ev.x, cy - ev.y);
          if (cd < ev.radius * 1.1) {
            cr.vx += ((cx - ev.x) / Math.max(1, cd)) * 520;
            cr.vy -= 340;
            cr.grounded = false;
          }
        }
        if (this.net.isConnected()) {
          this.net.send({ type: 'gimmick_event', kind: 'barrel_explode', x: ev.x, y: ev.y });
        }
        break;
      }

      case 'block_crack':
        this.effects.spawnDebrisBurst(ev.x - 4, ev.y - 4, 8, 8, '#D49A3A', 5);
        this.sound.playBlockCrack(ev.x, ev.y);
        break;

      case 'block_shatter':
        this.effects.spawnDebrisBurst(ev.x, ev.y, ev.w, ev.h, ev.color, 20);
        this.effects.spawnLightPulse(ev.x + ev.w * 0.5, ev.y + ev.h * 0.5, 110, ev.color, 0.2, 0.28);
        this.sound.playBlockShatter(ev.x + ev.w * 0.5, ev.y + ev.h * 0.5);
        this.addShake(0.28, 0, 1);
        if (this.net.isConnected()) {
          this.net.send({ type: 'gimmick_event', kind: 'block_shatter', x: ev.x, y: ev.y, color: ev.color });
        }
        break;

      case 'laser_warning':
        this.sound.playLaserCharge((ev.x1 + ev.x2) * 0.5, (ev.y1 + ev.y2) * 0.5);
        break;

      case 'laser_fire':
        this.sound.playLaserFire((ev.x1 + ev.x2) * 0.5, (ev.y1 + ev.y2) * 0.5);
        this.addShake(0.2, 0, 0);
        this.effects.spawnLightPulse((ev.x1 + ev.x2) * 0.5, (ev.y1 + ev.y2) * 0.5, 180, '#67E8F9', 0.24, 0.24);
        break;

      case 'laser_kill':
        if (ev.target === 'player' && ev.id === this.localPlayer.id && this.localPlayer.alive) {
          this.applyDamageToLocalPlayer(100, 0, -1, 220);
        } else if (ev.target === 'bot') {
          this.applyDamageToBot(ev.id, this.localPlayer.id, 100, 0, -1, 180);
        }
        break;

      case 'crumble_shake':
        this.effects.spawnDebrisBurst(ev.x - ev.w * 0.3, ev.y, ev.w * 0.6, 8, '#E09F3E', 6);
        this.sound.playCrumbleShake(ev.x, ev.y);
        break;

      case 'crumble_break':
        this.effects.spawnDebrisBurst(ev.x, ev.y, ev.w, ev.h, '#C85A32', 16);
        this.sound.playCrumbleBreak(ev.x + ev.w * 0.5, ev.y + ev.h * 0.5);
        break;

      case 'crumble_restore':
        this.effects.spawnPickupBurst(ev.x + ev.w * 0.5, ev.y, '#E09F3E');
        break;

      case 'pendulum_bump':
        this.sound.playPendulumClang(ev.x, ev.y);
        this.addShake(0.18, 0, 0);
        this.effects.spawnLightPulse(ev.x, ev.y, 90, '#F59E0B', 0.14, 0.22);
        break;
    }
  }

  private applyDamageToBot(
    botId: string,
    attackerId: 'p1' | 'p2',
    damage: number,
    dirX: number,
    dirY: number,
    knockback: number
  ): void {
    const bot = this.bots.find((b) => b.id === botId);
    if (!bot || !bot.alive) return;

    bot.hp -= damage;
    bot.hitFlashTimer = 0.065;
    bot.scaleX = 1.24;
    bot.scaleY = 0.8;

    const kb = computeKnockbackImpulse(dirX, dirY, knockback);
    bot.vx += kb.x;
    bot.vy += kb.y;
    bot.grounded = false;

    if (bot.hp <= 0) {
      bot.alive = false;
      bot.hp = 0;
      bot.respawnTimer = BOT_RESPAWN_TIME;
      this.effects.spawnKillBurst(bot.x + bot.w * 0.5, bot.y + bot.h * 0.5, '#fb7185');
      this.effects.spawnBodyShatter(
        bot.x,
        bot.y,
        bot.w,
        bot.h,
        '#fb7185',
        bot.vx,
        bot.vy,
        dirX,
        dirY,
        Math.max(260, knockback)
      );
      this.effects.applyRadialImpulse(bot.x + bot.w * 0.5, bot.y + bot.h * 0.5, 160, 260);
      this.sound.playKill(bot.x + bot.w * 0.5, bot.y + bot.h * 0.5);
      this.addShake(0.22, dirX, dirY);

      if (attackerId === this.localPlayer.id) this.localPlayer.kills += 1;
      else if (this.remotePlayer && attackerId === this.remotePlayer.id) this.remotePlayer.kills += 1;
      this.emitHudIfChanged(true);
    }
  }

  private applyDamageToLocalPlayer(
    damage: number,
    dirX: number,
    dirY: number,
    knockback: number,
    attackerId?: 'p1' | 'p2'
  ): void {
    if (this.matchState.enabled && this.matchState.phase !== 'live') return;
    const p = this.localPlayer;
    const stats = computeCardStats(p.cards);

    // Aegis Bubble: regenerating 1-hit energy shield (recharges every 6s)
    if (p.aegisReady) {
      triggerAegisRecharge(p);
      const ax = p.x + p.w * 0.5;
      const ay = p.y + p.h * 0.5;
      this.effects.spawnShockwaveRing(ax, ay, '#f59e0b', 64, 0.34);
      this.effects.spawnHitSparks(ax, ay, -dirX, -dirY, '#fde68a', 12);
      this.sound.playBlockDeflect(ax, ay);
      this.addShake(0.22, dirX, dirY);
      if (this.net.isConnected()) {
        this.net.send({ type: 'aegis_break', playerId: p.id, x: ax, y: ay });
      }
      this.emitHudIfChanged(true);
      return;
    }

    p.hp -= damage;
    p.hitFlashTimer = 0.075;
    p.eyeWidenTimer = 0.32;

    // Titan Plating: 50% resistance to knockback
    const kb = computeKnockbackImpulse(dirX, dirY, knockback * stats.knockbackResistMult);
    p.vx += kb.x;
    p.vy += kb.y;
    p.grounded = false;
    this.addShake(0.32, dirX, dirY);

    // Static Thorns: taking damage zaps the attacker back for 25% damage
    if (stats.staticThornsRatio > 0 && attackerId && attackerId !== p.id && this.remotePlayer && this.net.isConnected()) {
      const zapDmg = Math.max(2, Math.round(damage * stats.staticThornsRatio));
      this.net.send({
        type: 'damage_player',
        targetId: attackerId,
        attackerId: p.id,
        damage: zapDmg,
        dirX: -dirX,
        dirY: -0.25,
        knockback: 180,
      });
    }

    if (p.hp <= 0) {
      // Second Wind: survive a fatal hit once per round at 15 HP with a knockback burst
      if (stats.secondWindCharges > 0 && !p.phoenixUsedThisRound) {
        p.phoenixUsedThisRound = true;
        p.hp = 15;
        const rx = p.x + p.w * 0.5;
        const ry = p.y + p.h * 0.5;
        this.effects.spawnExplosionBurst(rx, ry, 130);
        this.effects.spawnShockwaveRing(rx, ry, '#d946ef', 135, 0.44);
        this.effects.applyRadialImpulse(rx, ry, 240, 560);
        this.sound.playPhoenixRevive(rx, ry);
        this.addShake(0.45, 0, -1);
        if (this.net.isConnected()) {
          this.net.send({ type: 'phoenix_revive', playerId: p.id, x: rx, y: ry, hp: p.hp });
        }
        this.emitHudIfChanged(true);
        return;
      }

      p.alive = false;
      p.hp = 0;
      p.deaths += 1;
      p.deadEyesTimer = 0.16;
      const ex = p.x + p.w * 0.5;
      const ey = p.y + p.h * 0.5;
      this.pendingShatters.push({
        timer: 0.16,
        player: p,
        dirX,
        dirY,
        knockback: Math.max(300, knockback),
      });
      this.sound.playKill(ex, ey);

      if (this.matchState.enabled) {
        if (canRegisterElimination(this.matchState)) {
          if (this.netRole === 'client' && this.net.isConnected()) {
            this.net.send({
              type: 'player_eliminated',
              victimId: p.id,
              x: ex,
              y: ey,
              vx: p.vx,
              vy: p.vy,
              dirX,
              dirY,
            });
          } else {
            this.resolvePvpElimination(p.id, ex, ey);
          }
        }
      } else {
        p.respawnTimer = PLAYER_RESPAWN_TIME;
      }
      this.emitHudIfChanged(true);
    }
  }

  private updateBots(dt: number): void {
    if (this.netRole === 'client') {
      for (let i = 0; i < this.bots.length; i++) {
        const b = this.bots[i];
        b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
        b.scaleX = damp(b.scaleX, 1, 16, dt);
        b.scaleY = damp(b.scaleY, 1, 16, dt);
      }
      return;
    }

    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.alive) {
        b.respawnTimer = Math.max(0, b.respawnTimer - dt);
        if (b.respawnTimer === 0) {
          b.alive = true;
          b.hp = b.maxHp;
          b.x = b.anchorX - b.w * 0.5;
          b.y = b.anchorY - b.h;
          b.vx = 0;
          b.vy = 0;
          b.grounded = true;
          b.scaleX = 0.72;
          b.scaleY = 1.28;
          this.effects.spawnPickupBurst(b.anchorX, b.anchorY - b.h * 0.5, '#fb7185');
        }
        continue;
      }

      b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
      b.scaleX = damp(b.scaleX, 1, 16, dt);
      b.scaleY = damp(b.scaleY, 1, 16, dt);

      const targetVx = b.patrolDir * b.patrolSpeed;
      const dampRate = b.grounded ? 9 : 2.6;
      b.vx = damp(b.vx, targetVx, dampRate, dt);
      if (!b.grounded) b.vy = Math.min(b.vy + 1850 * dt, 900);

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      b.grounded = false;
      const solids = getEffectiveSolids(this.arena, this.gimmicks);
      for (let sIdx = 0; sIdx < solids.length; sIdx++) {
        const s = solids[sIdx];
        if (!rectsOverlap(b, s)) continue;
        if (b.vy >= 0 && b.y + b.h - b.vy * dt <= s.y + 8) {
          b.y = s.y - b.h;
          b.vy = 0;
          b.grounded = true;
        } else if (b.x + b.w * 0.5 < s.x + s.w * 0.5) {
          b.x = s.x - b.w;
          b.vx = 0;
          b.patrolDir = -1;
        } else {
          b.x = s.x + s.w;
          b.vx = 0;
          b.patrolDir = 1;
        }
      }

      const center = b.x + b.w * 0.5;
      if (center > b.anchorX + b.patrolHalfWidth) b.patrolDir = -1;
      if (center < b.anchorX - b.patrolHalfWidth) b.patrolDir = 1;

      if (b.y > WORLD_HEIGHT + 80) {
        b.x = b.anchorX - b.w * 0.5;
        b.y = b.anchorY - b.h;
        b.vx = 0;
        b.vy = 0;
      }
    }
  }

  private addShake(amount: number, dirX = 0, dirY = 0): void {
    this.trauma = Math.min(0.68, this.trauma + amount * 0.72);
    this.kickX = Math.max(-7, Math.min(7, this.kickX + dirX * amount * 6.5));
    this.kickY = Math.max(-6, Math.min(6, this.kickY + dirY * amount * 5.5));
  }

  private emitHudIfChanged(force: boolean): void {
    const def = getWeaponDef(this.localPlayer.weaponId);
    const p1Kills = this.localPlayer.id === 'p1' ? this.localPlayer.kills : this.remotePlayer?.kills ?? 0;
    const p2Kills = this.localPlayer.id === 'p2' ? this.localPlayer.kills : this.remotePlayer?.kills ?? 0;

    const hud: HudState = {
      mode: this.mode,
      matchType: this.matchType,
      netRole: this.netRole,
      muted: this.sound.isMuted(),
      volume: this.sound.getVolume(),
      mapId: this.currentMapId,
      mapName: this.arena.name,
      mapPrimaryColor: this.arena.theme.primaryNeon,
      autoRotate: this.autoRotate,
      weaponId: this.localPlayer.weaponId,
      weaponName: def ? def.name : 'Unarmed',
      ammo: this.localPlayer.ammo,
      magSize: this.getEffectiveMagSize(this.localPlayer),
      reloading: this.localPlayer.reloading,
      hp: Math.round(this.localPlayer.hp),
      maxHp: this.localPlayer.maxHp,
      alive: this.localPlayer.alive,
      p1Kills,
      p2Kills,
      connectedPeer: this.net.isConnected(),
      roomCode: this.roomCode,
      pingMs: this.pingMs,
      peerDisconnectedNotice: this.peerDisconnectedNotice,
      onlineLobbyActive: this.onlineLobbyActive,
      localPlayerId: this.localPlayer.id,
      matchEnabled: this.matchState.enabled,
      roundsToWin: this.matchState.roundsToWin,
      roundNumber: this.matchState.roundNumber,
      p1Wins: this.matchState.p1Wins,
      p2Wins: this.matchState.p2Wins,
      matchPhase: this.matchState.phase,
      countdownStep: this.matchState.countdownStep,
      lastWinnerId: this.matchState.lastWinnerId,
      matchWinnerId: this.matchState.matchWinnerId,
      pipPulsePlayerId: this.matchState.pipPulsePlayerId,
      wipeProgress: Math.round(this.matchState.wipeProgress * 1000) / 1000,
      rematchRequestedByPeer: this.matchState.rematchRequestedByPeer,
      rematchSentByLocal: this.matchState.rematchSentByLocal,
      draftTarget: this.matchState.draftTarget,
      draftPickerId: this.matchState.draftPickerId,
      draftChoices: this.matchState.draftChoices,
      draftHoveredIndex: this.matchState.draftHoveredIndex,
      draftSelectedIndex: this.matchState.draftSelectedIndex,
      p1Cards: this.matchState.p1Cards,
      p2Cards: this.matchState.p2Cards,
      blocking: this.localPlayer.blockTimer > 0,
      blockCooldownRatio:
        this.localPlayer.blockCooldownTimer <= 0
          ? 1
          : Math.max(0, 1 - this.localPlayer.blockCooldownTimer / Math.max(0.1, this.localPlayer.blockCooldownMax)),
      empowered: this.localPlayer.empowered,
      draftSpectatorPreview: this.draftSpectatorPreview,
      aegisReady: this.localPlayer.aegisReady,
      cloaked: this.localPlayer.cloakTimer > 0,
      chaosSurgeKind: this.localPlayer.chaosSurgeKind,
      localLoadout: { ...this.localLoadout },
      p1Loadout:
        this.localPlayer.id === 'p1'
          ? { ...this.localLoadout }
          : { ...this.peerLoadout },
      p2Loadout:
        this.localPlayer.id === 'p2'
          ? { ...this.localLoadout }
          : this.remotePlayer
            ? { ...this.remotePlayer.loadout }
            : { ...DEFAULT_P2_LOADOUT },
      customizePreviewOpen: this.customizePreviewOpen,
    };

    const key = JSON.stringify(hud);
    if (force || key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.callbacks.onHudChange?.(hud);
    }
  }

  public getSnapshot(): EngineSnapshot {
    const def = getWeaponDef(this.localPlayer.weaponId);
    const mouse = this.input.getMouseWorld();
    const p1Kills = this.localPlayer.id === 'p1' ? this.localPlayer.kills : this.remotePlayer?.kills ?? 0;
    const p2Kills = this.localPlayer.id === 'p2' ? this.localPlayer.kills : this.remotePlayer?.kills ?? 0;

    return {
      mode: this.mode,
      matchType: this.matchType,
      netRole: this.netRole,
      muted: this.sound.isMuted(),
      volume: this.sound.getVolume(),
      mapId: this.currentMapId,
      mapName: this.arena.name,
      autoRotate: this.autoRotate,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      cameraX: Math.round(this.effectiveCamera.x),
      cameraY: Math.round(this.effectiveCamera.y),
      cameraZoom: Math.round(this.effectiveCamera.zoom * 100) / 100,
      playerX: Math.round(this.localPlayer.x * 10) / 10,
      playerY: Math.round(this.localPlayer.y * 10) / 10,
      playerVx: Math.round(this.localPlayer.vx * 10) / 10,
      playerVy: Math.round(this.localPlayer.vy * 10) / 10,
      grounded: this.localPlayer.grounded,
      dashing: this.localPlayer.dashTimer > 0,
      dashCooldownRatio:
        this.localPlayer.dashCooldownTimer <= 0
          ? 1
          : Math.max(0, 1 - this.localPlayer.dashCooldownTimer / PHYSICS.dashCooldown),
      hp: Math.round(this.localPlayer.hp),
      alive: this.localPlayer.alive,
      weaponId: this.localPlayer.weaponId,
      ammo: this.localPlayer.ammo,
      magSize: def ? def.magSize : 0,
      reloading: this.localPlayer.reloading,
      reloadProgress:
        this.localPlayer.reloading && this.localPlayer.reloadDuration > 0
          ? Math.round((1 - this.localPlayer.reloadTimer / this.localPlayer.reloadDuration) * 100) / 100
          : 0,
      nearbyPedestalId: this.localPlayer.nearbyPedestalId,
      p1Kills,
      p2Kills,
      aliveBots: this.bots.filter((b) => b.alive).length,
      botsTotal: this.bots.length,
      aimAngleDeg: Math.round((this.localPlayer.aimAngle * 180) / Math.PI),
      mouseWorldX: Math.round(mouse.x),
      mouseWorldY: Math.round(mouse.y),
      activeGhosts: this.effects.countActiveGhosts(),
      activeParticles: this.effects.countActiveParticles(),
      activeTracers: this.effects.countActiveTracers(),
      activeMags: this.effects.countActiveMags(),
      activeCasings: this.effects.countActiveCasings(),
      activeShards: this.effects.countActiveShards(),
      activeProjectiles: this.projectiles.length,
      activeZones: this.zones.length,
      wallSliding: Boolean(this.localPlayer.wallSliding),
      blocking: this.localPlayer.blockTimer > 0,
      blockCooldownRatio:
        this.localPlayer.blockCooldownTimer <= 0
          ? 1
          : Math.max(0, 1 - this.localPlayer.blockCooldownTimer / Math.max(0.1, this.localPlayer.blockCooldownMax)),
      empowered: this.localPlayer.empowered,
      p1Cards: this.matchState.p1Cards,
      p2Cards: this.matchState.p2Cards,
      draftChoices: this.matchState.draftChoices,
      draftPickerId: this.matchState.draftPickerId,
      gimmickSummary: {
        movingPlatforms: this.gimmicks.movingPlatforms.length,
        hazardPits: this.gimmicks.hazardPits.length,
        jumpPads: this.gimmicks.jumpPads.length,
        conveyors: this.gimmicks.conveyors.length,
        portals: this.gimmicks.portals.length,
        windTunnels: this.gimmicks.windTunnels.length,
        lowGravFields: this.gimmicks.lowGravFields.length,
        intactDestructibles: this.gimmicks.destructibles.filter((d) => d.alive).length,
        crates: this.gimmicks.crates.length,
        aliveBarrels: this.gimmicks.barrels.filter((b) => b.alive).length,
        firingLasers: this.gimmicks.lasers.filter((l) => l.phase === 'firing').length,
        intactCrumblers: this.gimmicks.crumblers.filter((c) => c.phase !== 'broken').length,
        pendulumAngleDeg: this.gimmicks.pendulum
          ? Math.round((this.gimmicks.pendulum.angle * 180) / Math.PI)
          : null,
        inLowGrav: Boolean(this.localPlayer.inLowGrav),
      },
      matchState: {
        enabled: this.matchState.enabled,
        phase: this.matchState.phase,
        roundNumber: this.matchState.roundNumber,
        p1Wins: this.matchState.p1Wins,
        p2Wins: this.matchState.p2Wins,
        countdownStep: this.matchState.countdownStep,
        lastWinnerId: this.matchState.lastWinnerId,
        matchWinnerId: this.matchState.matchWinnerId,
      },
    };
  }

  private tick = (now: number): void => {
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DT);

    (window as unknown as { __VECTOR_STATE__?: () => EngineSnapshot }).__VECTOR_STATE__ = () =>
      this.getSnapshot();

    if (this.mode === 'playing') {
      const realDt = dt;
      // Step First-to-3 match state machine in real time (unscaled by slow-mo)
      const matchEvents = stepMatchState(this.matchState, realDt, this.netRole !== 'client');
      let hudDirty = false;
      for (let i = 0; i < matchEvents.length; i++) {
        const ev = matchEvents[i];
        if (ev.type === 'start_draft') {
          if (this.netRole === 'host' && this.net.isConnected()) {
            this.net.send({
              type: 'draft_start',
              pickerId: ev.pickerId,
              choices: ev.choices,
              draftTarget: this.matchState.draftTarget,
            });
          }
          hudDirty = true;
        } else if (ev.type === 'start_wipe') {
          const nextId = pickNextMapId(this.currentMapId, true);
          this.pendingNextMapId = nextId;
          this.matchState.roundNumber += 1;
          this.sound.playScreenWipe();
          if (this.netRole === 'host' && this.net.isConnected()) {
            this.net.send({
              type: 'round_wipe',
              nextMapId: nextId,
              roundNumber: this.matchState.roundNumber,
              p1Wins: this.matchState.p1Wins,
              p2Wins: this.matchState.p2Wins,
            });
          }
          hudDirty = true;
        } else if (ev.type === 'wipe_swap') {
          const targetMap = this.pendingNextMapId ?? this.currentMapId;
          this.pendingNextMapId = null;
          this.loadNextRoundArena(targetMap);
        } else if (ev.type === 'wipe_done') {
          hudDirty = true;
        } else if (ev.type === 'countdown_tick') {
          this.sound.playCountdownTick(false);
          if (this.netRole === 'host' && this.net.isConnected()) {
            this.net.send({
              type: 'countdown_sync',
              step: ev.step,
              roundNumber: this.matchState.roundNumber,
            });
          }
          hudDirty = true;
        } else if (ev.type === 'countdown_fight') {
          this.sound.playCountdownTick(true);
          if (this.netRole === 'host' && this.net.isConnected()) {
            this.net.send({
              type: 'countdown_sync',
              step: 0,
              roundNumber: this.matchState.roundNumber,
            });
          }
          hudDirty = true;
        } else if (ev.type === 'round_live') {
          hudDirty = true;
        }
      }
      if (
        this.matchState.phase === 'wipe_out' ||
        this.matchState.phase === 'wipe_in' ||
        hudDirty
      ) {
        this.emitHudIfChanged(hudDirty);
      }

      // Periodic extra neon confetti pulse for Grand Final winner
      if (
        this.matchState.enabled &&
        this.matchState.phase === 'match_over' &&
        this.matchState.matchWinnerId === this.localPlayer.id
      ) {
        this.confettiTimer -= realDt;
        if (this.confettiTimer <= 0) {
          this.confettiTimer = 1.9;
          const color = this.localPlayer.id === 'p1' ? '#f5f6fa' : '#22d3ee';
          this.effects.spawnVictoryConfetti(
            WORLD_WIDTH * (0.3 + Math.random() * 0.4),
            WORLD_HEIGHT * 0.58,
            color
          );
        }
      }

      const timeScale = getTimeScaleForMatch(this.matchState);
      this.sound.setSlowMotion(timeScale);
      const simDt = realDt * timeScale;
      this.elapsedTime += simDt;

      const rawInput = this.input.consumeFrame();
      const locked = isMatchInputLocked(this.matchState);
      const inputFrame: PlayerInputFrame = locked
        ? {
            moveX: 0,
            moveY: 0,
            jumpHeld: false,
            jumpPressed: false,
            jumpReleased: false,
            dashPressed: false,
            blockPressed: false,
            shootHeld: false,
            shootPressed: false,
            reloadPressed: false,
            pickupPressed: false,
            mouseWorld: rawInput.mouseWorld,
            hasMouseMoved: rawInput.hasMouseMoved,
          }
        : rawInput;

      const effectiveSolids = getEffectiveSolids(this.arena, this.gimmicks);
      const gravInfo = getGravityScaleAt(
        this.gimmicks,
        this.localPlayer.x + this.localPlayer.w * 0.5,
        this.localPlayer.y + this.localPlayer.h * 0.5
      );
      this.localPlayer.inLowGrav = gravInfo.inLowGrav;

      if (this.localPlayer.alive) {
        const localCardStats = computeCardStats(this.localPlayer.cards);
        const statusTick = tickPlayerStatus(this.localPlayer, simDt);
        if (statusTick.poisonDamage > 0) {
          this.applyDamageToLocalPlayer(statusTick.poisonDamage, 0, -0.2, 0);
        }
        if (this.localPlayer.echoBlockTimer > 0) {
          this.localPlayer.echoBlockTimer -= simDt;
          if (this.localPlayer.echoBlockTimer <= 0) {
            this.localPlayer.echoBlockTimer = 0;
            this.triggerBlock(true);
          }
        }
        if (inputFrame.blockPressed && this.localPlayer.blockCooldownTimer <= 0) {
          this.triggerBlock(false);
        }

        const chaosLowG = this.localPlayer.chaosSurgeKind === 'lowg' ? 0.6 : 1;
        const chaosSpeed = this.localPlayer.chaosSurgeKind === 'speed' ? 1.3 : 1;
        updatePlayerMovement(
          this.localPlayer,
          inputFrame,
          this.arena,
          this.effects,
          this.sound,
          {
            onCameraShake: (amount, dirX = 0, dirY = 0) => this.addShake(amount, dirX, dirY),
            onCrosshairKick: (amount) => {
              this.crosshairKick = Math.min(1.4, this.crosshairKick + amount);
            },
            onDash: (dirX, dirY) => {
              const p = this.localPlayer;
              const startX = p.x + p.w * 0.5;
              const startY = p.y + p.h * 0.5;

              // Ghost Cloak: turn 85% invisible for 1.5s after every dash
              if (localCardStats.ghostCloakStacks > 0) {
                p.cloakTimer = CLOAK_DURATION;
              }

              // Blink Dash: instant teleport bypassing walls/lasers
              if (localCardStats.blinkDash) {
                const targetCx = Math.max(48, Math.min(WORLD_WIDTH - 48, startX + dirX * BLINK_DASH_DISTANCE));
                const targetCy = Math.max(48, Math.min(WORLD_HEIGHT - 68, startY + dirY * BLINK_DASH_DISTANCE));
                p.x = targetCx - p.w * 0.5;
                p.y = targetCy - p.h * 0.5;
                p.dashTimer = 0;
                p.vx = dirX * 260;
                p.vy = dirY * 180;
                this.effects.spawnPortalBurst(startX, startY, '#d946ef');
                this.effects.spawnPortalBurst(targetCx, targetCy, '#22d3ee');
                this.sound.playPortalWarp(targetCx, targetCy);
                if (this.net.isConnected()) {
                  this.net.send({ type: 'blink_dash', playerId: p.id, x1: startX, y1: startY, x2: targetCx, y2: targetCy });
                }
              }

              const dx = p.x + p.w * 0.5;
              const dy = p.y + p.h * 0.5;

              // Dash Deflect: dashing emits a shockwave that reflects nearby enemy bullets
              if (localCardStats.dashDeflectStacks > 0) {
                this.effects.spawnShockwaveRing(dx, dy, '#f59e0b', DASH_DEFLECT_RADIUS, 0.28);
                const deflected = deflectProjectilesInRadius(
                  this.projectiles,
                  p,
                  DASH_DEFLECT_RADIUS,
                  `dash_${p.id}_${Date.now()}`
                );
                if (deflected.length > 0) this.sound.playBlockDeflect(dx, dy);
              }

              this.effects.applyRadialImpulse(dx, dy, 125, 230);
              if (this.net.isConnected()) {
                this.net.send({
                  type: 'dash',
                  playerId: p.id,
                  x: dx,
                  y: dy,
                  dirX,
                  dirY,
                });
              }
            },
          },
          simDt,
          effectiveSolids,
          gravInfo.gravityScale * localCardStats.gravityMult * chaosLowG,
          localCardStats.speedMult * chaosSpeed,
          {
            airControlMult: localCardStats.airControlMult,
            wallJumpBoost: localCardStats.wallJumpBoost,
            spiderGrip: localCardStats.spiderGrip,
          }
        );

        this.updatePedestals(simDt);
        if (inputFrame.pickupPressed) this.tryPickupWeapon();
        if (inputFrame.reloadPressed) this.startReload();
        this.updateReload(simDt);
        this.tryShoot(inputFrame, simDt, effectiveSolids);
      } else if (!this.matchState.enabled) {
        this.localPlayer.respawnTimer = Math.max(0, this.localPlayer.respawnTimer - simDt);
        if (this.localPlayer.respawnTimer === 0) {
          respawnPlayer(this.localPlayer, this.arena);
          this.effects.spawnPickupBurst(
            this.localPlayer.x + this.localPlayer.w * 0.5,
            this.localPlayer.y + this.localPlayer.h * 0.5,
            this.localPlayer.color
          );
          this.emitHudIfChanged(true);
        }
      }

      // Step all signature arena gimmicks
      const gEvents = stepGimmicks(
        this.gimmicks,
        this.arena,
        this.localPlayer,
        this.remotePlayer,
        this.bots,
        simDt,
        this.netRole !== 'client'
      );
      for (let i = 0; i < gEvents.length; i++) {
        this.dispatchGimmickEvent(gEvents[i]);
      }

      this.updateBots(simDt);
      this.updateProjectilesAndZones(simDt, effectiveSolids);
      for (let i = this.beamEffects.length - 1; i >= 0; i--) {
        this.beamEffects[i].age += realDt;
        if (this.beamEffects[i].age >= this.beamEffects[i].life) {
          this.beamEffects.splice(i, 1);
        }
      }

      // Step crisp X-X death eye beat before bursting into shatter shards
      for (let i = this.pendingShatters.length - 1; i >= 0; i--) {
        const ps = this.pendingShatters[i];
        ps.timer -= realDt;
        ps.player.deadEyesTimer = Math.max(0, ps.timer);
        if (ps.timer <= 0) {
          const pp = ps.player;
          this.effects.spawnKillBurst(pp.x + pp.w * 0.5, pp.y + pp.h * 0.5, pp.color);
          this.effects.spawnBodyShatter(
            pp.x,
            pp.y,
            pp.w,
            pp.h,
            pp.color,
            pp.vx,
            pp.vy,
            ps.dirX,
            ps.dirY,
            ps.knockback
          );
          this.pendingShatters.splice(i, 1);
        }
      }

      // Aiming/shooting eye squint + secondary cosmetic bounce/cape/ribbon physics
      const lp = this.localPlayer;
      const targetSquint =
        lp.alive && (inputFrame.shootHeld || lp.muzzleFlashTimer > 0 || (lp.weaponId !== null && inputFrame.hasMouseMoved))
          ? lp.muzzleFlashTimer > 0
            ? 1.0
            : inputFrame.shootHeld
              ? 0.8
              : 0.35
          : 0;
      lp.squintAmount += (targetSquint - lp.squintAmount) * (1 - Math.exp(-16 * realDt));
      if (lp.alive || lp.deadEyesTimer > 0) {
        const lr = Math.min(lp.w, lp.h) * 0.58 + 1.5;
        stepCosmeticPhysics(
          lp.cosmetics,
          lp.x + lp.w * 0.5,
          lp.y + lp.h * 0.5,
          lr,
          lp.vx,
          lp.vy,
          lp.facing,
          lp.scaleY,
          simDt,
          this.elapsedTime
        );
      }

      if (this.remotePlayer) {
        tickPlayerStatus(this.remotePlayer, simDt);
        if (this.remoteTarget) {
          interpolateRemotePlayer(this.remotePlayer, this.remoteTarget, simDt);
        }
        const rp = this.remotePlayer;
        const rTargetSquint = rp.alive && rp.muzzleFlashTimer > 0 ? 1.0 : rp.weaponId ? 0.32 : 0;
        rp.squintAmount += (rTargetSquint - rp.squintAmount) * (1 - Math.exp(-14 * realDt));
        if (rp.alive || rp.deadEyesTimer > 0) {
          const rr = Math.min(rp.w, rp.h) * 0.58 + 1.5;
          stepCosmeticPhysics(
            rp.cosmetics,
            rp.x + rp.w * 0.5,
            rp.y + rp.h * 0.5,
            rr,
            rp.vx,
            rp.vy,
            rp.facing,
            rp.scaleY,
            simDt,
            this.elapsedTime
          );
        }
      }

      this.effects.update(simDt, effectiveSolids, this.arena.theme.atmosphere, this.gimmicks);

      // Clean layered round-end / Grand Finale victory zoom (never mutates base tracking)
      let victoryTarget: { x: number; y: number; zoom: number } | null = null;
      if (
        this.matchState.enabled &&
        (this.matchState.phase === 'round_end' || this.matchState.phase === 'match_over') &&
        this.matchState.lastWinnerId
      ) {
        const winner =
          this.matchState.lastWinnerId === this.localPlayer.id
            ? this.localPlayer
            : this.remotePlayer;
        if (winner) {
          victoryTarget = {
            x: winner.x + winner.w * 0.5,
            y: winner.y + winner.h * 0.5,
            zoom:
              this.matchState.phase === 'match_over'
                ? CAMERA_CONFIG.victoryMatchZoom
                : CAMERA_CONFIG.victoryRoundZoom,
          };
        }
      }

      // Dynamic base camera tracks both players in PvP or player + nearest active bots in Solo
      const camTarget = computeCameraTarget(
        WORLD_WIDTH,
        WORLD_HEIGHT,
        this.cssWidth,
        this.cssHeight,
        false,
        this.localPlayer,
        this.remotePlayer,
        this.input.getMouseWorld(),
        null,
        this.bots
      );
      stepCamera(this.camera, camTarget, realDt, {
        worldWidth: WORLD_WIDTH,
        worldHeight: WORLD_HEIGHT,
        cssWidth: this.cssWidth,
        cssHeight: this.cssHeight,
      });
      stepCameraFocusLayer(this.victoryLayer, victoryTarget, realDt);
      this.updateViewportTransform();

      // Update spatial audio listener (local player center when alive, else camera center) & Doppler flyby loops
      if (this.localPlayer.alive) {
        this.sound.setListener(
          this.localPlayer.x + this.localPlayer.w * 0.5,
          this.localPlayer.y + this.localPlayer.h * 0.5,
          this.localPlayer.vx,
          this.localPlayer.vy
        );
      } else {
        this.sound.setListener(this.effectiveCamera.x, this.effectiveCamera.y, 0, 0);
      }
      this.sound.syncFlybyVoices(this.projectiles, realDt);

      if (this.net.isConnected()) {
        // 40Hz player state snapshots for crisp smooth internet play
        this.stateSendAccum += dt;
        if (this.stateSendAccum >= 1 / 40) {
          this.stateSendAccum = 0;
          this.localStateSeq += 1;
          this.net.send({
            type: 'player_state',
            id: this.localPlayer.id,
            seq: this.localStateSeq,
            x: this.localPlayer.x,
            y: this.localPlayer.y,
            vx: this.localPlayer.vx,
            vy: this.localPlayer.vy,
            aimAngle: this.localPlayer.aimAngle,
            facing: this.localPlayer.facing,
            grounded: this.localPlayer.grounded,
            dashing: this.localPlayer.dashTimer > 0,
            hp: this.localPlayer.hp,
            alive: this.localPlayer.alive,
            weaponId: this.localPlayer.weaponId,
            ammo: this.localPlayer.ammo,
            reloading: this.localPlayer.reloading,
            kills: this.localPlayer.kills,
            deaths: this.localPlayer.deaths,
            dashCooldownRatio:
              this.localPlayer.dashCooldownTimer <= 0
                ? 1
                : Math.max(0, 1 - this.localPlayer.dashCooldownTimer / PHYSICS.dashCooldown),
            blocking: this.localPlayer.blockTimer > 0,
            blockCooldownRatio:
              this.localPlayer.blockCooldownTimer <= 0
                ? 1
                : Math.max(0, 1 - this.localPlayer.blockCooldownTimer / Math.max(0.1, this.localPlayer.blockCooldownMax)),
            empowered: this.localPlayer.empowered,
            slowed: this.localPlayer.slowTimer > 0,
            poisoned: this.localPlayer.poisonTimer > 0,
            aegisReady: this.localPlayer.aegisReady,
            cloaked: this.localPlayer.cloakTimer > 0,
            chaosSurgeKind: this.localPlayer.chaosSurgeKind,
            loadout: this.localLoadout,
          });
        }

        if (this.netRole === 'host') {
          // 25Hz smooth gimmick/hazard authority snapshots
          this.gimmickSyncAccum += dt;
          if (this.gimmickSyncAccum >= 1 / 25) {
            this.gimmickSyncAccum = 0;
            this.net.send({
              type: 'gimmicks_sync',
              payload: serializeGimmicks(this.gimmicks),
            });
          }

          // 20Hz authoritative sync for active physics projectiles (sawblades, boomerangs, vortex orbs, mortar, sticky)
          this.projSyncAccum += dt;
          if (this.projSyncAccum >= 1 / 20 && this.projectiles.length > 0) {
            this.projSyncAccum = 0;
            const synced = this.projectiles
              .filter(
                (p) =>
                  p.isSawblade ||
                  p.boomerangOwner ||
                  p.isVortexOrb ||
                  p.weaponId === 'mortar' ||
                  p.weaponId === 'sticky'
              )
              .slice(0, 16)
              .map((p) => ({
                id: p.id,
                ownerId: p.ownerId,
                weaponId: p.weaponId,
                x: p.x,
                y: p.y,
                vx: p.vx,
                vy: p.vy,
                radius: p.radius,
                color: p.color,
                isSawblade: p.isSawblade,
                boomerangOwner: p.boomerangOwner,
                boomerangPhase: p.boomerangPhase,
                isVortexOrb: p.isVortexOrb,
              }));
            if (synced.length > 0) {
              this.net.send({ type: 'projectiles_sync', projectiles: synced });
            }
          }

          // 15Hz bots & pedestal sync
          this.botSyncAccum += dt;
          if (this.botSyncAccum >= 1 / 15) {
            this.botSyncAccum = 0;
            if (this.bots.length > 0) {
              this.net.send({
                type: 'bots_sync',
                bots: this.bots.map((b) => ({
                  id: b.id,
                  x: b.x,
                  y: b.y,
                  vx: b.vx,
                  vy: b.vy,
                  hp: b.hp,
                  alive: b.alive,
                  respawnTimer: b.respawnTimer,
                  hitFlashTimer: b.hitFlashTimer,
                  patrolDir: b.patrolDir,
                })),
              });
            }
            this.net.send({
              type: 'pedestals_sync',
              pedestals: this.pedestals.map((p) => ({
                id: p.id,
                weaponId: p.weaponId,
                available: p.available,
                respawnTimer: p.respawnTimer,
              })),
            });
          }
        }
      }
    } else if (this.mode === 'title') {
      this.elapsedTime += dt;
      const mouse = this.input.getMouseWorld();
      updatePlayerIdle(this.localPlayer, mouse.x, mouse.y, this.input.getHasMouseMoved(), dt);
      const lp = this.localPlayer;
      const lr = Math.min(lp.w, lp.h) * 0.58 + 1.5;
      stepCosmeticPhysics(
        lp.cosmetics,
        lp.x + lp.w * 0.5,
        lp.y + lp.h * 0.5,
        lr,
        lp.vx,
        lp.vy,
        lp.facing,
        lp.scaleY,
        dt,
        this.elapsedTime
      );
      // Animate gimmicks live in the lobby preview (non-lethal visual motion)
      stepGimmicks(this.gimmicks, this.arena, { ...this.localPlayer, alive: false }, null, [], dt, true);
      this.effects.update(dt, getEffectiveSolids(this.arena, this.gimmicks), this.arena.theme.atmosphere, this.gimmicks);

      const titleCam = computeCameraTarget(
        WORLD_WIDTH,
        WORLD_HEIGHT,
        this.cssWidth,
        this.cssHeight,
        true,
        this.localPlayer,
        this.remotePlayer,
        mouse
      );
      stepCamera(this.camera, titleCam, dt, {
        worldWidth: WORLD_WIDTH,
        worldHeight: WORLD_HEIGHT,
        cssWidth: this.cssWidth,
        cssHeight: this.cssHeight,
      });
      stepCameraFocusLayer(this.victoryLayer, null, dt);
      this.updateViewportTransform();
    }

    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    this.kickX = damp(this.kickX, 0, 18, dt);
    this.kickY = damp(this.kickY, 0, 18, dt);
    this.crosshairKick = damp(this.crosshairKick, 0, 15, dt);

    const shakeMag = this.trauma * this.trauma * 6.0;
    const shakeX = this.kickX + (Math.random() * 2 - 1) * shakeMag;
    const shakeY = this.kickY + (Math.random() * 2 - 1) * shakeMag;

    if (this.ctx) {
      renderGame(this.ctx, this.transform, {
        arena: this.arena,
        gimmicks: this.gimmicks,
        cameraX: this.effectiveCamera.x,
        cameraY: this.effectiveCamera.y,
        localPlayer: this.localPlayer,
        remotePlayer: this.remotePlayer,
        pedestals: this.pedestals,
        bots: this.bots,
        projectiles: this.projectiles,
        zones: this.zones,
        beamEffects: this.beamEffects,
        effects: this.effects,
        mode: this.mode,
        mouseWorld: this.input.getMouseWorld(),
        hasMouseMoved: this.input.getHasMouseMoved(),
        isMouseInside: this.input.getIsMouseInside(),
        shakeOffsetX: shakeX,
        shakeOffsetY: shakeY,
        crosshairKick: this.crosshairKick,
        time: this.elapsedTime,
      });
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
