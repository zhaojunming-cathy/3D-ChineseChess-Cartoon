import { computeBestMove } from './aiSearch';
import { Faction, Piece } from './types';

export interface AiWorkerRequest {
  reqId: number;
  pieces: Piece[];
  faction: Faction;
  difficulty: 1 | 2 | 3;
}

self.onmessage = (ev: MessageEvent<AiWorkerRequest>) => {
  const { reqId, pieces, faction, difficulty } = ev.data;
  const move = computeBestMove(pieces, faction, difficulty);
  self.postMessage({ reqId, move });
};
