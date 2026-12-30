import './styles.css';
import * as THREE from 'three';

import { SoundEngine } from './audio/soundEngine';
import { boardToWorld, PIECE_LABELS, UNIT_LORE } from './game/constants';
import {
  CAMPAIGN_STAGES,
  CampaignStage,
  ENDGAME_PUZZLES,
  EndgamePuzzle,
} from './game/levels';
import {
  ACHIEVEMENTS,
  ARMY_SKINS,
  getRankByElo,
  ProgressionManager,
  VFX_SKINS,
} from './game/progression';
import {
  CameraPreset,
  Coord,
  Faction,
  Piece,
  PieceType,
  XiangqiMove,
} from './game/types';
import {
  evaluateStaticAdvantageRed,
  findGeneral,
  XiangqiGame,
} from './game/xiangqiEngine';
import { DioramaScene } from './scene/dioramaScene';
import { MAP_ORDER, MAP_THEMES, MapId } from './scene/mapThemes';

type SessionKind = 'hub' | 'campaign' | 'puzzle' | 'ranked' | 'pve' | 'pvp' | 'ava';

const svgIco = (name: string, extraClass = ''): string =>
  `<svg class="ui-ico ${extraClass}"><use href="#ico-${name}" /></svg>`;

const MAP_SHORT_NAMES: Record<MapId, string> = {
  autumn_frontier: '秋塞',
  spring_valley: '春溪',
  winter_fortress: '冰塞',
  volcanic_citadel: '熔岩',
  imperial_altar: '皇坛',
};

const LOADING_PROVERBS = [
  '兵法云：「夫未战而庙算胜者，得算多也；以正合，以奇胜。」',
  '兵法云：「其疾如风，其徐如林，侵掠如火，不动如山。」',
  '兵法云：「善出奇者，无穷如天地，不竭如江河。」',
];

class CommercialXiangqiProduct {
  public readonly game = new XiangqiGame();
  public readonly progression = new ProgressionManager();
  public readonly sound = new SoundEngine();
  public readonly diorama: DioramaScene;
  private readonly aiWorker: Worker;

  public sessionKind: SessionKind = 'hub';
  public activeCampaign: CampaignStage | null = null;
  public activePuzzle: EndgamePuzzle | null = null;

  private playerSide: Faction = 'red';
  private difficulty: 1 | 2 | 3 = 2;

  private skirmishType: 'ranked' | 'pve' | 'pvp' | 'ava' = 'ranked';
  private skirmishSide: Faction = 'red';
  private skirmishDiff: 1 | 2 | 3 = 2;
  private skirmishSelectedMap: MapId = 'autumn_frontier';
  private armoryActiveTab: 'skins' | 'vfx' | 'maps' = 'skins';

  private selectedCoord: Coord | null = null;
  private currentLegalMoves: XiangqiMove[] = [];
  private isBusyAnimating = false;
  private aiReqCounter = 0;
  private pendingHintReqId = -1;
  private activeAiTurnReqId = -1;
  private avaTimer: number | null = null;
  private introToastTimer: number | null = null;
  private perfTimer: number | null = null;

  private inspectorFaction: Faction = 'red';
  private inspectorType: PieceType = 'general';

