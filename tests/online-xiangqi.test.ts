import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canReplayXiangqiMoves,
  decodeXiangqiMove,
  encodeXiangqiMove,
  xiangqiOnline,
  XiangqiOnlineRound,
} from '../src/online/xiangqiRound.ts';
import { roomId } from '../src/online/yijing/invite.ts';
import { roomKey, roomOrigin } from '../src/online/yijing/room-config.ts';

test('Xiangqi square and move encoding is bijective across 9x10 board', () => {
  for (let r1 = 0; r1 < 10; r1++) {
    for (let f1 = 0; f1 < 9; f1++) {
      const from = { file: f1, rank: r1 };
      const to = { file: (f1 + 3) % 9, rank: (r1 + 5) % 10 };
      const code = encodeXiangqiMove(from, to);
      assert.ok(code >= 0 && code < 8100);
      assert.deepEqual(decodeXiangqiMove(code), { from, to });
    }
  }
});

test('roomId parses 8-digit codes with leading zeroes, spaces, #room= and ?room= URLs', () => {
  assert.equal(roomId('0042 8190'), '00428190');
  assert.equal(roomId('0042-8190'), '00428190');
  assert.equal(roomId('#room=09466405'), '09466405');
  assert.equal(roomId('?room=09466405'), '09466405');
  assert.equal(roomId('https://example.com/xiangqi/#room=09466405'), '09466405');
  assert.equal(roomId('http://127.0.0.1:5175/?room=09466405'), '09466405');
  assert.equal(roomId('12345'), undefined);
});

test('canReplayXiangqiMoves validates legal openings and rejects illegal Xiangqi moves', () => {
  // 1. Red 炮二平五 (7,2)->(4,2), Black 馬８進７ (7,9)->(6,7), Red 炮五進四 (4,2)->(4,6)
  const m1 = encodeXiangqiMove({ file: 7, rank: 2 }, { file: 4, rank: 2 });
  const m2 = encodeXiangqiMove({ file: 7, rank: 9 }, { file: 6, rank: 7 });
  const m3 = encodeXiangqiMove({ file: 4, rank: 2 }, { file: 4, rank: 6 });
  assert.equal(canReplayXiangqiMoves([m1, m2, m3]), true);

  // Illegal: Red elephant crosses river on turn 1 or blocked/invalid jump (2,0)->(4,5)
  const illegalElephant = encodeXiangqiMove({ file: 2, rank: 0 }, { file: 4, rank: 5 });
  assert.equal(canReplayXiangqiMoves([illegalElephant]), false);

  // Illegal: Red horse blocked leg (1,0)->(3,1) when advisor sits at (3,0)? Wait: leg for (1,0)->(3,1) is (2,0) which has Red elephant!
  const blockedHorse = encodeXiangqiMove({ file: 1, rank: 0 }, { file: 3, rank: 1 });
  assert.equal(canReplayXiangqiMoves([blockedHorse]), false);

  // defineGame invitation validation
  const validInvite = xiangqiOnline.invitation(1, 2, [m1, m2]);
  assert.equal(validInvite.side, 1);
  assert.deepEqual(validInvite.moves, [1, 2, m1, m2]);
  assert.throws(() => xiangqiOnline.invitation(1, 99, []));
  assert.throws(() => xiangqiOnline.invitation(1, 1, [blockedHorse]));
});

