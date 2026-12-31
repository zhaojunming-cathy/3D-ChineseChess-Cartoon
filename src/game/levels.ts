import { MapId } from '../scene/mapThemes';
import { Faction, Piece, PieceType } from './types';
import { createInitialPieces } from './xiangqiEngine';

export interface CampaignStage {
  id: string;
  chapterNum: number;
  title: string;
  subtitle: string;
  bossName: string;
  bossTitle: string;
  bossQuote: string;
  artUrl: string;
  mapId: MapId;
  aiDifficulty: 1 | 2 | 3;
  rewardCoins: number;
  rewardJade: number;
  unlocksMap?: MapId;
  star2MaxPlies: number; // Total half-moves (plies) for 2nd star
  star3MaxRedLost: number; // Max Red pieces lost for 3rd star
  starDescriptions: [string, string, string];
  buildPieces: () => Piece[];
}

export interface EndgamePuzzle {
  id: string;
  num: number;
  title: string;
  tacticTag: string;
  poemHint: string;
  mapId: MapId;
  maxPlayerMoves: number; // Max Red moves allowed for 3-star perfection
  rewardCoins: number;
  rewardJade: number;
  buildPieces: () => Piece[];
}

function makePieces(specs: [Faction, PieceType, number, number][]): Piece[] {
  return specs.map(([faction, type, file, rank], i) => ({
    id: `${faction}_${type}_${i + 1}`,
    faction,
    type,
    file,
    rank,
  }));
}

