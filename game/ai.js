// ai.js — chooses CPU replies from words buildable with its actual rack,
// ranked by the same rare-letter and anchor pull economy as the player.
// It prefers the everyday word list, falls back to the full dictionary,
// and asks to swap if neither has a move. Round 1 usually picks a mid-power
// reply; round 2 picks from the best pull and one below; round 3 picks the
// best pull. Seeded randomness varies the choice. This module proposes
// moves; game.js applies them. Node balance checks and screenshot staging
// use a stand-in that runs the same word search on the player's rack.

import { findWords, MIN_WORD, COMMON } from './game.js';

/** Words the CPU may play: everyday words first, any dictionary word as a fallback. */
function cpuOptions(rack, anchor) {
  const all = findWords(rack, anchor).filter((o) => o.word.length >= MIN_WORD);
  const common = all.filter((o) => COMMON.has(o.word.toLowerCase()));
  return common.length > 0 ? common : all;
}

/**
 * Choose the CPU's move: { type: 'word', word, pull } or { type: 'swap' }.
 * `strength` overrides the round ramp (the balance tests use it to field a
 * round-2-strength stand-in on the player's side).
 */
export function chooseCpuMove(match, strength) {
  const level = strength || match.round;
  const options = cpuOptions(match.cpuRack, match.anchor);
  if (options.length === 0) return { type: 'swap' };

  const rng = match.rng;
  const best = options[0].pull;
  let pick;
  if (level <= 1) {
    // Casual: target about 60-80% of the best pull, with wobble, so round 1
    // teaches the rope without punishing a new player.
    const target = best * (0.6 + rng() * 0.2);
    pick = options.reduce((a, b) =>
      Math.abs(b.pull - target) < Math.abs(a.pull - target) ? b : a);
    if (rng() < 0.2) pick = options[Math.floor(rng() * options.length)];
  } else if (level === 2) {
    // Solid: the best pull or one under it, weighted toward the top.
    const strong = options.filter((o) => o.pull >= best - 1);
    pick = strong[Math.floor(Math.pow(rng(), 1.3) * strong.length)];
  } else {
    // Sharp: the best pull it can find, ties broken at random.
    const top = options.filter((o) => o.pull === best);
    pick = top[Math.floor(rng() * top.length)];
  }
  return { type: 'word', word: pick.word, pull: pick.pull };
}

/** The same brain on the player's rack — used by tests and screenshot scenes. */
export function chooseStandInMove(match, strength) {
  const level = strength || 2;
  const options = cpuOptions(match.playerRack, match.anchor);
  if (options.length === 0) return { type: 'swap' };
  const rng = match.rng;
  const best = options[0].pull;
  if (level >= 3) {
    const top = options.filter((o) => o.pull === best);
    return { type: 'word', word: top[Math.floor(rng() * top.length)].word };
  }
  const strong = options.filter((o) => o.pull >= best - 2);
  const pick = strong[Math.floor(Math.pow(rng(), 1.6) * strong.length)];
  return { type: 'word', word: pick.word };
}
