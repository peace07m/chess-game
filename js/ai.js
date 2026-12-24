/*
 * Gambit Chess AI
 * ---------------
 * Easy   : one-ply greedy with heavy randomness (beatable by beginners)
 * Normal : 2-ply alpha-beta search with quiescence
 * Hard   : iterative deepening up to 4 ply with quiescence and a time budget
 */
(function (root, factory) {
  let api;
  if (typeof module === 'object' && module.exports) {
    api = factory(require('./engine.js'));
  } else {
    api = factory(root.ChessEngine);
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ChessAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  const MATE = 100000;
  const INF = 1000000;
  const WHITE = E.WHITE;
  const BLACK = E.BLACK;

  const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

  // Piece-square tables, indexed from White's perspective (row 0 = rank 8).
  const PST = {
    P: [
      0, 0, 0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
      5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0,
      5, -5, -10, 0, 0, -10, -5, 5,
      5, 10, 10, -20, -20, 10, 10, 5,
      0, 0, 0, 0, 0, 0, 0, 0,
    ],
    N: [
      -50, -40, -30, -30, -30, -30, -40, -50,
      -40, -20, 0, 0, 0, 0, -20, -40,
      -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40,
      -50, -40, -30, -30, -30, -30, -40, -50,
    ],
    B: [
      -20, -10, -10, -10, -10, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10,
      -20, -10, -10, -10, -10, -10, -10, -20,
    ],
    R: [
      0, 0, 0, 0, 0, 0, 0, 0,
      5, 10, 10, 10, 10, 10, 10, 5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      0, 0, 0, 5, 5, 0, 0, 0,
    ],
    Q: [
      -20, -10, -10, -5, -5, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 5, 5, 5, 0, -10,
      -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5,
      -10, 5, 5, 5, 5, 5, 0, -10,
      -10, 0, 5, 0, 0, 0, 0, -10,
      -20, -10, -10, -5, -5, -10, -10, -20,
    ],
    K: [
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20,
      -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20,
      20, 30, 10, 0, 0, 10, 30, 20,
    ],
    KE: [
      -50, -40, -30, -20, -20, -30, -40, -50,
      -30, -20, -10, 0, 0, -10, -20, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -30, 0, 0, 0, 0, -30, -30,
      -50, -30, -30, -30, -30, -30, -30, -50,
    ],
  };

  /**
   * Static evaluation in centipawns from White's point of view.
   */
  function evaluate(state) {
    const board = state.board;
    let score = 0;
    let nonPawnMaterial = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const piece = board[sq];
      if (!piece) continue;

      const type = E.typeOf(piece);
      const white = E.colorOf(piece) === WHITE;
      const row = sq >> 4;
      const col = sq & 15;
      const tableRow = white ? row : 7 - row;
      const pst = type === 'K' ? null : PST[type];

      let value = VALUES[type];
      if (pst) value += pst[tableRow * 8 + col];

      if (type !== 'P' && type !== 'K') {
        nonPawnMaterial += VALUES[type];
        if (type === 'B') white ? whiteBishops++ : blackBishops++;
      }

      score += white ? value : -value;
    }

    const endgame = nonPawnMaterial <= 2600;
    if (endgame) {
      const wk = E.findKing(board, WHITE);
      const bk = E.findKing(board, BLACK);
      if (wk >= 0) score += PST.KE[(wk >> 4) * 8 + (wk & 15)];
      if (bk >= 0) score -= PST.KE[(7 - (bk >> 4)) * 8 + (bk & 15)];
    }

    if (whiteBishops >= 2) score += 28;
    if (blackBishops >= 2) score -= 28;

    // Small bonus for having the bishop pair / castling is baked into PST.
    return score;
  }

  function evaluationForSideToMove(state) {
    const whiteScore = evaluate(state);
    return state.turn === WHITE ? whiteScore : -whiteScore;
  }

  function moveOrderScore(state, move) {
    let score = 0;
    if (move.captured) {
      score += 100000 + VALUES[E.typeOf(move.captured)] * 10 - VALUES[E.typeOf(move.piece)];
    }
    if (move.promotion) {
      score += 90000 + VALUES[move.promotion];
    }
    if (move.flag === 'k' || move.flag === 'q') {
      score += 500;
    } else if (!move.captured) {
      // Prefer developing / central quiet moves while ordering.
      const type = E.typeOf(move.piece);
      const pst = PST[type];
      if (pst) {
        const white = E.colorOf(move.piece) === WHITE;
        const fromRow = move.from >> 4;
        const toRow = move.to >> 4;
        const fromIdx = (white ? fromRow : 7 - fromRow) * 8 + (move.from & 15);
        const toIdx = (white ? toRow : 7 - toRow) * 8 + (move.to & 15);
        score += pst[toIdx] - pst[fromIdx];
      }
    }
    return score;
  }

  function orderMoves(state, moves, pvMove) {
    return moves
      .map((move) => {
        let score = moveOrderScore(state, move);
        if (pvMove && move.from === pvMove.from && move.to === pvMove.to && move.promotion === pvMove.promotion) {
          score += 10000000;
        }
        return { move, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((item) => item.move);
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function checkTime(ctx) {
    if ((ctx.nodes & 511) === 0 && Date.now() > ctx.deadline) {
      ctx.aborted = true;
    }
    return ctx.aborted;
  }

  function quiescence(state, alpha, beta, ply, ctx, qdepth) {
    ctx.nodes++;
    if (checkTime(ctx)) return 0;

    const inCheck = E.isInCheck(state, state.turn);
    let best;

    if (!inCheck) {
      const standPat = evaluationForSideToMove(state);
      if (standPat >= beta) return standPat;
      if (standPat > alpha) alpha = standPat;
      best = standPat;
      if (qdepth <= 0) return best;
    } else {
      // Being in check: search every evasion instead of standing pat.
      best = -MATE + ply;
      if (qdepth <= 0) return evaluationForSideToMove(state);
    }

    if (state.halfmove >= 100) return 0;

    const moves = E.generateLegalMoves(state, inCheck ? undefined : { capturesOnly: true });

    if (moves.length === 0) {
      return inCheck ? -MATE + ply : best;
    }

    const ordered = orderMoves(state, moves);
    for (const move of ordered) {
      const undo = E.makeMove(state, move);
      const score = -quiescence(state, -beta, -alpha, ply + 1, ctx, qdepth - 1);
      E.unmakeMove(state, move, undo);

      if (ctx.aborted) return 0;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }

    return best;
  }

  function negamax(state, depth, alpha, beta, ply, ctx) {
    ctx.nodes++;
    if (checkTime(ctx)) return 0;
    if (state.halfmove >= 100) return 0;

    if (depth <= 0) {
      return quiescence(state, alpha, beta, ply, ctx, 4);
    }

    const moves = E.generateLegalMoves(state);
    if (moves.length === 0) {
      return E.isInCheck(state, state.turn) ? -MATE + ply : 0;
    }

    const ordered = orderMoves(state, moves);
    let best = -INF;

    for (const move of ordered) {
      const undo = E.makeMove(state, move);
      const score = -negamax(state, depth - 1, -beta, -alpha, ply + 1, ctx);
      E.unmakeMove(state, move, undo);

      if (ctx.aborted) return 0;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }

    return best;
  }

  /**
   * Iterative-deepening root search.
   * With exactRoot=true every root move gets a fully resolved score
   * (used by Normal for a little variety); Hard uses alpha pruning.
   */
  function searchPosition(state, maxDepth, timeMs, exactRoot, variety) {
    const ctx = { nodes: 0, deadline: Date.now() + timeMs, aborted: false };
    const rootMovesInit = orderMoves(state, E.generateLegalMoves(state));
    if (rootMovesInit.length === 0) return { results: [], depth: 0, nodes: 0, pv: null };
    let rootMoves = rootMovesInit;

    if (variety === 'all') {
      // Used by Normal: every root move gets an exact score anyway.
      rootMoves = shuffle(rootMoves.slice());
    } else if (variety === 'top') {
      // Used by Hard: shuffle only among the best few heuristic candidates.
      // A different first move simply gives the others a chance to prove
      // themselves with an exact score; weaker moves can never be picked
      // just because they were tried first.
      const topScore = moveOrderScore(state, rootMoves[0]);
      let cut = rootMoves.findIndex((m) => moveOrderScore(state, m) < topScore - 10);
      if (cut === -1) cut = rootMoves.length;
      rootMoves = shuffle(rootMoves.slice(0, cut)).concat(rootMoves.slice(cut));
    }

    let completed = null;
    let completedDepth = 0;
    let pv = null;

    for (let depth = 1; depth <= maxDepth; depth++) {
      let alpha = -INF;
      const results = [];
      let aborted = false;

      // Put the previous iteration's best move first.
      if (pv) {
        rootMoves = [pv, ...rootMoves.filter((m) => m !== pv)];
      }

      for (const move of rootMoves) {
        if (ctx.aborted) { aborted = true; break; }

        const alphaBefore = alpha;
        const undo = E.makeMove(state, move);
        let score;
        if (exactRoot) {
          score = -negamax(state, depth - 1, -INF, INF, 1, ctx);
        } else {
          score = -negamax(state, depth - 1, -INF, -alpha, 1, ctx);
        }
        E.unmakeMove(state, move, undo);

        if (ctx.aborted) { aborted = true; break; }

        // With alpha pruning, a score that fails low is only an upper bound.
        const exact = exactRoot || score > alphaBefore;
        results.push({ move, score, exact });
        if (score > alpha) alpha = score;
      }

      if (aborted) break;

      results.sort((a, b) => b.score - a.score);
      completed = results;
      completedDepth = depth;
      pv = results[0].move;
    }

    return { results: completed, depth: completedDepth, nodes: ctx.nodes, pv };
  }

  /* ------------------------------------------------------------------ */
  /* Difficulty personalities                                            */
  /* ------------------------------------------------------------------ */

  function pickEasy(state) {
    const moves = E.generateLegalMoves(state);
    if (!moves.length) return null;

    // Occasionally play a completely random legal move — the classic beginner blunder.
    if (Math.random() < 0.14) {
      return moves[Math.floor(Math.random() * moves.length)];
    }

    let best = null;
    let bestScore = -Infinity;

    for (const move of moves) {
      const undo = E.makeMove(state, move);
      const opponentMoves = E.generateLegalMoves(state);
      const mate = opponentMoves.length === 0 && E.isInCheck(state, state.turn);
      const score = evaluationForSideToMove(state) + Math.random() * 230 + (mate ? 50000 : 0);
      E.unmakeMove(state, move, undo);

      if (score > bestScore) {
        bestScore = score;
        best = move;
      }
    }

    return best;
  }

  function pickNormal(state) {
    const { results } = searchPosition(state, 2, 1600, true, 'all');
    if (!results || !results.length) {
      const moves = E.generateLegalMoves(state);
      return moves.length ? moves[Math.floor(Math.random() * moves.length)] : null;
    }
    const top = results[0];
    if (top.score < -MATE / 2) return top.move; // all moves lose badly; no point being random

    const pool = results.filter((r) => top.score - r.score <= 25 && r.score > -MATE / 2);
    if (pool.length > 1 && Math.random() < 0.35) {
      return pool[Math.floor(Math.random() * pool.length)].move;
    }
    return top.move;
  }

  function pickHard(state) {
    const { results } = searchPosition(state, 4, 1150, false, 'top');
    if (!results || !results.length) {
      const moves = E.generateLegalMoves(state);
      return moves.length ? moves[Math.floor(Math.random() * moves.length)] : null;
    }
    const top = results[0];
    if (top.score < -MATE / 2) return top.move;

    // Pick randomly among moves that are essentially tied with the best.
    // Only fully resolved scores are eligible (fail-low bounds are ignored).
    const pool = results.filter((r) => r.exact && top.score - r.score <= 4 && r.score > -MATE / 2);
    return pool.length ? pool[Math.floor(Math.random() * pool.length)].move : top.move;
  }

  /**
   * Choose a move for the given difficulty.
   * @param {object} state ChessEngine state (not modified)
   * @param {'easy'|'normal'|'hard'} difficulty
   * @returns {object|null} a legal move
   */
  function chooseMove(state, difficulty) {
    const copy = E.cloneState(state);
    if (difficulty === 'easy') return pickEasy(copy);
    if (difficulty === 'hard') return pickHard(copy);
    return pickNormal(copy);
  }

  return { chooseMove, evaluate, MATE };
});
