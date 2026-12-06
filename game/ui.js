// Wordtug at Knotch Pass: two crews, one knot. A reply can reverse a lead.
// Preview the exact pull or rejection reason before spending tiles: +2 per rare
// J/Q/X/Z and +2 once for the round anchor let short words beat longer ones.
// Refill to eight with at least three vowels, budget three swaps or swap free
// when stuck. The CPU's choices sharpen from casual to best pull over three rounds.
// This layer renders the bridge, payoff and results; the rules live in game.js.
// The ?shot=start|play|round|end scenes use seeded deals and legal actions;
// they use these same renderers without animations or sound.

import {
  newMatch, nextRound, playPlayerWord, playCpuWord, cpuSwap, swapPlayerTile,
  validateWord, pullFor, findWords, makeRng, TRACK_STEPS, SWAPS_PER_ROUND,
  RARE_LETTERS, RARE_BONUS, ANCHOR_BONUS, COMMON,
} from './game.js';
import { chooseCpuMove, chooseStandInMove } from './ai.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 7);
const SIDES = ['start', 'live', 'round', 'match'];
const CPU_LEVEL = ['Casual', 'Solid', 'Sharp'];
const board = $('board');
let screen;
let match;
let builder = []; // [{ ch, idx }] — idx points into match.playerRack
let swapMode = false;
let soundOn = true;
let audioCtx;
let swapCheck;

// ---------- sound (tiny WebAudio beeps, no audio files) ----------
function beep(freq, ms, type = 'sine', when = 0) {
  if (!soundOn || SHOT) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + when;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + ms / 1000);
  } catch { /* sound is optional */ }
}
const sndGood = () => { beep(660, 90); beep(880, 120, 'sine', 0.08); };
const sndBad = () => beep(160, 180, 'square');
const sndCpu = () => beep(440, 90, 'triangle');
const sndWin = () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 140, 'sine', i * 0.1));
const sndLose = () => [392, 330, 262].forEach((f, i) => beep(f, 160, 'sine', i * 0.12));

// ---------- rendering ----------
function showSide(name) {
  screen = name;
  document.body.dataset.screen = name;
  board.inert = board.hidden = name !== 'live';
  for (const id of SIDES) $('screen-' + id).classList.toggle('hidden', id !== name);
}

function canAct() { return screen === 'live' && match.phase === 'round' && match.turn === 'player'; }
function signed(n) { return n < 0 ? `−${-n}` : n > 0 ? `+${n}` : '0'; }
function tileEl(ch, kind, action, label) {
  const el = document.createElement(action ? 'button' : 'span');
  const anchor = ch === match.anchor;
  const rare = RARE_LETTERS.has(ch);
  el.className = kind + (anchor ? ' anchor' : '') + (rare ? ' rare' : '');
  el.textContent = ch;
  if (action) {
    el.type = 'button';
    el.setAttribute('aria-label', [label, ch, anchor ? 'anchor' : rare ? 'rare, plus 2 pull' : ''].filter(Boolean).join(' '));
    el.addEventListener('click', action);
  }
  return el;
}

function renderRacks(popIndex) {
  const usedIdx = new Set(builder.map((b) => b.idx));
  $('player-rack').replaceChildren(...match.playerRack.map((ch, i) => {
    const el = tileEl(ch, 'tile', () => onTileClick(i), swapMode ? 'Swap' : 'Use');
    const used = usedIdx.has(i);
    el.classList.toggle('used', used);
    el.classList.toggle('swap-target', swapMode && !used);
    el.classList.toggle('pop', i === popIndex);
    el.disabled = !canAct() || (used && !swapMode);
    return el;
  }));
  $('cpu-rack').replaceChildren(...match.cpuRack.map((ch) => tileEl(ch, 'tile')));
  $('cpu-level').textContent = CPU_LEVEL[match.round - 1];
}

function builderWord() { return builder.map((b) => b.ch).join(''); }
function terms(p) {
  return [
    { text: `${p.letters} letters` },
    ...(p.rare ? [{ text: `+${p.rare * RARE_BONUS} rare` }] : []),
    ...(p.anchorHit ? [{ text: `+${ANCHOR_BONUS} anchor`, gold: true }] : []),
  ];
}

