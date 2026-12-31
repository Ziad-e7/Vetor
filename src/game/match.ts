import { createShuffledDeck, drawDraftChoices, type CardId } from './cards';
import type { DraftTarget, MatchRoundState } from './types';

/**
 * Pure, DOM-free "First to 3 Rounds" match state machine for 1v1 PvP duels.
 * Authoritative on the Host; mirrored identically on the Joiner via PeerJS messages.
 */

export const MATCH_ROUNDS_TO_WIN = 3;
export const ROUND_SLOWMO_DURATION = 0.8;
export const ROUND_BANNER_DURATION = 2.2;
export const WIPE_OUT_DURATION = 0.34;
export const WIPE_HOLD_DURATION = 0.08;
export const WIPE_IN_DURATION = 0.36;
export const COUNTDOWN_STEP_DURATION = 0.52;
export const FIGHT_FLASH_DURATION = 0.45;

export type MatchTransitionEvent =
  | { type: 'start_draft'; pickerId: 'p1' | 'p2'; choices: CardId[] }
  | { type: 'start_wipe' }
  | { type: 'wipe_swap' }
  | { type: 'wipe_done' }
  | { type: 'countdown_tick'; step: number }
  | { type: 'countdown_fight' }
  | { type: 'round_live' };

export function createInitialMatchState(
  enabled: boolean,
  startWithCountdown = false,
  draftEnabled = false,
  draftTarget: DraftTarget = 'winner'
): MatchRoundState {
  return {
    enabled,
    roundsToWin: MATCH_ROUNDS_TO_WIN,
    roundNumber: 1,
    p1Wins: 0,
    p2Wins: 0,
    phase: enabled && startWithCountdown ? 'countdown' : 'live',
    phaseTimer: enabled && startWithCountdown ? COUNTDOWN_STEP_DURATION : 0,
    countdownStep: enabled && startWithCountdown ? 3 : 0,
    lastWinnerId: null,
    matchWinnerId: null,
    elimX: 0,
    elimY: 0,
    wipeProgress: 0,
    rematchRequestedByPeer: false,
    rematchSentByLocal: false,
    pipPulsePlayerId: null,
    draftEnabled,
    draftTarget,
    draftPickerId: null,
    draftChoices: [],
    draftHoveredIndex: null,
    draftSelectedIndex: null,
    draftDeck: createShuffledDeck(),
    p1Cards: [],
    p2Cards: [],
  };
}

/**
 * Returns simulation time scale for cinematic slow-motion beats.
 */
export function getTimeScaleForMatch(state: MatchRoundState): number {
  if (!state.enabled) return 1;
  if (state.phase === 'round_end') {
    const elapsed = ROUND_BANNER_DURATION - state.phaseTimer;
    if (elapsed < ROUND_SLOWMO_DURATION) {
      // Crisp 0.22x impact slow-mo during the first 0.8s
      return 0.22;
    }
    // Smoothly ease back up to 0.55x while the banner sits
    const t = Math.min(1, (elapsed - ROUND_SLOWMO_DURATION) / 0.45);
    return 0.22 + t * 0.33;
  }
  if (state.phase === 'match_over') {
    // Dreamy lingering slow-motion finale
    return 0.22;
  }
  return 1;
}

/**
 * True while players should be locked in place (during 3-2-1 countdown, wipe, or match over).
 */
export function isMatchInputLocked(state: MatchRoundState): boolean {
  if (!state.enabled) return false;
  if (state.phase === 'countdown') return state.countdownStep > 0;
  if (state.phase === 'draft') return true;
  if (state.phase === 'wipe_out' || state.phase === 'wipe_hold' || state.phase === 'wipe_in') {
    return true;
  }
  if (state.phase === 'match_over') return true;
  return false;
}

/**
 * True when round eliminations should be evaluated.
 */
export function canRegisterElimination(state: MatchRoundState): boolean {
  return state.enabled && state.phase === 'live';
}

/**
 * Authoritative round-win registration.
 * Returns true if accepted, false if ignored (e.g., already in round_end/match_over).
 */
