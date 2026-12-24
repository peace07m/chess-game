# ♞ Gambit Chess Club

A polished, dependency-free chess game you play against a bot — with **Easy**, **Normal**, and **Hard** difficulty levels. Built with vanilla HTML, CSS, and JavaScript; every chess rule is enforced by a custom engine.

![No build step](https://img.shields.io/badge/build-none-5d816d) ![Vanilla JS](https://img.shields.io/badge/JavaScript-vanilla-e4b869) ![Rules](https://img.shields.io/badge/rules-complete-5d816d)

## Play now

**Live site:** https://peace07m.github.io/chess-game/

**Download for offline play:** [gambit-chess-offline.zip](https://github.com/peace07m/chess-game/releases/latest/download/gambit-chess-offline.zip) (also available from the **Download** button in the top bar of the site).

No install or build step is needed.

```bash
cd chess-game
python3 -m http.server 8000
# open http://localhost:8000
```

You can also simply open `index.html` directly in a modern browser. For the smoothest experience (especially local-storage saves), serving the folder locally is recommended.

## Play offline

1. Click **Download** on the website (or the download link above) to get `gambit-chess-offline.zip`.
2. Unzip it — you'll get a `gambit-chess` folder.
3. Open `index.html` in any modern browser. That's it.

The archive contains the whole game: pages, styles, scripts, chess pieces, fonts and synthesised sounds. Nothing is loaded from the internet while you play, so it works on a plane, on a train, or with no connection at all.

Everything you need is bundled — only the bot's search strategy changes when offline: browsers sometimes block background Web Workers on `file://` pages, and in that case the game seamlessly falls back to an in-page search (still fully functional, just a brief pause on Hard while it thinks).

The zip is attached to the repository's [latest release](https://github.com/peace07m/chess-game/releases/latest), which the **Download** button and the link above point to. To rebuild it after changing the game:

```bash
cd chess-game
python3 scripts/package-offline.py                                   # → dist/gambit-chess-offline.zip
gh release upload offline-download dist/gambit-chess-offline.zip --clobber
```

## Features

- **Three bot levels**
  - **Easy** — one-move look-ahead with a big dose of randomness. Great for learning and casual games.
  - **Normal** — 2-ply alpha-beta search with quiescence and a little opening variety. A solid club-style opponent.
  - **Hard** — iterative deepening up to 4-ply with alpha-beta pruning, move ordering, quiescence search, piece-square tables and a ~1.1 s think budget.
- **Smooth, natural animation** — pieces glide from square to square, castling moves the king and rook together, and captured pieces fade away. Even during Hard's deepest calculations the board, thinking dots and avatar pulse stay fluid, because the bot searches in a background Web Worker.
- **Complete rules** — legal move generation, check, checkmate, stalemate, castling, en passant, all four promotions, threefold repetition, the 50-move rule, and insufficient-material draws.
- **Play either colour** — choose White or Black; the bot opens automatically when you play Black.
- **Click to move** — select a piece to see legal destination dots and capture rings.
- **Undo** — take back your last move together with the bot's reply.
- **Flip board** — view the position from either side.
- **Live evaluation bar** — a static engine evaluation of who is ahead.
- **Captured pieces & material count** on each player bar.
- **Move history** in standard algebraic notation (SAN), with the latest move highlighted.
- **Built-in sounds** — synthesised with the Web Audio API, no audio files needed; toggle on/off in the header.
- **Promotion picker** for queen, rook, bishop or knight.
- **Auto-save** — your game, difficulty, colour, board flip and sound preference are restored on reload.
- **Download for offline play** — one click in the header grabs a self-contained zip of the whole game.
- **Responsive** — compact phone layout, comfortable tablet/desktop layout, keyboard-accessible controls, and reduced-motion support.

## How to play

1. Pick a difficulty (defaults to **Normal**).
2. Choose **White** or **Black** — switching sides starts a fresh game immediately.
3. Click one of your pieces. Legal squares are marked with a dot (or a ring around an enemy piece you can capture).
4. Click the destination. If your pawn reaches the last rank, choose the piece you want to promote to.
5. Press **New Game** for a rematch at any time. Changing difficulty mid-game updates the bot for its very next move.

> **Tip:** The bot is designed for fun and improving players, not as a tournament engine. Hard is the strongest level, but a seasoned club player will still be able to out-calculate it.

## Difficulty at a glance

| Level | Search | Personality | Best for |
| --- | --- | --- | --- |
| Easy | 1-ply static evaluation + randomness | Misses tactics, hangs pieces occasionally, still grabs free material | First-time and young players |
| Normal | 2-ply alpha-beta + quiescence | Punishes one-move blunders and simple tactics; slight opening variety | Casual and improving players |
| Hard | Iterative deepening to 4-ply + quiescence | Sees short tactics, mates-in-one and most two-move threats | Players who want a real fight |

## Project structure

```text
chess-game/
├── index.html              # App shell and SVG icons
├── css/
│   └── styles.css          # Complete responsive theme
├── js/
│   ├── engine.js           # 0x88 chess rules engine + ChessGame wrapper
│   ├── ai.js               # Evaluation, negamax, quiescence, difficulty layers
│   ├── ai-worker.js        # Web Worker wrapper so the bot never blocks the UI
│   └── app.js              # Board UI, animations, sound, persistence, game flow
├── assets/
│   ├── pieces/             # 12 SVG chess pieces (Cburnett, CC BY-SA 3.0)
│   └── fonts/              # Locally bundled Fraunces & Manrope + OFL licences
├── scripts/
│   └── package-offline.py  # Builds the downloadable offline zip
├── tests/
│   └── engine.test.js      # Perft, rules and AI sanity tests
└── README.md
```

### Engine & UI notes

- Board representation: 128-square **0x88** mailbox.
- `js/engine.js` exposes `ChessEngine` (and `ChessGame` for game-level state, SAN history, undo, repetition counts and status).
- `js/ai.js` exposes `ChessAI.chooseMove(state, difficulty)` and `ChessAI.evaluate(state)` (centipawns, White-positive).
- The AI works on a cloned state, so it never mutates the live game. The UI validates the bot's chosen move against the live legal-move list before applying it.
- The Hard search aborts gracefully at its time limit and uses the best result from the last fully completed depth.
- **Web Worker first:** the bot runs in `js/ai-worker.js`, off the main thread. Cancelling a search (undo, new game, side/difficulty change) terminates the worker, so a stale answer can never land on the board. If workers are blocked (some `file://` setups or very old browsers), the app silently falls back to an in-page search.
- **Move animation:** each move plays as a short sliding ghost (230 ms) over the already-updated board — rook plus king for castling, a fading ghost for captures and en passant. Animations are cancelled and cleaned up instantly by undo, flip, new game or rapid clicks, and are skipped entirely for `prefers-reduced-motion` users.

## Tests

Requires Node.js 18+ (uses the built-in test runner). No npm install is needed.

```bash
cd chess-game
node --test tests/engine.test.js
```

The suite checks perft node counts (initial position, Kiwipete, en passant/pin position), SAN and special moves, checkmate/stalemate/all draw types, promotions, undo consistency, and AI legality/tactics.

## Browser support

Targets current Chrome, Edge, Firefox and Safari. Uses CSS Grid, `aspect-ratio`, `backdrop-filter` (with graceful fallback), CSS custom properties and modern JavaScript (ES2020+). On very old browsers, the frosted-glass effects may fall back to solid panels.

## Credits & licences

- **Chess pieces:** [Cburnett](https://commons.wikimedia.org/wiki/User:Cburnett) — [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The 12 SVG files in `assets/pieces/` are unmodified copies from Wikimedia Commons.
- **Fonts:** [Fraunces](https://github.com/undercasetype/Fraunces) and [Manrope](https://github.com/googlefonts/manrope), both under the SIL Open Font License 1.1. Licence texts are in `assets/fonts/`.
- **Engine, AI, interface and sounds:** original code written for this project. Audio is synthesised at runtime with the Web Audio API.
