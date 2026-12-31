import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRemoteRoundEnd,
  canRegisterElimination,
  COUNTDOWN_STEP_DURATION,
  createInitialMatchState,
  FIGHT_FLASH_DURATION,
  getMatchFinaleCopy,
  getRoundBannerCopy,
  getRoundTrackerMeta,
  getTimeScaleForMatch,
  isMatchInputLocked,
  MATCH_ROUNDS_TO_WIN,
  registerRoundWin,
  resetStateForRematch,
  ROUND_BANNER_DURATION,
  ROUND_SLOWMO_DURATION,
  stepMatchState,
  WIPE_HOLD_DURATION,
  WIPE_IN_DURATION,
  WIPE_OUT_DURATION,
} from './match';

test('initial match state starts cleanly with 0-0 and optional 3-2-1 countdown lock', () => {
  const s = createInitialMatchState(true, true);
  assert.equal(s.roundsToWin, MATCH_ROUNDS_TO_WIN);
  assert.equal(s.p1Wins, 0);
  assert.equal(s.p2Wins, 0);
  assert.equal(s.phase, 'countdown');
  assert.equal(s.countdownStep, 3);
  assert.equal(isMatchInputLocked(s), true);
  assert.equal(canRegisterElimination(s), false);
});

test('countdown steps 3 -> 2 -> 1 -> FIGHT -> live and unlocks movement on FIGHT', () => {
  const s = createInitialMatchState(true, true);

  const e2 = stepMatchState(s, COUNTDOWN_STEP_DURATION + 0.01, true);
  assert.equal(s.countdownStep, 2);
  assert.ok(e2.some((e) => e.type === 'countdown_tick' && e.step === 2));
  assert.equal(isMatchInputLocked(s), true);

  const e1 = stepMatchState(s, COUNTDOWN_STEP_DURATION + 0.01, true);
  assert.equal(s.countdownStep, 1);
  assert.ok(e1.some((e) => e.type === 'countdown_tick' && e.step === 1));

  const ef = stepMatchState(s, COUNTDOWN_STEP_DURATION + 0.01, true);
  assert.equal(s.countdownStep, 0);
  assert.ok(ef.some((e) => e.type === 'countdown_fight'));
  assert.equal(isMatchInputLocked(s), false); // snappy unlock on FIGHT!

  const el = stepMatchState(s, FIGHT_FLASH_DURATION + 0.01, true);
  assert.equal(s.phase, 'live');
  assert.ok(el.some((e) => e.type === 'round_live'));
  assert.equal(canRegisterElimination(s), true);
});

test('round win triggers 0.8s slow-mo, ignores duplicate eliminations, and emits banner copy', () => {
  const s = createInitialMatchState(true, false);
  const ok = registerRoundWin(s, 'p1', 640, 420);
  assert.equal(ok, true);
  assert.equal(s.p1Wins, 1);
  assert.equal(s.p2Wins, 0);
  assert.equal(s.phase, 'round_end');
  assert.equal(s.pipPulsePlayerId, 'p1');
  assert.ok(getTimeScaleForMatch(s) < 0.3, 'should enter slow-motion immediately on elimination');

  // Duplicate elimination in same round must be ignored
  assert.equal(registerRoundWin(s, 'p2', 500, 400), false);
  assert.equal(s.p2Wins, 0);

  // Perspective-aware banner text
  const p1Banner = getRoundBannerCopy(s, 'p1');
  const p2Banner = getRoundBannerCopy(s, 'p2');
  assert.equal(p1Banner.headline, 'ROUND 1 — P1 TAKES IT');
  assert.equal(p1Banner.subline, 'YOU WIN THE ROUND');
  assert.equal(p2Banner.subline, 'OPPONENT TAKES ROUND');

  // Time scale eases upward after the initial 0.8s freeze
  stepMatchState(s, ROUND_SLOWMO_DURATION + 0.5, false);
  assert.ok(getTimeScaleForMatch(s) > 0.35);
});

test('Host transitions round_end -> wipe_out -> wipe_hold -> wipe_in -> countdown cleanly', () => {
  const s = createInitialMatchState(true, false);
  registerRoundWin(s, 'p2', 800, 500);

  // Joiner does not initiate wipe autonomously
  const clientEvs = stepMatchState(s, ROUND_BANNER_DURATION + 0.1, false);
  assert.equal(clientEvs.length, 0);
  assert.equal(s.phase, 'round_end');

  // Host initiates wipe
  s.phaseTimer = 0.01;
  const hostEv1 = stepMatchState(s, 0.02, true);
  assert.equal(s.phase, 'wipe_out');
  assert.ok(hostEv1.some((e) => e.type === 'start_wipe'));

  const hostEv2 = stepMatchState(s, WIPE_OUT_DURATION + 0.01, true);
  assert.equal(s.phase, 'wipe_hold');
  assert.ok(hostEv2.some((e) => e.type === 'wipe_swap'));
  assert.equal(s.wipeProgress, 1);

  stepMatchState(s, WIPE_HOLD_DURATION + 0.01, true);
  assert.equal(s.phase, 'wipe_in');

  const hostEv4 = stepMatchState(s, WIPE_IN_DURATION + 0.01, true);
  assert.equal(s.phase, 'countdown');
  assert.equal(s.countdownStep, 3);
  assert.ok(hostEv4.some((e) => e.type === 'wipe_done'));
});

