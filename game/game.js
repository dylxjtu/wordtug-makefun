// game.js — DOM-free rules and match state for Wordtug, a word duel against
// the CPU. Each side spends tiles from an eight-letter rack to play a word
// of 3+ letters; used tiles refill from weighted draws. Pull equals length,
// +2 for each J/Q/X/Z and +2 once for using the round anchor, dealt to both
// sides at the start. A short bonus word can outpull a longer plain one.
// Keep useful letters for future turns or spend up to three swaps per round
// (free on a stuck rack). The marker moves back and forth after each play:
// a big reply can erase a lead. Reach your flag 10 steps from center to win
// the round; two rounds win the match. Seeded RNG makes Node tests and browser
// captures repeatable. This module owns validation, scoring and progression.

import { WORD_LIST, COMMON_LIST } from './words.min.js';

export const RACK_SIZE = 8;
export const TRACK_STEPS = 10;
export const MIN_WORD = 3;
export const SWAPS_PER_ROUND = 3;
export const ROUNDS_TO_WIN = 2;
export const RARE_BONUS = 2;
export const ANCHOR_BONUS = 2;
export const RARE_LETTERS = new Set(['J', 'Q', 'X', 'Z']);
export const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
// Anchor letters are common enough to show up in real words every round.
export const ANCHOR_POOL = ['E', 'A', 'R', 'T', 'O', 'N', 'S', 'L', 'I', 'C', 'D', 'U', 'P', 'M'];

// Letter draw weights, roughly English frequency (98-tile bag, drawn with
// replacement so a match never runs dry).
const LETTER_WEIGHTS = {
  E: 12, A: 9, I: 9, O: 8, N: 6, R: 6, T: 6, L: 4, S: 4, U: 4, D: 4,
  G: 3, B: 2, C: 2, M: 2, P: 2, F: 2, H: 2, V: 2, W: 2, Y: 2,
  K: 1, J: 1, X: 1, Q: 1, Z: 1,
};
const BAG = [];
for (const [letter, count] of Object.entries(LETTER_WEIGHTS)) {
  for (let i = 0; i < count; i += 1) BAG.push(letter);
}

export const DICTIONARY = new Set(WORD_LIST.split(' '));
// The everyday subset the CPU sticks to, so its words read like a person's.
export const COMMON = new Set(COMMON_LIST.split(' '));

/** Deterministic RNG (mulberry32) so screenshot scenes and tests repeat. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawLetter(rng) {
  return BAG[Math.floor(rng() * BAG.length)];
}

function countVowels(rack) {
  return rack.reduce((n, ch) => n + (VOWELS.has(ch) ? 1 : 0), 0);
}

/** Top a rack back up to 8 tiles, then guarantee at least 3 vowels. */
export function refillRack(rack, rng) {
  while (rack.length < RACK_SIZE) rack.push(drawLetter(rng));
  let guard = 0;
  while (countVowels(rack) < 3 && guard < 40) {
    guard += 1;
    const i = Math.floor(rng() * rack.length);
    if (!VOWELS.has(rack[i])) rack[i] = drawLetter(rng);
    if (countVowels(rack) < 3) {
      const vowels = ['A', 'E', 'I', 'O', 'U'];
      const j = rack.findIndex((ch) => !VOWELS.has(ch));
      if (j >= 0 && guard > 8) rack[j] = vowels[Math.floor(rng() * vowels.length)];
    }
  }
  return rack;
}

export function freshRack(rng) {
  return refillRack([], rng);
}

/** Pull of a word: length, +2 per rare letter, +2 for the anchor letter. */
export function pullFor(word, anchor) {
  const w = word.toUpperCase();
  let rare = 0;
  for (const ch of w) if (RARE_LETTERS.has(ch)) rare += 1;
  const anchorHit = anchor && w.includes(anchor) ? 1 : 0;
  const pull = w.length + rare * RARE_BONUS + anchorHit * ANCHOR_BONUS;
  return { pull, letters: w.length, rare, anchorHit };
}

