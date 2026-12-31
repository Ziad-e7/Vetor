import Peer, { type DataConnection } from 'peerjs';
import type { ConnectionStatus, NetMessage, NetRole } from './types';

export const ROOM_PREFIX = 'neonrounds-v1-';
export const PING_INTERVAL_MS = 1500;
export const CONNECT_TIMEOUT_MS = 14000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Public STUN servers for reliable WebRTC NAT traversal across home Wi-Fi, 4G/5G, and routers.
 */
export const PEER_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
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

/** Human-readable status copy matching internet multiplayer UX requirements. */
export function formatConnectionStatus(status: ConnectionStatus, error?: string): string {
  switch (status) {
    case 'creating':
      return 'Creating Room...';
    case 'waiting':
      return 'Waiting for Opponent...';
    case 'connecting':
      return 'Connecting...';
    case 'connected':
      return 'Connected';
    case 'error':
      return error && error.trim().length > 0 ? error : 'Connection Failed — Retry';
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
 * - Traverses NATs via Google + Cloudflare STUN iceServers
 * - Uses namespaced IDs (`neonrounds-v1-XXXX`) mapped from crisp 4-character codes
 * - Runs a 1.5s ping/pong heartbeat for live RTT latency monitoring
 * - Enforces connection timeouts and graceful disconnect teardown
 */
export class PeerNetManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private role: NetRole = 'offline';
  private roomCode = '';
  private pingMs: number | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;
  private callbacks: NetCallbacks;

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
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

  public hostRoom(): string {
    this.disconnect();
    const code = generateRoomCode();
    this.roomCode = code;
    this.role = 'host';
    this.callbacks.onStatusChange('creating');

    const peer = new Peer(buildPeerId(code), {
      debug: 0,
      config: PEER_ICE_CONFIG,
    });
    this.peer = peer;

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

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      // Attempt signaling server reconnect transparently without killing active P2P session
      try {
        peer.reconnect();
      } catch {
        // Ignore if peer already torn down
      }
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id') {
        // Rare 4-char collision: retry automatically with a fresh code
        this.hostRoom();
        return;
      }
      this.clearTimers();
      this.callbacks.onStatusChange('error', 'Connection Failed — Retry');
    });

    return code;
  }

  public joinRoom(rawCode: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.callbacks.onStatusChange('error', 'Enter a 4-character room code.');
      return;
    }

    this.disconnect();
    this.roomCode = code;
    this.role = 'client';
    this.callbacks.onStatusChange('connecting');

    const peer = new Peer({
      debug: 0,
      config: PEER_ICE_CONFIG,
    });
    this.peer = peer;

    // Prevent hanging indefinitely on unreachable rooms or strict symmetric NATs
    this.connectTimeout = setTimeout(() => {
      if (this.peer === peer && (!this.conn || !this.conn.open)) {
        this.disconnect();
        this.callbacks.onStatusChange('error', 'Connection Failed — Retry');
      }
    }, CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const connection = peer.connect(buildPeerId(code), {
        reliable: true,
        serialization: 'json',
      });
      this.setupConnection(connection, 'client');
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this.clearTimers();
      const msg =
        err.type === 'peer-unavailable'
          ? `Room ${code} not found — Retry`
          : 'Connection Failed — Retry';
      this.callbacks.onStatusChange('error', msg);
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
        this.callbacks.onStatusChange('error', 'Connection Failed — Retry');
      }
    });

    connection.on('error', () => {
      if (this.conn !== connection) return;
      this.clearTimers();
      this.callbacks.onStatusChange('error', 'Connection Failed — Retry');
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
    this.clearTimers();
    this.pingMs = null;
    this.callbacks.onPingUpdate?.(null);
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = 'offline';
    this.roomCode = '';
    this.callbacks.onStatusChange('idle');
  }
}
