export type Faction = 'red' | 'black';

export type PieceType =
  | 'general'
  | 'advisor'
  | 'elephant'
  | 'chariot'
  | 'horse'
  | 'cannon'
  | 'soldier';

export interface Piece {
  id: string;
  type: PieceType;
  faction: Faction;
  file: number; // 0..8 (left to right from Red's perspective)
  rank: number; // 0..9 (0 = Red back rank, 4 = Red river bank, 5 = Black river bank, 9 = Black back rank)
}

export interface Coord {
  file: number;
  rank: number;
}

export interface XiangqiMove {
  from: Coord;
  to: Coord;
  pieceId: string;
  pieceType: PieceType;
  faction: Faction;
  captured?: Piece;
  screenCoord?: Coord; // For cannon jump capture ("隔山打炮" screen piece position!)
  notation?: string;
}

export type GameMode = 'pve' | 'pvp' | 'ava';

export type SeasonId = 'autumn' | 'spring' | 'winter' | 'night';

export type CameraPreset = 'diorama' | 'red' | 'top' | 'black';

export interface GameOutcome {
  finished: boolean;
  winner: Faction | 'draw' | null;
  reason: string;
}