function renderBuilder() {
  const finished = match.phase !== 'round';
  const previewing = screen === 'start';
  const accepted = match.turn === 'cpu' && match.lastPlay?.side === 'player';
  const last = finished || accepted ? match.lastPlay : null;
  const word = last?.word || builderWord();
  const b = $('builder');
  if (last?.word) b.replaceChildren(...Array.from(last.word, (ch) => tileEl(ch, 'slot')));
  else if (builder.length) {
    b.replaceChildren(...builder.map((slot, i) => {
      const el = tileEl(slot.ch, 'slot', () => {
        builder.splice(i, 1);
        renderAll();
      }, 'Take back');
      el.disabled = !canAct();
      return el;
    }));
  } else {
    b.innerHTML = '<span class="empty">Pick tiles to build a 3+ letter word</span>';
  }

  const prev = $('preview');
  const valid = word && (last || validateWord(word, match.playerRack).ok);
  const pull = valid && (last || pullFor(word, match.anchor));
  prev.className = 'preview';
  if (pull) {
    prev.classList.add('ok');
    prev.innerHTML = `<b>${pull.pull} pull</b><small>${terms(pull).map(({ text }) => text).join(' ')}</small>`;
  } else if (word) {
    prev.classList.add('no');
    prev.textContent = validateWord(word, match.playerRack).reason;
  } else prev.textContent = match.turn === 'cpu' ? 'Waiting for CPU' : 'Pull preview';
  $('bench-kicker').textContent = accepted ? 'TILES SPENT' : 'TIDE OTTERS / WORD BENCH';
  $('bench-title').textContent = finished ? `${match.roundWinner === 'player' ? 'Your' : 'CPU'} deciding word`
    : previewing ? 'Example pull' : accepted ? 'Word accepted' : 'Build your pull';
  $('rack-caption').textContent = finished ? 'YOUR FINAL RACK' : accepted ? 'YOUR REFILLED RACK' : 'YOUR RACK';
  $('play-btn').disabled = $('clear-btn').disabled = $('swap-btn').disabled = !canAct();
  $('play-btn').innerHTML = finished ? 'Done' : 'Pull <kbd>↵</kbd>';
  $('swap-btn').classList.toggle('active', swapMode);
  $('swap-btn').setAttribute('aria-pressed', String(swapMode));
}

function renderRopeTension() {
  const { marker, phase, roundWinner, turn } = match;
  // Follow the illustrated quadratic rope between the two flagposts, not
  // the viewport edges. Its endpoints sit at (145,130) and (1055,130).
  const x = 600 + 380 * marker / TRACK_STEPS;
  const t = (x - 145) / 910;
  const track = $('track');
  track.style.setProperty('--pos', `${x / 12}%`);
  track.style.setProperty('--sag', `${(130 + 72 * t * (1 - t)) / 2.4}%`);
  track.dataset.side = marker < 0 ? 'cpu' : 'player';
  $('marker-value').textContent = signed(marker);
  $('rope-panel').classList.toggle('finish', phase !== 'round');
  const pill = $('turn-pill');
  if (screen === 'start') {
    pill.className = 'turn-pill demo'; pill.textContent = 'THE CROSSING';
  } else if (phase !== 'round') {
    const won = roundWinner === 'player';
    pill.className = `turn-pill ${won ? 'won' : 'lost'}`;
    pill.textContent = won ? 'Your flag reached' : 'CPU flag reached';
  } else {
    pill.className = `turn-pill ${turn}`;
    pill.textContent = turn === 'player' ? 'Your turn' : 'CPU pulling next';
  }
  const gap = TRACK_STEPS - Math.abs(marker);
  const leader = marker > 0 ? 'your' : 'CPU';
  $('pull-status').textContent = phase !== 'round'
    ? `${roundWinner === 'player' ? 'Tide' : 'Ember'} claims the crossing!`
    : marker ? `${gap} ${gap === 1 ? 'step' : 'steps'} to ${leader} flag`
    : screen === 'start' ? 'One knot. Two crews.' : 'Knot at center';
}

function scoreMarkup() {
  return `<span class="player-ink">YOU</span> <b>${match.roundsWon.player} : ${match.roundsWon.cpu}</b> <span class="cpu-ink">CPU</span>`;
}

