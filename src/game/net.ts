import Peer, { type DataConnection } from 'peerjs';
import type { ConnectionStatus, NetMessage, NetRole } from './types';

export const ROOM_PREFIX = 'neonrounds-v1-';
export const PING_INTERVAL_MS = 1500;
export const CONNECT_TIMEOUT_MS = 15000;
export const MAX_JOIN_RETRIES = 1;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Public STUN + static ExpressTURN relay servers for reliable WebRTC NAT traversal
 * across home Wi-Fi, 4G/5G mobile data, and strict CGNAT/firewall routers.
 */
export const PEER_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    {
      urls: [
        'turn:free.expressturn.com:3478',
        'turn:free.expressturn.com:3478?transport=tcp',
      ],
      username: '000000002114077600',
      credential: 'smOJBsW7jpTnZDia4jtEonrrwoM=',
    },
  ],
  iceCandidatePoolSize: 10,
};

/**
 * Builds the RTCConfiguration for PeerJS, forcing `iceTransportPolicy: 'relay'`
 * when Strict Network Mode (Relay) is enabled.
 */
export function buildPeerIceConfig(relayOnly = false): RTCConfiguration {
  return relayOnly
    ? {
        ...PEER_ICE_CONFIG,
        iceTransportPolicy: 'relay',
      }
    : {
        ...PEER_ICE_CONFIG,
      };
}

export const PEER_CONSTRUCTOR_OPTIONS = {
  secure: true,
  config: PEER_ICE_CONFIG,
} as const;

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

/** Namespaced internal PeerJS ID preventing collisions with other PeerJS users globally. */
export function buildPeerId(code: string): string {
  return `${ROOM_PREFIX}${sanitizeRoomCode(code)}`;
}

/** Builds a clean 1-click invite URL for the current deployment origin & pathname. */
export function buildInviteLink(origin: string, pathname: string, code: string): string {
  const cleanCode = sanitizeRoomCode(code);
  const cleanPath = pathname || '/';
  return `${origin}${cleanPath}?room=${cleanCode}`;
}

/** Extracts a valid 4-character room code from URL query string (`?room=XXXX`), or null. */
export function parseRoomCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('room');
    if (!raw) return null;
    const clean = sanitizeRoomCode(raw);
    return clean.length === 4 ? clean : null;
  } catch {
    return null;
  }
}

/**
 * Maps PeerJS / WebRTC error types to clear, actionable diagnostic messages.
 */
export function mapPeerErrorMessage(errType: string, roomCode?: string): string {
  const cleanCode = roomCode ? sanitizeRoomCode(roomCode) : '';
  switch (errType) {
    case 'peer-unavailable':
      return cleanCode
        ? `Room ${cleanCode} not found (check code)`
        : 'Room not found (check code)';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Signaling server unreachable';
    case 'browser-incompatible':
      return 'WebRTC unsupported in this browser';
    case 'ssl-unavailable':
      return 'Secure connection (HTTPS) required';
    case 'webrtc':
      return 'ICE/Firewall negotiation failed — Retry';
    case 'invalid-id':
    case 'invalid-key':
      return 'Invalid room code (check code)';
    case 'timeout':
      return 'ICE/Firewall timeout — Retry';
    default:
      return errType
        ? `Connection failed (${errType}) — Retry`
        : 'Connection Failed — Retry';
  }
}

/** Human-readable status copy matching internet multiplayer UX requirements. */
export function formatConnectionStatus(status: ConnectionStatus, detail?: string): string {
  const trimmed = detail ? detail.trim() : '';
  switch (status) {
    case 'creating':
      return trimmed || 'Creating Room...';
    case 'waiting':
      return trimmed || 'Waiting for Opponent...';
    case 'connecting':
      return trimmed || 'Connecting...';
    case 'connected':
      return trimmed || 'Connected';
    case 'error':
      return trimmed || 'Connection Failed — Retry';
    default:
      return '';
  }
}

/** Exponentially smooths RTT latency readings so the live PING readout stays readable. */
export function smoothPingRtt(prevMs: number | null, sampleMs: number): number {
  const clamped = Math.max(1, Math.min(999, Math.round(sampleMs)));
  if (prevMs === null || !Number.isFinite(prevMs)) return clamped;
  return Math.max(1, Math.round(prevMs * 0.65 + clamped * 0.35));
}

