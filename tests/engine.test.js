'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

function perft(state, depth) {
  if (depth === 0) return 1;
  let nodes = 0;
  for (const move of E.generateLegalMoves(state)) {
    const undo = E.makeMove(state, move);
    nodes += perft(state, depth - 1);
    E.unmakeMove(state, move, undo);
  }
  return nodes;
}

function play(game, from, to, promotion) {
  const move = game.findLegalMove(E.algebraicToSquare(from), E.algebraicToSquare(to), promotion);
  assert.ok(move, `expected ${from}${to}${promotion || ''} to be legal`);
  return game.makeMove(move);
}

test('perft: initial position', () => {
  const state = E.createInitialState();
  assert.equal(perft(state, 1), 20);
  assert.equal(perft(state, 2), 400);
  assert.equal(perft(state, 3), 8902);
});

test('perft: Kiwipete position', () => {
  const state = E.parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.equal(perft(state, 1), 48);
  assert.equal(perft(state, 2), 2039);
});

test('perft: en passant / pin position', () => {
  const state = E.parseFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
  assert.equal(perft(state, 1), 14);
  assert.equal(perft(state, 2), 191);
  assert.equal(perft(state, 3), 2812);
});

test('SAN, castling and en passant', () => {
  const game = new E.ChessGame();
  [
    ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'],
    ['f1', 'c4'], ['f8', 'c5'], ['e1', 'g1'], ['d8', 'f6'],
  ].forEach(([from, to]) => play(game, from, to));
  assert.deepEqual(
    game.history.map((entry) => entry.san),
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Qf6']
  );
  assert.equal(game.state.board[E.algebraicToSquare('g1')], 'K');
  assert.equal(game.state.board[E.algebraicToSquare('f1')], 'R');

  const ep = new E.ChessGame();
  [['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5']].forEach(([from, to]) => play(ep, from, to));
  const capture = play(ep, 'e5', 'd6');
  assert.equal(capture.san, 'exd6');
  assert.equal(capture.move.flag, 'ep');
  assert.equal(ep.state.board[E.algebraicToSquare('d5')], null);
  assert.deepEqual(ep.getCapturedPieces().w, ['p']);
});

test('checkmate, stalemate and draws', () => {
  const game = new E.ChessGame();
  [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']].forEach(([from, to]) => play(game, from, to));
  assert.equal(game.history.at(-1).san, 'Qh4#');
  assert.deepEqual(game.getStatus(), {
    over: true, result: 'b', reason: 'checkmate', inCheck: true, turn: 'w',
  });

  const stalemate = new E.ChessGame('k7/2Q5/2K5/8/8/8/8/8 b - - 0 1').getStatus();
  assert.equal(stalemate.reason, 'stalemate');
  assert.equal(stalemate.result, 'draw');

  const fifty = new E.ChessGame('8/8/8/4k3/8/8/5R2/4K3 w - - 100 60').getStatus();
  assert.equal(fifty.reason, 'fifty-move');

  const insufficient = new E.ChessGame('8/8/2b5/4k3/8/8/2B5/4K3 w - - 0 1').getStatus();
  assert.equal(insufficient.reason, 'insufficient');

  const threefold = new E.ChessGame();
  [['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8'],
    ['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8']].forEach(([from, to]) => play(threefold, from, to));
  assert.equal(threefold.getStatus().reason, 'threefold');
  threefold.undoMove();
  assert.equal(threefold.getStatus().over, false);
});

test('promotion offers all four pieces and handles checks', () => {
  const game = new E.ChessGame('7k/P7/8/8/8/8/8/7K w - - 0 1');
  const sans = game.getLegalMoves().filter((m) => m.from === E.algebraicToSquare('a7') && m.to === 0).map((m) => m.san);
  assert.deepEqual(sans, ['a8=Q+', 'a8=R+', 'a8=B', 'a8=N']);
  const entry = play(game, 'a7', 'a8', 'N');
  assert.equal(entry.san, 'a8=N');
  assert.equal(game.state.board[0], 'N');
  assert.equal(game.getStatus().reason, 'insufficient');
});

test('undo restores the exact position', () => {
  const game = new E.ChessGame();
  const fens = [game.fen()];
  for (let i = 0; i < 24; i++) {
    const moves = game.getLegalMoves();
    if (!moves.length) break;
    game.makeMove(moves[(i * 7 + 3) % moves.length]);
    fens.push(game.fen());
  }
  for (let i = fens.length - 1; i > 0; i--) {
    assert.equal(game.fen(), fens[i]);
    game.undoMove();
  }
  assert.equal(game.fen(), fens[0]);
  assert.equal(game.history.length, 0);
});

test('AI returns a legal move at every difficulty', () => {
  const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5';
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const game = new E.ChessGame(fen);
    const move = AI.chooseMove(game.state, difficulty);
    assert.ok(move, `${difficulty} should return a move`);
    assert.ok(
      game.getLegalMoves().some((m) => m.from === move.from && m.to === move.to && m.promotion === move.promotion),
      `${difficulty} returned an illegal move`
    );
  }
});

test('Hard finds mate in one; AI returns null when checkmated', () => {
  const mateInOne = new E.ChessGame('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  const move = AI.chooseMove(mateInOne.state, 'hard');
  assert.equal(moveToSan(mateInOne, move), 'Qxf7#');

  const mated = new E.ChessGame('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.equal(AI.chooseMove(mated.state, 'hard'), null);
});

function moveToSan(game, move) {
  return game.findLegalMove(move.from, move.to, move.promotion).san;
}
