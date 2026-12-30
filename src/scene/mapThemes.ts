export type MapId =
  | 'autumn_frontier'
  | 'spring_valley'
  | 'winter_fortress'
  | 'volcanic_citadel'
  | 'imperial_altar';

export interface MapThemeConfig {
  id: MapId;
  name: string;
  subtitle: string;
  badge: string;
  description: string;
  unlockCostCoins: number;
  unlockCampaignStage?: number; // Unlocked free upon beating this campaign stage
  // Sky dome & Horizon Fog
  skyZenith: string;
  skyHorizon: string;
  skyBottom: string;
  fogColor: string;
  fogDensity: number;
  celestialType: 'sun' | 'moon' | 'blood_moon';
  celestialColor: string;
  showStars: boolean;
  cloudColor: string;
  cloudOpacity: number;
  // Lighting
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  // Weather particles
  particleColorA: string;
  particleColorB: string;
  particleMode: 'leaf' | 'petal' | 'snow' | 'ember' | 'starlight';
  // Archipelago distant island palette
  archipelagoRock: string;
  archipelagoTop: string;
  // Base mesa material overrides
  showDefaultTrees: boolean;
  showDefaultWatchtowers: boolean;
  isLavaRiver: boolean;
  materials: {
    Mat_BoardTop: string;
    Mat_BoardGroove: string;
    Mat_GrassRim: string;
    Mat_CliffRock: string;
    Mat_CliffRockDark: string;
    Mat_WaterDeep: string;
    Mat_WaterSurface: string;
    Mat_WaterFoam: string;
    Mat_Wood: string;
    Mat_WoodDark: string;
    Mat_StoneProp: string;
    Mat_FoliagePrimary: string;
    Mat_FoliageSecondary: string;
    Mat_PineFoliage: string;
    Mat_BushFoliage: string;
  };
}

