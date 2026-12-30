import { Faction, Piece, PieceType, XiangqiMove } from './types';
import {
  applyMoveOnGrid,
  BoardGrid,
  buildGridFromPieces,
  generateAllLegalMoves,
  isFactionInCheck,
} from './xiangqiEngine';

const BASE_VALUE: Record<PieceType, number> = {
  general: 10000,
  chariot: 940,
  cannon: 470,
  horse: 435,
  elephant: 210,
  advisor: 215,
  soldier: 110,
};

// Positional bonus tables from Red's perspective (rank 0 = home back rank, rank 9 = enemy back rank)
const SOLDIER_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [4, 0, 8, 0, 14, 0, 8, 0, 4],
  [12, 0, 18, 0, 26, 0, 18, 0, 12],
  [42, 50, 62, 74, 80, 74, 62, 50, 42],
  [58, 72, 86, 102, 112, 102, 86, 72, 58],
  [65, 82, 98, 118, 128, 118, 98, 82, 65],
  [62, 78, 94, 112, 118, 112, 94, 78, 62],
  [25, 32, 40, 48, 52, 48, 40, 32, 25],
];

const HORSE_PST = [
  [0, -6, 6, 6, 4, 6, 6, -6, 0],
  [4, 10, 18, 16, 8, 16, 18, 10, 4],
  [10, 18, 28, 28, 26, 28, 28, 18, 10],
  [12, 24, 32, 36, 34, 36, 32, 24, 12],
  [16, 28, 38, 42, 40, 42, 38, 28, 16],
  [18, 32, 44, 48, 46, 48, 44, 32, 18],
  [20, 36, 48, 56, 52, 56, 48, 36, 20],
  [18, 34, 52, 60, 50, 60, 52, 34, 18],
  [10, 22, 36, 42, 24, 42, 36, 22, 10],
  [2, 8, 16, 20, 10, 20, 16, 8, 2],
];

const CANNON_PST = [
  [8, 10, 12, 8, 6, 8, 12, 10, 8],
  [8, 14, 14, 12, 14, 12, 14, 14, 8],
  [12, 22, 20, 24, 36, 24, 20, 22, 12],
  [10, 14, 16, 22, 32, 22, 16, 14, 10],
  [10, 16, 20, 26, 34, 26, 20, 16, 10],
  [12, 18, 22, 28, 36, 28, 22, 18, 12],
  [12, 20, 22, 26, 34, 26, 22, 20, 12],
  [18, 24, 26, 30, 42, 30, 26, 24, 18],
  [16, 20, 20, 18, 22, 18, 20, 20, 16],
  [14, 18, 16, 12, 12, 12, 16, 18, 14],
];

const CHARIOT_PST = [
  [-6, 10, 8, 18, 12, 18, 8, 10, -6],
  [8, 18, 16, 24, 20, 24, 16, 18, 8],
  [10, 18, 18, 26, 24, 26, 18, 18, 10],
  [16, 26, 24, 32, 30, 32, 24, 26, 16],
  [24, 34, 32, 38, 36, 38, 32, 34, 24],
  [26, 36, 34, 40, 38, 40, 34, 36, 26],
  [28, 40, 38, 44, 42, 44, 38, 40, 28],
  [28, 40, 38, 44, 42, 44, 38, 40, 28],
  [32, 42, 40, 48, 46, 48, 40, 42, 32],
  [22, 32, 30, 38, 36, 38, 30, 32, 22],
];

function evaluateGrid(grid: BoardGrid, perspective: Faction): number {
  let redScore = 0;

  for (let r = 0; r < 10; r++) {
    for (let f = 0; f < 9; f++) {
      const p = grid[r][f];
      if (!p) continue;
      const isRed = p.faction === 'red';
      const pr = isRed ? r : 9 - r;
      const pf = isRed ? f : 8 - f;

      let val = BASE_VALUE[p.type];
      if (p.type === 'soldier') val += SOLDIER_PST[pr][pf];
      else if (p.type === 'horse') val += HORSE_PST[pr][pf];
      else if (p.type === 'cannon') val += CANNON_PST[pr][pf];
      else if (p.type === 'chariot') val += CHARIOT_PST[pr][pf];
      else if (p.type === 'advisor' && pr === 1 && pf === 4) val += 22;
      else if (p.type === 'elephant' && pr === 2 && pf === 4) val += 24;
      else if (p.type === 'general' && pr === 0 && pf === 4) val += 18;

      redScore += isRed ? val : -val;
    }
  }

  return perspective === 'red' ? redScore : -redScore;
}

function scoreMoveForOrdering(m: XiangqiMove): number {
  let s = 0;
  if (m.captured) {
    s += 10 * BASE_VALUE[m.captured.type] - BASE_VALUE[m.pieceType];
  }
  if (m.screenCoord) {
    s += 45; // Encourage tactical cannon jump threats
  }
  // Center control slight preference
  s += (4 - Math.abs(4 - m.to.file)) * 4;
  return s;
}

