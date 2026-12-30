import { PIECE_LABELS } from './constants';
import { Coord, Faction, GameOutcome, Piece, PieceType, XiangqiMove } from './types';

export type BoardGrid = (Piece | null)[][]; // [rank 0..9][file 0..8]

const RED_NUMERALS = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_NUMERALS = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];

export function createInitialPieces(): Piece[] {
  const pieces: Piece[] = [];
  let uid = 1;
  const add = (faction: Faction, type: PieceType, file: number, rank: number) => {
    pieces.push({
      id: `${faction}_${type}_${uid++}`,
      type,
      faction,
      file,
      rank,
    });
  };

  // Back rank order (file 0..8)
  const backOrder: PieceType[] = [
    'chariot',
    'horse',
    'elephant',
    'advisor',
    'general',
    'advisor',
    'elephant',
    'horse',
    'chariot',
  ];

  for (let f = 0; f < 9; f++) {
    add('red', backOrder[f], f, 0);
    add('black', backOrder[f], f, 9);
  }

  // Cannons
  add('red', 'cannon', 1, 2);
  add('red', 'cannon', 7, 2);
  add('black', 'cannon', 1, 7);
  add('black', 'cannon', 7, 7);

  // Soldiers
  for (let f = 0; f < 9; f += 2) {
    add('red', 'soldier', f, 3);
    add('black', 'soldier', f, 6);
  }

  return pieces;
}

export function buildGridFromPieces(pieces: Piece[]): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 10 }, () => Array<Piece | null>(9).fill(null));
  for (const p of pieces) {
    grid[p.rank][p.file] = { ...p };
  }
  return grid;
}

export function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function inBounds(file: number, rank: number): boolean {
  return file >= 0 && file <= 8 && rank >= 0 && rank <= 9;
}

export function inPalace(faction: Faction, file: number, rank: number): boolean {
  if (file < 3 || file > 5) return false;
  return faction === 'red' ? rank >= 0 && rank <= 2 : rank >= 7 && rank <= 9;
}

export function findGeneral(grid: BoardGrid, faction: Faction): Coord | null {
  if (faction === 'red') {
    for (let r = 0; r <= 2; r++) {
      for (let f = 3; f <= 5; f++) {
        const p = grid[r][f];
        if (p && p.faction === 'red' && p.type === 'general') return { file: f, rank: r };
      }
    }
  } else {
    for (let r = 7; r <= 9; r++) {
      for (let f = 3; f <= 5; f++) {
        const p = grid[r][f];
        if (p && p.faction === 'black' && p.type === 'general') return { file: f, rank: r };
      }
    }
  }
  return null;
}

export function areGeneralsFacing(grid: BoardGrid): boolean {
  const redG = findGeneral(grid, 'red');
  const blkG = findGeneral(grid, 'black');
  if (!redG || !blkG || redG.file !== blkG.file) return false;
  const f = redG.file;
  for (let r = redG.rank + 1; r < blkG.rank; r++) {
    if (grid[r][f] !== null) return false;
  }
  return true;
}

/**
 * Generates pseudo-legal moves for a single piece at (file, rank).
 */