test('reaching 3 wins triggers Grand Final match_over with VICTORY/DEFEAT perspective copy', () => {
  const s = createInitialMatchState(true, false);
  s.p1Wins = 2;
  s.p2Wins = 1;
  s.roundNumber = 4;

  registerRoundWin(s, 'p1', 900, 300);
  assert.equal(s.phase, 'match_over');
  assert.equal(s.matchWinnerId, 'p1');
  assert.equal(s.p1Wins, 3);

  const p1Finale = getMatchFinaleCopy(s, 'p1');
  const p2Finale = getMatchFinaleCopy(s, 'p2');
  assert.equal(p1Finale.title, 'VICTORY');
  assert.equal(p1Finale.scoreText, '3 — 1');
  assert.equal(p2Finale.title, 'DEFEAT');
  assert.equal(p2Finale.scoreText, '3 — 1');

  // Rematch resets cleanly to 0-0 and triggers screen wipe
  resetStateForRematch(s);
  assert.equal(s.p1Wins, 0);
  assert.equal(s.p2Wins, 0);
  assert.equal(s.roundNumber, 1);
  assert.equal(s.matchWinnerId, null);
  assert.equal(s.phase, 'wipe_out');
});

test('applyRemoteRoundEnd keeps Joiner state synced identically with Host', () => {
  const client = createInitialMatchState(true, false);
  applyRemoteRoundEnd(client, {
    roundNumber: 3,
    winnerId: 'p2',
    p1Wins: 1,
    p2Wins: 2,
    elimX: 412,
    elimY: 618,
    isMatchOver: false,
  });
  assert.equal(client.roundNumber, 3);
  assert.equal(client.p1Wins, 1);
  assert.equal(client.p2Wins, 2);
  assert.equal(client.lastWinnerId, 'p2');
  assert.equal(client.phase, 'round_end');
});

test('getRoundTrackerMeta detects P1, P2, double match point, and resets cleanly on rematch', () => {
  const base = {
    roundNumber: 1,
    roundsToWin: 3,
    p1Wins: 0,
    p2Wins: 0,
    matchPhase: 'live' as const,
    localPlayerId: 'p1' as const,
    p1Color: '#f5f6fa',
    p2Color: '#22d3ee',
    isOnline: true,
  };

  const initial = getRoundTrackerMeta(base);
  assert.equal(initial.centerLabel, 'R1');
  assert.equal(initial.isMatchPoint, false);
  assert.equal(initial.p1RoleTag, 'YOU');
  assert.equal(initial.p2RoleTag, 'OPP');

  const p1Mp = getRoundTrackerMeta({ ...base, roundNumber: 4, p1Wins: 2, p2Wins: 1 });
  assert.equal(p1Mp.isMatchPoint, true);
  assert.equal(p1Mp.p1MatchPoint, true);
  assert.equal(p1Mp.p2MatchPoint, false);
  assert.equal(p1Mp.isDoubleMatchPoint, false);
  assert.equal(p1Mp.matchPointColor, '#f5f6fa');

  const p2Mp = getRoundTrackerMeta({
    ...base,
    roundNumber: 4,
    p1Wins: 1,
    p2Wins: 2,
    localPlayerId: 'p2',
  });
  assert.equal(p2Mp.isMatchPoint, true);
  assert.equal(p2Mp.p2MatchPoint, true);
  assert.equal(p2Mp.matchPointColor, '#22d3ee');
  assert.equal(p2Mp.p1RoleTag, 'OPP');
  assert.equal(p2Mp.p2RoleTag, 'YOU');

  const bothMp = getRoundTrackerMeta({ ...base, roundNumber: 5, p1Wins: 2, p2Wins: 2 });
  assert.equal(bothMp.isMatchPoint, true);
  assert.equal(bothMp.isDoubleMatchPoint, true);
  assert.equal(bothMp.matchPointColor, '#f59e0b');

  const over = getRoundTrackerMeta({
    ...base,
    roundNumber: 5,
    p1Wins: 3,
    p2Wins: 2,
    matchPhase: 'match_over',
  });
  assert.equal(over.isMatchPoint, false);

  // After rematch reset back to 0-0
  const s = createInitialMatchState(true, false);
  s.p1Wins = 2;
  s.p2Wins = 2;
  resetStateForRematch(s);
  const resetMeta = getRoundTrackerMeta({
    ...base,
    roundNumber: s.roundNumber,
    p1Wins: s.p1Wins,
    p2Wins: s.p2Wins,
    matchPhase: s.phase,
  });
  assert.equal(resetMeta.centerLabel, 'R1');
  assert.equal(resetMeta.isMatchPoint, false);
});

