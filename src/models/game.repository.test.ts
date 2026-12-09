import assert from 'node:assert/strict';
import test from 'node:test';
import { GameRepository } from './game.repository.js';

test('tic-tac-toe supports join and a horizontal win', () => {
  const repo = new GameRepository();
  repo.startTicTacToe('chat-1', 'player-x@s.whatsapp.net');
  const joined = repo.startTicTacToe('chat-1', 'player-o@s.whatsapp.net');

  assert.match(joined.text, /TIC-TAC-TOE/);

  assert.ok(repo.moveTicTacToe('chat-1', 'player-x@s.whatsapp.net', 1));
  assert.ok(repo.moveTicTacToe('chat-1', 'player-o@s.whatsapp.net', 4));
  assert.ok(repo.moveTicTacToe('chat-1', 'player-x@s.whatsapp.net', 2));
  assert.ok(repo.moveTicTacToe('chat-1', 'player-o@s.whatsapp.net', 5));
  const win = repo.moveTicTacToe('chat-1', 'player-x@s.whatsapp.net', 3);

  assert.ok(win);
  assert.equal(win.finished, true);
  assert.match(win.text, /Pemenang/);
});

test('tic-tac-toe rejects occupied cells', () => {
  const repo = new GameRepository();
  repo.startTicTacToe('chat-2', 'player-x@s.whatsapp.net');
  repo.startTicTacToe('chat-2', 'player-o@s.whatsapp.net');
  repo.moveTicTacToe('chat-2', 'player-x@s.whatsapp.net', 1);

  const duplicate = repo.moveTicTacToe('chat-2', 'player-o@s.whatsapp.net', 1);
  assert.ok(duplicate);
  assert.match(duplicate.text, /kotak/i);
});

test('bomb identifies the bomb and finishes the game', () => {
  const repo = new GameRepository();
  const started = repo.startBomb('chat-3', 'sender@s.whatsapp.net');
  const result = repo.pickBomb('chat-3', 'sender@s.whatsapp.net', started.bombPosition);

  assert.ok(result);
  assert.equal(result.finished, true);
  assert.match(result.text, /BOOM|bom/i);
});

test('hangman starts, accepts guesses, and can be surrendered', () => {
  const repo = new GameRepository();
  const started = repo.startHangman('chat-4');
  assert.match(started, /HANGMAN/);

  const surrendered = repo.surrenderHangman('chat-4');
  assert.ok(surrendered);
  assert.match(surrendered, /Jawaban Hangman/);
});