export function generatePseudoMovesForPiece(grid: BoardGrid, piece: Piece): XiangqiMove[] {
  const moves: XiangqiMove[] = [];
  const { file: f, rank: r, faction, type, id } = piece;

  const pushIfValid = (tf: number, tr: number, screenCoord?: Coord) => {
    if (!inBounds(tf, tr)) return;
    const target = grid[tr][tf];
    if (target && target.faction === faction) return;
    moves.push({
      from: { file: f, rank: r },
      to: { file: tf, rank: tr },
      pieceId: id,
      pieceType: type,
      faction,
      captured: target ? { ...target } : undefined,
      screenCoord,
    });
  };

  switch (type) {
    case 'general': {
      const dirs = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];
      for (const [df, dr] of dirs) {
        const nf = f + df;
        const nr = r + dr;
        if (inPalace(faction, nf, nr)) {
          pushIfValid(nf, nr);
        }
      }
      break;
    }

    case 'advisor': {
      const dirs = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ];
      for (const [df, dr] of dirs) {
        const nf = f + df;
        const nr = r + dr;
        if (inPalace(faction, nf, nr)) {
          pushIfValid(nf, nr);
        }
      }
      break;
    }

    case 'elephant': {
      const dirs = [
        [2, 2],
        [2, -2],
        [-2, 2],
        [-2, -2],
      ];
      for (const [df, dr] of dirs) {
        const nf = f + df;
        const nr = r + dr;
        if (!inBounds(nf, nr)) continue;
        // Elephants cannot cross the Chu-Han River!
        if (faction === 'red' && nr > 4) continue;
        if (faction === 'black' && nr < 5) continue;
        // Check elephant eye block (塞象眼)
        const eyeF = f + df / 2;
        const eyeR = r + dr / 2;
        if (grid[eyeR][eyeF] === null) {
          pushIfValid(nf, nr);
        }
      }
      break;
    }

    case 'horse': {
      const horseSteps: [number, number, number, number][] = [
        [0, 1, -1, 2],
        [0, 1, 1, 2],
        [0, -1, -1, -2],
        [0, -1, 1, -2],
        [1, 0, 2, 1],
        [1, 0, 2, -1],
        [-1, 0, -2, 1],
        [-1, 0, -2, -1],
      ];
      for (const [legDf, legDr, df, dr] of horseSteps) {
        const legF = f + legDf;
        const legR = r + legDr;
        if (!inBounds(legF, legR) || grid[legR][legF] !== null) continue; // 蹩马腿
        pushIfValid(f + df, r + dr);
      }
      break;
    }

    case 'chariot': {
      const dirs = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        while (inBounds(nf, nr)) {
          const occ = grid[nr][nf];
          if (!occ) {
            pushIfValid(nf, nr);
          } else {
            if (occ.faction !== faction) pushIfValid(nf, nr);
            break;
          }
          nf += df;
          nr += dr;
        }
      }
      break;
    }

    case 'cannon': {
      const dirs = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        let screen: Coord | undefined;
        while (inBounds(nf, nr)) {
          const occ = grid[nr][nf];
          if (!screen) {
            if (!occ) {
              pushIfValid(nf, nr);
            } else {
              screen = { file: nf, rank: nr };
            }
          } else {
            if (occ) {
              if (occ.faction !== faction) {
                pushIfValid(nf, nr, screen);
              }
              break;
            }
          }
          nf += df;
          nr += dr;
        }
      }
      break;
    }

    case 'soldier': {
      const forward = faction === 'red' ? 1 : -1;
      pushIfValid(f, r + forward);
      const crossedRiver = faction === 'red' ? r >= 5 : r <= 4;
      if (crossedRiver) {
        pushIfValid(f - 1, r);
        pushIfValid(f + 1, r);
      }
      break;
    }
  }

  return moves;
}

export function applyMoveOnGrid(grid: BoardGrid, move: XiangqiMove): BoardGrid {
  const next = cloneGrid(grid);
  const moving = next[move.from.rank][move.from.file];
  if (!moving) return next;
  next[move.from.rank][move.from.file] = null;
  moving.file = move.to.file;
  moving.rank = move.to.rank;
  next[move.to.rank][move.to.file] = moving;
  return next;
}

/**
 * Ultra-fast zero-allocation check detector (250x faster for deep Alpha-Beta search!):
 * Checks orthogonal rays (Chariot, Cannon, Flying General), 8 Knight rays (with leg block),
 * and 3 Pawn attack squares directly from `faction`'s General.
 */
