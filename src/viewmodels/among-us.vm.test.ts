import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AMONG_US_SECRET_WORDS,
  AmongUsViewModel,
  type AmongUsContext,
} from './among-us.vm.js';
import { CommandRouter } from './router.js';

const GROUP_JID = 'test-group@g.us';

interface FakeTimer {
  callback: () => void;
  delayMs: number;
}

function createFakeTimers() {
  const timers = new Map<ReturnType<typeof setTimeout>, FakeTimer>();
  const setTimeoutFn = (callback: () => void, delayMs: number) => {
    const handle = setTimeout(() => undefined, 60_000);
    timers.set(handle, { callback, delayMs });
    return handle;
  };
  const clearTimeoutFn = (handle: ReturnType<typeof setTimeout>) => {
    timers.delete(handle);
    clearTimeout(handle);
  };
  return {
    timers,
    setTimeoutFn,
    clearTimeoutFn,
    async fire(delayMs: number): Promise<void> {
      const entry = [...timers.entries()].find(([, timer]) => timer.delayMs === delayMs);
      assert.ok(entry, `Expected a timer scheduled for ${delayMs}ms`);
      const [handle, timer] = entry;
      timers.delete(handle);
      clearTimeout(handle);
      timer.callback();
      await new Promise<void>((resolve) => setImmediate(resolve));
    },
  };
}

function playerContext(
  number: number,
  command = 'amongus',
  args: string[] = [],
  groupJid = GROUP_JID
): AmongUsContext {
  const jid = `628000000000${number}@s.whatsapp.net`;
  return {
    chatId: groupJid,
    command,
    args,
    senderId: jid,
    senderJid: jid,
    participantJid: jid,
    dmJid: jid,
    senderName: `Pemain ${number}`,
    isGroup: true,
  };
}

function createFixture(options: {
  randomFn?: () => number;
  lobbyDurationMs?: number;
  discussionDurationMs?: number;
  votingDurationMs?: number;
  dm?: (userJid: string, text: string) => Promise<boolean>;
} = {}) {
  const fakeTimers = createFakeTimers();
  const groupMessages: { groupJid: string; text: string; mentions?: string[] }[] = [];
  const directMessages: { userJid: string; text: string }[] = [];
  const viewModel = new AmongUsViewModel(
    options.randomFn ?? (() => 0),
    async (groupJid, text, mentions) => {
      groupMessages.push({ groupJid, text, mentions });
    },
    async (userJid, text) => {
      directMessages.push({ userJid, text });
      return options.dm ? options.dm(userJid, text) : true;
    },
    options.lobbyDurationMs ?? 60_000,
    options.discussionDurationMs ?? 90_000,
    options.votingDurationMs ?? 45_000,
    fakeTimers.setTimeoutFn,
    fakeTimers.clearTimeoutFn
  );
  return { viewModel, fakeTimers, groupMessages, directMessages };
}

async function startThreePlayerGame(
  fixture: ReturnType<typeof createFixture>,
  groupJid = GROUP_JID
): Promise<{ roster: string[]; startText: string }> {
  const { viewModel } = fixture;
  await viewModel.handleCommand(playerContext(1, 'amongus', [], groupJid));
  await viewModel.handleNonPrefixJoin({
    ...playerContext(2, 'ikut', [], groupJid),
    command: 'ikut',
  });
  await viewModel.handleCommand(playerContext(3, 'amongus', ['ikut'], groupJid));
  const start = await viewModel.handleCommand(playerContext(1, 'amongus', ['mulai'], groupJid));
  return {
    roster: [1, 2, 3].map((number) => playerContext(number, 'vote', [], groupJid).participantJid!),
    startText: start.text,
  };
}

test('secret-word catalog includes at least 40 words across Indonesian categories', () => {
  const words = Object.values(AMONG_US_SECRET_WORDS).flat();
  assert.ok(Object.keys(AMONG_US_SECRET_WORDS).length >= 6);
  assert.ok(words.length >= 40);
});