function renderHud() {
  $('round-pill').innerHTML = `<small>ROUND ${match.round} / FIRST TO 2</small><strong>${scoreMarkup()}</strong>`;
  $('anchor-pill').innerHTML = `<small>ROUND ANCHOR</small><strong><span class="anchor-chip">${match.anchor}</span> +${ANCHOR_BONUS} pull</strong>`;
  const rackKey = match.playerRack.join('');
  if (rackKey !== swapCheck?.key) swapCheck = { key: rackKey, free: findWords(match.playerRack, match.anchor).length === 0 };
  const n = match.swapsLeft;
  $('swap-pill').innerHTML = `<small>ROUND SWAPS</small><strong>${swapCheck.free && match.phase === 'round'
    ? 'Free · no word'
    : `<span class="swap-dots" aria-hidden="true">${'●'.repeat(n)}${'○'.repeat(SWAPS_PER_ROUND - n)}</span> ${n} / ${SWAPS_PER_ROUND}`}</strong>`;
}

function setMessage(text, kind = '') {
  const m = $('message');
  m.textContent = text;
  m.className = `message ${kind}`;
}

function renderPullPayoff(pull, side = 'player') {
  return `<strong>${signed(side === 'player' ? pull : -pull)}</strong><span>PULL ${side === 'player' ? '→' : '←'}</span>`;
}

function renderReport(animate = false) {
  const last = match.lastPlay;
  const report = $('last-play');
  report.className = `last-play ${last?.word ? last.side : 'neutral'}`;
  if (!last?.word) {
    report.innerHTML = `<p class="report-kind">${last ? 'CPU SWAPPED A TILE' : 'READY AT CENTER'}</p><p class="report-line"><b class="report-word">Your move.</b></p>`;
    return;
  }
  report.innerHTML = `<p class="report-kind">${last.side === 'player' ? '✓ YOUR WORD ACCEPTED' : '← CPU WORD ACCEPTED'}</p>
    <div class="report-line"><b class="report-word">${last.word}</b><span class="payoff">${renderPullPayoff(last.pull, last.side)}</span></div>
    <div class="bonus-line">${terms(last).map(({ text, gold }) => `<span${gold ? ' class="gold"' : ''}>${text}</span>`).join('')}</div>`;
  if (animate) {
    void report.offsetWidth;
    report.classList.add('is-new');
  }
}

function renderAll(popIndex = -1) {
  renderRacks(popIndex);
  renderBuilder();
  renderRopeTension();
  renderHud();
}

function showPull() {
  const field = $('rope-panel');
  field.classList.remove('surge');
  void field.offsetWidth;
  field.classList.add('surge');
  renderReport(true);
  renderAll();
}

// ---------- player and CPU actions ----------
function onTileClick(i) {
  if (!canAct()) return;
  if (swapMode) {
    const r = swapPlayerTile(match, i);
    swapMode = false;
    if (r.ok) {
      builder = builder.filter((b) => b.idx !== i);
      setMessage(`Swapped in ${match.playerRack[i]}. ${r.free ? 'No token spent.' : `${match.swapsLeft} swaps left.`}`);
      beep(520, 80, 'triangle');
      renderAll(i);
    } else {
      setMessage(r.reason, 'bad');
      sndBad();
      renderAll();
    }
    return;
  }
  if (builder.some((b) => b.idx === i)) return;
  builder.push({ ch: match.playerRack[i], idx: i });
  beep(700 + builder.length * 30, 40, 'triangle');
  renderAll();
}

function reject(text) {
  setMessage(text, 'bad');
  const b = $('builder');
  b.classList.remove('shake');
  void b.offsetWidth;
  b.classList.add('shake');
  sndBad();
}

function typeLetter(ch) {
  if (!canAct()) return;
  const i = match.playerRack.findIndex((c, j) => c === ch && !builder.some((b) => b.idx === j));
  if (i >= 0) onTileClick(i);
  else if (!swapMode) reject(`No ${ch} tile in your rack.`);
}

function tryPlay() {
  if (!canAct()) return;
  const word = builderWord();
  const r = playPlayerWord(match, word);
  if (!r.ok) { reject(word ? `“${word}” — ${r.reason.toLowerCase()}.` : r.reason); return; }
  builder = [];
  swapMode = false;
  setMessage(r.roundWinner ? 'That pull reached your flag.' : 'Tiles refilled. CPU is lining up its reply.');
  sndGood();
  showPull();
  if (r.roundWinner) setTimeout(showRoundEnd, 825);
  else setTimeout(cpuTurn, 750);
}

function cpuTurn() {
  const move = chooseCpuMove(match);
  if (move.type === 'swap') {
    cpuSwap(match);
    setMessage('CPU had no word and swapped a tile. Your turn.');
    renderAll();
    renderReport();
    return;
  }
  const r = playCpuWord(match, move.word);
  setMessage(r.roundWinner ? 'That pull reached the CPU flag.' : 'Your turn. Build a word to pull the knot right.');
  sndCpu();
  showPull();
  if (r.roundWinner) setTimeout(showRoundEnd, 825);
}