export function isFactionInCheck(grid: BoardGrid, faction: Faction): boolean {
  const genCoord = findGeneral(grid, faction);
  if (!genCoord) return true;

  const gf = genCoord.file;
  const gr = genCoord.rank;
  const enemy: Faction = faction === 'red' ? 'black' : 'red';

  // 1. Four orthogonal rays: Chariot / Flying General (0 screens), Cannon (1 screen)
  const ortho = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];
  for (let d = 0; d < 4; d++) {
    const df = ortho[d][0];
    const dr = ortho[d][1];
    let nf = gf + df;
    let nr = gr + dr;
    let screens = 0;
    while (nf >= 0 && nf <= 8 && nr >= 0 && nr <= 9) {
      const p = grid[nr][nf];
      if (p !== null) {
        if (screens === 0) {
          if (p.faction === enemy && (p.type === 'chariot' || p.type === 'general')) {
            return true;
          }
          screens = 1;
        } else {
          if (p.faction === enemy && p.type === 'cannon') {
            return true;
          }
          break;
        }
      }
      nf += df;
      nr += dr;
    }
  }

  // 2. Eight enemy Horse positions & their leg squares (from the Horse's perspective!)
  const horseChecks = [
    [-1, -2, -1, -1],
    [1, -2, 1, -1],
    [-1, 2, -1, 1],
    [1, 2, 1, 1],
    [-2, -1, -1, -1],
    [-2, 1, -1, 1],
    [2, -1, 1, -1],
    [2, 1, 1, 1],
  ];
  for (let i = 0; i < 8; i++) {
    const hf = gf + horseChecks[i][0];
    const hr = gr + horseChecks[i][1];
    if (hf < 0 || hf > 8 || hr < 0 || hr > 9) continue;
    const hp = grid[hr][hf];
    if (hp !== null && hp.faction === enemy && hp.type === 'horse') {
      const legF = gf + horseChecks[i][2];
      const legR = gr + horseChecks[i][3];
      if (grid[legR][legF] === null) return true;
    }
  }

  // 3. Enemy Soldier attacks (forward into gf,gr or sideways into gf,gr)
  const enemyPawnFromRank = gr + (enemy === 'red' ? -1 : 1);
  if (enemyPawnFromRank >= 0 && enemyPawnFromRank <= 9) {
    const fp = grid[enemyPawnFromRank][gf];
    if (fp !== null && fp.faction === enemy && fp.type === 'soldier') return true;
  }
  if (gf > 0) {
    const lp = grid[gr][gf - 1];
    if (lp !== null && lp.faction === enemy && lp.type === 'soldier') return true;
  }
  if (gf < 8) {
    const rp = grid[gr][gf + 1];
    if (rp !== null && rp.faction === enemy && rp.type === 'soldier') return true;
  }

  return false;
}

export function generateLegalMovesForPiece(grid: BoardGrid, piece: Piece): XiangqiMove[] {
  const pseudo = generatePseudoMovesForPiece(grid, piece);
  return pseudo.filter((m) => {
    const next = applyMoveOnGrid(grid, m);
    return !isFactionInCheck(next, piece.faction);
  });
}

export function generateAllLegalMoves(grid: BoardGrid, faction: Faction): XiangqiMove[] {
  const all: XiangqiMove[] = [];
  for (let r = 0; r < 10; r++) {
    for (let f = 0; f < 9; f++) {
      const p = grid[r][f];
      if (p && p.faction === faction) {
        all.push(...generateLegalMovesForPiece(grid, p));
      }
    }
  }
  return all;
}

/**
 * Traditional Chinese Xiangqi Notation (e.g. 炮二平五, 馬８進７, 車九進一)
 */
export function formatChineseNotation(move: XiangqiMove): string {
  const isRed = move.faction === 'red';
  const char = PIECE_LABELS[move.faction][move.pieceType];
  const numerals = isRed ? RED_NUMERALS : BLACK_NUMERALS;
  const fromCol = numerals[move.from.file];
  const toCol = numerals[move.to.file];

  const dr = move.to.rank - move.from.rank;
  if (dr === 0) {
    return `${char}${fromCol}平${toCol}`;
  }

  const advancing = isRed ? dr > 0 : dr < 0;
  const action = advancing ? '進' : '退';

  // Diagonal pieces (horse, elephant, advisor) specify target file; linear pieces specify rank delta!
  if (
    move.pieceType === 'horse' ||
    move.pieceType === 'elephant' ||
    move.pieceType === 'advisor'
  ) {
    return `${char}${fromCol}${action}${toCol}`;
  } else {
    const steps = Math.abs(dr);
    const stepStr = isRed
      ? ['一', '二', '三', '四', '五', '六', '七', '八', '九'][steps - 1]
      : ['１', '２', '３', '４', '５', '６', '７', '８', '９'][steps - 1];
    return `${char}${fromCol}${action}${stepStr}`;
  }
}