export const MAP_THEMES: Record<MapId, MapThemeConfig> = {
  autumn_frontier: {
    id: 'autumn_frontier',
    name: '塞外秋风 · 广武原',
    subtitle: '木构哨塔 · 塞外秋林 · 碧水峡谷',
    badge: '默认沙盘',
    description: '经典楚汉广武对峙古战场，暖金砂岩台面配折面碧青楚河、木构哨塔与金秋塞外枫杉。',
    unlockCostCoins: 0,
    skyZenith: '#182c3b',
    skyHorizon: '#3c5a6e',
    skyBottom: '#233542',
    fogColor: '#2d4657',
    fogDensity: 0.0115,
    celestialType: 'sun',
    celestialColor: '#ffe09e',
    showStars: false,
    cloudColor: '#d8cbb8',
    cloudOpacity: 0.42,
    sunColor: '#ffe7bf',
    sunIntensity: 3.05,
    hemiSky: '#7aa5c4',
    hemiGround: '#3d5566',
    hemiIntensity: 1.25,
    rimColor: '#5c8cb0',
    rimIntensity: 0.75,
    particleColorA: '#eba834',
    particleColorB: '#d96234',
    particleMode: 'leaf',
    archipelagoRock: '#635952',
    archipelagoTop: '#c48d3f',
    showDefaultTrees: true,
    showDefaultWatchtowers: true,
    isLavaRiver: false,
    materials: {
      Mat_BoardTop: '#dda974',
      Mat_BoardGroove: '#663d22',
      Mat_GrassRim: '#de9c40',
      Mat_CliffRock: '#857364',
      Mat_CliffRockDark: '#635852',
      Mat_WaterDeep: '#186b7a',
      Mat_WaterSurface: '#56cbd0',
      Mat_WaterFoam: '#e4faf7',
      Mat_Wood: '#a36f41',
      Mat_WoodDark: '#613e23',
      Mat_StoneProp: '#7f8380',
      Mat_FoliagePrimary: '#eba934',
      Mat_FoliageSecondary: '#dc6335',
      Mat_PineFoliage: '#ce7d2e',
      Mat_BushFoliage: '#a68b35',
    },
  },

  spring_valley: {
    id: 'spring_valley',
    name: '桃溪春晓 · 汉中道',
    subtitle: '飞檐汉阙 · 临水古亭 · 落樱碧溪',
    badge: '战役第2章 / 军械库',
    description: '汉军拜将兴兵之地，河岸矗立飞檐汉阙石坊与临水古凉亭，粉樱盛放，春水如翡翠流淌。',
    unlockCostCoins: 300,
    unlockCampaignStage: 2,
    skyZenith: '#1e465e',
    skyHorizon: '#568ba3',
    skyBottom: '#244d5c',
    fogColor: '#3f7085',
    fogDensity: 0.0108,
    celestialType: 'sun',
    celestialColor: '#fff4cc',
    showStars: false,
    cloudColor: '#f5f9fc',
    cloudOpacity: 0.58,
    sunColor: '#fff3db',
    sunIntensity: 3.1,
    hemiSky: '#98cae6',
    hemiGround: '#46695e',
    hemiIntensity: 1.32,
    rimColor: '#7ec2db',
    rimIntensity: 0.72,
    particleColorA: '#ffaec4',
    particleColorB: '#ffe3ec',
    particleMode: 'petal',
    archipelagoRock: '#6e7370',
    archipelagoTop: '#6ca851',
    showDefaultTrees: true,
    showDefaultWatchtowers: false, // Replaced by 3D Han Stone Gate & Waterside Pavilion!
    isLavaRiver: false,
    materials: {
      Mat_BoardTop: '#e6be91',
      Mat_BoardGroove: '#6e472b',
      Mat_GrassRim: '#74b054',
      Mat_CliffRock: '#84827c',
      Mat_CliffRockDark: '#61605d',
      Mat_WaterDeep: '#167b87',
      Mat_WaterSurface: '#5adbd6',
      Mat_WaterFoam: '#ebfffd',
      Mat_Wood: '#a67449',
      Mat_WoodDark: '#664329',
      Mat_StoneProp: '#8b918f',
      Mat_FoliagePrimary: '#f593ae',
      Mat_FoliageSecondary: '#f7b5c8',
      Mat_PineFoliage: '#4f964e',
      Mat_BushFoliage: '#6ab054',
    },
  },

  winter_fortress: {
    id: 'winter_fortress',
    name: '冰河铁塞 · 巨鹿原',
    subtitle: '灰岩敌楼 · 战地拒马 · 凛冬浮冰',
    badge: '战役第4章 / 军械库',
    description: '破釜沉舟与背水一战的凛冬关塞，两岸筑有灰岩烽火敌楼与木拒马桩，寒江浮冰漂流。',
    unlockCostCoins: 450,
    unlockCampaignStage: 4,
    skyZenith: '#18293b',
    skyHorizon: '#496885',
    skyBottom: '#20354a',
    fogColor: '#36506b',
    fogDensity: 0.0118,
    celestialType: 'sun',
    celestialColor: '#e6f4ff',
    showStars: false,
    cloudColor: '#d4e4f2',
    cloudOpacity: 0.48,
    sunColor: '#eef6ff',
    sunIntensity: 2.88,
    hemiSky: '#a3c9eb',
    hemiGround: '#3d536b',
    hemiIntensity: 1.38,
    rimColor: '#84b8e8',
    rimIntensity: 0.85,
    particleColorA: '#ffffff',
    particleColorB: '#cfe8ff',
    particleMode: 'snow',
    archipelagoRock: '#576473',
    archipelagoTop: '#dce8f2',
    showDefaultTrees: true,
    showDefaultWatchtowers: false, // Replaced by 3D Stone Beacon Bastions & Spiked Barricades!
    isLavaRiver: false,
    materials: {
      Mat_BoardTop: '#cfc0ae',
      Mat_BoardGroove: '#524237',
      Mat_GrassRim: '#e1ecf5',
      Mat_CliffRock: '#6b7885',
      Mat_CliffRockDark: '#4c5763',
      Mat_WaterDeep: '#225975',
      Mat_WaterSurface: '#88d7f0',
      Mat_WaterFoam: '#f5fbff',
      Mat_Wood: '#876246',
      Mat_WoodDark: '#4f3726',
      Mat_StoneProp: '#9aa8b5',
      Mat_FoliagePrimary: '#deebf7',
      Mat_FoliageSecondary: '#a3bdd1',
      Mat_PineFoliage: '#4c736e',
      Mat_BushFoliage: '#bccfe0',
    },
  },

  volcanic_citadel: {
    id: 'volcanic_citadel',
    name: '赤壁熔岩 · 彭城墟',
    subtitle: '熔岩火河 · 巨剑残碑 · 赤晶焦土',
    badge: '战役第6章 / 军械库',
    description: '铁血鏖战后的黑曜焦土，楚河化作滚烫赤红岩浆峡谷，四周斜插巨型断剑残碑与发光赤晶簇。',
    unlockCostCoins: 650,
    unlockCampaignStage: 6,
    skyZenith: '#1a0d11',
    skyHorizon: '#4f2018',
    skyBottom: '#26100d',
    fogColor: '#361713',
    fogDensity: 0.0118,
    celestialType: 'blood_moon',
    celestialColor: '#ff6e38',
    showStars: true,
    cloudColor: '#59332c',
    cloudOpacity: 0.40,
    sunColor: '#ffd0a6',
    sunIntensity: 2.55,
    hemiSky: '#995c4d',
    hemiGround: '#2e1a17',
    hemiIntensity: 1.18,
    rimColor: '#ff6a26',
    rimIntensity: 1.05,
    particleColorA: '#ff7b24',
    particleColorB: '#ffd059',
    particleMode: 'ember',
    archipelagoRock: '#332b2d',
    archipelagoTop: '#4a3632',
    showDefaultTrees: false, // Replaced by Giant Broken War-Swords, Basalt Pillars & Glowing Lava Crystals!
    showDefaultWatchtowers: false,
    isLavaRiver: true,
    materials: {
      Mat_BoardTop: '#7a6960',
      Mat_BoardGroove: '#e07a38',
      Mat_GrassRim: '#4a3a37',
      Mat_CliffRock: '#3d3638',
      Mat_CliffRockDark: '#292426',
      Mat_WaterDeep: '#991f08',
      Mat_WaterSurface: '#ff5e14',
      Mat_WaterFoam: '#ffcf54',
      Mat_Wood: '#614233',
      Mat_WoodDark: '#36231b',
      Mat_StoneProp: '#4a4346',
      Mat_FoliagePrimary: '#8c3b24',
      Mat_FoliageSecondary: '#b84a27',
      Mat_PineFoliage: '#59342b',
      Mat_BushFoliage: '#6e3826',
    },
  },

  imperial_altar: {
    id: 'imperial_altar',
    name: '星夜皇城 · 垓下坛',
    subtitle: '汉玉祭坛 · 盘龙宫灯 · 皓月星穹',
    badge: '终章解锁 / 尊享沙盘',
    description: '定鼎天下的皇家汉白玉决战祭坛，描金棋格配星辉御河，四角矗立描金华表宫灯柱与皇家战鼓。',
    unlockCostCoins: 900,
    unlockCampaignStage: 8,
    skyZenith: '#0b1524',
    skyHorizon: '#203857',
    skyBottom: '#101e33',
    fogColor: '#172942',
    fogDensity: 0.0105,
    celestialType: 'moon',
    celestialColor: '#fff6d6',
    showStars: true,
    cloudColor: '#3a5475',
    cloudOpacity: 0.36,
    sunColor: '#d9e8ff',
    sunIntensity: 2.35,
    hemiSky: '#698fc2',
    hemiGround: '#243247',
    hemiIntensity: 1.25,
    rimColor: '#ffba52',
    rimIntensity: 0.92,
    particleColorA: '#ffe18c',
    particleColorB: '#9ecbff',
    particleMode: 'starlight',
    archipelagoRock: '#374659',
    archipelagoTop: '#586e8a',
    showDefaultTrees: false, // Replaced by Imperial Huabiao Lantern Pillars, Royal Drums & Golden Braziers!
    showDefaultWatchtowers: false,
    isLavaRiver: false,
    materials: {
      Mat_BoardTop: '#cfc9be',
      Mat_BoardGroove: '#b5893d',
      Mat_GrassRim: '#4a5d73',
      Mat_CliffRock: '#465466',
      Mat_CliffRockDark: '#2f3a47',
      Mat_WaterDeep: '#103b5c',
      Mat_WaterSurface: '#3da8d6',
      Mat_WaterFoam: '#c8f0ff',
      Mat_Wood: '#8c2b24',
      Mat_WoodDark: '#4f1815',
      Mat_StoneProp: '#8e99a6',
      Mat_FoliagePrimary: '#d9a848',
      Mat_FoliageSecondary: '#b8372e',
      Mat_PineFoliage: '#35576e',
      Mat_BushFoliage: '#4a6e82',
    },
  },
};

export const MAP_ORDER: MapId[] = [
  'autumn_frontier',
  'spring_valley',
  'winter_fortress',
  'volcanic_citadel',
  'imperial_altar',
];