test('creates rooms only in groups and joins through ikut, join, and the command subcommand', async () => {
  const { viewModel } = createFixture();
  const privateReply = await viewModel.handleCommand({
    ...playerContext(1),
    isGroup: false,
    chatId: '6280000000001@s.whatsapp.net',
  });
  assert.match(privateReply.text, /hanya bisa dimainkan di chat grup/i);

  const opened = await viewModel.handleCommand(playerContext(1));
  assert.match(opened.text, /Lobi Among Us dibuka/);
  assert.equal(viewModel.hasOpenLobby(GROUP_JID), true);

  const ikut = await viewModel.handleNonPrefixJoin({
    ...playerContext(2, 'ikut'),
    command: 'ikut',
  });
  const join = await viewModel.handleNonPrefixJoin({
    ...playerContext(3, 'join'),
    command: 'join',
  });
  const commandJoin = await viewModel.handleCommand(playerContext(4, 'amongus', ['ikut']));
  assert.match(ikut?.text || '', /bergabung/);
  assert.match(join?.text || '', /bergabung/);
  assert.match(commandJoin.text, /bergabung/);

  const duplicate = await viewModel.handleNonPrefixJoin({
    ...playerContext(2, 'join'),
    command: 'JOIN',
  });
  assert.match(duplicate?.text || '', /sudah terdaftar/);
  viewModel.dispose();
});

test('router forwards only non-prefix ikut/join messages from groups with an open lobby', async () => {
  const fixture = createFixture();
  const router = new CommandRouter(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    fixture.viewModel
  );
  await fixture.viewModel.handleCommand(playerContext(1));

  const joined = await router.route({
    ...playerContext(2),
    command: '',
    args: [],
    rawText: 'JOIN',
    messageId: 'join-message',
  });
  assert.equal(joined.handled, true);
  assert.match(joined.menuText || '', /bergabung/);

  const ignored = await router.route({
    ...playerContext(3, 'ikut', [], 'another-group@g.us'),
    command: '',
    args: [],
    rawText: 'ikut',
    messageId: 'ignored-message',
  });
  assert.equal(ignored.handled, false);
  fixture.viewModel.dispose();
});

test('requires three players and caps every room at ten players', async () => {
  const { viewModel } = createFixture();
  await viewModel.handleCommand(playerContext(1));
  const tooEarly = await viewModel.handleCommand(playerContext(1, 'amongus', ['mulai']));
  assert.match(tooEarly.text, /minimal 3/i);

  for (let number = 2; number <= 10; number++) {
    await viewModel.handleCommand(playerContext(number, 'amongus', ['join']));
  }
  const full = await viewModel.handleCommand(playerContext(11, 'amongus', ['ikut']));
  assert.match(full.text, /penuh \(10 pemain\)/);
  viewModel.dispose();
});

test('sends distinct private role messages and starts discussion with active mentions', async () => {
  const fixture = createFixture();
  const { viewModel, directMessages } = fixture;
  const { startText, roster } = await startThreePlayerGame(fixture);

  const impostor = directMessages.find(({ text }) => text.includes('IMPOSTOR'));
  const crewmate = directMessages.find(({ text }) => text.includes('CREWMATE'));
  assert.ok(impostor);
  assert.ok(crewmate);
  assert.match(impostor.text, /Kategori rahasia/);
  assert.doesNotMatch(impostor.text, /Kata Rahasia/);
  assert.match(crewmate.text, /Kata Rahasia: \*Nasi goreng\*/);
  assert.match(startText, /Fase Diskusi/);
  assert.deepEqual(fixture.groupMessages, []);

  const response = await viewModel.handleCommand(playerContext(1, 'amongus', ['vote']));
  assert.match(response.text, /Voting dimulai/);
  assert.deepEqual(response.mentions, roster);
  viewModel.dispose();
});

test('assigns two impostors when seven or more players start', async () => {
  const fixture = createFixture();
  const { viewModel, directMessages } = fixture;
  await viewModel.handleCommand(playerContext(1));
  for (let number = 2; number <= 7; number++) {
    await viewModel.handleCommand(playerContext(number, 'amongus', ['ikut']));
  }
  const started = await viewModel.handleCommand(playerContext(1, 'amongus', ['mulai']));
  assert.match(started.text, /Fase Diskusi/);
  assert.equal(directMessages.filter(({ text }) => text.includes('IMPOSTOR')).length, 2);
  viewModel.dispose();
});