export function registerRoundWin(
  state: MatchRoundState,
  winnerId: 'p1' | 'p2',
  elimX: number,
  elimY: number
): boolean {
  if (!canRegisterElimination(state)) return false;

  if (winnerId === 'p1') {
    state.p1Wins = Math.min(state.roundsToWin, state.p1Wins + 1);
  } else {
    state.p2Wins = Math.min(state.roundsToWin, state.p2Wins + 1);
  }

  state.lastWinnerId = winnerId;
  state.pipPulsePlayerId = winnerId;
  state.elimX = elimX;
  state.elimY = elimY;

  const isMatchOver = state.p1Wins >= state.roundsToWin || state.p2Wins >= state.roundsToWin;
  if (isMatchOver) {
    state.matchWinnerId = winnerId;
    state.phase = 'match_over';
    state.phaseTimer = 0;
  } else {
    state.phase = 'round_end';
    state.phaseTimer = ROUND_BANNER_DURATION;
  }
  return true;
}

/**
 * Applies a Host-broadcast round_end payload cleanly on the Joiner.
 */
export function applyRemoteRoundEnd(
  state: MatchRoundState,
  payload: {
    roundNumber: number;
    winnerId: 'p1' | 'p2';
    p1Wins: number;
    p2Wins: number;
    elimX: number;
    elimY: number;
    isMatchOver: boolean;
  }
): void {
  state.enabled = true;
  state.roundNumber = payload.roundNumber;
  state.p1Wins = payload.p1Wins;
  state.p2Wins = payload.p2Wins;
  state.lastWinnerId = payload.winnerId;
  state.pipPulsePlayerId = payload.winnerId;
  state.elimX = payload.elimX;
  state.elimY = payload.elimY;

  if (payload.isMatchOver) {
    state.matchWinnerId = payload.winnerId;
    state.phase = 'match_over';
    state.phaseTimer = 0;
  } else {
    state.phase = 'round_end';
    state.phaseTimer = ROUND_BANNER_DURATION;
  }
}

/**
 * Steps the match transition state machine using unscaled real delta time `realDt`.
 */
export function stepMatchState(
  state: MatchRoundState,
  realDt: number,
  isHost: boolean
): MatchTransitionEvent[] {
  const events: MatchTransitionEvent[] = [];
  if (!state.enabled || realDt <= 0) return events;

  switch (state.phase) {
    case 'round_end': {
      state.phaseTimer -= realDt;
      if (state.phaseTimer <= 0 && isHost) {
        if (state.draftEnabled) {
          const winnerId = state.lastWinnerId ?? 'p1';
          const pickerId: 'p1' | 'p2' =
            state.draftTarget === 'winner' ? winnerId : winnerId === 'p1' ? 'p2' : 'p1';
          const drawn = drawDraftChoices(state.draftDeck, 3);
          state.draftDeck = drawn.remaining;
          startDraftPhase(state, pickerId, drawn.choices);
          events.push({ type: 'start_draft', pickerId, choices: drawn.choices });
        } else {
          state.phase = 'wipe_out';
          state.phaseTimer = WIPE_OUT_DURATION;
          state.wipeProgress = 0;
          events.push({ type: 'start_wipe' });
        }
      }
      break;
    }

    case 'draft': {
      if (state.draftSelectedIndex !== null) {
        state.phaseTimer -= realDt;
        if (state.phaseTimer <= 0 && isHost) {
          state.phase = 'wipe_out';
          state.phaseTimer = WIPE_OUT_DURATION;
          state.wipeProgress = 0;
          state.draftChoices = [];
          state.draftHoveredIndex = null;
          state.draftSelectedIndex = null;
          events.push({ type: 'start_wipe' });
        }
      }
      break;
    }

    case 'wipe_out': {
      state.phaseTimer -= realDt;
      state.wipeProgress = Math.min(1, 1 - Math.max(0, state.phaseTimer) / WIPE_OUT_DURATION);
      if (state.phaseTimer <= 0) {
        state.wipeProgress = 1;
        state.phase = 'wipe_hold';
        state.phaseTimer = WIPE_HOLD_DURATION;
        events.push({ type: 'wipe_swap' });
      }
      break;
    }

    case 'wipe_hold': {
      state.phaseTimer -= realDt;
      state.wipeProgress = 1;
      if (state.phaseTimer <= 0) {
        state.phase = 'wipe_in';
        state.phaseTimer = WIPE_IN_DURATION;
        state.wipeProgress = 1;
      }
      break;
    }

    case 'wipe_in': {
      state.phaseTimer -= realDt;
      state.wipeProgress = Math.max(0, Math.max(0, state.phaseTimer) / WIPE_IN_DURATION);
      if (state.phaseTimer <= 0) {
        state.wipeProgress = 0;
        state.phase = 'countdown';
        state.countdownStep = 3;
        state.phaseTimer = COUNTDOWN_STEP_DURATION;
        state.pipPulsePlayerId = null;
        events.push({ type: 'wipe_done' });
        events.push({ type: 'countdown_tick', step: 3 });
      }
      break;
    }

    case 'countdown': {
      state.phaseTimer -= realDt;
      if (state.phaseTimer <= 0) {
        if (state.countdownStep > 1) {
          state.countdownStep -= 1;
          state.phaseTimer = COUNTDOWN_STEP_DURATION;
          events.push({ type: 'countdown_tick', step: state.countdownStep });
        } else if (state.countdownStep === 1) {
          state.countdownStep = 0; // FIGHT!
          state.phaseTimer = FIGHT_FLASH_DURATION;
          events.push({ type: 'countdown_fight' });
        } else {
          state.phase = 'live';
          state.phaseTimer = 0;
          events.push({ type: 'round_live' });
        }
      }
      break;
    }

    case 'match_over': {
      state.phaseTimer += realDt;
      break;
    }

    case 'live':
      break;
  }

  return events;
}

