import { MapId } from '../scene/mapThemes';

export type ArmySkinId =
  | 'classic_crimson'
  | 'imperial_gold'
  | 'jade_bronze'
  | 'amethyst_frost';

export type VfxSkinId = 'inferno_cannon' | 'thunder_arc' | 'jade_dragon';

export interface ArmySkinDef {
  id: ArmySkinId;
  name: string;
  badge: string;
  desc: string;
  costCoins: number;
  costJade: number;
  redMain: string;
  redDark: string;
  redGold: string;
  redMetalness: number;
  blackMain: string;
  blackDark: string;
  blackGold: string;
  blackMetalness: number;
}

export interface VfxSkinDef {
  id: VfxSkinId;
  name: string;
  badge: string;
  desc: string;
  costCoins: number;
  costJade: number;
  coreColor: number;
  emissiveColor: number;
  arcColor: number;
  smokeTint: number;
  slashRed: number;
  slashBlack: number;
}

export const ARMY_SKINS: Record<ArmySkinId, ArmySkinDef> = {
  classic_crimson: {
    id: 'classic_crimson',
    name: '赤焰玄甲 · 经典战铠',
    badge: '初始装备',
    desc: '经典汉军朱红大漆札甲配楚军玄铁描金重铠，硬朗冷兵器战场本色。',
    costCoins: 0,
    costJade: 0,
    redMain: '#be2b25',
    redDark: '#6e1715',
    redGold: '#e3b04b',
    redMetalness: 0.08,
    blackMain: '#252c36',
    blackDark: '#161a21',
    blackGold: '#dba644',
    blackMetalness: 0.18,
  },
  imperial_gold: {
    id: 'imperial_gold',
    name: '黄金龙鳞 · 禁军御甲',
    badge: '传说涂装',
    desc: '高金属度鎏金皇室禁卫重铠 vs 曜石黑金霸王甲，阳光下折射璀璨金芒。',
    costCoins: 500,
    costJade: 0,
    redMain: '#d99826',
    redDark: '#8c241b',
    redGold: '#fff0a6',
    redMetalness: 0.62,
    blackMain: '#1b1824',
    blackDark: '#0e0c14',
    blackGold: '#f0b942',
    blackMetalness: 0.48,
  },
  jade_bronze: {
    id: 'jade_bronze',
    name: '苍玉青铜 · 先秦古军',
    badge: '史诗涂装',
    desc: '温润朱砂古铜红军 vs 殷商碧玉绿松石青铜甲，浓厚青铜器礼乐质感。',
    costCoins: 420,
    costJade: 0,
    redMain: '#b5492a',
    redDark: '#612515',
    redGold: '#7fd4b6',
    redMetalness: 0.32,
    blackMain: '#1f544e',
    blackDark: '#123330',
    blackGold: '#d6a856',
    blackMetalness: 0.35,
  },
  amethyst_frost: {
    id: 'amethyst_frost',
    name: '紫微寒霜 · 星穹铁骑',
    badge: '典藏玉璧',
    desc: '绯红流火神将甲 vs 寒霜秘银幽冥紫金铠，星夜祭坛与雪塞绝配。',
    costCoins: 0,
    costJade: 60,
    redMain: '#c9224e',
    redDark: '#691029',
    redGold: '#ffcf70',
    redMetalness: 0.28,
    blackMain: '#38466e',
    blackDark: '#1e2742',
    blackGold: '#b8e2ff',
    blackMetalness: 0.44,
  },
};

export const VFX_SKINS: Record<VfxSkinId, VfxSkinDef> = {
  inferno_cannon: {
    id: 'inferno_cannon',
    name: '烈焰神威 · 炽火重炮',
    badge: '初始特效',
    desc: '经典高抛炽热橙金弹道与多面体星芒烈焰爆裂。',
    costCoins: 0,
    costJade: 0,
    coreColor: 0xfff2a1,
    emissiveColor: 0xff7b14,
    arcColor: 0xffa62b,
    smokeTint: 0xc7cdd4,
    slashRed: 0xff5926,
    slashBlack: 0x5cb8ff,
  },
  thunder_arc: {
    id: 'thunder_arc',
    name: '九天紫电 · 雷霆轰击',
    badge: '史诗特效',
    desc: '炮弹化作狂暴紫蓝雷霆电弧划破长空，落点炸开电浆晶簇！',
    costCoins: 380,
    costJade: 0,
    coreColor: 0xe8d9ff,
    emissiveColor: 0x8c3bff,
    arcColor: 0xb16eff,
    smokeTint: 0xaeb8db,
    slashRed: 0xd066ff,
    slashBlack: 0x54e8ff,
  },
  jade_dragon: {
    id: 'jade_dragon',
    name: '苍龙翠焰 · 灵火破阵',
    badge: '典藏玉璧',
    desc: '上古青龙翡翠灵火弹道，爆开碧绿龙息星芒与青烟。',
    costCoins: 0,
    costJade: 45,
    coreColor: 0xd6ffea,
    emissiveColor: 0x16d97b,
    arcColor: 0x38f29b,
    smokeTint: 0xb4dbd0,
    slashRed: 0x2eff9d,
    slashBlack: 0x47ffd1,
  },
};

