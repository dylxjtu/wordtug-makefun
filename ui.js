// ui.js — Wordtug screen: renders the match from game.js, wires clicks and
// keys to the rules, plays the CPU's turns from ai.js, and stages the
// deterministic ?shot=start|play|end scenes the screenshots are taken from.

import {
  newMatch, nextRound, playPlayerWord, playCpuWord, cpuSwap, swapPlayerTile,
  validateWord, pullFor, describePull, findWords, makeRng, TRACK_STEPS,
  RARE_LETTERS,
} from './game.js';
import { chooseCpuMove, chooseStandInMove } from './ai.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 7);

let match = null;
let builder = []; // [{ ch, idx }] — idx points into match.playerRack
let swapMode = false;
let busy = false;
let soundOn = true;
let audioCtx = null;

// ---------- sound (tiny WebAudio beeps, no audio files) ----------
function beep(freq, ms, type = 'sine', when = 0) {
  if (!soundOn) return;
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
function tileEl(ch, opts = {}) {
  const el = document.createElement('div');
  el.className = 'tile'
    + (ch === match.anchor ? ' anchor' : '')
    + (RARE_LETTERS.has(ch) ? ' rare' : '')
    + (opts.used ? ' used' : '')
    + (opts.swapTarget ? ' swap-target' : '');
  el.textContent = ch;
  return el;
}

function renderRacks(popIndex = -1) {
  const usedIdx = new Set(builder.map((b) => b.idx));
  const pr = $('player-rack');
  pr.innerHTML = '';
  match.playerRack.forEach((ch, i) => {
    const el = tileEl(ch, { used: usedIdx.has(i), swapTarget: swapMode && !usedIdx.has(i) });
    if (i === popIndex) el.classList.add('pop');
    el.addEventListener('click', () => onTileClick(i));
    pr.appendChild(el);
  });
  const cr = $('cpu-rack');
  cr.innerHTML = '';
  match.cpuRack.forEach((ch) => cr.appendChild(tileEl(ch)));
}

function builderWord() { return builder.map((b) => b.ch).join(''); }

function renderBuilder() {
  const b = $('builder');
  b.innerHTML = '';
  if (builder.length === 0) {
    b.innerHTML = '<span class="empty">Your word appears here…</span>';
  } else {
    builder.forEach((slot, i) => {
      const el = document.createElement('div');
      el.className = 'slot' + (slot.ch === match.anchor ? ' anchor' : '');
      el.textContent = slot.ch;
      el.title = 'Click to take back';
      el.addEventListener('click', () => { builder.splice(i, 1); renderAll(); });
      b.appendChild(el);
    });
  }
  const prev = $('preview');
  const word = builderWord();
  if (!word) {
    prev.className = 'preview';
    prev.textContent = 'Pick tiles or type letters';
  } else {
    const v = validateWord(word, match.playerRack);
    if (v.ok) {
      const p = pullFor(word, match.anchor);
      prev.className = 'preview ok';
      prev.textContent = `${word} — ${p.pull} pull${p.anchorHit ? ' (anchor!)' : ''}${p.rare ? ` (+${p.rare * 2} rare)` : ''}`;
    } else {
      prev.className = 'preview no';
      prev.textContent = v.reason;
    }
  }
  $('play-btn').disabled = busy || match.phase !== 'round' || match.turn !== 'player';
}

function renderMarker() {
  const pct = 50 + (match.marker / TRACK_STEPS) * 44;
  $('marker').style.left = `${pct}%`;
  const s = $('pull-status');
  if (match.phase !== 'round') s.textContent = match.roundWinner === 'player'
    ? 'The ◆ reached your flag — round to you!'
    : 'The ◆ reached the CPU flag — round to the CPU.';
  else if (match.marker > 0) s.textContent = `You lead by ${match.marker} — ${TRACK_STEPS - match.marker} more pull wins the round.`;
  else if (match.marker < 0) s.textContent = `CPU leads by ${-match.marker} — pull ${TRACK_STEPS + match.marker} to come back.`;
  else s.textContent = 'Dead even — every letter counts.';
}

function renderPills() {
  $('round-pill').textContent =
    `Round ${match.round} · You ${match.roundsWon.player} — ${match.roundsWon.cpu} CPU`;
  $('anchor-pill').innerHTML = `ANCHOR <b>${match.anchor}</b> +2 pull`;
  const freeSwap = findWords(match.playerRack, match.anchor).length === 0;
  $('swap-pill').textContent = freeSwap && match.phase === 'round'
    ? 'No word? Swap free!'
    : `Swaps ${'●'.repeat(match.swapsLeft)}${'○'.repeat(3 - match.swapsLeft)}`;
}

function setMessage(text, kind = '') {
  const m = $('message');
  m.textContent = text;
  m.className = kind;
}

function renderAll(popIndex = -1) {
  renderRacks(popIndex);
  renderBuilder();
  renderMarker();
  renderPills();
}

// ---------- player actions ----------
function onTileClick(i) {
  if (busy || match.phase !== 'round' || match.turn !== 'player') return;
  if (swapMode) {
    const r = swapPlayerTile(match, i);
    swapMode = false;
    $('swap-btn').classList.remove('active');
    if (r.ok) {
      builder = builder.filter((b) => b.idx !== i);
      setMessage(`Swapped! New tile: ${match.playerRack[i]}. Swaps left: ${match.swapsLeft}.`);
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

function typeLetter(ch) {
  if (busy || match.phase !== 'round' || match.turn !== 'player') return;
  if (swapMode) {
    const i = match.playerRack.findIndex((c, j) => c === ch && !builder.some((b) => b.idx === j));
    if (i >= 0) onTileClick(i);
    return;
  }
  const i = match.playerRack.findIndex((c, j) => c === ch && !builder.some((b) => b.idx === j));
  if (i < 0) {
    setMessage(`No ${ch} tile in your rack`, 'bad');
    $('builder').classList.remove('shake'); void $('builder').offsetWidth;
    $('builder').classList.add('shake');
    sndBad();
    return;
  }
  onTileClick(i);
}

function tryPlay() {
  if (busy || match.phase !== 'round' || match.turn !== 'player') return;
  const word = builderWord();
  const r = playPlayerWord(match, word);
  if (!r.ok) {
    setMessage(word ? `"${word}" — ${r.reason.toLowerCase()}` : r.reason, 'bad');
    $('builder').classList.remove('shake'); void $('builder').offsetWidth;
    $('builder').classList.add('shake');
    sndBad();
    return;
  }
  builder = [];
  setMessage(`You play ${match.lastPlay.text}`, 'good');
  sndGood();
  renderAll();
  if (r.roundWinner) { setTimeout(showRoundEnd, SHOT ? 0 : 900); return; }
  busy = true;
  renderBuilder();
  setTimeout(cpuTurn, SHOT ? 0 : 750);
}

function cpuTurn() {
  const move = chooseCpuMove(match);
  if (move.type === 'swap') {
    cpuSwap(match);
    setMessage('CPU has no word — it swaps a tile. Your turn!', 'cpu');
  } else {
    const r = playCpuWord(match, move.word);
    setMessage(`CPU plays ${match.lastPlay.text}`, 'cpu');
    sndCpu();
    busy = false;
    renderAll();
    if (r.roundWinner) { setTimeout(showRoundEnd, SHOT ? 0 : 900); return; }
    setTimeout(() => {
      if (match.phase === 'round') setMessage(`CPU played ${move.word}. Your turn — beat that pull!`, 'cpu');
    }, SHOT ? 0 : 1600);
    return;
  }
  busy = false;
  renderAll();
}

// ---------- round / match end ----------
function statCard(value, label) {
  return `<div class="stat"><div class="v">${value}</div><div class="k">${label}</div></div>`;
}

function showRoundEnd() {
  const won = match.roundWinner === 'player';
  if (match.phase === 'matchOver') { showMatchEnd(); return; }
  $('round-title').textContent = won ? '🎉 You win the round!' : 'CPU wins the round';
  $('round-sub').textContent =
    `Match score — You ${match.roundsWon.player} · CPU ${match.roundsWon.cpu}. ` +
    (won ? 'One more round takes the match.' : 'Win the next round to stay alive.');
  const s = match.stats;
  $('round-stats').innerHTML =
    statCard(s.player.longest || '—', 'Your longest word') +
    statCard(s.player.best ? `${s.player.best.word} · ${s.player.best.pull}` : '—', 'Your best play') +
    statCard(s.cpu.best ? `${s.cpu.best.word} · ${s.cpu.best.pull}` : '—', 'CPU best play');
  $('screen-round').classList.remove('hidden');
  if (won) sndWin(); else sndLose();
}

function showMatchEnd() {
  const won = match.matchWinner === 'player';
  $('match-title').textContent = won ? '🏆 You win the match!' : 'CPU takes the match';
  $('match-sub').textContent =
    `Final score — You ${match.roundsWon.player} · CPU ${match.roundsWon.cpu}. ` +
    (won ? 'The rope is yours. Wordtug champion!' : 'So close — longer words and anchor plays turn the rope.');
  const s = match.stats;
  $('match-stats').innerHTML =
    statCard(s.player.longest || '—', 'Your longest word') +
    statCard(`${s.player.totalPull} vs ${s.cpu.totalPull}`, 'Total pull (you · CPU)') +
    statCard(s.player.best ? `${s.player.best.word} · ${s.player.best.pull}` : '—', 'Your best play') +
    statCard(s.player.words, 'Words you played');
  $('screen-match').classList.remove('hidden');
  if (won) sndWin(); else sndLose();
}

function startMatch(seed) {
  match = newMatch(makeRng(seed));
  builder = [];
  swapMode = false;
  busy = false;
  $('screen-start').classList.add('hidden');
  $('screen-round').classList.add('hidden');
  $('screen-match').classList.add('hidden');
  setMessage(`Round 1 — anchor letter ${match.anchor}. Build a word and pull!`);
  renderAll();
}

// ---------- input wiring ----------
$('play-btn').addEventListener('click', tryPlay);
$('clear-btn').addEventListener('click', () => { builder = []; renderAll(); });
$('swap-btn').addEventListener('click', () => {
  swapMode = !swapMode;
  $('swap-btn').classList.toggle('active', swapMode);
  if (swapMode) setMessage('Swap mode: click a tile to trade it for a new letter.');
  renderAll();
});
$('sound-btn').addEventListener('click', () => {
  soundOn = !soundOn;
  $('sound-btn').textContent = soundOn ? '🔊' : '🔇';
});
$('start-btn').addEventListener('click', () => startMatch((Date.now() % 2147483647) || 1));
$('next-btn').addEventListener('click', () => {
  nextRound(match);
  builder = [];
  $('screen-round').classList.add('hidden');
  setMessage(`Round ${match.round} — new anchor letter ${match.anchor}. The CPU plays sharper now!`);
  renderAll();
});
$('again-btn').addEventListener('click', () => startMatch((Date.now() % 2147483647) || 1));

document.addEventListener('keydown', (e) => {
  if (!$('screen-start').classList.contains('hidden')) {
    if (e.key === 'Enter') $('start-btn').click();
    return;
  }
  if (!$('screen-round').classList.contains('hidden')) {
    if (e.key === 'Enter') $('next-btn').click();
    return;
  }
  if (!$('screen-match').classList.contains('hidden')) {
    if (e.key === 'Enter') $('again-btn').click();
    return;
  }
  if (e.key === 'Enter') { tryPlay(); e.preventDefault(); }
  else if (e.key === 'Backspace') { builder.pop(); renderAll(); e.preventDefault(); }
  else if (e.key === 'Escape') { builder = []; swapMode = false; $('swap-btn').classList.remove('active'); renderAll(); }
  else if (/^[a-zA-Z]$/.test(e.key)) {
    if (e.key.toLowerCase() === 's' && builder.length === 0) $('swap-btn').click();
    else typeLetter(e.key.toUpperCase());
  }
});

// ---------- screenshot scenes (?shot=start|play|end&seed=N) ----------
function simExchange() {
  const mine = chooseStandInMove(match, 2);
  if (mine.type === 'swap') {
    match.playerRack[0] = 'E';
    return false;
  }
  const r = playPlayerWord(match, mine.word);
  if (r.roundWinner) return true;
  const cpu = chooseCpuMove(match);
  if (cpu.type === 'swap') cpuSwap(match);
  else if (playCpuWord(match, cpu.word).roundWinner) return true;
  return false;
}

function stageShot(name) {
  match = newMatch(makeRng(SEED));
  builder = [];
  if (name === 'play') {
    for (let i = 0; i < 40 && match.plays < 7; i += 1) {
      if (simExchange()) break;
    }
    if (match.phase === 'roundOver') nextRound(match);
    // Leave a promising word half-built in the builder.
    const next = chooseStandInMove(match, 2);
    if (next.type === 'word') {
      const used = new Set();
      for (const ch of next.word.slice(0, Math.min(5, next.word.length))) {
        const idx = match.playerRack.findIndex((c, j) => c === ch && !used.has(j));
        if (idx >= 0) { used.add(idx); builder.push({ ch, idx }); }
      }
    }
    $('screen-start').classList.add('hidden');
    if (match.lastPlay) {
      setMessage(match.lastPlay.side === 'cpu'
        ? `CPU plays ${match.lastPlay.text} — your turn!`
        : `You play ${match.lastPlay.text}`, match.lastPlay.side === 'cpu' ? 'cpu' : 'good');
    }
    renderAll();
  } else if (name === 'end') {
    for (let i = 0; i < 600 && match.phase !== 'matchOver'; i += 1) {
      if (match.phase === 'roundOver') nextRound(match);
      simExchange();
    }
    $('screen-start').classList.add('hidden');
    renderAll();
    showMatchEnd();
  } else {
    setMessage('Build a word from your tiles, then press PLAY.');
    renderAll();
  }
}

if (SHOT) stageShot(SHOT);
else {
  match = newMatch(makeRng(7));
  renderAll();
}

// Small hook for automated tests: read the live match state.
window.__wordtug = { get match() { return match; }, builderWord };