/** Human-readable pull breakdown, e.g. "BREADTH: 7 letters +2 anchor = 9 pull". */
export function describePull(word, anchor) {
  const p = pullFor(word, anchor);
  const parts = [`${p.letters} letters`];
  if (p.rare > 0) parts.push(`+${p.rare * RARE_BONUS} rare`);
  if (p.anchorHit) parts.push(`+${ANCHOR_BONUS} anchor`);
  return `${word.toUpperCase()}: ${parts.join(' ')} = ${p.pull} pull`;
}

/** Can `word` be built from `rack` (a multiset of letters)? */
export function canBuild(word, rack) {
  const have = new Map();
  for (const ch of rack) have.set(ch, (have.get(ch) || 0) + 1);
  for (const ch of word.toUpperCase()) {
    const n = have.get(ch) || 0;
    if (n === 0) return false;
    have.set(ch, n - 1);
  }
  return true;
}

/**
 * Validate a player's word. Returns { ok: true, pull } or
 * { ok: false, reason } with a player-facing reason.
 */
export function validateWord(word, rack) {
  const w = (word || '').toUpperCase();
  if (w.length < MIN_WORD) return { ok: false, reason: 'Needs 3+ letters' };
  if (!/^[A-Z]+$/.test(w)) return { ok: false, reason: 'Letters only' };
  if (!canBuild(w, rack)) return { ok: false, reason: 'Letter not in your rack' };
  if (!DICTIONARY.has(w.toLowerCase())) return { ok: false, reason: 'Not in word list' };
  return { ok: true };
}

/** Every dictionary word buildable from this rack, best pull first. */
export function findWords(rack, anchor) {
  const have = new Map();
  for (const ch of rack) have.set(ch, (have.get(ch) || 0) + 1);
  const out = [];
  for (const w of DICTIONARY) {
    if (w.length > rack.length) continue;
    const need = new Map();
    let ok = true;
    for (const ch of w.toUpperCase()) {
      const n = (need.get(ch) || 0) + 1;
      if (n > (have.get(ch) || 0)) { ok = false; break; }
      need.set(ch, n);
    }
    if (ok) out.push({ word: w.toUpperCase(), ...pullFor(w, anchor) });
  }
  out.sort((a, b) => b.pull - a.pull || b.word.length - a.word.length);
  return out;
}

/** Remove a played word's letters from a rack (returns the new rack). */
export function spendLetters(rack, word) {
  const rest = [...rack];
  for (const ch of word.toUpperCase()) {
    const i = rest.indexOf(ch);
    if (i >= 0) rest.splice(i, 1);
  }
  return rest;
}

/** A fresh match: best of 3 rounds, you move first every round. */
export function newMatch(rng) {
  return {
    rng,
    round: 1,
    roundsWon: { player: 0, cpu: 0 },
    phase: 'round', // 'round' | 'roundOver' | 'matchOver'
    roundWinner: null,
    matchWinner: null,
    stats: {
      player: { longest: '', totalPull: 0, best: null, words: 0 },
      cpu: { longest: '', totalPull: 0, best: null, words: 0 },
    },
    ...startRound(rng, 1),
  };
}

/** Set up one round: fresh racks, a new anchor letter seeded into both. */
export function startRound(rng, round) {
  const anchor = ANCHOR_POOL[Math.floor(rng() * ANCHOR_POOL.length)];
  const playerRack = freshRack(rng);
  const cpuRack = freshRack(rng);
  // Seed the anchor into both racks so the bonus is always in play.
  playerRack[0] = anchor;
  cpuRack[0] = anchor;
  return {
    round,
    anchor,
    marker: 0, // -TRACK_STEPS (CPU end) .. +TRACK_STEPS (player end)
    playerRack,
    cpuRack,
    swapsLeft: SWAPS_PER_ROUND,
    turn: 'player',
    plays: 0,
    lastPlay: null,
  };
}