function quiescence(
  grid: BoardGrid,
  faction: Faction,
  alpha: number,
  beta: number,
  qDepth: number
): number {
  const standPat = evaluateGrid(grid, faction);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth <= 0) return alpha;

  const captures = generateAllLegalMoves(grid, faction).filter((m) => m.captured !== undefined);
  captures.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));

  const nextFaction: Faction = faction === 'red' ? 'black' : 'red';
  for (const m of captures) {
    const nextGrid = applyMoveOnGrid(grid, m);
    const score = -quiescence(nextGrid, nextFaction, -beta, -alpha, qDepth - 1);
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

let searchAborted = false;

function negamax(
  grid: BoardGrid,
  faction: Faction,
  depth: number,
  alpha: number,
  beta: number,
  deadlineMs: number
): number {
  if (performance.now() > deadlineMs) {
    searchAborted = true;
    return 0;
  }

  const legal = generateAllLegalMoves(grid, faction);
  if (legal.length === 0) {
    return -18000 - depth * 50; // Checkmate or stalemate loss in Xiangqi!
  }

  if (depth <= 0) {
    return quiescence(grid, faction, alpha, beta, 2);
  }

  legal.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));
  const nextFaction: Faction = faction === 'red' ? 'black' : 'red';

  let best = -Infinity;
  for (const m of legal) {
    const nextGrid = applyMoveOnGrid(grid, m);
    const val = -negamax(nextGrid, nextFaction, depth - 1, -beta, -alpha, deadlineMs);
    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }
  return best;
}

export function computeBestMove(
  pieces: Piece[],
  faction: Faction,
  difficulty: 1 | 2 | 3
): XiangqiMove | null {
  const grid = buildGridFromPieces(pieces);
  const legal = generateAllLegalMoves(grid, faction);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];

  // Classic opening book variety on move 1-2
  if (pieces.length === 32) {
    const openingCandidates = legal.filter((m) => {
      if (faction === 'red') {
        // 当头炮 (炮二平五 / 炮八平五), 飞相, 仙人指路, 起马
        return (
          (m.pieceType === 'cannon' && m.to.file === 4 && m.to.rank === 2) ||
          (m.pieceType === 'horse' && (m.to.file === 2 || m.to.file === 6) && m.to.rank === 2) ||
          (m.pieceType === 'soldier' && (m.from.file === 2 || m.from.file === 6) && m.to.rank === 4)
        );
      } else {
        return (
          (m.pieceType === 'horse' && (m.to.file === 2 || m.to.file === 6) && m.to.rank === 7) ||
          (m.pieceType === 'cannon' && m.to.file === 4 && m.to.rank === 7)
        );
      }
    });
    if (openingCandidates.length >= 2 && difficulty <= 2) {
      return openingCandidates[Math.floor(Math.random() * openingCandidates.length)];
    }
  }

  const isEndgame = pieces.length <= 14;
  const maxDepth =
    difficulty === 1 ? 2 : difficulty === 2 ? (isEndgame ? 4 : 3) : isEndgame ? 5 : 4;
  const budgetMs = difficulty === 1 ? 200 : difficulty === 2 ? 550 : 1200;
  const deadline = performance.now() + budgetMs;

  legal.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));

  let bestMove = legal[0];
  const nextFaction: Faction = faction === 'red' ? 'black' : 'red';

  for (let d = 1; d <= maxDepth; d++) {
    if (performance.now() > deadline && d > 1) break;
    let alpha = -Infinity;
    const beta = Infinity;
    let iterBest = bestMove;
    let iterBestScore = -Infinity;
    searchAborted = false;

    for (const m of legal) {
      if (performance.now() > deadline && d > 1) {
        searchAborted = true;
        break;
      }
      const nextGrid = applyMoveOnGrid(grid, m);
      const rawScore = -negamax(nextGrid, nextFaction, d - 1, -beta, -alpha, deadline);
      if (searchAborted && d > 1) break;

      // IMPORTANT: Only a move whose true minimax value exceeds `alpha` wasn't fail-low pruned!
      if (rawScore > alpha) {
        alpha = rawScore;
        iterBest = m;
        iterBestScore = rawScore;
      } else if (difficulty === 1 && rawScore > alpha - 35 && Math.random() < 0.35) {
        iterBest = m;
      }
    }

    if (!searchAborted || d === 1) {
      bestMove = iterBest;
      // Put PV best move first for next deeper iteration!
      const idx = legal.indexOf(bestMove);
      if (idx > 0) {
        legal.splice(idx, 1);
        legal.unshift(bestMove);
      }
      if (iterBestScore > 17000) break; // Forced checkmate found!
    }
  }

  return bestMove;
}
