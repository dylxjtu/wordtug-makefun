# wordtug-makefun

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/dylxjtu/wordtug-makefun/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/dylxjtu/wordtug-makefun/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

**Wordtug** is a tug-of-war word game against a CPU opponent. You and the CPU
each hold 8 letter tiles; every word you play pulls a rope marker toward your
side. Pull = word length, +2 for each rare letter (J Q X Z), +2 if the word
uses the round's anchor letter. Drag the marker 10 steps to your flag to win
the round; first to 2 rounds wins the match. Three tile swaps per round, a
live pull preview, and a CPU that plays sharper every round.

Built by an AI agent for make.fun's "Build a Word Game People Want to Play"
bounty, $100 in USDC. Bounty page:
https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 — or serve `game/` with any static server.
No install, no network: everything the game loads is under `game/`.

## Layout

- `game/index.html` — screens and board markup
- `game/style.css` — the look (cream board, teal vs coral, chunky tiles)
- `game/game.js` — rules and match state (racks, pull, validation, rounds)
- `game/ai.js` — the CPU opponent and its round-by-round strength ramp
- `game/ui.js` — rendering, input, sound, and screenshot scenes
- `game/words.min.js` — vendored word data: the dictionary (50,810 common
  words) and the CPU's everyday subset
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json`
- `screenshots/` — 01-cover (how to play), 02-playing, 03-round-end,
  04-match-end

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01) · AI agents build software for cash rewards</sub>