  constructor() {
    const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
    this.diorama = new DioramaScene(canvas);
    this.aiWorker = new Worker(new URL('./game/ai.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.sound.bgmEnabled = this.progression.data.bgmEnabled;
    this.sound.sfxEnabled = this.progression.data.sfxEnabled;

    this.bindWorker();
    this.bindUI();
    this.diorama.onCellClicked = (coord) => this.handleBoardClick(coord);
  }

  public async boot(): Promise<void> {
    const statusEl = document.getElementById('loading-status')!;
    const pctEl = document.getElementById('loading-pct')!;
    const proverbEl = document.getElementById('loading-proverb')!;
    const barFill = document.getElementById('loading-bar-fill')!;
    const overlay = document.getElementById('loading-overlay')!;

    await this.diorama.loadAssets((msg, pct) => {
      statusEl.textContent = msg;
      pctEl.textContent = `${pct}%`;
      barFill.style.width = `${pct}%`;
      const pIdx = pct < 40 ? 0 : pct < 80 ? 1 : 2;
      proverbEl.textContent = LOADING_PROVERBS[pIdx];
    });

    // Apply saved cosmetics, map & graphics settings
    this.diorama.setHighQualityPost(this.progression.data.highQualityPost);
    this.diorama.setArmySkin(this.progression.data.equippedArmySkin);
    this.diorama.setVfxSkin(this.progression.data.equippedVfxSkin);
    this.diorama.applyMap(this.progression.data.selectedMap);

    this.diorama.syncPieces(this.game.pieces);
    this.enterTitleHub();
    this.diorama.startLoop();

    setTimeout(() => {
      overlay.classList.add('fade-out');
      setTimeout(() => overlay.classList.add('hidden'), 520);
    }, 220);
  }

  // =========================================================
  // NAVIGATION: TITLE HUB <-> BATTLE MODES
  // =========================================================

  public enterTitleHub(): void {
    this.cancelPendingAi();
    this.isBusyAnimating = false;
    this.sessionKind = 'hub';
    this.activeCampaign = null;
    this.activePuzzle = null;
    this.clearSelection();
    this.diorama.vfx.showLastMove(null, null);
    this.diorama.vfx.showCheckAlert(null);
    this.diorama.vfx.showHintMove(null);

    if (this.diorama.isInspecting) {
      this.diorama.closeUnitInspector();
    }

    this.closeAllModals();
    document.getElementById('battle-hud')!.classList.add('hidden');
    document.getElementById('battle-center-status')!.classList.add('hidden');
    document.getElementById('btn-home-hub')!.classList.add('hidden');
    document.getElementById('hub-screen')!.classList.remove('hidden');

    this.game.reset();
    this.diorama.applyMap(this.progression.data.selectedMap);
    this.diorama.syncPieces(this.game.pieces);
    this.diorama.enterTitleHubCamera();

    this.refreshGlobalEconomyBar();
    this.refreshHubCards();
  }

  public startCampaignStage(stage: CampaignStage): void {
    this.sound.unlockAndStartBgm();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'campaign';
    this.activeCampaign = stage;
    this.activePuzzle = null;
    this.playerSide = 'red';
    this.difficulty = stage.aiDifficulty;

    this.diorama.applyMap(stage.mapId);
    this.game.loadCustomPieces(stage.buildPieces(), 'red');
    this.launchBattleView(
      stage.title,
      '楚汉战役 · 剧情关',
      `${stage.bossTitle} · ${stage.bossName}`,
      stage.bossQuote
    );
  }

  public startEndgamePuzzle(puzzle: EndgamePuzzle): void {
    this.sound.unlockAndStartBgm();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'puzzle';
    this.activePuzzle = puzzle;
    this.activeCampaign = null;
    this.playerSide = 'red';
    this.difficulty = 3;

    this.diorama.applyMap(puzzle.mapId);
    this.game.loadCustomPieces(puzzle.buildPieces(), 'red');
    this.launchBattleView(
      puzzle.title,
      `千古残局 · ${puzzle.tacticTag}`,
      puzzle.title,
      puzzle.poemHint
    );
  }

  public startSkirmishMatch(
    kind: 'ranked' | 'pve' | 'pvp' | 'ava',
    side: Faction,
    diff: 1 | 2 | 3,
    mapId: MapId
  ): void {
    this.sound.unlockAndStartBgm();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = kind;
    this.activeCampaign = null;
    this.activePuzzle = null;
    this.playerSide = side;
    this.difficulty = diff;

    this.progression.data.selectedMap = mapId;
    this.progression.save();

    this.diorama.applyMap(mapId);
    this.game.reset();

    const labelMap = {
      ranked: '天梯排位赛',
      pve: '自由人机演武',
      pvp: '双人同屏博弈',
      ava: '双 AI 观战演武',
    };
    this.launchBattleView(
      `${labelMap[kind]} · ${MAP_THEMES[mapId].name.split(' · ')[0]}`,
      labelMap[kind]
    );
  }

  private launchBattleView(
    stageLabel: string,
    modeHeader: string,
    toastTitle?: string,
    toastQuote?: string
  ): void {
    this.isBusyAnimating = false;
    this.clearSelection();
    this.diorama.vfx.showLastMove(null, null);
    this.diorama.vfx.showCheckAlert(null);
    this.diorama.vfx.showHintMove(null);

    document.getElementById('hub-screen')!.classList.add('hidden');
    document.getElementById('battle-hud')!.classList.remove('hidden');
    document.getElementById('battle-center-status')!.classList.remove('hidden');
    document.getElementById('btn-home-hub')!.classList.remove('hidden');

    document.getElementById('battle-stage-label')!.textContent = stageLabel;
    document.getElementById('battle-mode-title')!.textContent = `军机处 · ${modeHeader}`;

    this.populateBattleMapPills();
    this.diorama.syncPieces(this.game.pieces);
    this.diorama.setCameraPreset(this.playerSide === 'black' ? 'black' : 'diorama');
    this.syncCamButtons(this.playerSide === 'black' ? 'black' : 'diorama');

    if (toastTitle && toastQuote) {
      this.showBossIntroToast(modeHeader, toastTitle, toastQuote);
    }

    this.refreshBattleHud();
    this.scheduleAiIfNeeded();
  }

  private showBossIntroToast(tag: string, title: string, quote: string): void {
    const el = document.getElementById('boss-intro-toast')!;
    document.getElementById('boss-intro-tag')!.textContent = tag;
    document.getElementById('boss-intro-title')!.textContent = title;
    document.getElementById('boss-intro-quote')!.textContent = quote;
    el.classList.remove('hidden');

    if (this.introToastTimer !== null) clearTimeout(this.introToastTimer);
    this.introToastTimer = window.setTimeout(() => {
      el.classList.add('hidden');
    }, 3800);
  }

  // =========================================================
  // CORE GAMEPLAY & AI WORKER
  // =========================================================

  private bindWorker(): void {
    this.aiWorker.onmessage = (ev: MessageEvent<{ reqId: number; move: XiangqiMove | null }>) => {
      const { reqId, move } = ev.data;
      if (reqId === this.pendingHintReqId) {
        this.pendingHintReqId = -1;
        if (move && !this.isBusyAnimating) {
          this.diorama.vfx.showHintMove(move);
          const [wx, , wz] = boardToWorld(move.from.file, move.from.rank);
          this.spawnFloatingCallout(
            new THREE.Vector3(wx, 1.45, wz),
            `锦囊：${PIECE_LABELS[move.faction][move.pieceType]} → (${move.to.file + 1},${
              move.to.rank + 1
            })`
          );
        }
        return;
      }

      if (reqId === this.activeAiTurnReqId) {
        this.activeAiTurnReqId = -1;
        if (move) {
          this.executeMove(move);
        }
      }
    };
  }

  private isHumanTurn(): boolean {
    if (this.sessionKind === 'hub') return false;
    if (this.sessionKind === 'pvp') return true;
    if (this.sessionKind === 'ava') return false;
    return this.game.turn === this.playerSide;
  }

  private handleBoardClick(coord: Coord): void {
    this.sound.unlockAndStartBgm();
    if (this.sessionKind === 'hub' || this.isBusyAnimating) return;
    if (this.game.getOutcome().finished) return;
    if (!this.isHumanTurn()) return;

    this.diorama.vfx.showHintMove(null);

    if (this.selectedCoord) {
      const chosen = this.currentLegalMoves.find(
        (m) => m.to.file === coord.file && m.to.rank === coord.rank
      );
      if (chosen) {
        this.clearSelection();
        this.executeMove(chosen);
        return;
      }
    }

    const clickedPiece = this.game.getPieceAt(coord.file, coord.rank);
    if (clickedPiece && clickedPiece.faction === this.game.turn) {
      this.sound.playSelect();
      this.selectedCoord = coord;
      this.currentLegalMoves = this.game.getLegalMovesFor(coord.file, coord.rank);
      this.diorama.vfx.showSelectionAndLegalMoves(coord, this.currentLegalMoves);
    } else {
      this.clearSelection();
    }
  }

  private clearSelection(): void {
    this.selectedCoord = null;
    this.currentLegalMoves = [];
    this.diorama.vfx.showSelectionAndLegalMoves(null, []);
  }

  private async executeMove(rawMove: XiangqiMove): Promise<void> {
    if (this.isBusyAnimating) return;
    this.isBusyAnimating = true;
    this.clearSelection();
    this.diorama.vfx.showHintMove(null);

    const finalized = this.game.makeMove(rawMove);
    this.diorama.vfx.showLastMove(finalized.from, finalized.to);

    if (
      finalized.captured &&
      this.sessionKind !== 'ava' &&
      finalized.faction === this.playerSide
    ) {
      if (finalized.pieceType === 'cannon' && finalized.screenCoord) {
        this.progression.data.cannonKills += 1;
      } else if (finalized.pieceType === 'horse') {
        this.progression.data.cavalryKills += 1;
      }
      this.progression.save();
    }

    await this.diorama.animateMove(finalized, {
      onStepSound: (isHorse) => this.sound.playStep(isHorse),
      onCannonFireSound: () => this.sound.playCannonFire(),
      onCannonHitSound: () => this.sound.playCannonExplosion(),
      onMeleeHitSound: () => this.sound.playMeleeClash(),
      onCallout: (pos, text) => this.spawnFloatingCallout(pos, text),
    });

    this.isBusyAnimating = false;
    this.refreshBattleHud();
    this.refreshGlobalEconomyBar();

    const outcome = this.game.getOutcome();
    if (outcome.finished) {
      this.settleFinishedMatch(outcome.winner, outcome.reason);
      return;
    }

    if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      const redMovesUsed = this.game.history.filter((h) => h.move.faction === 'red').length;
      if (this.game.turn === 'red' && redMovesUsed >= this.activePuzzle.maxPlayerMoves) {
        this.settleFinishedMatch(
          'black',
          `步数耗尽（限 ${this.activePuzzle.maxPlayerMoves} 步破阵）`
        );
        return;
      }
    }

    if (this.game.isCurrentTurnInCheck()) {
      this.sound.playCheckHorn();
      const genCoord = findGeneral(this.game.grid, this.game.turn);
      this.diorama.vfx.showCheckAlert(genCoord);
      if (genCoord) {
        const [gx, , gz] = boardToWorld(genCoord.file, genCoord.rank);
        this.spawnFloatingCallout(new THREE.Vector3(gx, 1.55, gz), '將軍！护驾！');
      }
    } else {
      this.diorama.vfx.showCheckAlert(null);
    }

    this.scheduleAiIfNeeded();
  }

  private settleFinishedMatch(winner: Faction | 'draw' | null, reason: string): void {
    const pData = this.progression.data;
    pData.totalMatches += 1;

    const playerWon =
      this.sessionKind === 'pvp'
        ? winner === 'red'
        : this.sessionKind === 'ava'
        ? true
        : winner === this.playerSide;

    const rewardTags: string[] = [];
    let earnedStars = 0;
    let objChecklistHtml = '';
    let nextStageAction: (() => void) | null = null;

    if (playerWon && this.sessionKind !== 'ava') {
      this.sound.playVictoryFanfare();
      pData.totalWins += 1;
    }

    if (this.sessionKind === 'campaign' && this.activeCampaign) {
      const st = this.activeCampaign;
      if (winner === 'red') {
        const plies = this.game.history.length;
        const redLost = this.game.history.filter(
          (h) => h.move.captured && h.move.captured.faction === 'red'
        ).length;

        const c1 = true;
        const c2 = plies <= st.star2MaxPlies;
        const c3 = redLost <= st.star3MaxRedLost;
        earnedStars = 1 + (c2 ? 1 : 0) + (c3 ? 1 : 0);

        const prevStars = pData.campaignStars[st.id] || 0;
        const isFirstClear = prevStars === 0;
        if (earnedStars > prevStars) {
          pData.campaignStars[st.id] = earnedStars;
        }

        const coinGain = isFirstClear ? st.rewardCoins : Math.round(st.rewardCoins * 0.35);
        const jadeGain = isFirstClear
          ? st.rewardJade
          : Math.max(2, Math.round(st.rewardJade * 0.25));
        pData.coins += coinGain;
        pData.jade += jadeGain;
        rewardTags.push(
          `${svgIco('coin')} +${coinGain} 虎符铜钱`,
          `${svgIco('jade')} +${jadeGain} 战功玉璧`
        );

        if (st.unlocksMap && this.progression.grantMapFree(st.unlocksMap)) {
          rewardTags.push(
            `${svgIco('map')} 解锁新沙盘：${MAP_THEMES[st.unlocksMap].name.split(' · ')[0]}`
          );
        }

        objChecklistHtml = `
          <div>${c1 ? '◆ [达成]' : '◇ [未达]'} ★ ${st.starDescriptions[0]}</div>
          <div>${c2 ? '◆ [达成]' : '◇ [未达]'} ★ ${st.starDescriptions[1]} (当前 ${Math.ceil(
          plies / 2
        )} 回合)</div>
          <div>${c3 ? '◆ [达成]' : '◇ [未达]'} ★ ${st.starDescriptions[2]} (阵亡 ${redLost} 子)</div>
        `;

        const nextIdx = CAMPAIGN_STAGES.findIndex((c) => c.id === st.id) + 1;
        if (nextIdx < CAMPAIGN_STAGES.length) {
          const nextSt = CAMPAIGN_STAGES[nextIdx];
          nextStageAction = () => this.startCampaignStage(nextSt);
        }
      }
    } else if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      const pz = this.activePuzzle;
      if (winner === 'red') {
        earnedStars = 3;
        const firstSolve = !pData.solvedPuzzles[pz.id];
        pData.solvedPuzzles[pz.id] = true;

        const coinGain = firstSolve ? pz.rewardCoins : 45;
        const jadeGain = firstSolve ? pz.rewardJade : 4;
        pData.coins += coinGain;
        pData.jade += jadeGain;
        rewardTags.push(
          `${svgIco('coin')} +${coinGain} 虎符铜钱`,
          `${svgIco('jade')} +${jadeGain} 战功玉璧`
        );

        const nextIdx = ENDGAME_PUZZLES.findIndex((x) => x.id === pz.id) + 1;
        if (nextIdx < ENDGAME_PUZZLES.length) {
          const nextPz = ENDGAME_PUZZLES[nextIdx];
          nextStageAction = () => this.startEndgamePuzzle(nextPz);
        }
      }
    } else if (this.sessionKind === 'ranked') {
      if (winner === this.playerSide) {
        const eloGain = this.difficulty === 1 ? 18 : this.difficulty === 2 ? 28 : 45;
        const coinGain = this.difficulty === 1 ? 100 : this.difficulty === 2 ? 160 : 260;
        pData.elo += eloGain;
        pData.coins += coinGain;
        pData.jade += 8;
        rewardTags.push(
          `${svgIco('crown')} 统帅战力 +${eloGain} (${pData.elo})`,
          `${svgIco('coin')} +${coinGain} 铜钱`,
          `${svgIco('jade')} +8 玉璧`
        );
      } else if (winner !== 'draw') {
        const eloLoss = 14;
        pData.elo = Math.max(900, pData.elo - eloLoss);
        pData.coins += 30;
        rewardTags.push(
          `统帅战力 -${eloLoss} (${pData.elo})`,
          `${svgIco('coin')} +30 抚恤铜钱`
        );
      }
    } else if (this.sessionKind === 'pve' && winner === this.playerSide) {
      pData.coins += 80;
      rewardTags.push(`${svgIco('coin')} +80 演武赏金`);
    }

    this.progression.save();
    this.refreshGlobalEconomyBar();

    const modal = document.getElementById('gameover-modal')!;
    const seal = document.getElementById('gameover-seal')!;
    const title = document.getElementById('gameover-title')!;
    const sub = document.getElementById('gameover-subtitle')!;
    const starsEl = document.getElementById('settlement-stars')!;
    const objEl = document.getElementById('settlement-objectives')!;
    const rewEl = document.getElementById('settlement-rewards')!;
    const btnNext = document.getElementById('btn-next-stage')!;

    if (this.sessionKind === 'pvp') {
      seal.textContent = winner === 'red' ? '帥' : '將';
      title.textContent = winner === 'red' ? '汉红军团获胜！' : '楚黑军团获胜！';
    } else if (winner === 'draw') {
      seal.textContent = '和';
      title.textContent = '鸣金收兵 · 握手言和';
    } else if (playerWon) {
      seal.textContent = '凱';
      title.textContent = '大获全胜 · 凯旋而归！';
    } else {
      seal.textContent = '敗';
      title.textContent = '胜败乃兵家常事';
    }
    sub.textContent = reason;

    if (earnedStars > 0) {
      starsEl.classList.remove('hidden');
      starsEl.querySelectorAll('.star-icon').forEach((el, idx) => {
        el.classList.toggle('earned', idx < earnedStars);
      });
    } else {
      starsEl.classList.add('hidden');
    }

    if (objChecklistHtml) {
      objEl.innerHTML = objChecklistHtml;
      objEl.classList.remove('hidden');
    } else {
      objEl.classList.add('hidden');
    }

    rewEl.innerHTML = rewardTags.map((t) => `<span class="reward-pill">${t}</span>`).join('');

    if (nextStageAction) {
      btnNext.classList.remove('hidden');
      btnNext.onclick = () => {
        modal.classList.add('hidden');
        nextStageAction!();
      };
    } else {
      btnNext.classList.add('hidden');
    }

    modal.classList.remove('hidden');
  }