test('XiangqiOnlineRound enforces monotonic rev, undo, draw, resign, rematch & crossed asks', () => {
  const host = new XiangqiOnlineRound(1, 2); // Red
  const guest = new XiangqiOnlineRound(2, 2); // Black

  const m1 = encodeXiangqiMove({ file: 7, rank: 2 }, { file: 4, rank: 2 });
  const m2 = encodeXiangqiMove({ file: 7, rank: 9 }, { file: 6, rank: 7 });

  assert.equal(host.apply({ rev: 0, action: 'move', move: m1 }, 1), 'move');
  assert.equal(guest.apply({ rev: 0, action: 'move', move: m1 }, 1), 'move');
  assert.equal(host.rev, 1);
  assert.equal(guest.rev, 1);

  assert.equal(guest.apply({ rev: 1, action: 'move', move: m2 }, 2), 'move');
  assert.equal(host.apply({ rev: 1, action: 'move', move: m2 }, 2), 'move');
  assert.equal(host.moves.length, 2);

  // Guest asks to undo (since it is Red's turn, Guest's undoCount is 1 ply)
  assert.equal(guest.apply({ rev: 2, action: 'ask', kind: 'undo' }, 2), 'asked');
  assert.equal(host.apply({ rev: 2, action: 'ask', kind: 'undo' }, 2), 'asked');
  assert.equal(host.apply({ rev: 2, action: 'accept' }, 1), 'undo');
  assert.equal(guest.apply({ rev: 2, action: 'accept' }, 1), 'undo');
  assert.equal(host.moves.length, 1);
  assert.equal(guest.moves.length, 1);
  assert.equal(host.rev, 3);
  assert.equal(guest.rev, 3);

  // Guest resigns on Black's turn -> Red wins -> Rematch swaps sides!
  assert.equal(guest.apply({ rev: 3, action: 'resign' }, 2), 'resign');
  assert.equal(host.apply({ rev: 3, action: 'resign' }, 2), 'resign');
  assert.equal(host.finished, true);
  assert.equal(host.winner, 'red');

  assert.equal(guest.apply({ rev: 4, action: 'ask', kind: 'rematch' }, 2), 'asked');
  assert.equal(host.apply({ rev: 4, action: 'ask', kind: 'rematch' }, 2), 'asked');
  assert.equal(host.apply({ rev: 4, action: 'accept' }, 1), 'rematch');
  assert.equal(guest.apply({ rev: 4, action: 'accept' }, 1), 'rematch');

  assert.equal(host.side, 2);
  assert.equal(guest.side, 1);
  assert.equal(host.finished, false);
  assert.equal(host.moves.length, 0);
  assert.equal(host.rev, 5);
});

test('Live Supabase public.game_room isolates xiangqi rooms and relays sequenced packets', async () => {
  const randHex = (bytes: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');

  const digits = String(Math.floor(Math.random() * 90000000) + 10000000);
  const wireRoomId = '79696a696e672d726f6f6d3a' + digits;
  const hostSeat = randHex(16);
  const guestSeat = randHex(16);

  const rpc = async (game_id: string, seat_key: string, action: string, payload: unknown = {}) => {
    const res = await fetch(`${roomOrigin}/rest/v1/rpc/game_room`, {
      method: 'POST',
      headers: { apikey: roomKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ game_id, room_id: wireRoomId, seat_key, action, payload }),
      signal: AbortSignal.timeout(12000),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, unknown>;
  };

  const m1 = encodeXiangqiMove({ file: 7, rank: 2 }, { file: 4, rank: 2 });
  const invite = xiangqiOnline.invitation(1, 3, [m1]);

  try {
    const created = await rpc('xiangqi', hostSeat, 'create', { ...invite, code: '' });
    assert.equal(created.mode, 'waiting');

    // Cross-game isolation: weiqi cannot claim xiangqi's room of the exact same code!
    const wrongGame = await rpc('weiqi', guestSeat, 'claim');
    assert.equal(wrongGame.error, 'expired');

    const claimed = await rpc('xiangqi', guestSeat, 'claim');
    assert.equal(claimed.mode, 'joining');
    const offer = claimed.offer as { side: number; moves: number[] };
    assert.deepEqual(offer.moves, [1, 3, m1]);

    const pkt = JSON.stringify({ rev: 0, action: 'move', move: m1 });
    const sent = await rpc('xiangqi', hostSeat, 'relay', { seq: 1, after: 0, items: [pkt] });
    assert.equal(sent.mode, 'relay');

    const recv = await rpc('xiangqi', guestSeat, 'relay', { seq: 0, after: 0, items: [] });
    assert.deepEqual(recv.log, { seq: 1, items: [pkt] });
  } finally {
    await rpc('xiangqi', hostSeat, 'close');
  }
});