export function startDraftPhase(
  state: MatchRoundState,
  pickerId: 'p1' | 'p2',
  choices: readonly CardId[]
): void {
  state.phase = 'draft';
  state.phaseTimer = 0;
  state.draftPickerId = pickerId;
  state.draftChoices = [...choices];
  state.draftHoveredIndex = null;
  state.draftSelectedIndex = null;
  state.pipPulsePlayerId = null;
}

export function setDraftHover(state: MatchRoundState, index: number | null): void {
  if (state.phase !== 'draft' || state.draftSelectedIndex !== null) return;
  state.draftHoveredIndex = index;
}

export function confirmDraftPick(
  state: MatchRoundState,
  pickerId: 'p1' | 'p2',
  index: number,
  cardId: CardId
): boolean {
  if (state.phase !== 'draft' || state.draftSelectedIndex !== null) return false;
  state.draftSelectedIndex = index;
  state.draftHoveredIndex = index;
  state.phaseTimer = 0.65; // Crisp lock-in flash beat before screen wipe
  if (pickerId === 'p1') {
    state.p1Cards = [...state.p1Cards, cardId];
  } else {
    state.p2Cards = [...state.p2Cards, cardId];
  }
  return true;
}

export function startWipeForNextRound(
  state: MatchRoundState,
  roundNumber: number,
  p1Wins: number,
  p2Wins: number
): void {
  state.enabled = true;
  state.roundNumber = roundNumber;
  state.p1Wins = p1Wins;
  state.p2Wins = p2Wins;
  state.phase = 'wipe_out';
  state.phaseTimer = WIPE_OUT_DURATION;
  state.wipeProgress = 0;
  state.pipPulsePlayerId = null;
  state.draftChoices = [];
  state.draftHoveredIndex = null;
  state.draftSelectedIndex = null;
}

export function resetStateForRematch(state: MatchRoundState): void {
  state.enabled = true;
  state.roundNumber = 1;
  state.p1Wins = 0;
  state.p2Wins = 0;
  state.lastWinnerId = null;
  state.matchWinnerId = null;
  state.elimX = 0;
  state.elimY = 0;
  state.pipPulsePlayerId = null;
  state.rematchRequestedByPeer = false;
  state.rematchSentByLocal = false;
  state.phase = 'wipe_out';
  state.phaseTimer = WIPE_OUT_DURATION;
  state.wipeProgress = 0;
  state.draftPickerId = null;
  state.draftChoices = [];
  state.draftHoveredIndex = null;
  state.draftSelectedIndex = null;
  state.draftDeck = createShuffledDeck();
  state.p1Cards = [];
  state.p2Cards = [];
}