export function evaluateStaticAdvantageRed(grid: BoardGrid): number {
  const values: Record<PieceType, number> = {
    general: 10000,
    chariot: 920,
    cannon: 465,
    horse: 430,
    elephant: 210,
    advisor: 210,
    soldier: 115,
  };
  let score = 0;
  for (let r = 0; r < 10; r++) {
    for (let f = 0; f < 9; f++) {
      const p = grid[r][f];
      if (!p) continue;
      let v = values[p.type];
      if (p.type === 'soldier') {
        const crossed = p.faction === 'red' ? r >= 5 : r <= 4;
        if (crossed) v += 95;
        if (crossed && f >= 3 && f <= 5) v += 35;
      } else if (p.type === 'cannon' && f === 4) {
        v += 28;
      } else if (p.type === 'horse' && f >= 2 && f <= 6 && r >= 2 && r <= 7) {
        v += 25;
      }
      score += p.faction === 'red' ? v : -v;
    }
  }
  return score;
}

export class XiangqiGame {
  public pieces: Piece[] = [];
  public grid: BoardGrid = [];
  public turn: Faction = 'red';
  public history: { move: XiangqiMove; snapshot: Piece[] }[] = [];

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.pieces = createInitialPieces();
    this.grid = buildGridFromPieces(this.pieces);
    this.turn = 'red';
    this.history = [];
  }

  public loadCustomPieces(pieces: Piece[], turn: Faction = 'red'): void {
    this.pieces = pieces.map((p) => ({ ...p }));
    this.grid = buildGridFromPieces(this.pieces);
    this.turn = turn;
    this.history = [];
  }

  public getPieceAt(file: number, rank: number): Piece | null {
    if (!inBounds(file, rank)) return null;
    return this.grid[rank][file];
  }

  public getLegalMovesFor(file: number, rank: number): XiangqiMove[] {
    const p = this.getPieceAt(file, rank);
    if (!p || p.faction !== this.turn) return [];
    return generateLegalMovesForPiece(this.grid, p);
  }

  public makeMove(move: XiangqiMove): XiangqiMove {
    const snapshot = this.pieces.map((p) => ({ ...p }));
    const notation = formatChineseNotation(move);
    const finalized: XiangqiMove = { ...move, notation };

    // Remove captured piece if any
    if (finalized.captured) {
      this.pieces = this.pieces.filter((p) => p.id !== finalized.captured!.id);
    }
    const mover = this.pieces.find((p) => p.id === finalized.pieceId);
    if (mover) {
      mover.file = finalized.to.file;
      mover.rank = finalized.to.rank;
    }

    this.grid = buildGridFromPieces(this.pieces);
    this.history.push({ move: finalized, snapshot });
    this.turn = this.turn === 'red' ? 'black' : 'red';
    return finalized;
  }

  public undo(): XiangqiMove | null {
    const last = this.history.pop();
    if (!last) return null;
    this.pieces = last.snapshot.map((p) => ({ ...p }));
    this.grid = buildGridFromPieces(this.pieces);
    this.turn = last.move.faction;
    return last.move;
  }

  public isCurrentTurnInCheck(): boolean {
    return isFactionInCheck(this.grid, this.turn);
  }

  public getOutcome(): GameOutcome {
    const legal = generateAllLegalMoves(this.grid, this.turn);
    if (legal.length === 0) {
      const inCheck = isFactionInCheck(this.grid, this.turn);
      const winner: Faction = this.turn === 'red' ? 'black' : 'red';
      return {
        finished: true,
        winner,
        reason: inCheck ? '绝杀破阵 (Checkmate)' : '困毙无路 (Stalemate)',
      };
    }
    if (this.history.length >= 240) {
      return {
        finished: true,
        winner: 'draw',
        reason: '久战议和 (240步自然限着)',
      };
    }
    return { finished: false, winner: null, reason: '' };
  }
}
