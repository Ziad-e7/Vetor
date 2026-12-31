import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInviteLink,
  buildPeerId,
  formatConnectionStatus,
  getPingQuality,
  parseRoomCodeFromSearch,
  PEER_ICE_CONFIG,
  ROOM_PREFIX,
  smoothPingRtt,
} from './net';

test('PEER_ICE_CONFIG includes Google and Cloudflare public STUN servers', () => {
  const urls = (PEER_ICE_CONFIG.iceServers ?? []).flatMap((s) =>
    Array.isArray(s.urls) ? s.urls : [s.urls]
  );
  assert.ok(urls.includes('stun:stun.l.google.com:19302'));
  assert.ok(urls.includes('stun:stun1.l.google.com:19302'));
  assert.ok(urls.includes('stun:stun.cloudflare.com:3478'));
});

test('buildPeerId namespaces 4-character room codes cleanly under neonrounds-v1-', () => {
  assert.equal(ROOM_PREFIX, 'neonrounds-v1-');
  assert.equal(buildPeerId('ab9k'), 'neonrounds-v1-AB9K');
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

test('formatConnectionStatus maps all lifecycle states to crisp user copy', () => {
  assert.equal(formatConnectionStatus('creating'), 'Creating Room...');
  assert.equal(formatConnectionStatus('waiting'), 'Waiting for Opponent...');
  assert.equal(formatConnectionStatus('connecting'), 'Connecting...');
  assert.equal(formatConnectionStatus('connected'), 'Connected');
  assert.equal(formatConnectionStatus('error'), 'Connection Failed — Retry');
  assert.equal(formatConnectionStatus('error', 'Room ABCD not found — Retry'), 'Room ABCD not found — Retry');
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