// ---------- results and input ----------
function statCard(label, value) {
  return `<div class="stat"><div class="k">${label}</div><div class="v">${value}</div></div>`;
}
function bestOf(s) { return s.best ? `${s.best.word} · ${s.best.pull} pull` : '—'; }

function showRoundEnd() {
  const final = match.phase === 'matchOver';
  const id = final ? 'match' : 'round';
  const won = match.roundWinner === 'player';
  const title = final ? (won ? 'Match won.' : 'CPU takes it.') : (won ? 'Round won.' : 'CPU wins round.');
  $(`${id}-title`).textContent = title;
  $(`${id}-kicker`).textContent = final ? 'FINAL RESULT / MATCH COMPLETE' : `ROUND ${match.round} COMPLETE / FIRST TO 2`;
  $(`${id}-sub`).textContent = final ? (won ? 'Two rounds, one rope. The arena is yours.' : 'Two rounds to the CPU. Ready for a rematch?')
    : match.roundsWon.cpu === match.roundsWon.player ? 'One round each. The next one decides it.'
    : won ? 'One more flag wins. The CPU gets sharper.' : 'Win the next round to stay in the match.';
  $(`${id}-score`).innerHTML = scoreMarkup();
  const s = match.stats;
  if (final) {
    $('match-best').textContent = s.player.best?.word || '—';
    $('match-stats').innerHTML = statCard('Best pull', s.player.best?.pull || 0) + statCard('Pull · you / CPU', `${s.player.totalPull} / ${s.cpu.totalPull}`) + statCard('Your words', s.player.words);
  } else {
    $('round-decider').textContent = match.lastPlay.word;
    $('round-stats').innerHTML = statCard('Flag pull', match.lastPlay.pull) + statCard('Your best', bestOf(s.player)) + statCard('CPU best', bestOf(s.cpu));
  }
  $(`screen-${id}`).classList.toggle('lost', !won);
  showSide(id);
  if (!SHOT) $(final ? 'again-btn' : 'next-btn').focus();
  if (won) sndWin(); else sndLose();
}

function startMatch() {
  match = newMatch(makeRng((Date.now() % 2147483647) || 1));
  builder = [];
  swapMode = false;
  showSide('live');
  setMessage(`Round 1. Find a word with ${match.anchor} for +${ANCHOR_BONUS} anchor pull.`);
  renderAll();
  renderReport();
}

function clearWord() {
  if (!canAct()) return;
  builder = [];
  if (swapMode) setMessage('Swap canceled. Build a word to pull.');
  swapMode = false;
  renderAll();
}

$('play-btn').addEventListener('click', tryPlay);
$('clear-btn').addEventListener('click', clearWord);
$('swap-btn').addEventListener('click', () => {
  if (!canAct()) return;
  swapMode = !swapMode;
  setMessage(swapMode ? 'Swap mode: pick a tile to trade for a new letter.' : 'Swap canceled. Build a word to pull.');
  renderAll();
});
$('sound-btn').addEventListener('click', () => {
  soundOn = !soundOn;
  const btn = $('sound-btn');
  btn.innerHTML = `♫ <span>${soundOn ? 'ON' : 'OFF'}</span>`;
  btn.title = soundOn ? 'Mute sound' : 'Unmute sound';
  btn.setAttribute('aria-label', btn.title);
});
$('start-btn').addEventListener('click', startMatch);
$('again-btn').addEventListener('click', startMatch);
$('next-btn').addEventListener('click', () => {
  nextRound(match);
  builder = [];
  swapMode = false;
  showSide('live');
  setMessage(`New anchor: ${match.anchor}. The CPU plays sharper this round.`);
  renderAll();
  renderReport();
});

document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
  // Leave native button activation intact (Tab to a button, then Enter).
  if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
  if (screen !== 'live') {
    if (e.key === 'Enter') $({ start: 'start-btn', round: 'next-btn', match: 'again-btn' }[screen]).click();
    return;
  }
  if (!canAct()) return;
  if (e.key === 'Enter') { tryPlay(); e.preventDefault(); }
  else if (e.key === 'Backspace') { builder.pop(); renderAll(); e.preventDefault(); }
  else if (e.key === 'Escape') clearWord();
  else if (/^[a-zA-Z]$/.test(e.key)) {
    if (e.key.toLowerCase() === 's' && builder.length === 0) $('swap-btn').click();
    else typeLetter(e.key.toUpperCase());
  }
});