export const CAMPAIGN_STAGES: CampaignStage[] = [
  {
    id: 'camp_1',
    chapterNum: 1,
    title: '第一章 · 斩蛇起义',
    subtitle: '沛县先锋遭遇战（快速上手）',
    bossName: '沛县守尉',
    bossTitle: '秦军边塞巡尉',
    bossQuote: '“区区亭长草莽，安敢犯我秦关！”',
    artUrl: './art/camp_1.webp',
    mapId: 'autumn_frontier',
    aiDifficulty: 1,
    rewardCoins: 140,
    rewardJade: 10,
    star2MaxPlies: 24,
    star3MaxRedLost: 2,
    starDescriptions: ['击败秦军守尉', '12 回合内速胜', '我方阵亡不超过 2 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 5, 0],
        ['red', 'chariot', 2, 2],
        ['red', 'horse', 6, 3],
        ['red', 'cannon', 4, 2],
        ['red', 'soldier', 4, 4],
        ['red', 'soldier', 2, 4],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'elephant', 6, 9],
        ['black', 'horse', 2, 7],
        ['black', 'cannon', 7, 7],
        ['black', 'soldier', 4, 6],
        ['black', 'soldier', 6, 6],
      ]),
  },

  {
    id: 'camp_2',
    chapterNum: 2,
    title: '第二章 · 暗度陈仓',
    subtitle: '汉中桃溪铁骑奇袭战',
    bossName: '雍王章邯',
    bossTitle: '三秦守将',
    bossQuote: '“栈道已焚，韩信绝无可能飞渡陈仓！”',
    artUrl: './art/camp_2.webp',
    mapId: 'spring_valley',
    aiDifficulty: 1,
    rewardCoins: 180,
    rewardJade: 15,
    unlocksMap: 'spring_valley',
    star2MaxPlies: 32,
    star3MaxRedLost: 3,
    starDescriptions: ['攻克陈仓防线', '16 回合内速胜', '我方阵亡不超过 3 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 5, 0],
        ['red', 'elephant', 2, 0],
        ['red', 'elephant', 6, 0],
        ['red', 'horse', 2, 4],
        ['red', 'horse', 6, 4],
        ['red', 'chariot', 1, 2],
        ['red', 'cannon', 4, 2],
        ['red', 'soldier', 4, 5],
        ['red', 'soldier', 0, 3],
        ['red', 'soldier', 8, 3],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 9],
        ['black', 'elephant', 6, 7],
        ['black', 'chariot', 8, 9],
        ['black', 'horse', 7, 7],
        ['black', 'cannon', 1, 7],
        ['black', 'soldier', 2, 6],
        ['black', 'soldier', 4, 6],
        ['black', 'soldier', 6, 6],
      ]),
  },

  {
    id: 'camp_3',
    chapterNum: 3,
    title: '第三章 · 彭城烽火',
    subtitle: '双炮镇中隔山轰击战',
    bossName: '楚将桓楚',
    bossTitle: '彭城先锋官',
    bossQuote: '“汉军火炮虽利，岂能破我重盾铁阵！”',
    artUrl: './art/camp_3.webp',
    mapId: 'autumn_frontier',
    aiDifficulty: 2,
    rewardCoins: 210,
    rewardJade: 15,
    star2MaxPlies: 36,
    star3MaxRedLost: 4,
    starDescriptions: ['轰破彭城前哨', '18 回合内获胜', '我方阵亡不超过 4 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 5, 1],
        ['red', 'elephant', 2, 0],
        ['red', 'elephant', 6, 2],
        ['red', 'cannon', 4, 2],
        ['red', 'cannon', 3, 2],
        ['red', 'chariot', 0, 1],
        ['red', 'horse', 6, 3],
        ['red', 'soldier', 4, 4],
        ['red', 'soldier', 3, 4],
        ['red', 'soldier', 6, 4],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 9],
        ['black', 'elephant', 6, 9],
        ['black', 'chariot', 1, 8],
        ['black', 'horse', 2, 7],
        ['black', 'horse', 6, 7],
        ['black', 'cannon', 7, 7],
        ['black', 'soldier', 3, 6],
        ['black', 'soldier', 4, 6],
        ['black', 'soldier', 6, 6],
      ]),
  },

  {
    id: 'camp_4',
    chapterNum: 4,
    title: '第四章 · 背水一战',
    subtitle: '井陉冰河绝境反击战',
    bossName: '成安君陈余',
    bossTitle: '赵国二十万大军统帅',
    bossQuote: '“兵法云背水乃绝地，韩信小儿自寻死路！”',
    artUrl: './art/camp_4.webp',
    mapId: 'winter_fortress',
    aiDifficulty: 2,
    rewardCoins: 260,
    rewardJade: 20,
    unlocksMap: 'winter_fortress',
    star2MaxPlies: 40,
    star3MaxRedLost: 4,
    starDescriptions: ['大破赵军本阵', '20 回合内速胜', '我方阵亡不超过 4 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 4, 1],
        ['red', 'chariot', 3, 3],
        ['red', 'chariot', 5, 3],
        ['red', 'horse', 4, 4],
        ['red', 'cannon', 4, 2],
        ['red', 'soldier', 2, 5],
        ['red', 'soldier', 6, 5],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 9],
        ['black', 'elephant', 6, 9],
        ['black', 'chariot', 0, 9],
        ['black', 'horse', 1, 7],
        ['black', 'horse', 7, 7],
        ['black', 'cannon', 1, 6],
        ['black', 'cannon', 7, 6],
        ['black', 'soldier', 0, 6],
        ['black', 'soldier', 4, 6],
        ['black', 'soldier', 8, 6],
      ]),
  },

  {
    id: 'camp_5',
    chapterNum: 5,
    title: '第五章 · 潍水决战',
    subtitle: '三军过河兵卒合围战',
    bossName: '楚大司马龙且',
    bossTitle: '项羽麾下第一猛将',
    bossQuote: '“韩信怯战渡河，待我率铁骑半渡而击！”',
    artUrl: './art/camp_5.webp',
    mapId: 'spring_valley',
    aiDifficulty: 2,
    rewardCoins: 280,
    rewardJade: 20,
    star2MaxPlies: 40,
    star3MaxRedLost: 5,
    starDescriptions: ['斩落大将龙且', '20 回合内获胜', '我方阵亡不超过 5 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 5, 0],
        ['red', 'elephant', 2, 2],
        ['red', 'chariot', 2, 3],
        ['red', 'horse', 5, 4],
        ['red', 'cannon', 4, 2],
        ['red', 'soldier', 3, 6],
        ['red', 'soldier', 4, 5],
        ['red', 'soldier', 5, 6],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 9],
        ['black', 'elephant', 6, 9],
        ['black', 'chariot', 7, 8],
        ['black', 'horse', 3, 8],
        ['black', 'horse', 6, 7],
        ['black', 'cannon', 1, 7],
        ['black', 'cannon', 7, 6],
        ['black', 'soldier', 4, 6],
        ['black', 'soldier', 1, 5],
        ['black', 'soldier', 7, 5],
      ]),
  },

  {
    id: 'camp_6',
    chapterNum: 6,
    title: '第六章 · 广武对峙',
    subtitle: '赤壁焦土 32 子满编主力决战',
    bossName: '钟离眜',
    bossTitle: '楚军柱国大将',
    bossQuote: '“楚河汉界在此，且看谁家铁骑先踏破中军！”',
    artUrl: './art/camp_6.webp',
    mapId: 'volcanic_citadel',
    aiDifficulty: 2,
    rewardCoins: 350,
    rewardJade: 25,
    unlocksMap: 'volcanic_citadel',
    star2MaxPlies: 80,
    star3MaxRedLost: 7,
    starDescriptions: ['正面击败楚军主力', '40 回合内获胜', '我方阵亡不超过 7 子'],
    buildPieces: () => createInitialPieces(),
  },

  {
    id: 'camp_7',
    chapterNum: 7,
    title: '第七章 · 鸿门暗影',
    subtitle: '王帐受围绝地反戈战',
    bossName: '项庄',
    bossTitle: '鸿门舞剑刺客统领',
    bossQuote: '“军中无以为乐，请以剑舞直取沛公！”',
    artUrl: './art/camp_7.webp',
    mapId: 'winter_fortress',
    aiDifficulty: 2,
    rewardCoins: 380,
    rewardJade: 30,
    star2MaxPlies: 38,
    star3MaxRedLost: 4,
    starDescriptions: ['化解杀机反败为胜', '19 回合内反杀', '我方阵亡不超过 4 子'],
    buildPieces: () =>
      makePieces([
        ['red', 'general', 4, 0],
        ['red', 'advisor', 3, 0],
        ['red', 'advisor', 4, 1],
        ['red', 'elephant', 6, 2],
        ['red', 'chariot', 0, 4],
        ['red', 'chariot', 7, 3],
        ['red', 'horse', 2, 3],
        ['red', 'cannon', 5, 2],
        ['red', 'soldier', 4, 5],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 7],
        ['black', 'chariot', 3, 2], // Deep enemy chariot threatening Red palace!
        ['black', 'horse', 5, 3],
        ['black', 'cannon', 4, 7],
        ['black', 'soldier', 2, 4],
        ['black', 'soldier', 6, 5],
      ]),
  },

  {
    id: 'camp_8',
    chapterNum: 8,
    title: '终章 · 垓下十面埋伏',
    subtitle: '星夜皇城祭坛 · 霸王终极决战',
    bossName: '西楚霸王 · 项羽',
    bossTitle: '力拔山兮气盖世',
    bossQuote: '“纵使十面楚歌，孤亦当斩将刈旗，决一死战！”',
    artUrl: './art/camp_8.webp',
    mapId: 'imperial_altar',
    aiDifficulty: 3,
    rewardCoins: 600,
    rewardJade: 60,
    unlocksMap: 'imperial_altar',
    star2MaxPlies: 90,
    star3MaxRedLost: 8,
    starDescriptions: ['击败大元帅级霸王项羽', '45 回合内定鼎天下', '我方阵亡不超过 8 子'],
    buildPieces: () => createInitialPieces(),
  },
];

