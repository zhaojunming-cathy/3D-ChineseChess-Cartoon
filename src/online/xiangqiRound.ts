import { Coord, Faction, XiangqiMove } from '../game/types';
import { XiangqiGame } from '../game/xiangqiEngine';
import { MAP_ORDER, MapId } from '../scene/mapThemes';
import { defineGame, type Side } from './yijing';

export type AskKind = 'undo' | 'draw' | 'rematch';
export type OnlineAction = 'move' | 'ask' | 'accept' | 'decline' | 'resign';

export interface OnlinePacket {
  rev: number;
  action: OnlineAction;
  move?: number;
  kind?: AskKind;
}

export interface OnlineMetaPacket {
  emote?: number;
  nick?: string;
}

export type RoundApplyResult =
  | 'move'
  | 'asked'
  | 'declined'
  | 'undo'
  | 'draw'
  | 'rematch'
  | 'resign'
  | 'crossed'
  | 'stale';

export const TACTICAL_EMOTES = [
  '抱拳承让！',
  '妙着，佩服！',
  '容某三思…',
  '兵贵神速！',
  '当心重炮！',
  '痛快，再战！',
] as const;

export function otherSide(side: Side): Side {
  return side === 1 ? 2 : 1;
}

export function sideToFaction(side: Side): Faction {
  return side === 1 ? 'red' : 'black';
}

export function factionToSide(faction: Faction): Side {
  return faction === 'red' ? 1 : 2;
}

export function presetFromMap(mapId: MapId): number {
  const idx = MAP_ORDER.indexOf(mapId);
  return idx >= 0 ? idx + 1 : 1;
}

export function mapFromPreset(preset: number): MapId {
  return MAP_ORDER[preset - 1] ?? 'autumn_frontier';
}

export function encodeSquare(coord: Coord): number {
  return coord.rank * 9 + coord.file;
}

export function decodeSquare(sq: number): Coord {
  return {
    file: sq % 9,
    rank: Math.floor(sq / 9),
  };
}

export function encodeXiangqiMove(from: Coord, to: Coord): number {
  return encodeSquare(from) * 90 + encodeSquare(to);
}

export function decodeXiangqiMove(code: number): { from: Coord; to: Coord } {
  return {
    from: decodeSquare(Math.floor(code / 90)),
    to: decodeSquare(code % 90),
  };
}

export function computeBoardPositionKey(game: XiangqiGame): string {
  let out = game.turn === 'red' ? 'R:' : 'B:';
  for (let r = 0; r < 10; r++) {
    for (let f = 0; f < 9; f++) {
      const p = game.grid[r][f];
      if (p) {
        out += `${r}${f}${p.faction === 'red' ? 'r' : 'b'}${p.type.slice(0, 2)};`;
      }
    }
  }
  return out;
}

export function resolveEncodedMoveOnGame(
  game: XiangqiGame,
  code: number
): XiangqiMove | null {
  if (!Number.isSafeInteger(code) || code < 0 || code >= 8100) return null;
  const { from, to } = decodeXiangqiMove(code);
  const piece = game.getPieceAt(from.file, from.rank);
  if (!piece || piece.faction !== game.turn) return null;
  const legal = game.getLegalMovesFor(from.file, from.rank);
  return legal.find((m) => m.to.file === to.file && m.to.rank === to.rank) ?? null;
}

/**
 * Synchronous, side-effect-free Xiangqi replay validator for @yijing/online invitations.
 * Validates full piece movement legality, river/palace constraints, flying generals,
 * self-check prohibition, and perpetual-check repetition ban.
 */
export function canReplayXiangqiMoves(
  replay: readonly number[],
  allowFinished = false
): boolean {
  if (!Array.isArray(replay) || replay.length > 600) return false;
  const sim = new XiangqiGame();
  const seen = new Map<string, number>();
  seen.set(computeBoardPositionKey(sim), 1);

  for (const code of replay) {
    if (sim.getOutcome().finished) return false;
    const legalMove = resolveEncodedMoveOnGame(sim, code);
    if (!legalMove) return false;
    sim.makeMove(legalMove);

    const key = computeBoardPositionKey(sim);
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    // Reject illegal 4-fold perpetual check (长将禁手)
    if (count >= 4 && sim.isCurrentTurnInCheck()) {
      return false;
    }
  }

  if (!allowFinished && sim.getOutcome().finished) {
    return false;
  }
  return true;
}

export const xiangqiOnline = defineGame({
  game: 'xiangqi',
  version: 1,
  maxPlies: 600,
  validate: (side, preset, replay) =>
    (side === 1 || side === 2) &&
    Number.isSafeInteger(preset) &&
    preset >= 1 &&
    preset <= MAP_ORDER.length &&
    canReplayXiangqiMoves(replay, false),
});

export interface SavedOnlineRoundState {
  side: Side;
  preset: number;
  moves: number[];
  rev: number;
  asking?: { by: Side; kind: AskKind };
}

/**
 * Authoritative two-player Xiangqi match state machine with monotonic revision counter.
 * Kept independent of the 3D animation clock so rapid replies or relay batches never desync.
 */