// ---------- deterministic browser scenes ----------
function pickTiles(word, rack) {
  const used = new Set();
  return Array.from(word, (ch) => {
    const idx = rack.findIndex((c, i) => c === ch && !used.has(i));
    used.add(idx);
    return { ch, idx };
  });
}

function doubleBonus(p) {
  return p.rare && p.anchorHit && COMMON.has(p.word.toLowerCase());
}

function previewDeal(seed) {
  let fallback;
  for (let i = 0; i < 48; i += 1) {
    const deal = newMatch(makeRng(seed + i));
    const options = findWords(deal.playerRack, deal.anchor);
    const sample = options.find((p) => doubleBonus(p) && p.pull < TRACK_STEPS);
    if (sample) return { deal, sample };
    fallback ||= { deal, sample: options.find((p) => p.anchorHit) || options[0] };
  }
  return fallback;
}

function stageCoverStory(seed) {
  const { deal, sample } = previewDeal(seed);
  match = deal;
  builder = sample ? pickTiles(sample.word, match.playerRack) : [];
  $('example-word').replaceChildren(...builder.map(({ ch }) => tileEl(ch, 'slot')));
  const rareTiles = sample && Array.from(sample.word).filter((ch) => RARE_LETTERS.has(ch)).join('');
  $('example-math').textContent = sample ? [
    `${sample.letters} letters`,
    ...(sample.rare ? [`+${sample.rare * RARE_BONUS} rare ${rareTiles}`] : []),
    ...(sample.anchorHit ? [`+${ANCHOR_BONUS} anchor ${match.anchor}`] : []),
  ].join('  ') : 'Choose 3 or more tiles';
  $('example-payoff').innerHTML = sample ? renderPullPayoff(sample.pull) : '';
  showSide('start');
  renderAll();
}

function simExchange() {
  const mine = chooseStandInMove(match, 2);
  if (mine.type === 'swap') { swapPlayerTile(match, 0); return; }
  if (playPlayerWord(match, mine.word).roundWinner) return;
  const cpu = chooseCpuMove(match);
  if (cpu.type === 'swap') cpuSwap(match);
  else playCpuWord(match, cpu.word);
}

function stagePlay(seed) {
  // Seek a legal swing after the CPU has had a turn. An opening pull from
  // the cover deal is the fallback; neither path writes marker/rack values.
  for (let i = 0; i < 10; i += 1) {
    match = newMatch(makeRng(seed + i));
    for (let exchange = 0; exchange < 7 && match.phase === 'round'; exchange += 1) {
      if (match.plays > 1) {
        const splash = findWords(match.playerRack, match.anchor).find((p) => {
          const to = match.marker + p.pull;
          return doubleBonus(p) && to >= 4 && to < TRACK_STEPS;
        });
        if (splash) { playPlayerWord(match, splash.word); return; }
      }
      simExchange();
    }
  }
  const { deal, sample } = previewDeal(seed);
  match = deal;
  if (sample && sample.pull < TRACK_STEPS) playPlayerWord(match, sample.word);
  else if (sample) builder = pickTiles(sample.word, match.playerRack);
}

function stageShot(name) {
  document.body.dataset.shot = name;
  if (name === 'start') { stageCoverStory(SEED); return; }
  if (name === 'play') {
    stagePlay(SEED);
    showSide('live');
    setMessage(match.turn === 'cpu' ? 'Tiles refilled. CPU is lining up its reply.' : 'Your turn. Build a word to pull the knot right.');
    renderAll();
    renderReport();
    return;
  }
  match = newMatch(makeRng(SEED));
  for (let i = 0; i < 600 && match.phase !== 'matchOver'; i += 1) {
    if (match.phase === 'roundOver') {
      if (name === 'round') break;
      nextRound(match);
    }
    simExchange();
  }
  if (match.phase !== (name === 'round' ? 'roundOver' : 'matchOver')) {
    throw new Error(`Screenshot did not reach ${name} result`);
  }
  renderAll();
  showRoundEnd();
}

if (['start', 'play', 'round', 'end'].includes(SHOT)) stageShot(SHOT);
else stageCoverStory(7);

// Test hook for inspecting live match state (not used by gameplay).
window.__wordtug = { get match() { return match; }, builderWord };
