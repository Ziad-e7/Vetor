import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInviteLink,
  buildPeerId,
  CONNECT_TIMEOUT_MS,
  formatConnectionStatus,
  getPingQuality,
  mapPeerErrorMessage,
  MAX_JOIN_RETRIES,
  parseRoomCodeFromSearch,
  PEER_CONSTRUCTOR_OPTIONS,
  PEER_ICE_CONFIG,
  ROOM_PREFIX,
  sanitizeRoomCode,
  smoothPingRtt,
} from './net';

test('PEER_ICE_CONFIG includes public STUN and openrelay TURN servers for strict NATs', () => {
  const servers = PEER_ICE_CONFIG.iceServers ?? [];
  const urls = servers.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]));

  assert.ok(urls.includes('stun:stun.l.google.com:19302'));
  assert.ok(urls.includes('stun:stun1.l.google.com:19302'));
  assert.ok(urls.includes('stun:stun.cloudflare.com:3478'));
  assert.ok(urls.includes('turn:openrelay.metered.ca:80'));
  assert.ok(urls.includes('turn:openrelay.metered.ca:443'));
  assert.ok(urls.includes('turn:openrelay.metered.ca:443?transport=tcp'));

  const turnServers = servers.filter((s) => String(s.urls).startsWith('turn:'));
  assert.equal(turnServers.length, 3);
  for (const s of turnServers) {
    assert.equal(s.username, 'openrelayproject');
    assert.equal(s.credential, 'openrelayproject');
  }

  assert.equal(PEER_CONSTRUCTOR_OPTIONS.secure, true);
  assert.equal(PEER_CONSTRUCTOR_OPTIONS.debug, 1);
  assert.equal(CONNECT_TIMEOUT_MS, 15000);
  assert.equal(MAX_JOIN_RETRIES, 1);
});

test('sanitizeRoomCode trims spaces, uppercases, and strips invalid characters', () => {
  assert.equal(sanitizeRoomCode('  ab9k  '), 'AB9K');
  assert.equal(sanitizeRoomCode('x-7!k299'), 'X7K2');
  assert.equal(sanitizeRoomCode('  k 4 m 9 '), 'K4M9');
});

test('buildPeerId namespaces 4-character room codes cleanly under neonrounds-v1-', () => {
  assert.equal(ROOM_PREFIX, 'neonrounds-v1-');
  assert.equal(buildPeerId('  ab9k '), 'neonrounds-v1-AB9K');
  assert.equal(buildPeerId('x-7!k299'), 'neonrounds-v1-X7K2');
});

test('buildInviteLink and parseRoomCodeFromSearch round-trip cleanly', () => {
  const link = buildInviteLink('https://example.com', '/play', 'k4m9');
  assert.equal(link, 'https://example.com/play?room=K4M9');

  const url = new URL(link);
  assert.equal(parseRoomCodeFromSearch(url.search), 'K4M9');
  assert.equal(parseRoomCodeFromSearch('?room=ab'), null);
  assert.equal(parseRoomCodeFromSearch('?foo=bar'), null);
  assert.equal(parseRoomCodeFromSearch('?room=x9-z2'), 'X9Z2');
});

test('mapPeerErrorMessage produces crisp diagnostic messages for PeerJS error types', () => {
  assert.equal(mapPeerErrorMessage('peer-unavailable', 'ab12'), 'Room AB12 not found (check code)');
  assert.equal(mapPeerErrorMessage('peer-unavailable'), 'Room not found (check code)');
  assert.equal(mapPeerErrorMessage('network'), 'Signaling server unreachable');
  assert.equal(mapPeerErrorMessage('server-error'), 'Signaling server unreachable');
  assert.equal(mapPeerErrorMessage('socket-error'), 'Signaling server unreachable');
  assert.equal(mapPeerErrorMessage('socket-closed'), 'Signaling server unreachable');
  assert.equal(mapPeerErrorMessage('timeout', 'xy99'), 'ICE/Firewall timeout — Retry');
  assert.equal(mapPeerErrorMessage('webrtc'), 'ICE/Firewall negotiation failed — Retry');
});

test('formatConnectionStatus maps all lifecycle states and preserves retry details', () => {
  assert.equal(formatConnectionStatus('creating'), 'Creating Room...');
  assert.equal(formatConnectionStatus('waiting'), 'Waiting for Opponent...');
  assert.equal(formatConnectionStatus('connecting'), 'Connecting...');
  assert.equal(
    formatConnectionStatus('connecting', 'ICE/Firewall timeout — Retrying...'),
    'ICE/Firewall timeout — Retrying...'
  );
  assert.equal(formatConnectionStatus('connected'), 'Connected');
  assert.equal(formatConnectionStatus('error'), 'Connection Failed — Retry');
  assert.equal(
    formatConnectionStatus('error', 'Room ABCD not found (check code)'),
    'Room ABCD not found (check code)'
  );
});

test('smoothPingRtt smooths latency spikes and getPingQuality classifies accurately', () => {
  assert.equal(smoothPingRtt(null, 48.4), 48);
  assert.equal(smoothPingRtt(50, 100), 68);
  assert.equal(smoothPingRtt(60, -10), 39);
  assert.equal(smoothPingRtt(50, 5000), 382);

  assert.equal(getPingQuality(35), 'good');
  assert.equal(getPingQuality(95), 'fair');
  assert.equal(getPingQuality(160), 'poor');
});