export type PingQuality = 'good' | 'fair' | 'poor';

export function getPingQuality(pingMs: number | null): PingQuality {
  if (pingMs === null) return 'fair';
  if (pingMs <= 65) return 'good';
  if (pingMs <= 130) return 'fair';
  return 'poor';
}

export interface NetCallbacks {
  onStatusChange: (status: ConnectionStatus, error?: string) => void;
  onPeerConnected: (role: NetRole) => void;
  onPeerDisconnected: () => void;
  onPingUpdate?: (pingMs: number | null) => void;
  onMessage: (msg: NetMessage) => void;
}

/**
 * Internet-ready PeerJS WebRTC P2P multiplayer manager.
 * - Traverses home Wi-Fi, 4G/5G mobile data, and strict CGNAT via STUN + TURN relays
 * - Uses namespaced IDs (`neonrounds-v1-XXXX`) mapped from normalized 4-character codes
 * - Waits for `peer.on('open')` before calling `peer.connect(...)`
 * - Enforces a 15s handshake timeout with 1 automatic retry on ICE/firewall timeout
 * - Keeps signaling connection alive via automatic `peer.reconnect()` on drop
 * - Runs a 1.5s ping/pong heartbeat for live RTT latency monitoring
 */
export class PeerNetManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private role: NetRole = 'offline';
  private roomCode = '';
  private pingMs: number | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;
  private joinRetriesLeft = 0;
  private relayOnly = false;
  private callbacks: NetCallbacks;

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
  }

  public setRelayOnly(enabled: boolean): void {
    this.relayOnly = enabled;
  }

  public getRelayOnly(): boolean {
    return this.relayOnly;
  }

  public getRole(): NetRole {
    return this.role;
  }

  public getRoomCode(): string {
    return this.roomCode;
  }

  public getPingMs(): number | null {
    return this.pingMs;
  }

  public isConnected(): boolean {
    return Boolean(this.conn && this.conn.open);
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimeout !== null) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  private teardownPeerOnly(): void {
    this.clearTimers();
    this.pingMs = null;
    this.callbacks.onPingUpdate?.(null);
    if (this.conn) {
      const oldConn = this.conn;
      this.conn = null;
      try {
        oldConn.close();
      } catch {
        // ignore
      }
    }
    if (this.peer) {
      const oldPeer = this.peer;
      this.peer = null;
      try {
        oldPeer.destroy();
      } catch {
        // ignore
      }
    }
  }

  private attachSignalingReconnect(peer: Peer): void {
    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      // Keep Host waiting in lobby & active sessions reachable on the signaling server
      try {
        peer.reconnect();
      } catch {
        // Ignore if peer already torn down
      }
    });
  }

  private startHeartbeat(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    const sendPing = () => {
      if (this.conn && this.conn.open) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    // Immediate first ping so the Online Pre-Match Lobby displays live RTT right away
    sendPing();
    this.pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
  }

  public hostRoom(relayOnly?: boolean): string {
    if (relayOnly !== undefined) this.relayOnly = relayOnly;
    this.disconnect();
    const code = generateRoomCode();
    this.roomCode = code;
    this.role = 'host';
    this.callbacks.onStatusChange('creating');

    const peer = new Peer(buildPeerId(code), {
      secure: PEER_CONSTRUCTOR_OPTIONS.secure,
      config: buildPeerIceConfig(this.relayOnly),
    });
    this.peer = peer;
    this.attachSignalingReconnect(peer);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.callbacks.onStatusChange('waiting');
    });

    peer.on('connection', (connection) => {
      if (this.peer !== peer) return;
      // Only allow 1 remote guest in this 2-player arena
      if (this.conn && this.conn.open) {
        connection.close();
        return;
      }
      this.setupConnection(connection, 'host');
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id') {
        // Rare 4-char collision: retry automatically with a fresh code
        this.hostRoom(this.relayOnly);
        return;
      }
      // Don't drop a live connected P2P game over a transient signaling blip
      if (this.isConnected() && (err.type === 'network' || err.type === 'socket-error')) {
        return;
      }
      this.clearTimers();
      this.callbacks.onStatusChange('error', mapPeerErrorMessage(err.type));
    });

    return code;
  }

  public joinRoom(rawCode: string, relayOnly?: boolean): void {
    if (relayOnly !== undefined) this.relayOnly = relayOnly;
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.callbacks.onStatusChange('error', 'Enter a 4-character room code.');
      return;
    }

    this.disconnect();
    this.roomCode = code;
    this.role = 'client';
    this.joinRetriesLeft = MAX_JOIN_RETRIES;
    this.attemptJoin(code, false);
  }

  private attemptJoin(code: string, isRetry: boolean): void {
    this.teardownPeerOnly();
    this.roomCode = code;
    this.role = 'client';
    this.callbacks.onStatusChange(
      'connecting',
      isRetry ? 'ICE/Firewall timeout — Retrying...' : 'Connecting...'
    );

    const peer = new Peer({
      secure: PEER_CONSTRUCTOR_OPTIONS.secure,
      config: buildPeerIceConfig(this.relayOnly),
    });
    this.peer = peer;
    this.attachSignalingReconnect(peer);

    // Prevent hanging indefinitely on unreachable rooms or strict symmetric NATs;
    // automatically retry once before surfacing the final diagnostic error.
    this.connectTimeout = setTimeout(() => {
      if (this.peer !== peer || (this.conn && this.conn.open)) return;
      if (this.joinRetriesLeft > 0) {
        this.joinRetriesLeft -= 1;
        this.attemptJoin(code, true);
        return;
      }
      this.teardownPeerOnly();
      this.role = 'offline';
      this.callbacks.onStatusChange('error', mapPeerErrorMessage('timeout', code));
    }, CONNECT_TIMEOUT_MS);

    let connectInitiated = false;
    peer.on('open', () => {
      if (this.peer !== peer || connectInitiated) return;
      connectInitiated = true;
      const connection = peer.connect(buildPeerId(code), {
        reliable: true,
        serialization: 'json',
      });
      this.setupConnection(connection, 'client');
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // Don't interrupt an already-open P2P match over a transient signaling blip
      if (this.isConnected() && (err.type === 'network' || err.type === 'socket-error')) {
        return;
      }
      this.clearTimers();
      this.callbacks.onStatusChange('error', mapPeerErrorMessage(err.type, code));
    });
  }

  private setupConnection(connection: DataConnection, role: NetRole): void {
    this.conn = connection;

    connection.on('open', () => {
      if (this.conn !== connection) return;
      if (this.connectTimeout !== null) {
        clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
      this.joinRetriesLeft = 0;
      this.pingMs = null;
      this.callbacks.onStatusChange('connected');
      this.callbacks.onPeerConnected(role);
      this.startHeartbeat();
    });

    connection.on('data', (data) => {
      if (this.conn !== connection) return;
      if (!data || typeof data !== 'object' || !('type' in (data as Record<string, unknown>))) {
        return;
      }
      const msg = data as NetMessage;
      if (msg.type === 'ping') {
        this.send({ type: 'pong', t: msg.t });
        return;
      }
      if (msg.type === 'pong') {
        const rtt = performance.now() - msg.t;
        this.pingMs = smoothPingRtt(this.pingMs, rtt);
        this.callbacks.onPingUpdate?.(this.pingMs);
        return;
      }
      this.callbacks.onMessage(msg);
    });

    connection.on('close', () => {
      if (this.conn !== connection) return;
      this.conn = null;
      this.clearTimers();
      this.pingMs = null;
      this.callbacks.onPingUpdate?.(null);
      this.callbacks.onPeerDisconnected();
      if (this.role === 'host') {
        this.callbacks.onStatusChange('waiting');
      } else {
        this.callbacks.onStatusChange('error', 'Opponent left or connection dropped — Retry');
      }
    });

    connection.on('error', () => {
      if (this.conn !== connection) return;
      this.clearTimers();
      this.callbacks.onStatusChange('error', mapPeerErrorMessage('webrtc', this.roomCode));
    });
  }

  public send(msg: NetMessage): void {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(msg);
      } catch {
        // Ignore transient channel write errors during teardown
      }
    }
  }

  public disconnect(): void {
    this.joinRetriesLeft = 0;
    this.teardownPeerOnly();
    this.role = 'offline';
    this.roomCode = '';
    this.callbacks.onStatusChange('idle');
  }
}