function recordPlay(match, side, word, anchor) {
  const p = pullFor(word, anchor);
  const s = match.stats[side];
  s.words += 1;
  s.totalPull += p.pull;
  if (word.length > s.longest.length) s.longest = word;
  if (!s.best || p.pull > s.best.pull) s.best = { word, pull: p.pull };
  return p;
}

function afterPull(match) {
  if (match.marker >= TRACK_STEPS) return endRound(match, 'player');
  if (match.marker <= -TRACK_STEPS) return endRound(match, 'cpu');
  return null;
}

function endRound(match, winner) {
  match.roundWinner = winner;
  match.roundsWon[winner] += 1;
  if (match.roundsWon[winner] >= ROUNDS_TO_WIN) {
    match.phase = 'matchOver';
    match.matchWinner = winner;
  } else {
    match.phase = 'roundOver';
  }
  return winner;
}

/**
 * Apply the player's word. Returns { ok, pull, roundWinner } or
 * { ok: false, reason } when the word is not playable.
 */
export function playPlayerWord(match, word) {
  if (match.phase !== 'round' || match.turn !== 'player') {
    return { ok: false, reason: 'Not your turn' };
  }
  const v = validateWord(word, match.playerRack);
  if (!v.ok) return v;
  const w = word.toUpperCase();
  const p = recordPlay(match, 'player', w, match.anchor);
  match.playerRack = refillRack(spendLetters(match.playerRack, w), match.rng);
  match.marker = Math.min(TRACK_STEPS, match.marker + p.pull);
  match.plays += 1;
  match.lastPlay = { side: 'player', word: w, ...p, text: describePull(w, match.anchor) };
  const winner = afterPull(match);
  if (!winner) match.turn = 'cpu';
  return { ok: true, pull: p.pull, roundWinner: winner };
}

/** Apply the CPU's chosen word (ai.js picks it). */
export function playCpuWord(match, word) {
  const w = word.toUpperCase();
  const p = recordPlay(match, 'cpu', w, match.anchor);
  match.cpuRack = refillRack(spendLetters(match.cpuRack, w), match.rng);
  match.marker = Math.max(-TRACK_STEPS, match.marker - p.pull);
  match.plays += 1;
  match.lastPlay = { side: 'cpu', word: w, ...p, text: describePull(w, match.anchor) };
  const winner = afterPull(match);
  if (!winner) match.turn = 'player';
  return { ok: true, pull: p.pull, roundWinner: winner };
}

/** CPU fallback when it has no word: swap its least useful tile. */
export function cpuSwap(match) {
  const rack = match.cpuRack;
  const i = rack.findIndex((ch) => !VOWELS.has(ch) && ch !== match.anchor);
  rack[i >= 0 ? i : 0] = drawLetter(match.rng);
  refillRack(rack, match.rng);
  match.turn = 'player';
  match.lastPlay = { side: 'cpu', word: null, pull: 0, text: 'CPU swaps a tile' };
  return { ok: true, swapped: true };
}

/**
 * Player swaps one rack tile for a fresh letter (3 per round). A rack that
 * cannot make any word swaps free, so a player is never stuck with no move.
 */
export function swapPlayerTile(match, index) {
  if (match.phase !== 'round' || match.turn !== 'player') return { ok: false, reason: 'Not your turn' };
  if (index < 0 || index >= match.playerRack.length) return { ok: false, reason: 'Pick a tile' };
  const stuck = findWords(match.playerRack, match.anchor).length === 0;
  if (!stuck && match.swapsLeft <= 0) return { ok: false, reason: 'No swaps left' };
  match.playerRack[index] = drawLetter(match.rng);
  refillRack(match.playerRack, match.rng);
  if (!stuck) match.swapsLeft -= 1;
  return { ok: true, swapsLeft: match.swapsLeft, free: stuck };
}

/** Move on to the next round after a round ends. */
export function nextRound(match) {
  if (match.phase !== 'roundOver') return match;
  Object.assign(match, startRound(match.rng, match.round + 1));
  match.phase = 'round';
  match.roundWinner = null;
  return match;
}