export interface RankTier {
  title: string;
  minElo: number;
  icon: string;
}

export const RANK_TIERS: RankTier[] = [
  { title: '百夫长', minElo: 0, icon: '铜' },
  { title: '虎贲校尉', minElo: 1080, icon: '铁' },
  { title: '镇军都尉', minElo: 1180, icon: '银' },
  { title: '平虏偏将军', minElo: 1300, icon: '金' },
  { title: '骠骑大将军', minElo: 1450, icon: '玉' },
  { title: '兵马大元帅', minElo: 1620, icon: '帅' },
  { title: '楚汉霸主', minElo: 1800, icon: '皇' },
];

export function getRankByElo(elo: number): { current: RankTier; next: RankTier | null } {
  let cur = RANK_TIERS[0];
  let next: RankTier | null = null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (elo >= RANK_TIERS[i].minElo) {
      cur = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] || null;
    }
  }
  return { current: cur, next };
}

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  rewardCoins: number;
  rewardJade: number;
  check: (p: PlayerProfileData) => boolean;
}

export interface PlayerProfileData {
  coins: number;
  jade: number;
  elo: number;
  totalWins: number;
  totalMatches: number;
  cannonKills: number;
  cavalryKills: number;
  unlockedMaps: MapId[];
  unlockedArmySkins: ArmySkinId[];
  unlockedVfxSkins: VfxSkinId[];
  equippedArmySkin: ArmySkinId;
  equippedVfxSkin: VfxSkinId;
  selectedMap: MapId;
  campaignStars: Record<string, number>; // stageId -> 1..3
  solvedPuzzles: Record<string, boolean>; // puzzleId -> true
  claimedAchievements: Record<string, boolean>;
  vipAllUnlocked: boolean; // 1-click commercial showcase unlock switch
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  highQualityPost: boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_win',
    title: '初露锋芒',
    desc: '在任意模式赢得第 1 场胜利',
    rewardCoins: 150,
    rewardJade: 15,
    check: (p) => p.totalWins >= 1,
  },
  {
    id: 'cannon_hunter',
    title: '隔山神炮',
    desc: '累计使用「炮」隔子轰杀 3 名敌军',
    rewardCoins: 200,
    rewardJade: 20,
    check: (p) => p.cannonKills >= 3,
  },
  {
    id: 'cavalry_storm',
    title: '铁骑踏河',
    desc: '累计使用「馬」斩获 3 名敌军',
    rewardCoins: 180,
    rewardJade: 15,
    check: (p) => p.cavalryKills >= 3,
  },
  {
    id: 'campaign_ch2',
    title: '明修栈道',
    desc: '通关楚汉战役第二章「暗度陈仓」',
    rewardCoins: 220,
    rewardJade: 20,
    check: (p) => (p.campaignStars['camp_2'] || 0) >= 1,
  },
  {
    id: 'campaign_stars_9',
    title: '百战名将',
    desc: '楚汉战役累计获得 9 颗星章 (★)',
    rewardCoins: 350,
    rewardJade: 30,
    check: (p) => Object.values(p.campaignStars).reduce((a, b) => a + b, 0) >= 9,
  },
  {
    id: 'campaign_boss',
    title: '定鼎天下',
    desc: '击败第八章垓下霸王项羽通关全部战役',
    rewardCoins: 600,
    rewardJade: 50,
    check: (p) => (p.campaignStars['camp_8'] || 0) >= 1,
  },
  {
    id: 'puzzle_3',
    title: '奇门破阵',
    desc: '成功破解至少 3 关千古残局',
    rewardCoins: 240,
    rewardJade: 25,
    check: (p) => Object.keys(p.solvedPuzzles).length >= 3,
  },
  {
    id: 'puzzle_all',
    title: '国手棋圣',
    desc: '破解全部 6 关千古名局残局',
    rewardCoins: 500,
    rewardJade: 45,
    check: (p) => Object.keys(p.solvedPuzzles).length >= 6,
  },
  {
    id: 'rank_duwei',
    title: '晋爵都尉',
    desc: '天梯战力积分达到 1180（镇军都尉）',
    rewardCoins: 260,
    rewardJade: 25,
    check: (p) => p.elo >= 1180,
  },
  {
    id: 'collector',
    title: '三军仪仗',
    desc: '拥有至少 2 套军团甲胄涂装或特效包',
    rewardCoins: 200,
    rewardJade: 20,
    check: (p) => p.unlockedArmySkins.length + p.unlockedVfxSkins.length >= 3,
  },
];