test('failed DMs remove players and cancel the round if fewer than three remain', async () => {
  const fixture = createFixture({
    dm: async (jid) => jid !== playerContext(3).dmJid,
  });
  const { viewModel } = fixture;
  await viewModel.handleCommand(playerContext(1));
  await viewModel.handleCommand(playerContext(2, 'amongus', ['ikut']));
  await viewModel.handleCommand(playerContext(3, 'amongus', ['ikut']));
  await viewModel.handleCommand(playerContext(4, 'amongus', ['ikut']));
  const started = await viewModel.handleCommand(playerContext(1, 'amongus', ['mulai']));

  assert.match(started.text, /DM gagal; dikeluarkan/);
  assert.match(started.text, /Fase Diskusi/);
  assert.doesNotMatch(started.text, /Pemain 3/);
  assert.ok(started.mentions?.includes(playerContext(3).participantJid!));
  viewModel.dispose();

  const tooSmall = createFixture({
    dm: async (jid) => jid !== playerContext(2).dmJid,
  });
  await tooSmall.viewModel.handleCommand(playerContext(1, 'amongus', [], 'small@g.us'));
  await tooSmall.viewModel.handleCommand(playerContext(2, 'amongus', ['ikut'], 'small@g.us'));
  await tooSmall.viewModel.handleCommand(playerContext(3, 'amongus', ['ikut'], 'small@g.us'));
  const canceled = await tooSmall.viewModel.handleCommand(
    playerContext(1, 'amongus', ['mulai'], 'small@g.us')
  );
  assert.match(canceled.text, /Ronde dibatalkan/);
  assert.equal(tooSmall.viewModel.hasOpenLobby('small@g.us'), false);
  tooSmall.viewModel.dispose();
});

test('number and mention votes can eliminate the impostor and finish immediately', async () => {
  const fixture = createFixture();
  const { viewModel, directMessages } = fixture;
  await startThreePlayerGame(fixture);
  const impostorDm = directMessages.find(({ text }) => text.includes('IMPOSTOR'));
  assert.ok(impostorDm);
  const impostorJid = impostorDm.userJid;
  const voterJids = [1, 2, 3].map((number) => playerContext(number).participantJid!);
  const rosterIndex = voterJids.indexOf(impostorJid) + 1;
  assert.ok(rosterIndex > 0);

  await viewModel.handleCommand(playerContext(1, 'amongus', ['vote']));
  const numericVote = await viewModel.handleCommand(
    playerContext(3, 'vote', [String(rosterIndex)])
  );
  assert.match(numericVote.text, /Suara tercatat/);
  const mentionVote = await viewModel.handleCommand({
    ...playerContext(1, 'tuduh', ['@pemain']),
    mentionedJids: [impostorJid],
  });
  assert.match(mentionVote.text, /Suara tercatat/);
  const finalVote = await viewModel.handleCommand(
    playerContext(2, 'vote', [String(rosterIndex)])
  );

  assert.match(finalVote.text, /Crewmate Menang/);
  assert.match(finalVote.text, /Kata Rahasia: \*Nasi goreng\*/);
  assert.match(finalVote.text, /IMPOSTOR/);
  assert.match(finalVote.text, /CREWMATE/);
  assert.deepEqual(finalVote.mentions, voterJids);
  const newLobby = await viewModel.handleCommand(playerContext(1));
  assert.match(newLobby.text, /Lobi Among Us dibuka/);
  viewModel.dispose();
});