export function getRoundBannerCopy(
  state: MatchRoundState,
  localPlayerId: 'p1' | 'p2'
): { headline: string; subline: string; isLocalWinner: boolean; accentColor: string } {
  const winnerId = state.lastWinnerId ?? 'p1';
  const winnerLabel = winnerId === 'p1' ? 'P1' : 'P2';
  const isLocalWinner = winnerId === localPlayerId;
  return {
    headline: `ROUND ${state.roundNumber} — ${winnerLabel} TAKES IT`,
    subline: isLocalWinner ? 'YOU WIN THE ROUND' : 'OPPONENT TAKES ROUND',
    isLocalWinner,
    accentColor: winnerId === 'p1' ? '#f5f6fa' : '#22d3ee',
  };
}

export function getMatchFinaleCopy(
  state: MatchRoundState,
  localPlayerId: 'p1' | 'p2'
): {
  isWinner: boolean;
  title: 'VICTORY' | 'DEFEAT';
  scoreText: string;
  accentColor: string;
} {
  const winnerId = state.matchWinnerId ?? 'p1';
  const isWinner = winnerId === localPlayerId;
  const accentColor = winnerId === 'p1' ? '#f5f6fa' : '#22d3ee';
  return {
    isWinner,
    title: isWinner ? 'VICTORY' : 'DEFEAT',
    scoreText: `${state.p1Wins} — ${state.p2Wins}`,
    accentColor,
  };
}

export interface RoundTrackerMeta {
  centerLabel: string;
  p1MatchPoint: boolean;
  p2MatchPoint: boolean;
  isMatchPoint: boolean;
  isDoubleMatchPoint: boolean;
  matchPointColor: string;
  p1RoleTag: string;
  p2RoleTag: string;
}

/**
 * Pure helper computing symmetrical Round Tracker emblem state, match-point detection,
 * and perspective-aware wing tags (`YOU` / `OPP`).
 */
export function getRoundTrackerMeta(params: {
  roundNumber: number;
  roundsToWin: number;
  p1Wins: number;
  p2Wins: number;
  matchPhase: MatchRoundState['phase'];
  localPlayerId: 'p1' | 'p2';
  p1Color: string;
  p2Color: string;
  isOnline: boolean;
}): RoundTrackerMeta {
  const {
    roundNumber,
    roundsToWin,
    p1Wins,
    p2Wins,
    matchPhase,
    localPlayerId,
    p1Color,
    p2Color,
    isOnline,
  } = params;

  const isMatchActive = matchPhase !== 'match_over';
  const threshold = Math.max(1, roundsToWin - 1);
  const p1MatchPoint = isMatchActive && p1Wins >= threshold && p1Wins < roundsToWin;
  const p2MatchPoint = isMatchActive && p2Wins >= threshold && p2Wins < roundsToWin;
  const isDoubleMatchPoint = p1MatchPoint && p2MatchPoint;
  const isMatchPoint = p1MatchPoint || p2MatchPoint;

  const matchPointColor = isDoubleMatchPoint
    ? '#f59e0b'
    : p1MatchPoint
      ? p1Color
      : p2MatchPoint
        ? p2Color
        : 'rgba(255,255,255,0.28)';

  const p1RoleTag = localPlayerId === 'p1' ? 'YOU' : isOnline ? 'OPP' : 'BOT';
  const p2RoleTag = localPlayerId === 'p2' ? 'YOU' : isOnline ? 'OPP' : 'FOE';

  return {
    centerLabel: `R${Math.max(1, roundNumber)}`,
    p1MatchPoint,
    p2MatchPoint,
    isMatchPoint,
    isDoubleMatchPoint,
    matchPointColor,
    p1RoleTag,
    p2RoleTag,
  };
}