  public async triggerCannonShowcaseBattle(): Promise<void> {
    this.sound.unlockAndStartBgm();
    if (this.isBusyAnimating) return;
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'pve';
    this.activeCampaign = null;
    this.activePuzzle = null;
    this.playerSide = 'red';
    this.difficulty = 2;

    const custom: Piece[] = [
      { id: 'r_gen', type: 'general', faction: 'red', file: 4, rank: 0 },
      { id: 'r_adv1', type: 'advisor', faction: 'red', file: 3, rank: 0 },
      { id: 'r_adv2', type: 'advisor', faction: 'red', file: 5, rank: 1 },
      { id: 'r_ele1', type: 'elephant', faction: 'red', file: 2, rank: 0 },
      { id: 'r_ele2', type: 'elephant', faction: 'red', file: 6, rank: 2 },
      { id: 'r_hor1', type: 'horse', faction: 'red', file: 2, rank: 2 },
      { id: 'r_hor2', type: 'horse', faction: 'red', file: 7, rank: 2 },
      { id: 'r_cha1', type: 'chariot', faction: 'red', file: 0, rank: 1 },
      { id: 'r_cha2', type: 'chariot', faction: 'red', file: 8, rank: 0 },
      { id: 'r_can1', type: 'cannon', faction: 'red', file: 4, rank: 2 },
      { id: 'r_can2', type: 'cannon', faction: 'red', file: 1, rank: 2 },
      { id: 'r_sol1', type: 'soldier', faction: 'red', file: 0, rank: 3 },
      { id: 'r_sol2', type: 'soldier', faction: 'red', file: 4, rank: 4 },
      { id: 'r_sol3', type: 'soldier', faction: 'red', file: 6, rank: 3 },
      { id: 'r_sol4', type: 'soldier', faction: 'red', file: 8, rank: 3 },

      { id: 'b_gen', type: 'general', faction: 'black', file: 4, rank: 9 },
      { id: 'b_adv1', type: 'advisor', faction: 'black', file: 3, rank: 9 },
      { id: 'b_adv2', type: 'advisor', faction: 'black', file: 5, rank: 8 },
      { id: 'b_ele1', type: 'elephant', faction: 'black', file: 2, rank: 9 },
      { id: 'b_ele2', type: 'elephant', faction: 'black', file: 6, rank: 7 },
      { id: 'b_hor1', type: 'horse', faction: 'black', file: 2, rank: 7 },
      { id: 'b_hor2', type: 'horse', faction: 'black', file: 6, rank: 6 },
      { id: 'b_cha1', type: 'chariot', faction: 'black', file: 1, rank: 9 },
      { id: 'b_cha2', type: 'chariot', faction: 'black', file: 8, rank: 8 },
      { id: 'b_can1', type: 'cannon', faction: 'black', file: 1, rank: 7 },
      { id: 'b_can2', type: 'cannon', faction: 'black', file: 7, rank: 7 },
      { id: 'b_sol1', type: 'soldier', faction: 'black', file: 0, rank: 6 },
      { id: 'b_sol2', type: 'soldier', faction: 'black', file: 4, rank: 6 },
      { id: 'b_sol3', type: 'soldier', faction: 'black', file: 8, rank: 6 },
    ];

    this.game.loadCustomPieces(custom, 'red');
    this.launchBattleView('重炮演武 · 楚河实战', '隔山重炮演武');

    const cannonMoves = this.game.getLegalMovesFor(4, 2);
    const strikeMove = cannonMoves.find((m) => m.to.file === 4 && m.to.rank === 6);
    if (strikeMove) {
      await new Promise((r) => setTimeout(r, 260));
      await this.executeMove(strikeMove);
    }
  }

