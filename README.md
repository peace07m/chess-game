# ♞ Gambit Chess Club

A polished, dependency-free chess game you play against a bot — with **Easy**, **Normal**, and **Hard** difficulty levels. Built with vanilla HTML, CSS, and JavaScript; every chess rule is enforced by a custom engine.

![No build step](https://img.shields.io/badge/build-none-5d816d) ![Vanilla JS](https://img.shields.io/badge/JavaScript-vanilla-e4b869) ![Rules](https://img.shields.io/badge/rules-complete-5d816d)

## Play now

**Live site:** https://peace07m.github.io/chess-game/

It's an installable **Progressive Web App (PWA)** — open the link on your phone or computer, install it once, and launch it from your home screen / app drawer like any other app. No app store, no zip files.

No build step is needed to run it locally either:

```bash
cd chess-game
python3 -m http.server 8000
# open http://localhost:8000
```

## Install it like an app

| Your device | How to install |
| --- | --- |
| **Android (Chrome, Edge, Samsung Internet)** | Tap **Install** in the game's top bar, or open the browser menu **⋮** and choose **Install app** / **Add to Home screen**. |
| **iPhone & iPad (Safari)** | Tap **Install** in the game's top bar for illustrated steps, or tap **Share** ↗ → **Add to Home Screen**. |
| **Computer (Chrome, Edge)** | Click **Install** in the top bar, or use the install icon in the address bar. It opens in its own window like a desktop app. |
| **Mac (Safari 17+)** | **File → Add to Dock**. |

What you get once installed:

- A **Gambit app icon** on your home screen / dock, launching in full-screen standalone mode with no browser bars.
- **Offline play** — a service worker caches the whole game (HTML, CSS, JS, chess pieces, fonts, icons), so it keeps working on a plane, on the train, or with no signal. Your saved game is kept on the device as usual.
- When you're online it quietly checks for updates in the background, so you always get the newest version.

> The **Install** button in the header uses the browser's native install prompt where available (Chrome, Edge, Samsung Internet, etc.). Where the browser doesn't offer one (iOS Safari, Firefox, desktop Safari), it opens a short illustrated guide tailored to your device.

## Privacy & security

Gambit is built to need nothing from you and send nothing about you.

- **No accounts, no tracking, no ads.** There is no analytics, no telemetry, no crash reporting, no cookies and no fingerprinting.
- **No third-party requests.** Every file the game uses — HTML, CSS, JS, chess pieces, fonts, icons, sounds (synthesised in the browser) — is served from this site. There are no CDNs, external fonts, pixels or API calls. The only outbound links are the two credited licence links in the footer, which open only if you click them.
- **Your game stays on your device.** The only data saved is a single `localStorage` entry (`gambit-chess-save-v1`) holding your moves, chosen difficulty, colour, board orientation and sound preference. Nothing is uploaded. Clearing site data or using a private window removes it; the game still works without storage.
- **Offline by design.** The service worker caches only this site's own files, ignores non-`GET` requests and cross-origin requests, and never caches anything else. Once installed, the game makes no network requests at all while offline.
- **Hardened page.** A Content-Security-Policy `<meta>` restricts scripts, styles, images, fonts, connections and workers to this origin (no inline scripts, no `eval`, no remote code); a `no-referrer` policy keeps your URL from leaking to external links, which also use `rel="noopener noreferrer"`. The code uses no `eval`, `new Function`, dynamic `<script>`, `document.write` or inline event handlers.
- **Careful rendering.** All dynamic HTML is generated from engine-produced move notation and fixed labels, and move text is HTML-escaped as defence in depth. Saved games restored from `localStorage` are validated move-by-move against the rules engine with a fixed starting position; malformed or tampered saves are discarded and a fresh game starts.
- **No sensitive permissions.** The app never requests location, camera, microphone, notifications, contacts, clipboard or file access.
- **What GitHub sees.** Like any website, GitHub Pages (the host) receives standard request data such as your IP address and browser user-agent when you load the page online. Once the app is installed and cached, it runs entirely on your device.

Found something? Please open an issue at <https://github.com/peace07m/chess-game/issues>.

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
- **Installable app (PWA)** — a one-tap **Install** button in the header adds Gambit to your home screen, where it opens full-screen and keeps working offline. Includes maskable app icons, an iOS touch icon, a web manifest and a service worker.
- **Responsive** — compact phone layout, comfortable tablet/desktop layout, keyboard-accessible controls, safe-area support for notched phones and reduced-motion support.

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
├── index.html              # App shell, install dialog and SVG icons
├── site.webmanifest        # PWA manifest (name, icons, colours, standalone mode)
├── sw.js                   # Service worker: offline cache + background updates
├── css/
│   └── styles.css          # Complete responsive theme
├── js/
│   ├── engine.js           # 0x88 chess rules engine + ChessGame wrapper
│   ├── ai.js               # Evaluation, negamax, quiescence, difficulty layers
│   ├── ai-worker.js        # Web Worker wrapper so the bot never blocks the UI
│   └── app.js              # Board UI, animations, install flow, sound, persistence
├── assets/
│   ├── pieces/             # 12 SVG chess pieces (Cburnett, CC BY-SA 3.0)
│   ├── icons/              # App icons (192, 512, maskable, Apple touch icon)
│   └── fonts/              # Locally bundled Fraunces & Manrope + OFL licences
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
- **PWA / offline:** `site.webmanifest` makes the game installable with standalone display and maskable icons; `sw.js` precaches the full app shell, serves pages network-first (so updates arrive immediately online) and assets cache-first with a background refresh, falling back to the cache when offline. The service worker registers only on HTTPS or localhost. In `js/app.js`, `beforeinstallprompt` is captured so the header's **Install** button can trigger the native prompt; otherwise it opens the device-specific install guide. In standalone mode the Install button hides itself and the layout respects safe-area insets.
- **Updating the PWA:** bump `CACHE_NAME` in `sw.js` whenever core assets change so installed copies refresh promptly; `skipWaiting()` + `clients.claim()` switch them over on the next launch.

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