export class XiangqiOnlineRound {
  public side: Side;
  public preset: number;
  public moves: number[] = [];
  public rev = 0;
  public asking?: { by: Side; kind: AskKind };
  public finished = false;
  public winner: Faction | 'draw' | null = null;
  public endReason = '';
  public readonly sim = new XiangqiGame();
  private seenPositions = new Map<string, number>();

  constructor(side: Side, preset = 1, history: readonly number[] = []) {
    if ((side !== 1 && side !== 2) || !Number.isSafeInteger(preset) || preset < 1 || preset > MAP_ORDER.length) {
      throw new Error('联机棋局配置无效');
    }
    this.side = side;
    this.preset = preset;
    this.resetBoardState();
    for (const code of history) {
      this.placeMove(code);
    }
  }

  private resetBoardState(): void {
    this.sim.reset();
    this.moves = [];
    this.finished = false;
    this.winner = null;
    this.endReason = '';
    this.seenPositions.clear();
    this.seenPositions.set(computeBoardPositionKey(this.sim), 1);
  }

  private placeMove(code: number): void {
    if (this.finished) throw new Error('棋局已结束');
    const legal = resolveEncodedMoveOnGame(this.sim, code);
    if (!legal) throw new Error('非法走子');
    this.sim.makeMove(legal);
    this.moves.push(code);

    const key = computeBoardPositionKey(this.sim);
    const count = (this.seenPositions.get(key) ?? 0) + 1;
    this.seenPositions.set(key, count);

    if (count >= 4 && this.sim.isCurrentTurnInCheck()) {
      throw new Error('禁止长将');
    }

    const outcome = this.sim.getOutcome();
    if (outcome.finished) {
      this.finished = true;
      this.winner = outcome.winner;
      this.endReason = outcome.reason;
    } else if (count >= 3) {
      // Threefold non-checking repetition draw (三次重复不变作和)
      this.finished = true;
      this.winner = 'draw';
      this.endReason = '三次重复局面 · 不变作和';
    }
  }

  public get myFaction(): Faction {
    return sideToFaction(this.side);
  }

  public get mapId(): MapId {
    return mapFromPreset(this.preset);
  }

  public get turnSide(): Side {
    return this.moves.length % 2 === 0 ? 1 : 2;
  }

  public get myTurn(): boolean {
    return !this.finished && !this.asking && this.turnSide === this.side;
  }

  public undoCount(requester: Side): number {
    return this.turnSide === requester ? 2 : 1;
  }

  public canAsk(requester: Side, kind: AskKind): boolean {
    if (this.asking) return false;
    if (kind === 'rematch') return this.finished;
    if (this.finished) return false;
    if (kind === 'undo') return this.moves.length >= this.undoCount(requester);
    if (kind === 'draw') return this.moves.length >= 2;
    return false;
  }

  public serialize(): SavedOnlineRoundState {
    return {
      side: this.side,
      preset: this.preset,
      moves: [...this.moves],
      rev: this.rev,
      asking: this.asking ? { ...this.asking } : undefined,
    };
  }

  public apply(packet: OnlinePacket, actor: Side): RoundApplyResult {
    const { action, rev, move, kind } = packet;
    if (!Number.isSafeInteger(rev)) throw new Error('序号无效');

    // A negotiation request and the opponent's move can cross in transit.
    if (action === 'ask' && rev === this.rev - 1 && this.rev > 0) {
      return 'stale';
    }
    if (rev !== this.rev) {
      throw new Error('棋局版本不同');
    }

    if (action === 'ask') {
      const resolvedKind: AskKind = kind ?? (this.finished ? 'rematch' : 'undo');
      if (this.asking && this.asking.by === otherSide(actor)) {
        this.asking = undefined;
        return 'crossed';
      }
      if (!this.canAsk(actor, resolvedKind)) {
        throw new Error('请求无效');
      }
      this.asking = { by: actor, kind: resolvedKind };
      return 'asked';
    }

    if (action === 'accept' || action === 'decline') {
      if (!this.asking || this.asking.by !== otherSide(actor)) {
        throw new Error('没有待处理的请求');
      }
      const pending = this.asking;
      this.asking = undefined;
      if (action === 'decline') {
        return 'declined';
      }

      this.rev++;
      if (pending.kind === 'rematch') {
        this.side = otherSide(this.side);
        this.resetBoardState();
        return 'rematch';
      }
      if (pending.kind === 'draw') {
        this.finished = true;
        this.winner = 'draw';
        this.endReason = '双方协议握手言和';
        return 'draw';
      }
      // Undo: rollback last 1 or 2 plies cleanly by replaying retained prefix
      const rollback = this.undoCount(pending.by);
      const retained = this.moves.slice(0, Math.max(0, this.moves.length - rollback));
      this.resetBoardState();
      for (const c of retained) {
        this.placeMove(c);
      }
      return 'undo';
    }

    if (this.finished || this.turnSide !== actor || this.asking?.by === actor) {
      throw new Error('回合无效');
    }

    if (action === 'move' && move !== undefined) {
      this.placeMove(move);
      this.asking = undefined;
      this.rev++;
      return 'move';
    }

    if (action === 'resign') {
      this.finished = true;
      this.winner = sideToFaction(otherSide(actor));
      this.endReason = `${actor === 1 ? '红方' : '黑方'}投子认负`;
      this.asking = undefined;
      this.rev++;
      return 'resign';
    }

    throw new Error('操作无效');
  }
}
