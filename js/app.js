/*
 * Gambit Chess Club — interface & game flow
 * Depends on js/engine.js (ChessEngine) and js/ai.js (ChessAI).
 */
(function () {
  'use strict';

  const E = window.ChessEngine;
  const AI = window.ChessAI;
  if (!E || !AI) {
    console.error('Gambit: engine scripts failed to load.');
    return;
  }

  const STORAGE_KEY = 'gambit-chess-save-v1';
  const WHITE = E.WHITE;
  const BLACK = E.BLACK;
  const BOT_NAME = 'Gambit Bot';
  const MATERIAL_POINTS = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
  const PIECE_NAMES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  const FILES = 'abcdefgh';

  const DIFFICULTIES = {
    easy: {
      label: 'Easy',
      thinking: 'Easy mode — Gambit is taking a relaxed look at the board.',
    },
    normal: {
      label: 'Normal',
      thinking: 'Normal mode — Gambit is looking a couple of moves ahead.',
    },
    hard: {
      label: 'Hard',
      thinking: 'Hard mode — Gambit is calculating deeper lines.',
    },
  };

  const RESULT_ICONS = {
    win: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16.5 3 7l5.2 4L12 4l3.8 7L21 7l-2 9.5H5Zm0 2h14V21H5v-2.5Z"/></svg>',
    lose: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4h2v2.8h8.8L14.2 9.5 15.8 12H7v9H5Z"/></svg>',
    draw: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14v2.6H5V8Zm0 5.4h14V16H5v-2.6Z"/></svg>',
  };

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  const state = {
    game: new E.ChessGame(),
    difficulty: 'normal',
    playerColor: WHITE,
    orientation: WHITE,
    selected: null,
    targets: [],
    pendingPromotion: null,
    thinking: false,
    token: 0,
    worker: null,
    searchId: 0,
    animation: null,
    sound: true,
    modalOpen: false,
    resultModalShown: false,
    installModalOpen: false,
  };

  const els = {};
  const squareEls = new Map();

  function botColor() {
    return E.opponent(state.playerColor);
  }

  function pieceKey(piece) {
    return (E.colorOf(piece) === WHITE ? 'w' : 'b') + E.typeOf(piece);
  }

  function cap(word) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }

  // Defense in depth: everything interpolated into innerHTML is escaped, even
  // though the values (engine-generated SAN, fixed piece names) are trusted.
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Persistence                                                         */
  /* ------------------------------------------------------------------ */

  function saveState() {
    try {
      const payload = {
        version: 1,
        initialFen: state.game.initialFen,
        moves: state.game.history.map((entry) => [
          entry.move.from,
          entry.move.to,
          entry.move.promotion || null,
        ]),
        difficulty: state.difficulty,
        playerColor: state.playerColor,
        orientation: state.orientation,
        sound: state.sound,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      /* Storage can be unavailable (private mode, file restrictions) — the game still works. */
    }
  }

  function loadState() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (err) {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return false;

    if (DIFFICULTIES[saved.difficulty]) state.difficulty = saved.difficulty;
    if (saved.playerColor === WHITE || saved.playerColor === BLACK) state.playerColor = saved.playerColor;
    if (saved.orientation === WHITE || saved.orientation === BLACK) state.orientation = saved.orientation;
    if (typeof saved.sound === 'boolean') state.sound = saved.sound;

    // A saved position is only ever a standard game started from the initial
    // setup; never accept an arbitrary FEN from localStorage.
    const startFen = E.START_FEN;

    try {
      const game = new E.ChessGame(startFen);
      if (Array.isArray(saved.moves)) {
        for (const item of saved.moves) {
          if (
            !Array.isArray(item) ||
            !Number.isInteger(item[0]) ||
            !Number.isInteger(item[1])
          ) {
            throw new Error('Malformed saved move');
          }
          const rawPromotion = item[2] == null ? '' : item[2];
          if (typeof rawPromotion !== 'string' || (rawPromotion && !['Q', 'R', 'B', 'N'].includes(rawPromotion))) {
            throw new Error('Malformed saved promotion');
          }
          const promotion = rawPromotion || undefined;
          const move = game.findLegalMove(item[0], item[1], promotion);
          if (!move) throw new Error('Illegal saved move');
          game.makeMove(move);
        }
      }
      state.game = game;
      return true;
    } catch (err) {
      console.warn('Gambit: could not restore the previous game, starting fresh.', err);
      state.game = new E.ChessGame();
      return false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sound (synthesised with Web Audio — no files needed)                */
  /* ------------------------------------------------------------------ */

  let audioCtx = null;

  function ensureAudio() {
    if (!state.sound) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch (err) {
      return null;
    }
  }

  function tone(freq, offset, duration, opts) {
    const ctx = audioCtx;
    if (!ctx) return;
    const options = opts || {};
    const type = options.type || 'sine';
    const volume = options.volume == null ? 0.055 : options.volume;
    const start = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (options.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFreq), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + Math.min(0.014, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  }

  function playSound(name) {
    if (!state.sound || !ensureAudio()) return;
    switch (name) {
      case 'select':
        tone(560, 0, 0.035, { type: 'sine', volume: 0.018, endFreq: 440 });
        break;
      case 'move':
        tone(230, 0, 0.075, { type: 'triangle', volume: 0.08, endFreq: 135 });
        tone(480, 0, 0.022, { type: 'sine', volume: 0.03, endFreq: 300 });
        break;
      case 'capture':
        tone(155, 0, 0.13, { type: 'triangle', volume: 0.13, endFreq: 70 });
        tone(520, 0, 0.03, { type: 'triangle', volume: 0.045, endFreq: 240 });
        break;
      case 'castle':
        tone(230, 0, 0.07, { type: 'triangle', volume: 0.075, endFreq: 140 });
        tone(480, 0, 0.02, { type: 'sine', volume: 0.028 });
        tone(250, 0.105, 0.07, { type: 'triangle', volume: 0.075, endFreq: 150 });
        tone(520, 0.105, 0.02, { type: 'sine', volume: 0.028 });
        break;
      case 'check':
        tone(700, 0, 0.14, { type: 'sine', volume: 0.07 });
        tone(933, 0.12, 0.22, { type: 'sine', volume: 0.075 });
        break;
      case 'promote':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          tone(freq, i * 0.07, 0.2, { type: 'triangle', volume: 0.06 });
        });
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, i) => {
          tone(freq, i * 0.105, 0.34, { type: 'sine', volume: 0.065 });
          tone(freq / 2, i * 0.105, 0.34, { type: 'triangle', volume: 0.028 });
        });
        break;
      case 'lose':
        [392, 329.63, 261.63, 196].forEach((freq, i) => {
          tone(freq, i * 0.14, 0.32, { type: 'triangle', volume: 0.06 });
        });
        break;
      case 'draw':
        tone(392, 0, 0.22, { type: 'triangle', volume: 0.055 });
        tone(392, 0.18, 0.3, { type: 'sine', volume: 0.05 });
        break;
      default:
        break;
    }
  }

  function playMoveSound(entry, status, outcome) {
    if (outcome) {
      playSound(outcome.result === 'win' ? 'win' : outcome.result === 'lose' ? 'lose' : 'draw');
      return;
    }
    if (status.inCheck) {
      playSound('check');
      return;
    }
    const move = entry.move;
    if (move.flag === 'k' || move.flag === 'q') {
      playSound('castle');
    } else if (move.promotion) {
      playSound('promote');
    } else if (move.captured) {
      playSound('capture');
    } else {
      playSound('move');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Outcome helpers                                                     */
  /* ------------------------------------------------------------------ */

  function buildOutcome(status) {
    if (!status || !status.over) return null;
    const winnerColor = status.result === 'draw' ? null : status.result;
    const result = winnerColor === null ? 'draw' : winnerColor === state.playerColor ? 'win' : 'lose';

    let eyebrow = 'Draw';
    let modalTitle = 'Draw';
    let detail = 'The game is drawn.';
    let statusTitle = 'Draw';
    let statusDetail = 'The game ends level.';

    switch (status.reason) {
      case 'checkmate':
        if (result === 'win') {
          eyebrow = 'Victory';
          modalTitle = 'Checkmate — you win!';
          detail = 'A fine finish. The bot’s king had nowhere left to run.';
          statusTitle = 'Checkmate — you win!';
          statusDetail = 'The bot’s king is trapped. Well played!';
        } else {
          eyebrow = 'Defeat';
          modalTitle = 'Checkmate — bot wins';
          detail = 'Gambit found a mating attack this time. Regroup and take your revenge.';
          statusTitle = 'Checkmate — bot wins';
          statusDetail = 'Your king has no escape. Better luck in the rematch.';
        }
        break;
      case 'stalemate':
        modalTitle = 'Stalemate';
        detail = 'The side to move has no legal moves, but isn’t in check. The game is drawn.';
        statusTitle = 'Draw by stalemate';
        statusDetail = 'No legal moves and no check — stalemate.';
        break;
      case 'fifty-move':
        modalTitle = 'Draw by 50-move rule';
        detail = 'Fifty moves have passed without a pawn move or a capture.';
        statusTitle = 'Draw — 50-move rule';
        statusDetail = 'Fifty moves without a pawn move or capture.';
        break;
      case 'threefold':
        modalTitle = 'Draw by repetition';
        detail = 'The same position has appeared three times, so the game is drawn.';
        statusTitle = 'Draw by repetition';
        statusDetail = 'The same position appeared three times.';
        break;
      case 'insufficient':
        modalTitle = 'Draw — insufficient material';
        detail = 'Neither side has enough material left to force checkmate.';
        statusTitle = 'Draw — insufficient material';
        statusDetail = 'Not enough material remains to force mate.';
        break;
      default:
        break;
    }

    return {
      result,
      reason: status.reason,
      winnerColor,
      eyebrow,
      modalTitle,
      detail,
      statusTitle,
      statusDetail,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Board rendering                                                     */
  /* ------------------------------------------------------------------ */

  function buildBoard() {
    finishActiveAnimation();
    els.board.innerHTML = '';
    squareEls.clear();
    const normal = state.orientation === WHITE;

    for (let dr = 0; dr < 8; dr++) {
      for (let dc = 0; dc < 8; dc++) {
        const row = normal ? dr : 7 - dr;
        const col = normal ? dc : 7 - dc;
        const sq = row * 16 + col;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'square';
        btn.dataset.square = String(sq);

        const pieceEl = document.createElement('span');
        pieceEl.className = 'piece';
        pieceEl.setAttribute('aria-hidden', 'true');

        const fileEl = document.createElement('span');
        fileEl.className = 'coord coord-file';
        if (dr === 7) fileEl.textContent = FILES[col];

        const rankEl = document.createElement('span');
        rankEl.className = 'coord coord-rank';
        if (dc === 0) rankEl.textContent = String(8 - row);

        btn.append(pieceEl, fileEl, rankEl);
        btn.addEventListener('click', () => onSquareClick(sq));
        els.board.appendChild(btn);
        squareEls.set(sq, { btn, pieceEl, pieceKey: '' });
      }
    }
  }

  function lastMoveInfo() {
    const history = state.game.history;
    if (!history.length) return null;
    const move = history[history.length - 1].move;
    return { from: move.from, to: move.to };
  }

  function renderBoard(status) {
    const game = state.game;
    const st = status || game.getStatus();
    const board = game.state.board;
    const last = lastMoveInfo();
    const boardEl = els.board;

    const checkSq = st.inCheck ? E.findKing(board, game.state.turn) : -1;
    const targetMap = new Map();
    if (state.selected != null) {
      const moves = game.getLegalMoves().filter((m) => m.from === state.selected);
      for (const m of moves) {
        targetMap.set(m.to, !!m.captured || m.flag === 'ep');
      }
    }

    const playerCanMove =
      !st.over &&
      !state.thinking &&
      !state.modalOpen &&
      !state.installModalOpen &&
      !state.pendingPromotion &&
      game.state.turn === state.playerColor;

    boardEl.classList.toggle('interactive', playerCanMove);
    boardEl.classList.toggle('locked', !playerCanMove);

    for (const [sq, ref] of squareEls) {
      const row = sq >> 4;
      const col = sq & 15;
      const piece = board[sq];
      const isTarget = targetMap.has(sq);

      let cls = 'square ' + ((row + col) % 2 === 0 ? 'light' : 'dark');
      if (state.selected === sq) cls += ' selected';
      if (last && (last.from === sq || last.to === sq)) cls += ' last-move';
      if (isTarget) cls += ' target' + (targetMap.get(sq) ? ' capture' : '');
      if (checkSq === sq) cls += ' in-check';
      if (playerCanMove && piece && E.colorOf(piece) === state.playerColor) cls += ' movable';
      ref.btn.className = cls;

      const key = piece ? pieceKey(piece) : '';
      if (ref.pieceKey !== key) {
        ref.pieceKey = key;
        ref.pieceEl.style.backgroundImage = piece ? `url("assets/pieces/${key}.svg")` : 'none';
      }

      const squareName = E.squareToAlgebraic(sq);
      let label = piece
        ? `${squareName}, ${E.colorOf(piece) === WHITE ? 'white' : 'black'} ${PIECE_NAMES[E.typeOf(piece)]}`
        : `${squareName}, empty`;
      if (isTarget) label += targetMap.get(sq) ? ', capture' : ', legal move';
      if (state.selected === sq) label += ', selected';
      ref.btn.setAttribute('aria-label', label);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Move animation                                                      */
  /* ------------------------------------------------------------------ */

  function prefersReducedMotion() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (err) {
      return false;
    }
  }

  function finishActiveAnimation() {
    const active = state.animation;
    if (!active) return;
    state.animation = null;
    window.clearTimeout(active.timer);
    for (const ghost of active.ghosts) ghost.remove();
    for (const pieceEl of active.hidden) pieceEl.style.visibility = '';
  }

  function ghostPiece(key, rect, boardRect, className) {
    const ghost = document.createElement('span');
    ghost.className = 'piece ' + className;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.backgroundImage = `url("assets/pieces/${key}.svg")`;
    ghost.style.left = rect.left - boardRect.left + 'px';
    ghost.style.top = rect.top - boardRect.top + 'px';
    ghost.style.width = rect.width + 'px';
    ghost.style.height = rect.height + 'px';
    els.board.appendChild(ghost);
    return ghost;
  }

  function slideGhost(key, fromRef, toRef, boardRect, ghosts, duration) {
    if (!fromRef || !toRef) return;
    const fromEl = fromRef.pieceEl;
    const toEl = toRef.pieceEl;
    if (typeof fromEl.animate !== 'function' || typeof toEl.animate !== 'function') return;
    const fromRect = fromEl.getBoundingClientRect();
    const toRect = toEl.getBoundingClientRect();
    if (!fromRect.width || !toRect.width) return;

    const ghost = ghostPiece(key, fromRect, boardRect, 'slide-piece');
    ghosts.push(ghost);
    ghost.animate(
      [
        { transform: 'translate(0px, 0px)' },
        { transform: `translate(${toRect.left - fromRect.left}px, ${toRect.top - fromRect.top}px)` },
      ],
      { duration, easing: 'cubic-bezier(0.22, 0.75, 0.25, 1)', fill: 'forwards' }
    );
  }

  /**
   * Glide the piece that just moved from its old square to its new one,
   * with a matching slide for castling rooks and a soft fade for captures.
   * The live board is already updated; the ghosts are purely cosmetic and
   * are cleaned up (or cancelled instantly) before the next move.
   */
  function animateMove(entry) {
    finishActiveAnimation();
    if (prefersReducedMotion()) return;

    const move = entry.move;
    const boardRect = els.board.getBoundingClientRect();
    if (!boardRect.width) return;

    const fromRef = squareEls.get(move.from);
    const toRef = squareEls.get(move.to);
    const landed = state.game.state.board[move.to];
    if (!fromRef || !toRef || !landed) return;

    const duration = 230;
    const ghosts = [];
    const hidden = [];

    // The piece already sits on its destination square; hide it while the
    // sliding ghost travels there so nothing appears twice.
    toRef.pieceEl.style.visibility = 'hidden';
    hidden.push(toRef.pieceEl);
    slideGhost(pieceKey(landed), fromRef, toRef, boardRect, ghosts, duration);

    // Castling: the rook glides across alongside the king.
    if (move.flag === 'k' || move.flag === 'q') {
      const color = E.colorOf(move.piece);
      const rank = color === WHITE ? '1' : '8';
      const rookFromRef = squareEls.get(E.algebraicToSquare((move.flag === 'k' ? 'h' : 'a') + rank));
      const rookToRef = squareEls.get(E.algebraicToSquare((move.flag === 'k' ? 'f' : 'd') + rank));
      if (rookFromRef && rookToRef) {
        rookToRef.pieceEl.style.visibility = 'hidden';
        hidden.push(rookToRef.pieceEl);
        slideGhost(color === WHITE ? 'wR' : 'bR', rookFromRef, rookToRef, boardRect, ghosts, duration);
      }
    }

    // Captured piece (including en passant) dissolves where it stood.
    const undo = entry.undo;
    if (undo && undo.captured && undo.capturedSquare != null && undo.capturedSquare >= 0) {
      const capturedRef = squareEls.get(undo.capturedSquare);
      const capturedEl = capturedRef && capturedRef.pieceEl;
      if (capturedEl && typeof capturedEl.animate === 'function') {
        const rect = capturedEl.getBoundingClientRect();
        if (rect.width) {
          const ghost = ghostPiece(pieceKey(undo.captured), rect, boardRect, 'capture-fade');
          ghosts.push(ghost);
          ghost.animate(
            [
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: 'scale(0.72)' },
            ],
            { duration: 190, easing: 'ease-in', fill: 'forwards' }
          );
        }
      }
    }

    if (!ghosts.length) {
      for (const pieceEl of hidden) pieceEl.style.visibility = '';
      return;
    }

    const active = { ghosts, hidden, timer: 0 };
    active.timer = window.setTimeout(() => {
      if (state.animation === active) finishActiveAnimation();
    }, duration + 34);
    state.animation = active;
  }

  /* ------------------------------------------------------------------ */
  /* Setup / side panels                                                 */
  /* ------------------------------------------------------------------ */

  function renderSetup() {
    document.querySelectorAll('.difficulty-card').forEach((card) => {
      const active = card.dataset.difficulty === state.difficulty;
      card.setAttribute('aria-checked', active ? 'true' : 'false');
      card.tabIndex = active ? 0 : -1;
    });

    document.querySelectorAll('.side-btn').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.side === state.playerColor ? 'true' : 'false');
    });

    els.soundToggle.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
    els.soundToggle.setAttribute('aria-label', state.sound ? 'Turn sound off' : 'Turn sound on');
    els.soundToggle.title = state.sound ? 'Sound on' : 'Sound off';
  }

  function renderPlayerBars(status, outcome) {
    const captured = state.game.getCapturedPieces();
    const points = {
      [WHITE]: captured[WHITE].reduce((sum, p) => sum + MATERIAL_POINTS[E.typeOf(p)], 0),
      [BLACK]: captured[BLACK].reduce((sum, p) => sum + MATERIAL_POINTS[E.typeOf(p)], 0),
    };

    const ctx = { captured, points };
    const topColor = state.orientation === WHITE ? BLACK : WHITE;
    const bottomColor = state.orientation;

    els.topBar.innerHTML = playerBarHTML(topColor, status, outcome, ctx);
    els.bottomBar.innerHTML = playerBarHTML(bottomColor, status, outcome, ctx);
  }

  function playerBarHTML(color, status, outcome, ctx) {
    const isBot = color === botColor();
    const difficulty = DIFFICULTIES[state.difficulty];
    const name = isBot ? BOT_NAME : 'You';
    const pillText = isBot ? difficulty.label : color === WHITE ? 'White' : 'Black';
    const pillClass = isBot ? 'player-pill level-pill' : 'player-pill';

    const captured = ctx.captured[color];
    const diff = ctx.points[color] - ctx.points[E.opponent(color)];
    let piecesHTML = '';
    for (const piece of captured) {
      piecesHTML += `<span class="captured-piece" style="background-image:url('assets/pieces/${pieceKey(piece)}.svg')"></span>`;
    }
    let capturedHTML =
      `<span class="captured-list">${piecesHTML || '<span class="captured-empty">No captures yet</span>'}</span>`;
    if (diff > 0) capturedHTML += `<span class="material-diff">+${diff}</span>`;

    const isTurn = !status.over && state.game.state.turn === color;
    const isThinkingNow = isBot && isTurn && state.thinking;
    let chipClass = 'player-status';
    let chipHTML = '';
    let activeBar = false;

    if (status.over && outcome) {
      if (outcome.result === 'draw') {
        chipClass += ' draw';
        chipHTML = '<span class="status-dot"></span>Draw';
      } else if (outcome.winnerColor === color) {
        chipClass += ' winner';
        chipHTML = '<span class="status-dot"></span>Winner';
      } else {
        chipHTML = `<span class="status-dot"></span>${outcome.reason === 'checkmate' ? 'Checkmated' : 'Defeated'}`;
      }
    } else if (isTurn) {
      activeBar = true;
      chipClass += ' active';
      if (isThinkingNow) {
        chipHTML =
          '<span class="status-dot"></span>Thinking' +
          '<span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
      } else {
        chipHTML = `<span class="status-dot"></span>${isBot ? 'To move' : 'Your turn'}`;
      }
    } else {
      chipHTML = '<span class="status-dot"></span>Waiting';
    }

    const avatar = isBot
      ? `<span class="player-avatar bot${isThinkingNow ? ' thinking' : ''}"><span class="avatar-piece"></span></span>`
      : `<span class="player-avatar you"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4.2 4.2 0 1 0-4.2-4.2A4.2 4.2 0 0 0 12 12Zm0 2c-4 0-7.2 2.1-7.2 4.7V21h14.4v-2.3C19.2 16.1 16 14 12 14Z"/></svg></span>`;

    return (
      `${avatar}` +
      `<span class="player-info">` +
      `<span class="player-name-row"><span class="player-name">${name}</span><span class="${pillClass}">${pillText}</span></span>` +
      `<span class="captured-row">${capturedHTML}</span>` +
      `</span>` +
      `<span class="${chipClass}">${chipHTML}</span>`
    );
  }

  function renderStatus(status, outcome) {
    const game = state.game;
    const difficulty = DIFFICULTIES[state.difficulty];
    const sideName = state.playerColor === WHITE ? 'White' : 'Black';
    const turnName = game.state.turn === WHITE ? 'White' : 'Black';

    els.statusCard.classList.remove('win', 'lose', 'draw');

    if (outcome) {
      els.statusCard.classList.add(outcome.result);
      els.statusEyebrow.textContent = outcome.result === 'win' ? 'Victory' : outcome.result === 'lose' ? 'Defeat' : 'Draw';
      els.statusBadge.textContent = 'Game over';
      els.statusTitle.textContent = outcome.statusTitle;
      els.statusDetail.textContent = outcome.statusDetail;
      return;
    }

    els.statusBadge.textContent = `${turnName} to move · Move ${game.state.fullmove}`;

    if (game.state.turn === state.playerColor) {
      els.statusEyebrow.textContent = 'Your move';
      if (status.inCheck) {
        els.statusTitle.textContent = 'You’re in check';
        els.statusDetail.textContent = 'Your king is under attack. Find a safe square or block the threat.';
      } else {
        els.statusTitle.textContent = 'Your move';
        els.statusDetail.textContent = `You’re playing ${sideName} against Gambit on ${difficulty.label}. Pick a piece and choose a highlighted square.`;
      }
      return;
    }

    els.statusEyebrow.textContent = state.thinking ? 'Bot is thinking' : 'Bot’s turn';
    els.statusTitle.innerHTML =
      'Gambit is thinking<span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    els.statusDetail.textContent = difficulty.thinking;
  }

  function renderEval(outcome) {
    let text;
    let pct;
    let label;

    if (outcome) {
      if (outcome.result === 'draw') {
        text = '½–½';
        pct = 50;
        label = 'Game drawn';
      } else if (outcome.winnerColor === WHITE) {
        text = '1–0';
        pct = 100;
        label = 'White wins';
      } else {
        text = '0–1';
        pct = 0;
        label = 'Black wins';
      }
      els.evalText.classList.toggle('negative', outcome.winnerColor === BLACK);
    } else {
      const cp = AI.evaluate(state.game.state);
      const raw = cp / 100;
      const abs = Math.abs(raw).toFixed(1);
      if (cp === 0) text = '0.0';
      else text = (cp > 0 ? '+' : '−') + abs;
      pct = 50 + 50 * Math.tanh(cp / 450);
      pct = Math.max(4, Math.min(96, pct));
      label = cp > 30 ? 'White is ahead' : cp < -30 ? 'Black is ahead' : 'Roughly equal';
      els.evalText.classList.toggle('negative', cp < 0);
    }

    els.evalText.textContent = text;
    els.evalFill.style.width = pct.toFixed(1) + '%';
    els.evalTrack.setAttribute('aria-label', `Evaluation: ${label} (${text})`);
  }

  function renderMoves() {
    const history = state.game.history;
    const count = history.length;
    els.moveCount.textContent = `${count} ${count === 1 ? 'move' : 'moves'}`;

    if (!count) {
      els.movesList.innerHTML = '<div class="moves-empty">No moves yet. White starts.</div>';
      return;
    }

    let html = '';
    for (let i = 0; i < count; i += 2) {
      const number = Math.floor(i / 2) + 1;
      const white = history[i];
      const black = history[i + 1];
      const whiteLatest = i === count - 1;
      const blackLatest = i + 1 === count - 1;
      html +=
        `<div class="move-row">` +
        `<span class="move-num">${number}.</span>` +
        `<span class="move-san${whiteLatest ? ' latest' : ''}">${escapeHtml(white.san)}</span>` +
        (black
          ? `<span class="move-san${blackLatest ? ' latest' : ''}">${escapeHtml(black.san)}</span>`
          : `<span></span>`) +
        `</div>`;
    }
    els.movesList.innerHTML = html;
    els.movesList.scrollTop = els.movesList.scrollHeight;
  }

  function renderAll() {
    const status = state.game.getStatus();
    const outcome = status.over ? buildOutcome(status) : null;

    renderSetup();
    renderBoard(status);
    renderPlayerBars(status, outcome);
    renderStatus(status, outcome);
    renderEval(outcome);
    renderMoves();

    els.undoBtn.disabled = !canUndo();
  }

  function renderThinkingState() {
    const status = state.game.getStatus();
    const outcome = status.over ? buildOutcome(status) : null;
    renderBoard(status);
    renderPlayerBars(status, outcome);
    renderStatus(status, outcome);
    els.undoBtn.disabled = !canUndo();
  }

  /* ------------------------------------------------------------------ */
  /* Player interaction                                                  */
  /* ------------------------------------------------------------------ */

  function onSquareClick(sq) {
    if (state.pendingPromotion || state.modalOpen || state.installModalOpen) return;
    const game = state.game;
    const status = game.getStatus();
    if (status.over || state.thinking || game.state.turn !== state.playerColor) return;

    const piece = game.state.board[sq];

    if (state.selected != null) {
      const candidates = state.targets.filter((m) => m.to === sq);
      if (candidates.length) {
        if (candidates.length > 1 || candidates[0].promotion) {
          openPromotion(state.selected, sq, candidates);
        } else {
          commitPlayerMove(candidates[0]);
        }
        return;
      }
    }

    if (piece && E.colorOf(piece) === state.playerColor) {
      if (state.selected === sq) {
        clearSelection();
        return;
      }
      state.selected = sq;
      state.targets = game.getLegalMoves().filter((m) => m.from === sq);
      playSound('select');
      renderBoard(status);
      return;
    }

    if (state.selected != null) clearSelection();
  }

  function clearSelection() {
    state.selected = null;
    state.targets = [];
    renderBoard();
  }

  function openPromotion(from, to, moves) {
    state.pendingPromotion = { from, to, moves };
    const color = state.playerColor;
    const order = ['Q', 'R', 'B', 'N'];

    els.promotionOptions.innerHTML = '';
    for (const type of order) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.setAttribute('aria-label', `Promote to ${PIECE_NAMES[type.toLowerCase()] || PIECE_NAMES[type]}`);
      btn.innerHTML =
        `<span class="promo-piece" style="background-image:url('assets/pieces/${color}${type}.svg')"></span>` +
        `<span class="promo-letter">${type}</span>`;
      btn.addEventListener('click', () => choosePromotion(type));
      els.promotionOptions.appendChild(btn);
    }

    els.promotionOverlay.classList.add('open');
    els.promotionOverlay.setAttribute('aria-hidden', 'false');
    renderBoard();

    window.requestAnimationFrame(() => {
      const first = els.promotionOptions.querySelector('button');
      if (first) first.focus({ preventScroll: true });
    });
  }

  function hidePromotionUI() {
    els.promotionOverlay.classList.remove('open');
    els.promotionOverlay.setAttribute('aria-hidden', 'true');
  }

  function choosePromotion(type) {
    if (!state.pendingPromotion) return;
    const promo = state.pendingPromotion;
    const move = promo.moves.find((m) => m.promotion === type);
    state.pendingPromotion = null;
    hidePromotionUI();
    if (!move) {
      state.selected = null;
      state.targets = [];
      renderBoard();
      return;
    }
    state.selected = null;
    state.targets = [];
    applyMove(move);
    const ref = squareEls.get(move.to);
    if (ref) ref.btn.focus({ preventScroll: true });
  }

  function cancelPromotion() {
    if (!state.pendingPromotion) return;
    const from = state.pendingPromotion.from;
    state.pendingPromotion = null;
    state.selected = null;
    state.targets = [];
    hidePromotionUI();
    renderBoard();
    const ref = squareEls.get(from);
    if (ref) ref.btn.focus({ preventScroll: true });
  }

  function commitPlayerMove(move) {
    state.pendingPromotion = null;
    hidePromotionUI();
    state.selected = null;
    state.targets = [];
    applyMove(move);
  }

  /* ------------------------------------------------------------------ */
  /* Game flow                                                           */
  /* ------------------------------------------------------------------ */

  function cancelBot() {
    state.token++;
    state.thinking = false;
    if (state.worker) {
      const worker = state.worker;
      state.worker = null;
      try {
        worker.terminate();
      } catch (err) {
        /* already stopped */
      }
    }
  }

  function applyMove(move) {
    const game = state.game;
    const entry = game.makeMove(move);
    state.selected = null;
    state.targets = [];
    state.pendingPromotion = null;

    const status = game.getStatus();
    const outcome = status.over ? buildOutcome(status) : null;
    if (!outcome) state.resultModalShown = false;

    renderAll();
    animateMove(entry);
    playMoveSound(entry, status, outcome);
    saveState();

    if (outcome) {
      window.setTimeout(() => {
        if (state.game !== game) return;
        const current = state.game.getStatus();
        if (current.over && !state.modalOpen && !state.resultModalShown) {
          showResultModal();
        }
      }, 520);
    } else if (status.turn === botColor()) {
      scheduleBot();
    }
  }

  function searchOnMainThread(snapshot, difficulty) {
    try {
      return AI.chooseMove(snapshot, difficulty);
    } catch (err) {
      console.error('Gambit bot search failed:', err);
      return null;
    }
  }

  /**
   * Ask the bot for a move. The search normally runs in js/ai-worker.js so
   * the interface never freezes; if workers are unavailable (for example
   * when index.html is opened straight from disk in some browsers) it falls
   * back seamlessly to an in-page search.
   */
  function requestBotMove(snapshot, difficulty, token, done) {
    let worker = null;
    try {
      if (typeof Worker === 'function') worker = new Worker('js/ai-worker.js');
    } catch (err) {
      worker = null;
    }

    if (!worker) {
      done(searchOnMainThread(snapshot, difficulty));
      return;
    }

    const searchId = ++state.searchId;
    let settled = false;

    const finish = (move) => {
      if (settled) return;
      settled = true;
      if (state.worker === worker) state.worker = null;
      try {
        worker.terminate();
      } catch (err) {
        /* already stopped */
      }
      if (token === state.token) done(move);
    };

    state.worker = worker;
    worker.onmessage = (event) => {
      // Only trust replies that come from the worker this request created.
      if (event.source && event.source !== worker) return;
      const data = event.data || {};
      if (data.id !== searchId) return;
      if (data.error) console.warn('Gambit bot worker error:', data.error);
      finish(data.move || null);
    };
    worker.onerror = (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      if (settled) return;
      console.warn('Gambit: bot worker unavailable, searching in-page instead.');
      settled = true;
      if (state.worker === worker) state.worker = null;
      try {
        worker.terminate();
      } catch (err) {
        /* already stopped */
      }
      if (token === state.token) done(searchOnMainThread(snapshot, difficulty));
    };

    try {
      worker.postMessage({ id: searchId, state: snapshot, difficulty });
    } catch (err) {
      worker.onerror(err);
    }
  }

  function scheduleBot(delay) {
    cancelBot();
    const game = state.game;
    const wait = delay == null ? 380 : delay;

    if (game.getStatus().over || game.state.turn !== botColor()) {
      renderAll();
      return;
    }

    state.thinking = true;
    state.selected = null;
    state.targets = [];
    const token = state.token;
    const difficulty = state.difficulty;
    renderThinkingState();

    window.setTimeout(() => {
      if (token !== state.token) return;
      // Yield once more so the "thinking" state is painted before the search runs.
      window.setTimeout(() => {
        if (token !== state.token) return;

        requestBotMove(E.cloneState(game.state), difficulty, token, (chosen) => {
          if (token !== state.token) return;

          let legal = chosen ? game.findLegalMove(chosen.from, chosen.to, chosen.promotion || undefined) : null;
          if (!legal) {
            const moves = game.getLegalMoves();
            if (moves.length) legal = moves[Math.floor(Math.random() * moves.length)];
          }

          state.thinking = false;
          if (!legal) {
            renderAll();
            return;
          }
          applyMove(legal);
        });
      }, 24);
    }, wait);
  }

  function canUndo() {
    const history = state.game.history;
    if (!history.length) return false;
    // Don't undo the bot's opening move when the player is Black and hasn't moved yet.
    if (history.length === 1 && history[0].color === botColor()) return false;
    return true;
  }

  function undo() {
    if (!canUndo()) return;
    finishActiveAnimation();
    const modalWasOpen = state.modalOpen;
    cancelBot();
    closeResultModal(true);

    const game = state.game;
    const lastEntry = game.history[game.history.length - 1];

    if (game.state.turn === state.playerColor) {
      // The bot has just moved (or ended the game): take back the bot move and our reply.
      if (lastEntry && lastEntry.color === botColor()) game.undoMove();
      if (game.history.length && game.state.turn === botColor()) game.undoMove();
    } else if (lastEntry && lastEntry.color === state.playerColor) {
      // We have just moved and the bot hasn't replied yet: take back our move.
      game.undoMove();
    }

    state.selected = null;
    state.targets = [];
    state.pendingPromotion = null;
    state.thinking = false;
    state.resultModalShown = false;
    hidePromotionUI();
    playSound('select');

    renderAll();
    saveState();

    if (game.state.turn === botColor() && !game.getStatus().over) {
      // Only possible in unusual positions; let the bot continue.
      scheduleBot(260);
    } else if (modalWasOpen) {
      if (!els.undoBtn.disabled) els.undoBtn.focus({ preventScroll: true });
      else els.flipBtn.focus({ preventScroll: true });
    }
  }

  function newGame(opts) {
    const options = opts || {};
    cancelBot();
    closeResultModal(false);
    hidePromotionUI();

    state.game = new E.ChessGame();
    state.orientation = state.playerColor;
    state.selected = null;
    state.targets = [];
    state.pendingPromotion = null;
    state.thinking = false;
    state.resultModalShown = false;

    buildBoard();
    renderAll();
    saveState();

    if (options.focus) els.newGameBtn.focus({ preventScroll: true });

    if (state.game.state.turn === botColor() && !state.game.getStatus().over) {
      scheduleBot(520);
    }
  }

  function setDifficulty(difficulty) {
    if (!DIFFICULTIES[difficulty] || difficulty === state.difficulty) return;
    state.difficulty = difficulty;

    if (state.thinking) {
      // Restart the bot's turn with the new strength.
      scheduleBot(160);
    } else {
      renderAll();
    }

    if (state.modalOpen) {
      els.resultLevel.textContent = DIFFICULTIES[state.difficulty].label;
      renderResultStats();
    }
    saveState();
  }

  /* ------------------------------------------------------------------ */
  /* Result modal                                                        */
  /* ------------------------------------------------------------------ */

  function renderResultStats() {
    const history = state.game.history;
    els.resultLevel.textContent = DIFFICULTIES[state.difficulty].label;
    els.resultSide.textContent = state.playerColor === WHITE ? 'White' : 'Black';
    els.resultMoves.textContent = String(Math.ceil(history.length / 2));
  }

  function showResultModal() {
    const status = state.game.getStatus();
    const outcome = buildOutcome(status);
    if (!outcome) return;

    els.resultEmblem.className = 'result-emblem' + (outcome.result === 'draw' ? ' draw' : outcome.result === 'lose' ? ' lose' : '');
    els.resultEmblem.innerHTML = RESULT_ICONS[outcome.result];
    els.resultEyebrow.textContent = outcome.eyebrow;
    els.resultTitle.textContent = outcome.modalTitle;
    els.resultDetail.textContent = outcome.detail;
    renderResultStats();

    state.modalOpen = true;
    state.resultModalShown = true;
    els.resultModal.classList.add('open');
    els.resultModal.setAttribute('aria-hidden', 'false');
    renderBoard(status);

    window.setTimeout(() => {
      if (state.modalOpen) els.rematchBtn.focus({ preventScroll: true });
    }, 80);
  }

  function closeResultModal(dismissed) {
    const wasOpen = state.modalOpen || els.resultModal.classList.contains('open');
    els.resultModal.classList.remove('open');
    els.resultModal.setAttribute('aria-hidden', 'true');
    state.modalOpen = false;
    if (dismissed !== false) state.resultModalShown = true;

    if (wasOpen) {
      renderBoard();
      if (dismissed !== false) els.newGameBtn.focus({ preventScroll: true });
    }
  }

  function dismissResultModal() {
    if (!state.modalOpen) return;
    closeResultModal(true);
  }

  /* ------------------------------------------------------------------ */
  /* Install as app (PWA)                                                */
  /* ------------------------------------------------------------------ */

  let deferredInstallPrompt = null;
  let appInstalled = false;

  function isStandalone() {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
    } catch (err) {
      /* matchMedia unavailable */
    }
    return window.navigator.standalone === true;
  }

  function isInstalled() {
    if (appInstalled || isStandalone()) return true;
    // The Android APK bundle exposes window.GambitApp: it is already installed.
    try {
      if (window.GambitApp && typeof window.GambitApp.isApp === 'function' && window.GambitApp.isApp()) {
        return true;
      }
    } catch (err) {
      /* bridge unavailable */
    }
    return false;
  }

  function detectPlatform() {
    const ua = navigator.userAgent || '';
    const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS reports as Mac
    if (/iPad|iPhone|iPod/.test(ua) || touchMac) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'desktop';
  }

  // Links shared in chat/social apps often open inside that app's built-in
  // browser, which can't install home-screen apps. Detect it so we can tell
  // people to switch to Chrome or Safari first.
  function isInAppBrowser() {
    const ua = navigator.userAgent || '';
    return /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|WhatsApp|Telegram|Line\/|Twitter|TikTok|Snapchat|LinkedInApp|MicroMessenger|Pinterest/i.test(
      ua
    );
  }

  function renderInstallButton() {
    const installed = isInstalled();
    els.installBtn.hidden = installed;
    els.installBtn.classList.toggle('ready', !installed && !!deferredInstallPrompt);
    // The APK download is for browsers on Android / desktop; iPhone and iPad
    // can't install APKs, and an installed app doesn't need one.
    els.downloadBtn.hidden = installed || detectPlatform() === 'ios';
  }

  function openInstallModal() {
    if (state.installModalOpen) return;
    const platform = detectPlatform();
    els.installModal.querySelectorAll('.install-step').forEach((step) => {
      step.classList.toggle('recommended', step.dataset.platform === platform);
    });
    const inApp = isInAppBrowser();
    els.installInApp.hidden = !inApp;
    if (inApp) {
      els.installInApp.textContent =
        'You’re viewing this inside an app’s built-in browser, which can’t add apps to the home screen. ' +
        'Tap the ⋮ or ••• menu and choose “Open in browser” (on iPhone: “Open in Safari”), then tap Install again at peace07m.github.io/chess-game.';
    }
    state.installModalOpen = true;
    els.installModal.classList.add('open');
    els.installModal.setAttribute('aria-hidden', 'false');
    renderBoard();
    window.setTimeout(() => {
      if (state.installModalOpen) els.installGotIt.focus({ preventScroll: true });
    }, 80);
  }

  function closeInstallModal(restoreFocus) {
    if (!state.installModalOpen) return;
    state.installModalOpen = false;
    els.installModal.classList.remove('open');
    els.installModal.setAttribute('aria-hidden', 'true');
    renderBoard();
    if (restoreFocus !== false && !els.installBtn.hidden) {
      els.installBtn.focus({ preventScroll: true });
    }
  }

  async function promptInstall() {
    if (!deferredInstallPrompt) {
      // No native prompt available (iOS Safari, desktop Safari/Firefox, etc.):
      // show clear add-to-home-screen instructions for this device instead.
      openInstallModal();
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    renderInstallButton();
    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        appInstalled = true;
        renderInstallButton();
        if (state.installModalOpen) closeInstallModal(false);
      }
    } catch (err) {
      console.warn('Gambit: install prompt failed.', err);
    }
  }

  function bindInstallEvents() {
    els.installBtn.addEventListener('click', promptInstall);

    els.installModal.querySelectorAll('[data-close-install]').forEach((node) => {
      node.addEventListener('click', () => closeInstallModal(true));
    });

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      renderInstallButton();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      appInstalled = true;
      renderInstallButton();
      closeInstallModal(false);
    });

    const standaloneQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    if (standaloneQuery && typeof standaloneQuery.addEventListener === 'function') {
      standaloneQuery.addEventListener('change', renderInstallButton);
    }

    renderInstallButton();
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const secure =
      location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!secure) return;

    const register = () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Gambit: offline mode could not be enabled.', err);
      });
    };
    // Let the first paint finish before registering the service worker.
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }

  /* ------------------------------------------------------------------ */
  /* Event wiring                                                        */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    els.difficultyList.addEventListener('click', (event) => {
      const card = event.target.closest('.difficulty-card');
      if (card) setDifficulty(card.dataset.difficulty);
    });

    els.difficultyList.addEventListener('keydown', (event) => {
      const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      const cards = Array.from(els.difficultyList.querySelectorAll('.difficulty-card'));
      const current = cards.indexOf(document.activeElement);
      if (current < 0) return;
      event.preventDefault();
      let next;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = cards.length - 1;
      else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (current + 1) % cards.length;
      else next = (current - 1 + cards.length) % cards.length;
      cards[next].focus();
      cards[next].click();
    });

    document.querySelectorAll('.side-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.side;
        if (side === state.playerColor) return;
        state.playerColor = side;
        newGame();
      });
    });

    els.newGameBtn.addEventListener('click', () => newGame());

    els.soundToggle.addEventListener('click', () => {
      state.sound = !state.sound;
      renderSetup();
      if (state.sound) playSound('select');
      saveState();
    });

    els.flipBtn.addEventListener('click', () => {
      state.orientation = state.orientation === WHITE ? BLACK : WHITE;
      buildBoard();
      renderAll();
      saveState();
    });

    els.undoBtn.addEventListener('click', undo);

    els.promotionCancel.addEventListener('click', cancelPromotion);
    els.promotionOverlay.addEventListener('click', (event) => {
      if (event.target === els.promotionOverlay) cancelPromotion();
    });

    els.rematchBtn.addEventListener('click', () => newGame({ focus: true }));
    els.reviewBtn.addEventListener('click', dismissResultModal);
    els.resultModal.querySelectorAll('[data-close-modal]').forEach((node) => {
      node.addEventListener('click', dismissResultModal);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.pendingPromotion) {
        cancelPromotion();
      } else if (state.installModalOpen) {
        closeInstallModal(true);
      } else if (state.modalOpen) {
        dismissResultModal();
      } else if (state.selected != null) {
        clearSelection();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                */
  /* ------------------------------------------------------------------ */

  function init() {
    const ids = [
      'soundToggle', 'board', 'promotionOverlay', 'promotionOptions', 'promotionCancel',
      'topBar', 'bottomBar', 'statusCard', 'statusEyebrow', 'statusBadge', 'statusTitle',
      'statusDetail', 'evalText', 'evalFill', 'evalTrack', 'moveCount', 'movesList',
      'undoBtn', 'flipBtn', 'resultModal', 'resultEmblem', 'resultEyebrow', 'resultTitle',
      'resultDetail', 'resultLevel', 'resultSide', 'resultMoves', 'rematchBtn', 'reviewBtn',
      'newGameBtn', 'installBtn', 'installModal', 'installGotIt', 'installInApp', 'downloadBtn',
    ];
    for (const id of ids) {
      els[id] = document.getElementById(id);
    }
    els.difficultyList = document.querySelector('.difficulty-list');

    const restored = loadState();
    buildBoard();
    bindEvents();
    bindInstallEvents();
    registerServiceWorker();

    els.statusCard.setAttribute('aria-live', 'polite');
    renderAll();

    const status = state.game.getStatus();
    if (status.over) {
      window.setTimeout(() => {
        if (state.game.getStatus().over && !state.modalOpen) showResultModal();
      }, restored ? 650 : 250);
    } else if (state.game.state.turn === botColor()) {
      scheduleBot(restored ? 700 : 600);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