test('a crewmate elimination, a tie, and no votes all award the win to impostors', async () => {
  const eliminatedCrew = createFixture();
  const { viewModel } = eliminatedCrew;
  await startThreePlayerGame(eliminatedCrew);
  await viewModel.handleCommand(playerContext(1, 'amongus', ['vote']));

  const targetCrew = playerContext(3).participantJid!;
  const rosterIndex = [1, 2, 3].indexOf(3) + 1;
  await viewModel.handleCommand(playerContext(1, 'vote', [String(rosterIndex)]));
  await viewModel.handleCommand(playerContext(2, 'vote', [String(rosterIndex)]));
  const crewEliminated = await viewModel.handleCommand(
    playerContext(3, 'vote', [String(rosterIndex)])
  );
  assert.ok(targetCrew);
  assert.match(crewEliminated.text, /Impostor Menang/);
  eliminatedCrew.viewModel.dispose();

  const tied = createFixture();
  await startThreePlayerGame(tied);
  await tied.viewModel.handleCommand(playerContext(1, 'amongus', ['vote']));
  await tied.viewModel.handleCommand(playerContext(1, 'vote', ['1']));
  await tied.viewModel.handleCommand(playerContext(2, 'vote', ['2']));
  const tieResult = await tied.viewModel.handleCommand(playerContext(3, 'vote', ['3']));
  assert.match(tieResult.text, /seri/i);
  assert.match(tieResult.text, /Impostor Menang/);
  tied.viewModel.dispose();
});

test('lobby timeout cancels an undersized room and phase timers remind, advance, then clean up', async () => {
  const undersized = createFixture();
  await undersized.viewModel.handleCommand(playerContext(1, 'amongus', [], 'timeout@g.us'));
  await undersized.fakeTimers.fire(60_000);
  assert.match(undersized.groupMessages[0]?.text || '', /Lobi dibatalkan/);
  const reopened = await undersized.viewModel.handleCommand(
    playerContext(1, 'amongus', [], 'timeout@g.us')
  );
  assert.match(reopened.text, /Lobi Among Us dibuka/);
  undersized.viewModel.dispose();
  assert.equal(undersized.fakeTimers.timers.size, 0);

  const fixture = createFixture();
  await startThreePlayerGame(fixture);
  assert.deepEqual(
    [...fixture.fakeTimers.timers.values()].map(({ delayMs }) => delayMs).sort((a, b) => a - b),
    [60_000, 90_000]
  );
  await fixture.fakeTimers.fire(60_000);
  assert.match(fixture.groupMessages[0]?.text || '', /tersisa 30 detik/);
  await fixture.fakeTimers.fire(90_000);
  assert.match(fixture.groupMessages[1]?.text || '', /Fase Voting dimulai/);
  await fixture.fakeTimers.fire(45_000);
  assert.match(fixture.groupMessages[2]?.text || '', /Tidak ada suara yang masuk/);
  assert.match(fixture.groupMessages[2]?.text || '', /Impostor Menang/);
  assert.equal(fixture.fakeTimers.timers.size, 0);
  fixture.viewModel.dispose();
});

test('a full lobby automatically starts the round when its timer expires', async () => {
  const fixture = createFixture();
  await fixture.viewModel.handleCommand(playerContext(1));
  await fixture.viewModel.handleCommand(playerContext(2, 'amongus', ['ikut']));
  await fixture.viewModel.handleCommand(playerContext(3, 'amongus', ['ikut']));
  await fixture.fakeTimers.fire(60_000);

  assert.match(fixture.groupMessages[0]?.text || '', /Fase Diskusi/);
  assert.equal(fixture.directMessages.length, 3);
  fixture.viewModel.dispose();
});

test('cancels a lobby and dispose clears all outstanding timers', async () => {
  const { viewModel, fakeTimers } = createFixture();
  await viewModel.handleCommand(playerContext(1));
  assert.equal(fakeTimers.timers.size, 1);
  const canceled = await viewModel.handleCommand(playerContext(1, 'amongus', ['batal']));
  assert.match(canceled.text, /dibatalkan/);
  assert.equal(fakeTimers.timers.size, 0);

  await viewModel.handleCommand(playerContext(2, 'amongus', [], 'dispose@g.us'));
  assert.equal(fakeTimers.timers.size, 1);
  viewModel.dispose();
  assert.equal(fakeTimers.timers.size, 0);
  assert.equal(viewModel.hasOpenLobby('dispose@g.us'), false);
});
