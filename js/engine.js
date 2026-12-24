/*
 * Gambit Chess Engine
 * -------------------
 * A dependency-free chess rules engine using a 0x88 board.
 * Handles all legal moves: castling, en passant, promotion,
 * check / checkmate / stalemate, plus draw detection.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ChessEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WHITE = 'w';
  const BLACK = 'b';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const FILES = 'abcdefgh';

  const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33];
  const BISHOP_DIRS = [-17, -15, 15, 17];
  const ROOK_DIRS = [-16, -1, 1, 16];
  const KING_OFFSETS = [...BISHOP_DIRS, ...ROOK_DIRS];

  const CASTLE_SQUARES = { 112: 'wQ', 119: 'wK', 0: 'bQ', 7: 'bK' };

  const PIECE_VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

  function colorOf(piece) {
    return piece === piece.toUpperCase() ? WHITE : BLACK;
  }

  function typeOf(piece) {
    return piece.toUpperCase();
  }

  function opponent(color) {
    return color === WHITE ? BLACK : WHITE;
  }

  function squareToAlgebraic(sq) {
    return FILES[sq & 15] + (8 - (sq >> 4));
  }

  function algebraicToSquare(name) {
    const file = name.charCodeAt(0) - 97;
    const rank = 8 - Number(name[1]);
    return rank * 16 + file;
  }

  function createEmptyBoard() {
    return new Array(128).fill(null);
  }

  function createInitialState() {
    return parseFen(START_FEN);
  }

  function parseFen(fen) {
    const parts = String(fen).trim().split(/\s+/);
    const rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('Invalid FEN: expected 8 ranks');
    const board = createEmptyBoard();

    for (let row = 0; row < 8; row++) {
      let col = 0;
      for (const ch of rows[row]) {
        if (/\d/.test(ch)) {
          col += Number(ch);
        } else {
          if (col > 7 || !/[prnbqkPRNBQK]/.test(ch)) throw new Error('Invalid FEN board');
          board[row * 16 + col] = ch;
          col++;
        }
      }
      if (col !== 8) throw new Error('Invalid FEN: rank does not fill 8 files');
    }

    const turn = parts[1] === BLACK ? BLACK : WHITE;
    const rights = parts[2] && parts[2] !== '-' ? parts[2] : '';
    const epName = parts[3];
    const ep = epName && epName !== '-' ? algebraicToSquare(epName) : -1;

    return {
      board,
      turn,
      castling: {
        wK: rights.includes('K'),
        wQ: rights.includes('Q'),
        bK: rights.includes('k'),
        bQ: rights.includes('q'),
      },
      ep,
      halfmove: Number(parts[4] || 0),
      fullmove: Number(parts[5] || 1),
    };
  }

  function toFen(state) {
    const rows = [];
    for (let row = 0; row < 8; row++) {
      let out = '';
      let empty = 0;
      for (let col = 0; col < 8; col++) {
        const piece = state.board[row * 16 + col];
        if (piece) {
          if (empty) { out += empty; empty = 0; }
          out += piece;
        } else {
          empty++;
        }
      }
      if (empty) out += empty;
      rows.push(out);
    }
    let rights = '';
    if (state.castling.wK) rights += 'K';
    if (state.castling.wQ) rights += 'Q';
    if (state.castling.bK) rights += 'k';
    if (state.castling.bQ) rights += 'q';
    return [
      rows.join('/'),
      state.turn,
      rights || '-',
      state.ep >= 0 ? squareToAlgebraic(state.ep) : '-',
      state.halfmove,
      state.fullmove,
    ].join(' ');
  }

  function cloneState(state) {
    return {
      board: state.board.slice(),
      turn: state.turn,
      castling: { ...state.castling },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Attack detection                                                  */
  /* ---------------------------------------------------------------- */

  function isSquareAttacked(board, sq, byColor) {
    const white = byColor === WHITE;

    // Pawns
    const pawnCheckA = sq + (white ? 15 : -15);
    const pawnCheckB = sq + (white ? 17 : -17);
    const pawn = white ? 'P' : 'p';
    if (!(pawnCheckA & 0x88) && board[pawnCheckA] === pawn) return true;
    if (!(pawnCheckB & 0x88) && board[pawnCheckB] === pawn) return true;

    // Knights
    const knight = white ? 'N' : 'n';
    for (const off of KNIGHT_OFFSETS) {
      const s = sq + off;
      if (!(s & 0x88) && board[s] === knight) return true;
    }

    // King
    const king = white ? 'K' : 'k';
    for (const off of KING_OFFSETS) {
      const s = sq + off;
      if (!(s & 0x88) && board[s] === king) return true;
    }

    // Bishops / queens
    const bishop = white ? 'B' : 'b';
    const queen = white ? 'Q' : 'q';
    for (const dir of BISHOP_DIRS) {
      let s = sq + dir;
      while (!(s & 0x88)) {
        const piece = board[s];
        if (piece) {
          if (piece === bishop || piece === queen) return true;
          break;
        }
        s += dir;
      }
    }

    // Rooks / queens
    const rook = white ? 'R' : 'r';
    for (const dir of ROOK_DIRS) {
      let s = sq + dir;
      while (!(s & 0x88)) {
        const piece = board[s];
        if (piece) {
          if (piece === rook || piece === queen) return true;
          break;
        }
        s += dir;
      }
    }

    return false;
  }

  function findKing(board, color) {
    const king = color === WHITE ? 'K' : 'k';
    for (let sq = 0; sq < 128; sq++) {
      if (!(sq & 0x88) && board[sq] === king) return sq;
    }
    return -1;
  }

  function isInCheck(state, color) {
    const kingSq = findKing(state.board, color);
    if (kingSq < 0) return false;
    return isSquareAttacked(state.board, kingSq, opponent(color));
  }

  /* ---------------------------------------------------------------- */
  /* Move generation                                                   */
  /* ---------------------------------------------------------------- */

  function addPawnMove(moves, from, to, piece, captured, capturedSquare, isPromotion) {
    if (isPromotion) {
      for (const promo of ['Q', 'R', 'B', 'N']) {
        moves.push({ from, to, piece, captured: captured || null, capturedSquare, promotion: promo, flag: null });
      }
    } else {
      moves.push({ from, to, piece, captured: captured || null, capturedSquare, promotion: null, flag: null });
    }
  }

  function addStepMove(moves, from, to, piece, board) {
    const target = board[to];
    if (target && colorOf(target) === colorOf(piece)) return;
    moves.push({
      from,
      to,
      piece,
      captured: target || null,
      capturedSquare: target ? to : -1,
      promotion: null,
      flag: null,
    });
  }

  function generatePseudoMoves(state, opts) {
    const capturesOnly = !!(opts && opts.capturesOnly);
    const moves = [];
    const board = state.board;
    const us = state.turn;
    const them = opponent(us);

    for (let from = 0; from < 128; from++) {
      if (from & 0x88) continue;
      const piece = board[from];
      if (!piece || colorOf(piece) !== us) continue;

      const type = typeOf(piece);
      const row = from >> 4;

      if (type === 'P') {
        const dir = us === WHITE ? -16 : 16;
        const startRow = us === WHITE ? 6 : 1;
        const promoRow = us === WHITE ? 0 : 7;
        const one = from + dir;

        if (!(one & 0x88) && board[one] == null && !capturesOnly) {
          addPawnMove(moves, from, one, piece, null, -1, (one >> 4) === promoRow);
          if (row === startRow) {
            const two = one + dir;
            if (board[two] == null) {
              moves.push({
                from,
                to: two,
                piece,
                captured: null,
                capturedSquare: -1,
                promotion: null,
                flag: 'double',
              });
            }
          }
        }

        for (const dc of [-1, 1]) {
          const to = one + dc;
          if (to & 0x88) continue;
          const target = board[to];
          if (target) {
            if (colorOf(target) === them) {
              addPawnMove(moves, from, to, piece, target, to, (to >> 4) === promoRow);
            }
          } else if (to === state.ep) {
            moves.push({
              from,
              to,
              piece,
              captured: us === WHITE ? 'p' : 'P',
              capturedSquare: to - dir,
              promotion: null,
              flag: 'ep',
            });
          }
        }
        continue;
      }

      if (type === 'N' || type === 'K') {
        const offsets = type === 'N' ? KNIGHT_OFFSETS : KING_OFFSETS;
        for (const off of offsets) {
          const to = from + off;
          if (to & 0x88) continue;
          const target = board[to];
          if (target && colorOf(target) === us) continue;
          if (capturesOnly && !target) continue;
          addStepMove(moves, from, to, piece, board);
        }

        if (type === 'K' && !capturesOnly) {
          const homeRow = us === WHITE ? 7 : 0;
          if (row === homeRow && (from & 15) === 4) {
            const enemy = them;
            const ksRight = us === WHITE ? 'wK' : 'bK';
            const qsRight = us === WHITE ? 'wQ' : 'bQ';
            const rook = us === WHITE ? 'R' : 'r';
            const base = homeRow * 16;

            // King-side castling: king e -> g, rook h -> f
            if (
              state.castling[ksRight] &&
              board[base + 7] === rook &&
              board[base + 5] == null &&
              board[base + 6] == null &&
              !isSquareAttacked(board, base + 4, enemy) &&
              !isSquareAttacked(board, base + 5, enemy)
            ) {
              moves.push({
                from: base + 4,
                to: base + 6,
                piece,
                captured: null,
                capturedSquare: -1,
                promotion: null,
                flag: 'k',
              });
            }

            // Queen-side castling: king e -> c, rook a -> d
            if (
              state.castling[qsRight] &&
              board[base] === rook &&
              board[base + 1] == null &&
              board[base + 2] == null &&
              board[base + 3] == null &&
              !isSquareAttacked(board, base + 4, enemy) &&
              !isSquareAttacked(board, base + 3, enemy)
            ) {
              moves.push({
                from: base + 4,
                to: base + 2,
                piece,
                captured: null,
                capturedSquare: -1,
                promotion: null,
                flag: 'q',
              });
            }
          }
        }
        continue;
      }

      // Sliding pieces
      let dirs;
      if (type === 'B') dirs = BISHOP_DIRS;
      else if (type === 'R') dirs = ROOK_DIRS;
      else dirs = KING_OFFSETS;

      for (const dir of dirs) {
        let to = from + dir;
        while (!(to & 0x88)) {
          const target = board[to];
          if (target) {
            if (colorOf(target) === them) addStepMove(moves, from, to, piece, board);
            break;
          }
          if (!capturesOnly) addStepMove(moves, from, to, piece, board);
          to += dir;
        }
      }
    }

    return moves;
  }

  function generateLegalMoves(state, opts) {
    const pseudo = generatePseudoMoves(state, opts);
    const legal = [];
    const us = state.turn;
    const them = opponent(us);

    for (const move of pseudo) {
      const undo = makeMove(state, move);
      const kingSq = findKing(state.board, us);
      if (kingSq >= 0 && !isSquareAttacked(state.board, kingSq, them)) {
        legal.push(move);
      }
      unmakeMove(state, move, undo);
    }
    return legal;
  }

  /* ---------------------------------------------------------------- */
  /* Make / unmake                                                     */
  /* ---------------------------------------------------------------- */

  function makeMove(state, move) {
    const board = state.board;
    const us = state.turn;
    const undo = {
      piece: board[move.from],
      captured: move.captured || null,
      capturedSquare: move.capturedSquare != null ? move.capturedSquare : -1,
      flag: move.flag || null,
      castling: { ...state.castling },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
    };

    const piece = undo.piece;
    const type = typeOf(piece);
    board[move.from] = null;

    if (move.flag === 'ep') {
      board[undo.capturedSquare] = null;
      board[move.to] = piece;
    } else {
      board[move.to] = move.promotion
        ? (us === WHITE ? move.promotion : move.promotion.toLowerCase())
        : piece;
    }

    if (move.flag === 'k' || move.flag === 'q') {
      const homeRow = us === WHITE ? 7 : 0;
      const base = homeRow * 16;
      if (move.flag === 'k') {
        board[base + 5] = board[base + 7];
        board[base + 7] = null;
      } else {
        board[base + 3] = board[base];
        board[base] = null;
      }
    }

    // Update castling rights
    const c = state.castling;
    if (type === 'K') {
      if (us === WHITE) { c.wK = false; c.wQ = false; }
      else { c.bK = false; c.bQ = false; }
    }
    if (CASTLE_SQUARES[move.from]) c[CASTLE_SQUARES[move.from]] = false;
    if (CASTLE_SQUARES[move.to]) c[CASTLE_SQUARES[move.to]] = false;

    // En passant target
    state.ep = move.flag === 'double' ? (move.from + move.to) >> 1 : -1;

    // Clocks
    if (type === 'P' || undo.captured) state.halfmove = 0;
    else state.halfmove++;
    if (us === BLACK) state.fullmove++;

    state.turn = opponent(us);
    return undo;
  }

  function unmakeMove(state, move, undo) {
    const board = state.board;
    const us = opponent(state.turn); // the side that made the move

    // Undo castling rook movement first
    if (move.flag === 'k' || move.flag === 'q') {
      const homeRow = us === WHITE ? 7 : 0;
      const base = homeRow * 16;
      if (move.flag === 'k') {
        board[base + 7] = board[base + 5];
        board[base + 5] = null;
      } else {
        board[base] = board[base + 3];
        board[base + 3] = null;
      }
    }

    board[move.from] = undo.piece;
    board[move.to] = null;

    if (move.flag === 'ep') {
      board[undo.capturedSquare] = undo.captured;
    } else if (undo.captured) {
      board[undo.capturedSquare] = undo.captured;
    }

    state.turn = us;
    state.castling = undo.castling;
    state.ep = undo.ep;
    state.halfmove = undo.halfmove;
    state.fullmove = undo.fullmove;
  }

  /* ---------------------------------------------------------------- */
  /* Notation & draws                                                  */
  /* ---------------------------------------------------------------- */

  function moveToSan(state, move, legalMoves) {
    let san;

    if (move.flag === 'k') {
      san = 'O-O';
    } else if (move.flag === 'q') {
      san = 'O-O-O';
    } else {
      const type = typeOf(move.piece);
      if (type === 'P') {
        san = '';
        if (move.captured) san += FILES[move.from & 15] + 'x';
        san += squareToAlgebraic(move.to);
        if (move.promotion) san += '=' + move.promotion;
      } else {
        san = type;
        const ambiguous = legalMoves.filter(
          (m) => m !== move && m.piece === move.piece && m.to === move.to && m.from !== move.from
        );
        if (ambiguous.length) {
          const sameFile = ambiguous.some((m) => (m.from & 15) === (move.from & 15));
          const sameRank = ambiguous.some((m) => (m.from >> 4) === (move.from >> 4));
          if (!sameFile) san += squareToAlgebraic(move.from)[0];
          else if (!sameRank) san += squareToAlgebraic(move.from)[1];
          else san += squareToAlgebraic(move.from);
        }
        if (move.captured) san += 'x';
        san += squareToAlgebraic(move.to);
      }
    }

    const undo = makeMove(state, move);
    let suffix = '';
    if (isInCheck(state, state.turn)) {
      const replies = generateLegalMoves(state);
      suffix = replies.length === 0 ? '#' : '+';
    }
    unmakeMove(state, move, undo);

    return san + suffix;
  }

  function positionKey(state) {
    let board = '';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const p = state.board[row * 16 + col];
        board += p || '.';
      }
    }
    const c = state.castling;
    const rights = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '');

    // An en passant square only makes two positions different if a pawn
    // of the side to move could actually capture on it.
    let epKey = '-';
    if (state.ep >= 0) {
      const ep = state.ep;
      const whiteToMove = state.turn === WHITE;
      const pawn = whiteToMove ? 'P' : 'p';
      const a = ep + (whiteToMove ? 15 : -15);
      const b = ep + (whiteToMove ? 17 : -17);
      if ((!(a & 0x88) && state.board[a] === pawn) || (!(b & 0x88) && state.board[b] === pawn)) {
        epKey = ep;
      }
    }

    return board + ' ' + state.turn + ' ' + rights + ' ' + epKey;
  }

  function insufficientMaterial(board) {
    const minors = [];
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const piece = board[sq];
      if (!piece) continue;
      const type = typeOf(piece);
      if (type === 'K') continue;
      if (type === 'P' || type === 'R' || type === 'Q') return false;
      minors.push({ color: colorOf(piece), type, light: (((sq >> 4) + (sq & 15)) & 1) === 0 });
    }

    if (minors.length <= 1) return true;
    if (minors.length === 2) {
      const [a, b] = minors;
      return a.type === 'B' && b.type === 'B' && a.color !== b.color && a.light === b.light;
    }
    return false;
  }

  /* ---------------------------------------------------------------- */
  /* Game wrapper                                                      */
  /* ---------------------------------------------------------------- */

  class ChessGame {
    constructor(fen) {
      this.reset(fen || START_FEN);
    }

    reset(fen) {
      this.initialFen = fen || START_FEN;
      this.state = parseFen(this.initialFen);
      this.history = [];
      this.positionCounts = new Map();
      this.positionCounts.set(positionKey(this.state), 1);
      this._legalMoves = null;
      return this;
    }

    getLegalMoves() {
      if (this._legalMoves) return this._legalMoves;
      const raw = generateLegalMoves(this.state);
      this._legalMoves = raw.map((move) => {
        const san = moveToSan(this.state, move, raw);
        return { ...move, san };
      });
      return this._legalMoves;
    }

    findLegalMove(from, to, promotion) {
      return this.getLegalMoves().find(
        (m) =>
          m.from === from &&
          m.to === to &&
          (!m.promotion || m.promotion === (promotion || '').toUpperCase()) &&
          (!promotion || !!m.promotion)
      );
    }

    makeMove(moveInput) {
      let move = moveInput;
      if (typeof moveInput === 'object' && !moveInput.san) {
        const match = this.findLegalMove(moveInput.from, moveInput.to, moveInput.promotion);
        if (!match) throw new Error('Illegal move');
        move = match;
      }
      if (!move || !move.san) throw new Error('Move must come from getLegalMoves()');

      const undo = makeMove(this.state, move);
      const entry = {
        move,
        undo,
        san: move.san,
        color: undo.piece === undo.piece.toUpperCase() ? WHITE : BLACK,
        moveNumber: undo.fullmove,
      };
      this.history.push(entry);

      const key = positionKey(this.state);
      this.positionCounts.set(key, (this.positionCounts.get(key) || 0) + 1);
      this._legalMoves = null;
      return entry;
    }

    undoMove() {
      if (!this.history.length) return null;
      const entry = this.history.pop();
      const key = positionKey(this.state);
      const count = (this.positionCounts.get(key) || 1) - 1;
      if (count <= 0) this.positionCounts.delete(key);
      else this.positionCounts.set(key, count);

      unmakeMove(this.state, entry.move, entry.undo);
      this._legalMoves = null;
      return entry;
    }

    getStatus() {
      const moves = this.getLegalMoves();
      const turn = this.state.turn;
      const inCheck = isInCheck(this.state, turn);

      if (moves.length === 0) {
        if (inCheck) {
          return { over: true, result: opponent(turn), reason: 'checkmate', inCheck, turn };
        }
        return { over: true, result: 'draw', reason: 'stalemate', inCheck: false, turn };
      }
      if (this.state.halfmove >= 100) {
        return { over: true, result: 'draw', reason: 'fifty-move', inCheck, turn };
      }
      const key = positionKey(this.state);
      if ((this.positionCounts.get(key) || 0) >= 3) {
        return { over: true, result: 'draw', reason: 'threefold', inCheck, turn };
      }
      if (insufficientMaterial(this.state.board)) {
        return { over: true, result: 'draw', reason: 'insufficient', inCheck, turn };
      }
      return { over: false, result: null, reason: null, inCheck, turn };
    }

    getCapturedPieces() {
      // Returns pieces captured by each side, sorted by value.
      const result = { w: [], b: [] }; // result.w = pieces White has captured (black pieces)
      for (const entry of this.history) {
        const m = entry.move;
        if (m.captured) {
          const capturer = colorOf(m.piece);
          result[capturer].push(m.captured);
        }
      }
      const order = { Q: 0, R: 1, B: 2, N: 3, P: 4, K: 5 };
      const sortFn = (a, b) => order[typeOf(a)] - order[typeOf(b)];
      result.w.sort(sortFn);
      result.b.sort(sortFn);
      return result;
    }

    fen() {
      return toFen(this.state);
    }

    clone() {
      const copy = Object.create(ChessGame.prototype);
      copy.initialFen = this.initialFen;
      copy.state = cloneState(this.state);
      copy.history = this.history.slice();
      copy.positionCounts = new Map(this.positionCounts);
      copy._legalMoves = null;
      return copy;
    }
  }

  return {
    WHITE,
    BLACK,
    START_FEN,
    PIECE_VALUES,
    colorOf,
    typeOf,
    opponent,
    squareToAlgebraic,
    algebraicToSquare,
    createInitialState,
    parseFen,
    toFen,
    cloneState,
    isSquareAttacked,
    findKing,
    isInCheck,
    generatePseudoMoves,
    generateLegalMoves,
    makeMove,
    unmakeMove,
    moveToSan,
    positionKey,
    insufficientMaterial,
    ChessGame,
  };
});
