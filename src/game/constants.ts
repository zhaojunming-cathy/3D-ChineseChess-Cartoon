import { Faction, PieceType } from './types';

/**
 * Exact 3D World Coordinates matching blender_scripts/build_board_diorama.py (V2)
 * With glTF export_yup=True:
 *   Three.js X = -4.0 + file * 1.0  (file 0..8 -> -4.0 .. +4.0)
 *   Three.js Y = 0.0                (playable sandstone surface)
 *   Three.js Z = +4.725 - rank      for Red half (rank 0..4 -> +4.725 .. +0.725)
 *              = -0.725 - (rank-5)  for Black half (rank 5..9 -> -0.725 .. -4.725)
 */
export function fileToWorldX(file: number): number {
  return -4.0 + file * 1.0;
}

export function rankToWorldZ(rank: number): number {
  if (rank <= 4) {
    return 4.725 - rank * 1.0;
  }
  return -0.725 - (rank - 5) * 1.0;
}

export function boardToWorld(file: number, rank: number): [number, number, number] {
  return [fileToWorldX(file), 0.0, rankToWorldZ(rank)];
}

export const PIECE_LABELS: Record<Faction, Record<PieceType, string>> = {
  red: {
    general: '帥',
    advisor: '仕',
    elephant: '相',
    chariot: '車',
    horse: '馬',
    cannon: '炮',
    soldier: '兵',
  },
  black: {
    general: '將',
    advisor: '士',
    elephant: '象',
    chariot: '車',
    horse: '馬',
    cannon: '炮',
    soldier: '卒',
  },
};

export const UNIT_LORE: Record<
  PieceType,
  { titleRed: string; titleBlack: string; enTag: string; desc: string }
> = {
  general: {
    titleRed: '红方统帅 · 帥',
    titleBlack: '黑方统帅 · 將',
    enTag: 'COMMANDER GENERAL',
    desc: '五头身硬边折面凤翅兜鍪重甲，配战袍披风与阔刃长剑，坐镇九宫统御三军。',
  },
  horse: {
    titleRed: '红方铁骑 · 馬',
    titleBlack: '黑方铁骑 · 馬',
    enTag: 'ARMORED CAVALRY',
    desc: '红鬃披甲低多边形战马（配金边马面甲与当胸甲），骑将顶红缨马鬃盔持长枪日字突袭。',
  },
  cannon: {
    titleRed: '红方重炮 · 炮',
    titleBlack: '黑方重炮 · 炮',
    enTag: 'SIEGE CANNON CREW',
    desc: '八辐双木轮攻城重炮配铁尖盔炮手，隔子架炮时触发高仰角抛物线烈焰炮击与几何烟尘。',
  },
  chariot: {
    titleRed: '红方战车卫 · 車',
    titleBlack: '黑方战车卫 · 車',
    enTag: 'SHOCK HALBERDIER',
    desc: '顶重型护面铁兜、左手持八辐铜毂战车大盾、右手执方天长戟，纵横驰骋势不可挡。',
  },
  elephant: {
    titleRed: '红方重甲象卫 · 相',
    titleBlack: '黑方重甲象卫 · 象',
    enTag: 'HEAVY CHANCELLOR',
    desc: '双层吞肩重铠与象牙护额金盔，执长柄偃月重刀与八角铜盾，镇守河界护卫中军。',
  },
  advisor: {
    titleRed: '红方双刀近卫 · 仕',
    titleBlack: '黑方双刀近卫 · 士',
    enTag: 'PALACE GUARD',
    desc: '双翎高顶兜鍪配交叉金绶胸甲，双手执雁翎弯刀贴身护卫九宫王帐。',
  },
  soldier: {
    titleRed: '红方先锋步卒 · 兵',
    titleBlack: '黑方先锋步卒 · 卒',
    enTag: 'VANGUARD INFANTRY',
    desc: '头戴金圈笠形铁兜，身披轻装札甲执长矛冲锋，渡过楚河后可左右横扫协同破敌。',
  },
};