/**
 * 6 Mathematically Verified Classical Xiangqi Endgame Kill Puzzles (千古名局残局试炼)
 */
export const ENDGAME_PUZZLES: EndgamePuzzle[] = [
  {
    id: 'puz_1',
    num: 1,
    title: '第一局 · 马后炮定乾坤',
    tacticTag: '马后炮杀法',
    poemHint: '跃马扬鞭锁九宫，平炮相随一击中（提示：先跃中马将军，再平炮成马后炮）',
    mapId: 'autumn_frontier',
    maxPlayerMoves: 3,
    rewardCoins: 150,
    rewardJade: 12,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 3, 0],
        ['red', 'horse', 4, 5],
        ['red', 'cannon', 1, 2],
        ['red', 'soldier', 5, 8],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'chariot', 8, 1],
        ['black', 'soldier', 7, 3],
      ]),
  },

  {
    id: 'puz_2',
    num: 2,
    title: '第二局 · 铁门栓破中宫',
    tacticTag: '铁门栓杀法',
    poemHint: '中炮镇肋黑士僵，长车直捣破王帐（提示：中炮牵死黑中心士，边车沉底斩黑车绝杀）',
    mapId: 'spring_valley',
    maxPlayerMoves: 3,
    rewardCoins: 180,
    rewardJade: 15,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 5, 0],
        ['red', 'cannon', 4, 2],
        ['red', 'soldier', 4, 5],
        ['red', 'horse', 2, 7],
        ['red', 'chariot', 0, 4],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'advisor', 4, 8],
        ['black', 'chariot', 3, 6],
        ['black', 'soldier', 7, 2],
      ]),
  },

  {
    id: 'puz_3',
    num: 3,
    title: '第三局 · 双车错裂王城',
    tacticTag: '双车错杀法',
    poemHint: '左车催将登九重，右车沉底绝行踪（提示：左右双车在八九两线高低交替绝杀）',
    mapId: 'winter_fortress',
    maxPlayerMoves: 3,
    rewardCoins: 200,
    rewardJade: 18,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 5, 0],
        ['red', 'soldier', 4, 6],
        ['red', 'chariot', 2, 4],
        ['red', 'chariot', 7, 3],
        ['black', 'general', 4, 8],
        ['black', 'advisor', 3, 9],
        ['black', 'chariot', 8, 2],
        ['black', 'soldier', 1, 3],
      ]),
  },

  {
    id: 'puz_4',
    num: 4,
    title: '第四局 · 重炮叠翠惊雷',
    tacticTag: '重炮连环轰杀',
    poemHint: '双炮中路叠一线，黑象填门隔山斩（提示：平炮成中路重炮，黑象垫门即隔山轰杀）',
    mapId: 'volcanic_citadel',
    maxPlayerMoves: 3,
    rewardCoins: 220,
    rewardJade: 20,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 3, 0],
        ['red', 'cannon', 4, 5],
        ['red', 'cannon', 2, 2],
        ['red', 'soldier', 3, 8],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 5, 9],
        ['black', 'elephant', 2, 9],
        ['black', 'elephant', 6, 9],
        ['black', 'chariot', 8, 1],
      ]),
  },

  {
    id: 'puz_5',
    num: 5,
    title: '第五局 · 卧槽金马锁喉',
    tacticTag: '卧槽马车马联杀',
    poemHint: '奇骑踏入卧槽穴，逼将出宫一车绝（提示：跃马踩入六路卧槽将军，再挥边车沉底）',
    mapId: 'autumn_frontier',
    maxPlayerMoves: 3,
    rewardCoins: 250,
    rewardJade: 22,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 3, 0],
        ['red', 'horse', 7, 6],
        ['red', 'chariot', 8, 4],
        ['red', 'soldier', 5, 7],
        ['black', 'general', 4, 9],
        ['black', 'advisor', 3, 9],
        ['black', 'advisor', 4, 8],
        ['black', 'chariot', 0, 2],
      ]),
  },

  {
    id: 'puz_6',
    num: 6,
    title: '第六局 · 单骑镇宫沉底车',
    tacticTag: '马控双穴沉底杀',
    poemHint: '神驹独立控双门，长车直贯破孤城（提示：左马锁死黑将退路，挥车沉底斩黑车绝杀）',
    mapId: 'imperial_altar',
    maxPlayerMoves: 3,
    rewardCoins: 300,
    rewardJade: 30,
    buildPieces: () =>
      makePieces([
        ['red', 'general', 3, 0],
        ['red', 'horse', 3, 7],
        ['red', 'chariot', 7, 4],
        ['red', 'cannon', 8, 2],
        ['black', 'general', 5, 9],
        ['black', 'advisor', 4, 8],
        ['black', 'chariot', 6, 8],
        ['black', 'soldier', 1, 3],
      ]),
  },
];