const SAVE_KEY = 'chuhan_tactics_commercial_profile_v1';

function createDefaultProfile(): PlayerProfileData {
  return {
    coins: 460, // Generous starter treasury so players can immediately test Armory unlocks too!
    jade: 50,
    elo: 1050,
    totalWins: 0,
    totalMatches: 0,
    cannonKills: 0,
    cavalryKills: 0,
    unlockedMaps: ['autumn_frontier'],
    unlockedArmySkins: ['classic_crimson'],
    unlockedVfxSkins: ['inferno_cannon'],
    equippedArmySkin: 'classic_crimson',
    equippedVfxSkin: 'inferno_cannon',
    selectedMap: 'autumn_frontier',
    campaignStars: {},
    solvedPuzzles: {},
    claimedAchievements: {},
    vipAllUnlocked: false,
    bgmEnabled: true,
    sfxEnabled: true,
    highQualityPost: true,
  };
}

export class ProgressionManager {
  public data: PlayerProfileData;

  constructor() {
    this.data = this.load();
  }

  private load(): PlayerProfileData {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return createDefaultProfile();
      return { ...createDefaultProfile(), ...JSON.parse(raw) };
    } catch {
      return createDefaultProfile();
    }
  }

  public save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  public resetProfile(): void {
    this.data = createDefaultProfile();
    this.save();
  }

  public isMapUnlocked(id: MapId): boolean {
    return this.data.vipAllUnlocked || this.data.unlockedMaps.includes(id);
  }

  public isArmySkinUnlocked(id: ArmySkinId): boolean {
    return this.data.vipAllUnlocked || this.data.unlockedArmySkins.includes(id);
  }

  public isVfxSkinUnlocked(id: VfxSkinId): boolean {
    return this.data.vipAllUnlocked || this.data.unlockedVfxSkins.includes(id);
  }

  public unlockMapWithCoins(id: MapId, cost: number): boolean {
    if (this.isMapUnlocked(id)) return true;
    if (this.data.coins < cost) return false;
    this.data.coins -= cost;
    this.data.unlockedMaps.push(id);
    this.save();
    return true;
  }

  public grantMapFree(id: MapId): boolean {
    if (this.data.unlockedMaps.includes(id)) return false;
    this.data.unlockedMaps.push(id);
    this.save();
    return true;
  }

  public buyArmySkin(id: ArmySkinId): boolean {
    if (this.isArmySkinUnlocked(id)) return true;
    const def = ARMY_SKINS[id];
    if (this.data.coins < def.costCoins || this.data.jade < def.costJade) return false;
    this.data.coins -= def.costCoins;
    this.data.jade -= def.costJade;
    this.data.unlockedArmySkins.push(id);
    this.data.equippedArmySkin = id;
    this.save();
    return true;
  }

  public buyVfxSkin(id: VfxSkinId): boolean {
    if (this.isVfxSkinUnlocked(id)) return true;
    const def = VFX_SKINS[id];
    if (this.data.coins < def.costCoins || this.data.jade < def.costJade) return false;
    this.data.coins -= def.costCoins;
    this.data.jade -= def.costJade;
    this.data.unlockedVfxSkins.push(id);
    this.data.equippedVfxSkin = id;
    this.save();
    return true;
  }

  public getTotalStars(): number {
    return Object.values(this.data.campaignStars).reduce((a, b) => a + b, 0);
  }

  public getUnclaimedAchievementCount(): number {
    return ACHIEVEMENTS.filter(
      (a) => !this.data.claimedAchievements[a.id] && a.check(this.data)
    ).length;
  }

  public claimAchievement(id: string): { coins: number; jade: number } | null {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def || this.data.claimedAchievements[id] || !def.check(this.data)) return null;
    this.data.claimedAchievements[id] = true;
    this.data.coins += def.rewardCoins;
    this.data.jade += def.rewardJade;
    this.save();
    return { coins: def.rewardCoins, jade: def.rewardJade };
  }
}
