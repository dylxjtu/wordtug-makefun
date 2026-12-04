// ai.js — the CPU opponent. It looks at every word its rack can build and
// picks one by pull, with the round setting how sharp it plays:
//   round 1: casual — aims for a middling pull, often leaves a better word
//   round 2: solid  — picks from the stronger half of its options
//   round 3: sharp  — near-optimal, takes the best pull it can find
// A little randomness keeps it from playing the same game twice. When no
// word of 3+ letters exists it swaps a tile instead (game.js cpuSwap).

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