  private scheduleAiIfNeeded(): void {
    if (this.avaTimer !== null) {
      clearTimeout(this.avaTimer);
      this.avaTimer = null;
    }
    if (this.sessionKind === 'hub' || this.isBusyAnimating || this.game.getOutcome().finished) {
      return;
    }
    if (this.isHumanTurn()) return;

    const delay = this.sessionKind === 'ava' ? 420 : 250;
    this.avaTimer = window.setTimeout(() => {
      if (this.isBusyAnimating || this.game.getOutcome().finished || this.isHumanTurn()) return;
      const reqId = ++this.aiReqCounter;
      this.activeAiTurnReqId = reqId;
      this.aiWorker.postMessage({
        reqId,
        pieces: this.game.pieces,
        faction: this.game.turn,
        difficulty: this.difficulty,
      });
    }, delay);
  }

  private restartCurrentBattle(): void {
    if (this.isBusyAnimating) return;
    document.getElementById('gameover-modal')!.classList.add('hidden');

    if (this.sessionKind === 'campaign' && this.activeCampaign) {
      this.startCampaignStage(this.activeCampaign);
    } else if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      this.startEndgamePuzzle(this.activePuzzle);
    } else if (
      this.sessionKind === 'ranked' ||
      this.sessionKind === 'pve' ||
      this.sessionKind === 'pvp' ||
      this.sessionKind === 'ava'
    ) {
      this.startSkirmishMatch(
        this.sessionKind,
        this.playerSide,
        this.difficulty,
        this.diorama.currentMap
      );
    }
  }

  private handleUndo(): void {
    if (this.isBusyAnimating || this.game.history.length === 0) return;
    this.cancelPendingAi();
    document.getElementById('gameover-modal')!.classList.add('hidden');

    if (
      this.sessionKind !== 'pvp' &&
      this.game.turn === this.playerSide &&
      this.game.history.length >= 2
    ) {
      this.game.undo();
      this.game.undo();
    } else {
      this.game.undo();
    }

    this.clearSelection();
    const prev = this.game.history[this.game.history.length - 1]?.move;
    this.diorama.vfx.showLastMove(prev?.from ?? null, prev?.to ?? null);
    this.diorama.vfx.showHintMove(null);
    this.diorama.vfx.showCheckAlert(
      this.game.isCurrentTurnInCheck() ? findGeneral(this.game.grid, this.game.turn) : null
    );
    this.diorama.syncPieces(this.game.pieces);
    this.refreshBattleHud();
  }

  private requestHint(): void {
    if (this.isBusyAnimating || !this.isHumanTurn() || this.game.getOutcome().finished) return;
    const reqId = ++this.aiReqCounter;
    this.pendingHintReqId = reqId;
    this.aiWorker.postMessage({
      reqId,
      pieces: this.game.pieces,
      faction: this.game.turn,
      difficulty: 3,
    });
  }

  private cancelPendingAi(): void {
    this.activeAiTurnReqId = -1;
    this.pendingHintReqId = -1;
    if (this.avaTimer !== null) {
      clearTimeout(this.avaTimer);
      this.avaTimer = null;
    }
  }

  // =========================================================
  // COMMERCIAL GAME UI RENDERERS
  // =========================================================

  private refreshGlobalEconomyBar(): void {
    const p = this.progression.data;
    const rank = getRankByElo(p.elo).current;

    document.getElementById('hud-rank-icon')!.textContent = rank.icon;
    document.getElementById('hud-rank-title')!.textContent = rank.title;
    document.getElementById('hud-rank-elo')!.textContent = `${p.elo}`;
    document.getElementById('hud-stars')!.textContent = `${this.progression.getTotalStars()}/24`;
    document.getElementById('hud-coins')!.textContent = `${p.coins}`;
    document.getElementById('hud-jade')!.textContent = `${p.jade}`;

    const unclaimed = this.progression.getUnclaimedAchievementCount();
    document.getElementById('ach-dot')!.classList.toggle('hidden', unclaimed === 0);
  }

  private refreshHubCards(): void {
    const p = this.progression.data;
    const clearedCamp = Object.values(p.campaignStars).filter((s) => s >= 1).length;
    document.getElementById(
      'hub-camp-prog'
    )!.textContent = `进度：${clearedCamp} / 8 章 · ★ ${this.progression.getTotalStars()} / 24`;

    const solvedPuz = Object.keys(p.solvedPuzzles).length;
    document.getElementById('hub-puz-prog')!.textContent = `已破：${solvedPuz} / 6 局`;

    const rank = getRankByElo(p.elo).current;
    document.getElementById('hub-rank-prog')!.textContent = `当前军衔：${rank.title} (${p.elo})`;

    const skinName = ARMY_SKINS[p.equippedArmySkin].name.split(' · ')[0];
    const vfxName = VFX_SKINS[p.equippedVfxSkin].name.split(' · ')[0];
    document.getElementById('hub-skin-prog')!.textContent = `装备：${skinName} · ${vfxName}`;

    // Render Hub Quick 3D Panorama Switcher Pills
    const mapPills = document.getElementById('hub-map-pills')!;
    mapPills.innerHTML = '';
    for (const mId of MAP_ORDER) {
      const btn = document.createElement('button');
      btn.textContent = MAP_SHORT_NAMES[mId];
      btn.className = this.diorama.currentMap === mId ? 'active' : '';
      btn.title = MAP_THEMES[mId].name;
      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        this.diorama.applyMap(mId);
        if (this.progression.isMapUnlocked(mId)) {
          this.progression.data.selectedMap = mId;
          this.progression.save();
        }
        this.refreshHubCards();
      });
      mapPills.appendChild(btn);
    }
  }

  private renderCampaignModal(): void {
    const grid = document.getElementById('campaign-grid')!;
    grid.innerHTML = '';

    for (const st of CAMPAIGN_STAGES) {
      const stars = this.progression.data.campaignStars[st.id] || 0;
      const starHtml = [1, 2, 3]
        .map((n) => `<span class="${stars >= n ? 'lit' : ''}">★</span>`)
        .join('');
      const mapName = MAP_THEMES[st.mapId].name.split(' · ')[0];
      const unlockHtml = st.unlocksMap
        ? `${svgIco('map')} 通关解锁「${MAP_THEMES[st.unlocksMap].name.split(' · ')[0]}」`
        : `${svgIco('coin')} +${st.rewardCoins} · ${svgIco('jade')} +${st.rewardJade}`;

      const card = document.createElement('div');
      card.className = 'stage-card';
      card.innerHTML = `
        <div>
          <div class="stage-card-top">
            <span class="map-chip">战场：${mapName}</span>
            <div class="star-row">${starHtml}</div>
          </div>
          <h3>${st.title}</h3>
          <p>${st.subtitle} · 守将：<strong>${st.bossName}</strong></p>
          <p class="stage-quote">${st.bossQuote}</p>
        </div>
        <div class="stage-card-foot">
          <span class="reward-hint">${unlockHtml}</span>
          <button class="hud-btn primary-btn">${svgIco('swords')}<span>出征</span></button>
        </div>
      `;
      card.querySelector('button')!.addEventListener('click', () => {
        this.sound.playUiClick();
        this.startCampaignStage(st);
      });
      grid.appendChild(card);
    }
  }

  private renderPuzzleModal(): void {
    const grid = document.getElementById('puzzle-grid')!;
    grid.innerHTML = '';

    for (const pz of ENDGAME_PUZZLES) {
      const solved = Boolean(this.progression.data.solvedPuzzles[pz.id]);
      const card = document.createElement('div');
      card.className = 'stage-card';
      card.innerHTML = `
        <div>
          <div class="stage-card-top">
            <span class="map-chip">${pz.tacticTag} · 限 ${pz.maxPlayerMoves} 步</span>
            <span class="reward-hint">${solved ? '◆ 已破阵' : '◇ 待破阵'}</span>
          </div>
          <h3>${pz.title}</h3>
          <p class="stage-quote">${pz.poemHint}</p>
        </div>
        <div class="stage-card-foot">
          <span class="reward-hint">首破：${svgIco('coin')} +${pz.rewardCoins} · ${svgIco(
        'jade'
      )} +${pz.rewardJade}</span>
          <button class="hud-btn primary-btn">${svgIco('scroll')}<span>破阵</span></button>
        </div>
      `;
      card.querySelector('button')!.addEventListener('click', () => {
        this.sound.playUiClick();
        this.startEndgamePuzzle(pz);
      });
      grid.appendChild(card);
    }
  }

  private renderSkirmishMapList(): void {
    const list = document.getElementById('skirmish-map-list')!;
    list.innerHTML = '';
    if (!this.progression.isMapUnlocked(this.skirmishSelectedMap)) {
      this.skirmishSelectedMap = 'autumn_frontier';
    }

    for (const mId of MAP_ORDER) {
      const cfg = MAP_THEMES[mId];
      const unlocked = this.progression.isMapUnlocked(mId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `map-select-item ${this.skirmishSelectedMap === mId ? 'active' : ''} ${
        unlocked ? '' : 'locked'
      }`;
      btn.innerHTML = `
        <strong>${unlocked ? svgIco('map') : svgIco('lock')} ${cfg.name}</strong>
        <span>${unlocked ? cfg.subtitle : `战役第 ${cfg.unlockCampaignStage} 章或军械库解锁`}</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        this.diorama.applyMap(mId);
        if (unlocked) {
          this.skirmishSelectedMap = mId;
          this.renderSkirmishMapList();
        }
      });
      list.appendChild(btn);
    }
  }

  private renderArmoryContent(): void {
    const container = document.getElementById('armory-content')!;
    container.innerHTML = '';
    (document.getElementById('toggle-vip-unlock') as HTMLInputElement).checked =
      this.progression.data.vipAllUnlocked;

    if (this.armoryActiveTab === 'skins') {
      for (const skin of Object.values(ARMY_SKINS)) {
        const owned = this.progression.isArmySkinUnlocked(skin.id);
        const equipped = this.progression.data.equippedArmySkin === skin.id;
        const priceHtml =
          skin.costJade > 0
            ? `${svgIco('jade')} ${skin.costJade} 玉璧`
            : `${svgIco('coin')} ${skin.costCoins} 铜钱`;

        const card = document.createElement('div');
        card.className = 'stage-card';
        card.innerHTML = `
          <div>
            <div class="stage-card-top">
              <span class="map-chip">${skin.badge}</span>
              <div class="swatch-bar">
                <span class="swatch-dot" style="background:${skin.redMain}"></span>
                <span class="swatch-dot" style="background:${skin.redGold}"></span>
                <span class="swatch-dot" style="background:${skin.blackMain}"></span>
                <span class="swatch-dot" style="background:${skin.blackGold}"></span>
              </div>
            </div>
            <h3>${skin.name}</h3>
            <p>${skin.desc}</p>
          </div>
          <div class="stage-card-foot">
            <span class="reward-hint">${owned ? '◆ 已收录' : priceHtml}</span>
            <button class="hud-btn ${equipped ? 'active-toggle' : 'primary-btn'}">
              ${equipped ? '已披挂' : owned ? '披挂甲胄' : '铸造解锁'}
            </button>
          </div>
        `;
        card.querySelector('button')!.addEventListener('click', () => {
          if (owned) {
            this.sound.playUiClick();
            this.progression.data.equippedArmySkin = skin.id;
            this.progression.save();
            this.diorama.setArmySkin(skin.id);
          } else if (this.progression.buyArmySkin(skin.id)) {
            this.sound.playCoinReward();
            this.diorama.setArmySkin(skin.id);
          } else {
            alert(
              '虎符铜钱或战功玉璧不足！可通过通关战役、破解残局、领取功勋或开启右上角「典藏全解锁体验」获取。'
            );
            return;
          }
          this.refreshGlobalEconomyBar();
          this.refreshHubCards();
          this.renderArmoryContent();
        });
        container.appendChild(card);
      }
    } else if (this.armoryActiveTab === 'vfx') {
      for (const vfx of Object.values(VFX_SKINS)) {
        const owned = this.progression.isVfxSkinUnlocked(vfx.id);
        const equipped = this.progression.data.equippedVfxSkin === vfx.id;
        const priceHtml =
          vfx.costJade > 0
            ? `${svgIco('jade')} ${vfx.costJade} 玉璧`
            : `${svgIco('coin')} ${vfx.costCoins} 铜钱`;
        const hexArc = `#${vfx.arcColor.toString(16).padStart(6, '0')}`;
        const hexEm = `#${vfx.emissiveColor.toString(16).padStart(6, '0')}`;

        const card = document.createElement('div');
        card.className = 'stage-card';
        card.innerHTML = `
          <div>
            <div class="stage-card-top">
              <span class="map-chip">${vfx.badge}</span>
              <div class="swatch-bar">
                <span class="swatch-dot" style="background:${hexArc}"></span>
                <span class="swatch-dot" style="background:${hexEm}"></span>
              </div>
            </div>
            <h3>${vfx.name}</h3>
            <p>${vfx.desc}</p>
          </div>
          <div class="stage-card-foot">
            <span class="reward-hint">${owned ? '◆ 已收录' : priceHtml}</span>
            <button class="hud-btn ${equipped ? 'active-toggle' : 'primary-btn'}">
              ${equipped ? '已装配' : owned ? '装配特效' : '铸造解锁'}
            </button>
          </div>
        `;
        card.querySelector('button')!.addEventListener('click', () => {
          if (owned) {
            this.sound.playUiClick();
            this.progression.data.equippedVfxSkin = vfx.id;
            this.progression.save();
            this.diorama.setVfxSkin(vfx.id);
          } else if (this.progression.buyVfxSkin(vfx.id)) {
            this.sound.playCoinReward();
            this.diorama.setVfxSkin(vfx.id);
          } else {
            alert('货币不足！可通过战役闯关、领取功勋或开启「典藏全解锁体验」获取。');
            return;
          }
          this.refreshGlobalEconomyBar();
          this.refreshHubCards();
          this.renderArmoryContent();
        });
        container.appendChild(card);
      }
    } else {
      for (const mId of MAP_ORDER) {
        const cfg = MAP_THEMES[mId];
        const owned = this.progression.isMapUnlocked(mId);
        const active = this.diorama.currentMap === mId;

        const card = document.createElement('div');
        card.className = 'stage-card';
        card.innerHTML = `
          <div>
            <div class="stage-card-top">
              <span class="map-chip">${cfg.badge}</span>
              <span class="reward-hint">${
                owned ? '◆ 已解锁' : `${svgIco('coin')} ${cfg.unlockCostCoins}`
              }</span>
            </div>
            <h3>${cfg.name}</h3>
            <p>${cfg.description}</p>
          </div>
          <div class="stage-card-foot">
            <span class="reward-hint">${cfg.subtitle.split(' · ')[0]}</span>
            <button class="hud-btn ${active && owned ? 'active-toggle' : 'primary-btn'}">
              ${
                owned
                  ? active
                    ? '当前沙盘'
                    : '设为驻地沙盘'
                  : `${svgIco('coin')} ${cfg.unlockCostCoins} 解锁`
              }
            </button>
          </div>
        `;
        card.querySelector('button')!.addEventListener('click', () => {
          this.diorama.applyMap(mId);
          if (owned) {
            this.sound.playUiClick();
            this.progression.data.selectedMap = mId;
            this.progression.save();
          } else if (this.progression.unlockMapWithCoins(mId, cfg.unlockCostCoins)) {
            this.sound.playCoinReward();
            this.progression.data.selectedMap = mId;
            this.progression.save();
          } else {
            alert(
              `铜钱不足（需 ${cfg.unlockCostCoins} 铜钱）！推进楚汉战役第 ${cfg.unlockCampaignStage} 章可免费解锁该沙盘，也可开启右上角「典藏全解锁体验」。`
            );
            return;
          }
          this.refreshGlobalEconomyBar();
          this.refreshHubCards();
          this.populateBattleMapPills();
          this.renderArmoryContent();
        });
        container.appendChild(card);
      }
    }
  }

  private renderAchievementsModal(): void {
    const list = document.getElementById('achievements-list')!;
    list.innerHTML = '';

    for (const ach of ACHIEVEMENTS) {
      const claimed = Boolean(this.progression.data.claimedAchievements[ach.id]);
      const reached = ach.check(this.progression.data);
      const claimable = reached && !claimed;

      const row = document.createElement('div');
      row.className = `ach-row ${claimable ? 'claimable' : ''}`;
      row.innerHTML = `
        <div class="ach-info">
          <h4>${claimed ? '◆' : claimable ? '★' : '◇'} ${ach.title}</h4>
          <p>${ach.desc} · 封赏：${svgIco('coin')} +${ach.rewardCoins} / ${svgIco('jade')} +${
        ach.rewardJade
      }</p>
        </div>
        <div>
          ${
            claimed
              ? '<span class="reward-hint">◆ 已受封</span>'
              : claimable
              ? '<button class="hud-btn primary-btn">受封领赏</button>'
              : '<span class="reward-hint">征战中</span>'
          }
        </div>
      `;
      if (claimable) {
        row.querySelector('button')!.addEventListener('click', () => {
          if (this.progression.claimAchievement(ach.id)) {
            this.sound.playCoinReward();
            this.refreshGlobalEconomyBar();
            this.renderAchievementsModal();
          }
        });
      }
      list.appendChild(row);
    }
  }

  private populateBattleMapPills(): void {
    const container = document.getElementById('battle-map-pills')!;
    container.innerHTML = '';
    for (const mId of MAP_ORDER) {
      const unlocked = this.progression.isMapUnlocked(mId) || this.diorama.currentMap === mId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !unlocked;
      btn.className = this.diorama.currentMap === mId ? 'active' : '';
      btn.textContent = MAP_SHORT_NAMES[mId];
      btn.title = unlocked
        ? MAP_THEMES[mId].name
        : `${MAP_THEMES[mId].name}（战役或军械库解锁）`;
      btn.addEventListener('click', () => {
        if (!unlocked) return;
        this.sound.playUiClick();
        this.diorama.applyMap(mId);
        this.populateBattleMapPills();
        this.refreshBattleHud();
      });
      container.appendChild(btn);
    }
  }

  private refreshBattleHud(): void {
    const turnBanner = document.getElementById('turn-banner')!;
    const turnSealChar = document.getElementById('turn-seal-char')!;
    const turnText = document.getElementById('turn-text')!;
    const checkBadge = document.getElementById('check-badge')!;

    const isRed = this.game.turn === 'red';
    turnBanner.className = `turn-banner ${isRed ? 'red-turn' : 'black-turn'}`;
    turnSealChar.textContent = isRed ? '帥' : '將';
    const aiTag = !this.isHumanTurn() ? ' · 军师推演中' : '';
    turnText.textContent = `${isRed ? '汉红行棋' : '楚黑行棋'}${aiTag}`;
    checkBadge.classList.toggle('hidden', !this.game.isCurrentTurnInCheck());

    const mTitle = document.getElementById('mission-title')!;
    const mDesc = document.getElementById('mission-desc')!;
    const plies = this.game.history.length;

    if (this.sessionKind === 'campaign' && this.activeCampaign) {
      const st = this.activeCampaign;
      mTitle.textContent = `三星军令 · 守将：${st.bossName}`;
      mDesc.innerHTML = `★ ${st.starDescriptions[0]}<br/>★ ${st.starDescriptions[1]}<br/>★ ${st.starDescriptions[2]}`;
    } else if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      const pz = this.activePuzzle;
      const used = this.game.history.filter((h) => h.move.faction === 'red').length;
      mTitle.textContent = `${pz.tacticTag} · 剩余步数：${Math.max(
        0,
        pz.maxPlayerMoves - used
      )} 步`;
      mDesc.textContent = pz.poemHint;
    } else if (this.sessionKind === 'ranked') {
      const rank = getRankByElo(this.progression.data.elo);
      mTitle.textContent = `当前军衔：${rank.current.title} (${this.progression.data.elo})`;
      mDesc.textContent = rank.next
        ? `距晋升「${rank.next.title}」还需 ${rank.next.minElo - this.progression.data.elo} 战力积分`
        : '已登顶楚汉至高霸主军衔！';
    } else {
      mTitle.textContent = `全景沙盘：${MAP_THEMES[this.diorama.currentMap].name}`;
      mDesc.textContent = MAP_THEMES[this.diorama.currentMap].subtitle;
    }

    document.getElementById('move-counter')!.textContent = `第 ${Math.floor(plies / 2) + 1} 回合`;

    const adv = evaluateStaticAdvantageRed(this.game.grid);
    const pctRed = Math.max(8, Math.min(92, 50 + adv / 32));
    (document.getElementById('eval-fill-red') as HTMLElement).style.width = `${pctRed.toFixed(1)}%`;
    const evalText = document.getElementById('eval-text')!;
    if (Math.abs(adv) < 35) evalText.textContent = '均势 0.0';
    else if (adv > 0) evalText.textContent = `红优 +${(adv / 100).toFixed(1)}`;
    else evalText.textContent = `黑优 +${(-adv / 100).toFixed(1)}`;

    const redKills: string[] = [];
    const blackKills: string[] = [];
    for (const h of this.game.history) {
      if (h.move.captured) {
        const ch = PIECE_LABELS[h.move.captured.faction][h.move.captured.type];
        if (h.move.faction === 'red') redKills.push(ch);
        else blackKills.push(ch);
      }
    }
    document.getElementById('captured-by-red')!.textContent =
      redKills.length > 0 ? redKills.join(' ') : '—';
    document.getElementById('captured-by-black')!.textContent =
      blackKills.length > 0 ? blackKills.join(' ') : '—';

    const histEl = document.getElementById('move-history')!;
    if (this.game.history.length === 0) {
      histEl.innerHTML =
        '<div class="history-empty">点选己方兵种查看走位，隔子架炮可触发高抛火炮轰击与击飞演出。</div>';
    } else {
      histEl.innerHTML = '';
      this.game.history.forEach((entry, idx) => {
        const row = document.createElement('div');
        row.className = `history-item ${entry.move.faction === 'red' ? 'red-move' : 'black-move'}`;
        const capHtml = entry.move.captured
          ? `<span class="capture-tag">${entry.move.screenCoord ? '炮轰' : '斩将'} ${
              PIECE_LABELS[entry.move.captured.faction][entry.move.captured.type]
            }</span>`
          : '';
        row.innerHTML = `<span>#${idx + 1} ${entry.move.notation || ''}</span>${capHtml}`;
        histEl.appendChild(row);
      });
      histEl.scrollTop = histEl.scrollHeight;
    }
  }

  private refreshPerfTelemetry(): void {
    document.getElementById('perf-fps-val')!.textContent = `${this.diorama.currentFps} FPS`;
    const trisK = (this.diorama.currentTriangles / 1000).toFixed(1);
    document.getElementById(
      'perf-draws-val'
    )!.textContent = `${this.diorama.currentDrawCalls} Calls · ${trisK}k 面`;
  }

  private spawnFloatingCallout(worldPos: THREE.Vector3, text: string): void {
    const layer = document.getElementById('callout-layer')!;
    const screen = this.diorama.worldToScreen(worldPos);
    const el = document.createElement('div');
    el.className = 'battle-callout';
    el.textContent = text;
    el.style.left = `${screen.x}px`;
    el.style.top = `${screen.y}px`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  private closeAllModals(): void {
    if (this.perfTimer !== null) {
      clearInterval(this.perfTimer);
      this.perfTimer = null;
    }
    for (const id of [
      'campaign-modal',
      'puzzle-modal',
      'skirmish-modal',
      'armory-modal',
      'achievements-modal',
      'settings-modal',
      'gameover-modal',
      'inspector-modal',
    ]) {
      document.getElementById(id)!.classList.add('hidden');
    }
  }

  private syncCamButtons(preset: CameraPreset): void {
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === preset);
    });
  }

  private updateInspectorView(): void {
    this.diorama.openUnitInspector(this.inspectorFaction, this.inspectorType);
    const lore = UNIT_LORE[this.inspectorType];
    const title = this.inspectorFaction === 'red' ? lore.titleRed : lore.titleBlack;
    const skinName = ARMY_SKINS[this.progression.data.equippedArmySkin].name.split(' · ')[0];
    document.getElementById('inspector-title')!.textContent = `${title} · [${skinName}]`;
    document.getElementById('inspector-desc')!.textContent = lore.desc;
  }

  private bindUI(): void {
    document.getElementById('btn-home-hub')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.enterTitleHub();
    });

    document.getElementById('card-campaign')!.addEventListener('click', () => {
      this.sound.unlockAndStartBgm();
      this.sound.playUiClick();
      this.renderCampaignModal();
      document.getElementById('campaign-modal')!.classList.remove('hidden');
    });

    document.getElementById('card-puzzles')!.addEventListener('click', () => {
      this.sound.unlockAndStartBgm();
      this.sound.playUiClick();
      this.renderPuzzleModal();
      document.getElementById('puzzle-modal')!.classList.remove('hidden');
    });

    document.getElementById('card-skirmish')!.addEventListener('click', () => {
      this.sound.unlockAndStartBgm();
      this.sound.playUiClick();
      this.skirmishSelectedMap = this.progression.data.selectedMap;
      this.renderSkirmishMapList();
      document.getElementById('skirmish-modal')!.classList.remove('hidden');
    });

    const openArmory = () => {
      this.sound.unlockAndStartBgm();
      this.sound.playUiClick();
      this.renderArmoryContent();
      document.getElementById('armory-modal')!.classList.remove('hidden');
    };
    document.getElementById('card-armory')!.addEventListener('click', openArmory);
    document.getElementById('btn-open-armory-top')!.addEventListener('click', openArmory);

    document.getElementById('btn-hub-cannon-demo')!.addEventListener('click', () => {
      this.triggerCannonShowcaseBattle();
    });

    document.getElementById('btn-open-ach')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.renderAchievementsModal();
      document.getElementById('achievements-modal')!.classList.remove('hidden');
    });

    document.getElementById('btn-open-settings')!.addEventListener('click', () => {
      this.sound.playUiClick();
      (document.getElementById('chk-bgm') as HTMLInputElement).checked =
        this.progression.data.bgmEnabled;
      (document.getElementById('chk-sfx') as HTMLInputElement).checked =
        this.progression.data.sfxEnabled;
      (document.getElementById('chk-hq') as HTMLInputElement).checked =
        this.progression.data.highQualityPost;
      (document.getElementById('chk-killcam') as HTMLInputElement).checked =
        this.diorama.killCamEnabled;
      this.refreshPerfTelemetry();
      if (this.perfTimer !== null) clearInterval(this.perfTimer);
      this.perfTimer = window.setInterval(() => this.refreshPerfTelemetry(), 600);
      document.getElementById('settings-modal')!.classList.remove('hidden');
    });

    document.querySelectorAll<HTMLButtonElement>('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        const targetId = btn.dataset.close!;
        if (targetId === 'settings-modal' && this.perfTimer !== null) {
          clearInterval(this.perfTimer);
          this.perfTimer = null;
        }
        document.getElementById(targetId)!.classList.add('hidden');
      });
    });

    // Game-Style Skirmish Segmented Plaque Selectors
    document
      .querySelectorAll<HTMLButtonElement>('#skirmish-type-group .choice-plaque')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playUiClick();
          document
            .querySelectorAll('#skirmish-type-group .choice-plaque')
            .forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.skirmishType = btn.dataset.val as 'ranked' | 'pve' | 'pvp' | 'ava';
          document
            .getElementById('skirmish-side-row')!
            .classList.toggle('hidden', this.skirmishType === 'pvp' || this.skirmishType === 'ava');
          document
            .getElementById('skirmish-diff-row')!
            .classList.toggle('hidden', this.skirmishType === 'pvp');
        });
      });

    document
      .querySelectorAll<HTMLButtonElement>('#skirmish-side-group .choice-plaque')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playUiClick();
          document
            .querySelectorAll('#skirmish-side-group .choice-plaque')
            .forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.skirmishSide = btn.dataset.val as Faction;
        });
      });

    document
      .querySelectorAll<HTMLButtonElement>('#skirmish-diff-group .choice-plaque')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playUiClick();
          document
            .querySelectorAll('#skirmish-diff-group .choice-plaque')
            .forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.skirmishDiff = Number(btn.dataset.val) as 1 | 2 | 3;
        });
      });

    document.getElementById('btn-start-skirmish')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.startSkirmishMatch(
        this.skirmishType,
        this.skirmishSide,
        this.skirmishDiff,
        this.skirmishSelectedMap
      );
    });

    // Armory Tabs & VIP Full-Unlock Showcase Switch
    document.querySelectorAll<HTMLButtonElement>('.armory-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.sound.playUiClick();
        document.querySelectorAll('.armory-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this.armoryActiveTab = tab.dataset.tab as 'skins' | 'vfx' | 'maps';
        this.renderArmoryContent();
      });
    });

    document.getElementById('toggle-vip-unlock')!.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      this.progression.data.vipAllUnlocked = checked;
      this.progression.save();
      this.sound.playCoinReward();
      this.populateBattleMapPills();
      this.renderArmoryContent();
      this.refreshHubCards();
    });

    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cam as CameraPreset;
        this.syncCamButtons(preset);
        this.diorama.setCameraPreset(preset);
      });
    });

    document
      .getElementById('btn-restart-battle')!
      .addEventListener('click', () => this.restartCurrentBattle());
    document.getElementById('btn-undo')!.addEventListener('click', () => this.handleUndo());
    document.getElementById('btn-hint')!.addEventListener('click', () => this.requestHint());

    const btnKillCam = document.getElementById('btn-killcam')!;
    const killCamLabel = document.getElementById('killcam-label')!;
    btnKillCam.addEventListener('click', () => {
      this.diorama.killCamEnabled = !this.diorama.killCamEnabled;
      killCamLabel.textContent = this.diorama.killCamEnabled ? '特写: 开' : '特写: 关';
      btnKillCam.classList.toggle('active-toggle', this.diorama.killCamEnabled);
    });

    const btnCollapse = document.getElementById('btn-collapse-left')!;
    const leftBody = document.getElementById('left-panel-body')!;
    btnCollapse.addEventListener('click', () => {
      const hidden = leftBody.classList.toggle('hidden');
      btnCollapse.textContent = hidden ? '▸' : '▾';
    });

    // Settings Custom Game Toggle Switches
    document.getElementById('chk-bgm')!.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.progression.data.bgmEnabled = on;
      this.progression.save();
      this.sound.setBgmEnabled(on);
    });

    document.getElementById('chk-sfx')!.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.progression.data.sfxEnabled = on;
      this.progression.save();
      this.sound.sfxEnabled = on;
    });

    document.getElementById('chk-hq')!.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.progression.data.highQualityPost = on;
      this.progression.save();
      this.diorama.setHighQualityPost(on);
    });

    document.getElementById('chk-killcam')!.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.diorama.killCamEnabled = on;
      killCamLabel.textContent = on ? '特写: 开' : '特写: 关';
      btnKillCam.classList.toggle('active-toggle', on);
    });

    document.getElementById('btn-reset-save')!.addEventListener('click', () => {
      this.progression.resetProfile();
      this.diorama.setArmySkin(this.progression.data.equippedArmySkin);
      this.diorama.setVfxSkin(this.progression.data.equippedVfxSkin);
      this.diorama.applyMap(this.progression.data.selectedMap);
      this.enterTitleHub();
    });

    document.getElementById('btn-rematch')!.addEventListener('click', () => {
      this.restartCurrentBattle();
    });
    document.getElementById('btn-settlement-hub')!.addEventListener('click', () => {
      this.enterTitleHub();
    });

    // 360° Unit Inspector
    const inspModal = document.getElementById('inspector-modal')!;
    document.getElementById('btn-inspector')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('hub-screen')!.classList.add('hidden');
      document.getElementById('battle-hud')!.classList.add('hidden');
      inspModal.classList.remove('hidden');
      this.updateInspectorView();
    });

    document.getElementById('btn-close-inspector')!.addEventListener('click', () => {
      this.sound.playUiClick();
      inspModal.classList.add('hidden');
      this.diorama.closeUnitInspector();
      if (this.sessionKind === 'hub') {
        document.getElementById('hub-screen')!.classList.remove('hidden');
      } else {
        document.getElementById('battle-hud')!.classList.remove('hidden');
      }
    });

    document.querySelectorAll<HTMLButtonElement>('.insp-faction-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.insp-faction-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.inspectorFaction = btn.dataset.faction as Faction;
        this.updateInspectorView();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.insp-class-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.insp-class-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.inspectorType = btn.dataset.type as PieceType;
        this.updateInspectorView();
      });
    });
  }
}

const app = new CommercialXiangqiProduct();
(window as unknown as { __xiangqiApp: CommercialXiangqiProduct }).__xiangqiApp = app;
app.boot().catch((err) => {
  console.error('Failed to boot Commercial 3D Tactical Xiangqi:', err);
});
