/*
 * Gambit Chess AI worker
 * ----------------------
 * Runs the bot's search off the main thread so the board, thinking dots
 * and piece animations stay perfectly smooth — even on Hard.
 *
 * Receives: { id, state, difficulty }
 * Replies:  { id, move: { from, to, promotion } | null } or { id, error }
 */
/* global importScripts, ChessAI */
'use strict';

importScripts('engine.js', 'ai.js');

self.onmessage = function (event) {
  const data = event.data || {};
  try {
    const move = self.ChessAI.chooseMove(data.state, data.difficulty);
    self.postMessage({
      id: data.id,
      move: move ? { from: move.from, to: move.to, promotion: move.promotion || null } : null,
    });
  } catch (err) {
    self.postMessage({ id: data.id, error: String((err && err.message) || err) });
  }
};
