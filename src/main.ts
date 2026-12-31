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
  PieceType,
  XiangqiMove,
} from './game/types';
import {
  evaluateStaticAdvantageRed,
  findGeneral,
  XiangqiGame,
} from './game/xiangqiEngine';
import { OnlineMatchManager } from './online/onlineMatchManager';
import {
  otherSide,
  resolveEncodedMoveOnGame,
  TACTICAL_EMOTES,
  XiangqiOnlineRound,
} from './online/xiangqiRound';
import { PwaManager } from './pwa/pwaManager';
import { DioramaScene } from './scene/dioramaScene';
import { MAP_ORDER, MAP_THEMES, MapId } from './scene/mapThemes';

type SessionKind =
  | 'hub'
  | 'campaign'
  | 'puzzle'
  | 'ranked'
  | 'pvp'
  | 'online';
type BattleViewMode = 'front' | 'diorama' | 'free';

const relicImg = (name: string, cls = 'inline-3d-ico'): string =>
  `<img src="./art/relics/${name}.webp" alt="" class="${cls}" />`;

const MAP_SHORT_NAMES: Record<MapId, string> = {
  autumn_frontier: '秋塞',
  spring_valley: '春溪',
  winter_fortress: '冰塞',
  volcanic_citadel: '熔岩',
  imperial_altar: '皇坛',
};

const MAP_THUMB_URLS: Record<MapId, string> = {
  autumn_frontier: './art/world_autumn.webp',
  spring_valley: './art/world_spring.webp',
  winter_fortress: './art/world_winter.webp',
  volcanic_citadel: './art/world_volcanic.webp',
  imperial_altar: './art/world_imperial.webp',
};

const COMMANDER_NAMES: Record<1 | 2 | 3, string> = {
  1: '新兵巡尉',
  2: '百战校尉',
  3: '兵仙大帅',
};

const SPLASH_TIPS = [
  '兵法锦囊：隔子架炮可发高抛火弹轰击敌阵，双指捏合旋转可自由俯仰沙盘。',
  '云海联机：创建 8 位房间码即自动随机抽取五境悬岛与天气，与远方好友实时对弈。',
  '离线畅玩：支持安装为桌面或手机主屏独立应用，无网环境亦可畅玩全部单机模式。',
];

class CommercialXiangqiProduct {
  public readonly game = new XiangqiGame();
  public readonly progression = new ProgressionManager();
  public readonly sound = new SoundEngine();
  public readonly diorama: DioramaScene;
  public readonly online: OnlineMatchManager;
  public readonly pwa: PwaManager;
  private readonly aiWorker: Worker;

  public sessionKind: SessionKind = 'hub';
  public activeCampaign: CampaignStage | null = null;
  public activePuzzle: EndgamePuzzle | null = null;

  private playerSide: Faction = 'red';
  private difficulty: 1 | 2 | 3 = 2;
  private battleViewMode: BattleViewMode = 'front';

  private skirmishSide: Faction = 'red';
  private skirmishDiff: 1 | 2 | 3 = 2;
  private armoryActiveTab: 'skins' | 'vfx' | 'maps' = 'skins';

  private selectedCoord: Coord | null = null;
  private currentLegalMoves: XiangqiMove[] = [];
  private isBusyAnimating = false;
  private boardEpoch = 0;
  private aiReqCounter = 0;
  private pendingHintReqId = -1;
  private activeAiTurnReqId = -1;
  private aiTimer: number | null = null;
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

    this.pwa = new PwaManager(() => {
      this.refreshHubCards();
      this.refreshPwaSettingsUi();
    });
    this.pwa.registerServiceWorker();

    this.online = new OnlineMatchManager({
      onPlayUiClick: () => this.sound.playUiClick(),
      onPreviewMap: (mapId) => this.diorama.applyMap(mapId),
      onMatchConnected: (round, isResume) => this.startOnlineMatch(round, isResume),
      onSyncBoard: () => {
        void this.drainOnlineMoves();
      },
      onRoundResetOrUndo: (kind) => this.syncOnlineResetOrUndo(kind),
      onRoundSettled: (winner, reason) => {
        if (!this.isBusyAnimating) {
          this.settleFinishedMatch(winner, reason);
        }
      },
      onStatusChanged: () => {
        if (this.sessionKind === 'online') {
          this.refreshBattleHud();
        }
      },
      onToast: (title, subtitle) => {
        this.showBossIntroToast('云海联机', title, subtitle || '');
      },
      onEmoteReceived: (sender, text) => {
        this.sound.playSelect();
        this.spawnFloatingCallout(
          new THREE.Vector3(0, 1.85, 0),
          `${sender}：「${text}」`
        );
      },
    });

    this.sound.sfxEnabled = this.progression.data.sfxEnabled;

    this.bindWorker();
    this.online.initBindings();
    this.bindUI();
    this.diorama.onCellClicked = (coord) => this.handleBoardClick(coord);
  }

  public async boot(): Promise<void> {
    const statusEl = document.getElementById('loading-status')!;
    const pctEl = document.getElementById('loading-pct')!;
    const barFill = document.getElementById('loading-bar-fill')!;
    const tipEl = document.getElementById('loading-tip')!;
    const overlay = document.getElementById('loading-overlay')!;

    tipEl.textContent = SPLASH_TIPS[Math.floor(Math.random() * SPLASH_TIPS.length)];

    await this.diorama.loadAssets((msg, pct) => {
      statusEl.textContent = msg;
      pctEl.textContent = `${pct}%`;
      barFill.style.width = `${pct}%`;
    });

    this.diorama.setHighQualityPost(this.progression.data.highQualityPost);
    this.diorama.setArmySkin(this.progression.data.equippedArmySkin);
    this.diorama.setVfxSkin(this.progression.data.equippedVfxSkin);
    this.diorama.applyMap(this.progression.data.selectedMap);

    this.diorama.syncPieces(this.game.pieces);
    this.enterTitleHub(true);
    this.diorama.startLoop();

    setTimeout(() => {
      overlay.classList.add('part-clouds');
      setTimeout(() => {
        overlay.classList.add('hidden');
        if (this.pwa.isOnline) {
          this.online.checkInitialEntry();
        }
      }, 760);
    }, 220);
  }

  // =========================================================
  // NAVIGATION: CLEAN 3D DIORAMA HUB <-> MINIMAL BATTLE HUD
  // =========================================================

  public enterTitleHub(isInitialBoot = false): void {
    if (this.sessionKind === 'online') {
      this.online.leaveOnlineMatch();
    }
    this.cancelPendingAi();
    this.boardEpoch++;
    this.diorama.cancelActiveAnimations();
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
    document.getElementById('online-ask-bar')!.classList.add('hidden');
    document.getElementById('btn-online-reconnect')!.classList.add('hidden');
    document.getElementById('btn-battle-menu')!.classList.add('hidden');
    document.getElementById('online-emote-popover')!.classList.add('hidden');
    document.getElementById('battle-hud')!.classList.add('hidden');
    document.getElementById('battle-center-status')!.classList.add('hidden');
    document.querySelectorAll('.hub-only-btn').forEach((el) => el.classList.remove('hidden'));
    document.getElementById('hub-screen')!.classList.remove('hidden');

    this.game.reset();
    this.diorama.applyMap(this.progression.data.selectedMap);
    this.diorama.syncPieces(this.game.pieces);
    this.diorama.enterTitleHubCamera(isInitialBoot);

    this.refreshCurrenciesAndBadges();
    this.refreshHubCards();
  }

  public startCampaignStage(stage: CampaignStage): void {
    this.sound.unlock();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'campaign';
    this.activeCampaign = stage;
    this.activePuzzle = null;
    this.playerSide = 'red';
    this.difficulty = stage.aiDifficulty;

    // Campaign automatically binds its bespoke 3D sky-island & weather!
    this.diorama.applyMap(stage.mapId);
    this.game.loadCustomPieces(stage.buildPieces(), 'red');
    this.launchBattleView(
      stage.title,
      '楚汉战役',
      `${stage.bossTitle} · ${stage.bossName}`,
      stage.bossQuote,
      stage.artUrl
    );
  }

  public startEndgamePuzzle(puzzle: EndgamePuzzle): void {
    this.sound.unlock();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'puzzle';
    this.activePuzzle = puzzle;
    this.activeCampaign = null;
    this.playerSide = 'red';
    this.difficulty = 3;

    // Endgame trial automatically binds its bespoke 3D sky-island & weather!
    this.diorama.applyMap(puzzle.mapId);
    this.game.loadCustomPieces(puzzle.buildPieces(), 'red');
    this.launchBattleView(
      `${puzzle.title} · 限${puzzle.maxPlayerMoves}步`,
      `千古残局 · ${puzzle.tacticTag}`,
      puzzle.title,
      puzzle.poemHint,
      './art/banner_puzzles.webp'
    );
  }

  private pickAutoDuelMap(): MapId {
    const unlocked = MAP_ORDER.filter((m) => this.progression.isMapUnlocked(m));
    if (unlocked.length <= 1) return this.progression.data.selectedMap;
    return unlocked[Math.floor(Math.random() * unlocked.length)];
  }

  public startCommanderDuel(kind: 'ranked' | 'pvp', side: Faction, diff: 1 | 2 | 3): void {
    this.sound.unlock();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = kind;
    this.activeCampaign = null;
    this.activePuzzle = null;
    this.playerSide = side;
    this.difficulty = diff;

    const autoMap = this.pickAutoDuelMap();
    this.diorama.applyMap(autoMap);
    this.game.reset();

    if (kind === 'pvp') {
      this.launchBattleView(
        `同屏双人 · ${MAP_SHORT_NAMES[autoMap]}`,
        '同屏双人对弈'
      );
    } else {
      const cmdName = COMMANDER_NAMES[diff];
      this.launchBattleView(
        `对战 ${cmdName} · ${MAP_SHORT_NAMES[autoMap]}`,
        `演武排位 · ${cmdName}`,
        `敌帅登场 · ${cmdName}`,
        `当前战场：${MAP_THEMES[autoMap].name}（获胜晋升统帅军衔）`,
        MAP_THUMB_URLS[autoMap]
      );
    }
  }

  public startOnlineMatch(round: XiangqiOnlineRound, isResume: boolean): void {
    this.sound.unlock();
    this.cancelPendingAi();
    this.closeAllModals();

    this.sessionKind = 'online';
    this.activeCampaign = null;
    this.activePuzzle = null;
    this.playerSide = round.myFaction;

    this.diorama.applyMap(round.mapId);
    this.game.reset();
    for (const code of round.moves) {
      const legal = resolveEncodedMoveOnGame(this.game, code);
      if (legal) {
        this.game.makeMove(legal);
      }
    }

    const sideText = this.playerSide === 'red' ? '我方执红先行' : '我方执黑后行';
    const mapTitle = MAP_THEMES[round.mapId].name.split(' · ')[0];
    const subQuote = isResume
      ? `已恢复至第 ${this.game.history.length + 1} 手 · ${mapTitle}`
      : `${sideText} · 随机战场「${mapTitle}」`;

    this.launchBattleView(
      `对战 ${this.online.opponentNick} · ${MAP_SHORT_NAMES[round.mapId]}`,
      '好友实时联机',
      `${this.online.myNick} VS ${this.online.opponentNick}`,
      subQuote,
      './art/banner_online.webp'
    );

    const lastMove = this.game.history[this.game.history.length - 1]?.move;
    this.diorama.vfx.showLastMove(lastMove?.from ?? null, lastMove?.to ?? null);
    this.diorama.vfx.showCheckAlert(
      this.game.isCurrentTurnInCheck() ? findGeneral(this.game.grid, this.game.turn) : null
    );
    void this.drainOnlineMoves();
  }

  private syncOnlineResetOrUndo(kind: 'undo' | 'rematch'): void {
    if (this.sessionKind !== 'online' || !this.online.round) return;
    const round = this.online.round;
    document.getElementById('gameover-modal')!.classList.add('hidden');
    this.boardEpoch++;
    this.diorama.cancelActiveAnimations();
    this.isBusyAnimating = false;
    this.clearSelection();

    this.playerSide = round.myFaction;
    this.game.reset();
    for (const code of round.moves) {
      const legal = resolveEncodedMoveOnGame(this.game, code);
      if (legal) {
        this.game.makeMove(legal);
      }
    }

    this.diorama.syncPieces(this.game.pieces);
    const prev = this.game.history[this.game.history.length - 1]?.move;
    this.diorama.vfx.showLastMove(prev?.from ?? null, prev?.to ?? null);
    this.diorama.vfx.showHintMove(null);
    this.diorama.vfx.showCheckAlert(
      this.game.isCurrentTurnInCheck() ? findGeneral(this.game.grid, this.game.turn) : null
    );

    if (kind === 'rematch') {
      const preset: CameraPreset =
        this.playerSide === 'black'
          ? 'black'
          : this.diorama.isPortraitViewport()
            ? 'red'
            : 'diorama';
      this.battleViewMode = preset === 'diorama' ? 'diorama' : 'front';
      this.diorama.configureTouchControls('battle_locked');
      this.diorama.setCameraPreset(preset);
      this.syncCamButtons(preset);
      this.updateBattleCamModeLabel();
    }

    this.refreshBattleHud();
  }

  private async drainOnlineMoves(): Promise<void> {
    if (this.sessionKind !== 'online' || !this.online.round || this.isBusyAnimating) {
      return;
    }
    const round = this.online.round;
    const myEpoch = this.boardEpoch;
    while (
      this.sessionKind === 'online' &&
      this.online.round === round &&
      this.boardEpoch === myEpoch &&
      !this.isBusyAnimating &&
      this.game.history.length < round.moves.length
    ) {
      const nextCode = round.moves[this.game.history.length];
      const resolved = resolveEncodedMoveOnGame(this.game, nextCode);
      if (!resolved) {
        this.online.link?.fail('棋谱校验异常，已断开保护当前局面。');
        return;
      }
      await this.executeMove(resolved);
    }

    if (
      this.sessionKind === 'online' &&
      this.online.round === round &&
      this.boardEpoch === myEpoch &&
      round.finished &&
      this.game.history.length === round.moves.length &&
      document.getElementById('gameover-modal')!.classList.contains('hidden')
    ) {
      this.settleFinishedMatch(round.winner, round.endReason);
    }
  }

  private launchBattleView(
    stageLabel: string,
    modeHeader: string,
    toastTitle?: string,
    toastQuote?: string,
    toastThumbUrl?: string
  ): void {
    this.boardEpoch++;
    this.diorama.cancelActiveAnimations();
    this.isBusyAnimating = false;
    this.clearSelection();
    this.diorama.vfx.showLastMove(null, null);
    this.diorama.vfx.showCheckAlert(null);
    this.diorama.vfx.showHintMove(null);

    document.getElementById('hub-screen')!.classList.add('hidden');
    document.querySelectorAll('.hub-only-btn').forEach((el) => el.classList.add('hidden'));

    const isOnline = this.sessionKind === 'online';
    document.getElementById('online-emote-popover')!.classList.add('hidden');

    // Adapt Bottom-Right 3D Corner Orbs & Pause Command Menu for Online vs Offline
    const hintImg = document.getElementById('img-btn-hint') as HTMLImageElement;
    hintImg.src = isOnline ? './art/relics/relic_emote.webp' : './art/relics/relic_hint.webp';
    document.getElementById('lbl-btn-hint')!.textContent = isOnline ? '军令' : '锦囊';

    document.getElementById('lbl-pause-restart')!.textContent = isOnline
      ? '提议言和'
      : '重新开局';
    document.getElementById('lbl-pause-secondary')!.textContent = isOnline
      ? '投子认负'
      : '微距兵鉴';
    (document.getElementById('img-pause-secondary') as HTMLImageElement).src = isOnline
      ? './art/relics/seal_defeat.webp'
      : './art/relics/relic_armory.webp';

    document.getElementById('battle-hud')!.classList.remove('hidden');
    document.getElementById('battle-center-status')!.classList.remove('hidden');
    document.getElementById('btn-battle-menu')!.classList.remove('hidden');

    document.getElementById('battle-stage-label')!.textContent = stageLabel;
    document.getElementById('battle-mode-title')!.textContent = modeHeader;
    document.getElementById('pause-stage-title')!.textContent = stageLabel;

    this.diorama.syncPieces(this.game.pieces);

    const useFrontTactical =
      this.diorama.isPortraitViewport() || this.playerSide === 'black' || isOnline;
    const initialPreset: CameraPreset = useFrontTactical
      ? this.playerSide === 'black'
        ? 'black'
        : 'red'
      : 'diorama';

    this.battleViewMode = initialPreset === 'diorama' ? 'diorama' : 'front';
    this.diorama.configureTouchControls('battle_locked');
    this.diorama.setCameraPreset(initialPreset);
    this.syncCamButtons(initialPreset);
    this.updateBattleCamModeLabel();

    if (toastTitle && toastQuote) {
      this.showBossIntroToast(modeHeader, toastTitle, toastQuote, toastThumbUrl);
    }

    this.refreshBattleHud();
    this.scheduleAiIfNeeded();
  }

  private cycleBattleCameraMode(): void {
    const frontPreset: CameraPreset = this.playerSide === 'black' ? 'black' : 'red';
    if (this.battleViewMode === 'front') {
      this.battleViewMode = 'diorama';
      this.diorama.configureTouchControls('battle_locked');
      this.diorama.setCameraPreset('diorama');
      this.syncCamButtons('diorama');
    } else if (this.battleViewMode === 'diorama') {
      this.battleViewMode = 'free';
      this.diorama.configureTouchControls('hub_or_free');
    } else {
      this.battleViewMode = 'front';
      this.diorama.configureTouchControls('battle_locked');
      this.diorama.setCameraPreset(frontPreset);
      this.syncCamButtons(frontPreset);
    }
    this.updateBattleCamModeLabel();
  }

  private updateBattleCamModeLabel(): void {
    const lbl = document.getElementById('cam-mode-label')!;
    if (this.battleViewMode === 'front') {
      lbl.textContent = '正向';
    } else if (this.battleViewMode === 'diorama') {
      lbl.textContent = '斜视';
    } else {
      lbl.textContent = '自由';
    }
  }

  private showBossIntroToast(
    tag: string,
    title: string,
    quote: string,
    thumbUrl?: string
  ): void {
    const el = document.getElementById('boss-intro-toast')!;
    const thumb = document.getElementById('boss-intro-thumb') as HTMLImageElement;
    document.getElementById('boss-intro-tag')!.textContent = tag;
    document.getElementById('boss-intro-title')!.textContent = title;
    document.getElementById('boss-intro-quote')!.textContent = quote;

    if (thumbUrl) {
      thumb.src = thumbUrl;
      thumb.classList.remove('hidden');
    } else {
      thumb.classList.add('hidden');
    }
    el.classList.remove('hidden');

    if (this.introToastTimer !== null) clearTimeout(this.introToastTimer);
    this.introToastTimer = window.setTimeout(() => {
      el.classList.add('hidden');
    }, 3400);
  }

  // =========================================================
  // CORE GAMEPLAY, 3D HOVER SELECTION & AI WORKER
  // =========================================================

  private bindWorker(): void {
    this.aiWorker.onmessage = (ev: MessageEvent<{ reqId: number; move: XiangqiMove | null }>) => {
      const { reqId, move } = ev.data;
      if (reqId === this.pendingHintReqId) {
        this.pendingHintReqId = -1;
        if (move && !this.isBusyAnimating && this.sessionKind !== 'online') {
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
        if (move && this.sessionKind !== 'online') {
          void this.executeMove(move);
        }
      }
    };
  }

  private isHumanTurn(): boolean {
    if (this.sessionKind === 'hub') return false;
    if (this.sessionKind === 'online') {
      return Boolean(
        this.online.isAvailable &&
          this.online.round?.myTurn &&
          this.game.turn === this.playerSide &&
          this.game.history.length === this.online.round.moves.length
      );
    }
    if (this.sessionKind === 'pvp') return true;
    return this.game.turn === this.playerSide;
  }

  private handleBoardClick(coord: Coord): void {
    this.sound.unlock();
    if (this.sessionKind === 'hub' || this.isBusyAnimating) return;
    if (this.game.getOutcome().finished) return;
    if (this.sessionKind === 'online' && this.online.round?.finished) return;
    if (!this.isHumanTurn()) return;

    this.diorama.vfx.showHintMove(null);

    if (this.selectedCoord) {
      const chosen = this.currentLegalMoves.find(
        (m) => m.to.file === coord.file && m.to.rank === coord.rank
      );
      if (chosen) {
        this.clearSelection();
        if (this.sessionKind === 'online') {
          this.online.trySendLocalMove(chosen);
        } else {
          void this.executeMove(chosen);
        }
        return;
      }
    }

    const clickedPiece = this.game.getPieceAt(coord.file, coord.rank);
    if (clickedPiece && clickedPiece.faction === this.game.turn) {
      this.sound.playSelect();
      this.selectedCoord = coord;
      this.diorama.selectedBoardCoord = coord;
      this.currentLegalMoves = this.game.getLegalMovesFor(coord.file, coord.rank);
      this.diorama.vfx.showSelectionAndLegalMoves(coord, this.currentLegalMoves);
    } else {
      this.clearSelection();
    }
  }

  private clearSelection(): void {
    this.selectedCoord = null;
    this.diorama.selectedBoardCoord = null;
    this.currentLegalMoves = [];
    this.diorama.vfx.showSelectionAndLegalMoves(null, []);
  }

  private async executeMove(rawMove: XiangqiMove): Promise<void> {
    if (this.isBusyAnimating) return;
    const myEpoch = this.boardEpoch;
    this.isBusyAnimating = true;
    let animFailed = false;
    try {
      this.clearSelection();
      this.diorama.vfx.showHintMove(null);

      const finalized = this.game.makeMove(rawMove);
      this.diorama.vfx.showLastMove(finalized.from, finalized.to);

      if (finalized.captured && finalized.faction === this.playerSide) {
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
    } catch (err) {
      animFailed = true;
      console.error('animateMove failed, reconciling board state:', err);
    } finally {
      if (myEpoch === this.boardEpoch) {
        this.isBusyAnimating = false;
      }
    }

    if (myEpoch !== this.boardEpoch) {
      return;
    }

    if (animFailed || !this.diorama.isSyncedWithPieces(this.game.pieces)) {
      this.diorama.syncPieces(this.game.pieces);
      const prev = this.game.history[this.game.history.length - 1]?.move;
      this.diorama.vfx.showLastMove(prev?.from ?? null, prev?.to ?? null);
    }

    this.refreshBattleHud();
    this.refreshCurrenciesAndBadges();

    if (this.sessionKind === 'online') {
      if (this.game.isCurrentTurnInCheck()) {
        this.sound.playCheckHorn();
        const genCoord = findGeneral(this.game.grid, this.game.turn);
        this.diorama.vfx.showCheckAlert(genCoord);
        if (genCoord) {
          const [gx, , gz] = boardToWorld(genCoord.file, genCoord.rank);
          this.spawnFloatingCallout(new THREE.Vector3(gx, 1.55, gz), '將軍！');
        }
      } else {
        this.diorama.vfx.showCheckAlert(null);
      }

      if (this.online.round && this.game.history.length < this.online.round.moves.length) {
        void this.drainOnlineMoves();
        return;
      }
      if (this.online.round?.finished) {
        this.settleFinishedMatch(this.online.round.winner, this.online.round.endReason);
      }
      return;
    }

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
        this.spawnFloatingCallout(new THREE.Vector3(gx, 1.55, gz), '將軍！');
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
      this.sessionKind === 'pvp' ? winner === 'red' : winner === this.playerSide;

    const rewardTags: string[] = [];
    let earnedStars = 0;
    let objChecklistHtml = '';
    let nextStageAction: (() => void) | null = null;

    if (playerWon) {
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
          `${relicImg('relic_coin')} +${coinGain} 铜钱`,
          `${relicImg('relic_jade')} +${jadeGain} 玉璧`
        );

        if (st.unlocksMap && this.progression.grantMapFree(st.unlocksMap)) {
          rewardTags.push(
            `解锁沙盘「${MAP_THEMES[st.unlocksMap].name.split(' · ')[0]}」`
          );
        }

        objChecklistHtml = `
          <div>${c1 ? '★ 达成' : '☆ 未达'} · ${st.starDescriptions[0]}</div>
          <div>${c2 ? '★ 达成' : '☆ 未达'} · ${st.starDescriptions[1]} (${Math.ceil(
          plies / 2
        )} 回合)</div>
          <div>${c3 ? '★ 达成' : '☆ 未达'} · ${st.starDescriptions[2]} (损 ${redLost} 子)</div>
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
          `${relicImg('relic_coin')} +${coinGain} 铜钱`,
          `${relicImg('relic_jade')} +${jadeGain} 玉璧`
        );

        const nextIdx = ENDGAME_PUZZLES.findIndex((x) => x.id === pz.id) + 1;
        if (nextIdx < ENDGAME_PUZZLES.length) {
          const nextPz = ENDGAME_PUZZLES[nextIdx];
          nextStageAction = () => this.startEndgamePuzzle(nextPz);
        }
      }
    } else if (this.sessionKind === 'online') {
      if (winner === this.playerSide) {
        pData.coins += 180;
        pData.jade += 12;
        rewardTags.push(
          `${relicImg('relic_coin')} +180 铜钱`,
          `${relicImg('relic_jade')} +12 玉璧`
        );
      } else if (winner === 'draw') {
        pData.coins += 90;
        rewardTags.push(`${relicImg('relic_coin')} +90 铜钱`);
      } else {
        pData.coins += 45;
        rewardTags.push(`${relicImg('relic_coin')} +45 铜钱`);
      }
    } else if (this.sessionKind === 'ranked') {
      if (winner === this.playerSide) {
        const eloGain = this.difficulty === 1 ? 18 : this.difficulty === 2 ? 28 : 45;
        const coinGain = this.difficulty === 1 ? 100 : this.difficulty === 2 ? 160 : 260;
        pData.elo += eloGain;
        pData.coins += coinGain;
        pData.jade += 8;
        rewardTags.push(
          `${relicImg('relic_trophy')} 战力 +${eloGain} (${pData.elo})`,
          `${relicImg('relic_coin')} +${coinGain}`,
          `${relicImg('relic_jade')} +8`
        );
      } else if (winner !== 'draw') {
        const eloLoss = 14;
        pData.elo = Math.max(900, pData.elo - eloLoss);
        pData.coins += 30;
        rewardTags.push(`战力 -${eloLoss} (${pData.elo})`, `${relicImg('relic_coin')} +30`);
      }
    }

    this.progression.save();
    this.refreshCurrenciesAndBadges();

    document.getElementById('pause-menu-modal')!.classList.add('hidden');
    const modal = document.getElementById('gameover-modal')!;
    const sealImg = document.getElementById('gameover-3d-seal') as HTMLImageElement;
    const title = document.getElementById('gameover-title')!;
    const sub = document.getElementById('gameover-subtitle')!;
    const starsEl = document.getElementById('settlement-stars')!;
    const objEl = document.getElementById('settlement-objectives')!;
    const rewEl = document.getElementById('settlement-rewards')!;
    const btnNext = document.getElementById('btn-next-stage')!;
    const btnRematch = document.getElementById('btn-rematch')!;

    if (this.sessionKind === 'pvp') {
      sealImg.src =
        winner === 'red' ? './art/relics/token_red.webp' : './art/relics/token_black.webp';
      title.textContent = winner === 'red' ? '红方获胜！' : '黑方获胜！';
    } else if (winner === 'draw') {
      sealImg.src = './art/relics/mode_online.webp';
      title.textContent = '握手言和';
    } else if (playerWon) {
      sealImg.src = './art/relics/seal_victory.webp';
      title.textContent = '大获全胜！';
    } else {
      sealImg.src = './art/relics/seal_defeat.webp';
      title.textContent = '惜败一局';
    }
    sub.textContent = reason;

    btnRematch.textContent =
      this.sessionKind === 'online' ? '邀对手换边再战' : '再战一局';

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
    this.refreshBattleHud();
  }

  private scheduleAiIfNeeded(): void {
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    if (
      this.sessionKind === 'hub' ||
      this.sessionKind === 'online' ||
      this.isBusyAnimating ||
      this.game.getOutcome().finished
    ) {
      return;
    }
    if (this.isHumanTurn()) return;

    this.aiTimer = window.setTimeout(() => {
      if (
        this.sessionKind === 'online' ||
        this.isBusyAnimating ||
        this.game.getOutcome().finished ||
        this.isHumanTurn()
      ) {
        return;
      }
      const reqId = ++this.aiReqCounter;
      this.activeAiTurnReqId = reqId;
      this.aiWorker.postMessage({
        reqId,
        pieces: this.game.pieces,
        faction: this.game.turn,
        difficulty: this.difficulty,
      });
    }, 260);
  }

  private restartOfflineOrProposeOnlineDraw(): void {
    if (this.isBusyAnimating) return;
    document.getElementById('pause-menu-modal')!.classList.add('hidden');

    if (this.sessionKind === 'online') {
      if (!this.online.round || !this.online.isAvailable) return;
      if (!this.online.round.canAsk(this.online.round.side, 'draw')) {
        this.showBossIntroToast('云海联机', '尚不可议和', '双方各落一子后方可提议握手言和。');
        return;
      }
      this.online.requestNegotiation('draw');
      return;
    }

    document.getElementById('gameover-modal')!.classList.add('hidden');
    if (this.sessionKind === 'campaign' && this.activeCampaign) {
      this.startCampaignStage(this.activeCampaign);
    } else if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      this.startEndgamePuzzle(this.activePuzzle);
    } else if (this.sessionKind === 'ranked' || this.sessionKind === 'pvp') {
      this.startCommanderDuel(this.sessionKind, this.playerSide, this.difficulty);
    }
  }

  private handleOnlineRematchClick(): void {
    const round = this.online.round;
    if (!this.online.isAvailable || !round) {
      document.getElementById('gameover-modal')!.classList.add('hidden');
      this.online.openModal();
      return;
    }
    if (
      round.asking &&
      round.asking.by !== round.side &&
      round.asking.kind === 'rematch'
    ) {
      this.online.respondToAsk(true);
      return;
    }
    this.online.requestNegotiation('rematch');
  }

  private handleUndo(): void {
    if (this.isBusyAnimating) return;

    if (this.sessionKind === 'online') {
      if (!this.online.round || !this.online.isAvailable) return;
      if (!this.online.round.canAsk(this.online.round.side, 'undo')) {
        this.showBossIntroToast('云海联机', '暂不可悔棋', '至少落子后且无待处理协商时方可请求悔棋。');
        return;
      }
      this.online.requestNegotiation('undo');
      return;
    }

    if (this.game.history.length === 0) return;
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

  private requestOfflineHint(): void {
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
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  // =========================================================
  // 3D LOW-POLY FACETED UI RENDERERS
  // =========================================================

  private refreshCurrenciesAndBadges(): void {
    const p = this.progression.data;
    document.getElementById('armory-coins')!.textContent = `${p.coins}`;
    document.getElementById('armory-jade')!.textContent = `${p.jade}`;
    document.getElementById('ach-coins')!.textContent = `${p.coins}`;
    document.getElementById('ach-jade')!.textContent = `${p.jade}`;

    const rank = getRankByElo(p.elo).current;
    document.getElementById('duel-rank-text')!.textContent = `${rank.title} · ${p.elo}`;

    const unclaimed = this.progression.getUnclaimedAchievementCount();
    document.getElementById('ach-dot')!.classList.toggle('hidden', unclaimed === 0);
  }

  public refreshHubCards(): void {
    const p = this.progression.data;
    const clearedCamp = Object.values(p.campaignStars).filter((s) => s >= 1).length;
    document.getElementById(
      'hub-camp-prog'
    )!.textContent = `${clearedCamp}/8 章 · ★${this.progression.getTotalStars()}`;

    const solvedPuz = Object.keys(p.solvedPuzzles).length;
    document.getElementById('hub-puz-prog')!.textContent = `已破 ${solvedPuz}/6`;

    const rank = getRankByElo(p.elo).current;
    document.getElementById('hub-rank-prog')!.textContent = `${rank.title} · ${p.elo}`;

    document.getElementById('hub-online-prog')!.textContent = this.pwa.isOnline
      ? '随机沙盘实时对战'
      : '离线模式 · 需联网';
  }

  private refreshPwaSettingsUi(): void {
    const netEl = document.getElementById('perf-net-val');
    if (netEl) {
      netEl.textContent = this.pwa.isOnline ? '在线就绪' : '离线畅玩中';
    }
    const lbl = document.getElementById('lbl-install-pwa');
    if (lbl) {
      lbl.textContent = this.pwa.isStandalone
        ? '已安装独立应用'
        : this.pwa.canPromptInstall
          ? '一键安装到主屏'
          : '添加到主屏指引';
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
        ? `通关解锁「${MAP_THEMES[st.unlocksMap].name.split(' · ')[0]}」`
        : `${relicImg('relic_coin')} +${st.rewardCoins} · ${relicImg('relic_jade')} +${st.rewardJade}`;

      const card = document.createElement('div');
      card.className = 'stage-card has-art';
      card.innerHTML = `
        <div class="stage-art-wrap">
          <img src="${st.artUrl}" alt="${st.title}" width="880" height="495" class="stage-art-img" loading="lazy" />
          <div class="stage-art-scrim">
            <div class="stage-art-top">
              <span class="art-glass-pill">第 ${st.chapterNum} 章 · ${mapName}</span>
              <div class="art-stars-pill">${starHtml}</div>
            </div>
            <div class="stage-art-bottom">
              <span class="art-boss-tag">守将：${st.bossTitle} · ${st.bossName}</span>
            </div>
          </div>
        </div>
        <div class="stage-card-body">
          <div>
            <h3>${st.title}</h3>
            <p>${st.subtitle}</p>
            <p class="stage-quote">${st.bossQuote}</p>
          </div>
          <div class="stage-card-foot">
            <span class="reward-hint">${unlockHtml}</span>
            <button type="button" class="lp-btn btn-crimson btn-compact">擂鼓出征</button>
          </div>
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
      const thumbUrl = MAP_THUMB_URLS[pz.mapId];
      const mapName = MAP_THEMES[pz.mapId].name.split(' · ')[0];
      const card = document.createElement('div');
      card.className = 'stage-card has-art';
      card.innerHTML = `
        <div class="stage-art-wrap">
          <img src="${thumbUrl}" alt="${pz.title}" width="560" height="315" class="stage-art-img" loading="lazy" />
          <div class="stage-art-scrim">
            <div class="stage-art-top">
              <span class="art-glass-pill">${pz.tacticTag} · 限 ${pz.maxPlayerMoves} 步</span>
              <span class="art-glass-pill">${solved ? '★ 已破阵' : '待破阵'}</span>
            </div>
            <div class="stage-art-bottom">
              <span class="art-boss-tag">试炼战场：${mapName}</span>
            </div>
          </div>
        </div>
        <div class="stage-card-body">
          <div>
            <h3>${pz.title}</h3>
            <p class="stage-quote">${pz.poemHint}</p>
          </div>
          <div class="stage-card-foot">
            <span class="reward-hint">${relicImg('relic_coin')} +${pz.rewardCoins} · ${relicImg('relic_jade')} +${
        pz.rewardJade
      }</span>
            <button type="button" class="lp-btn btn-crimson btn-compact">入局破阵</button>
          </div>
        </div>
      `;
      card.querySelector('button')!.addEventListener('click', () => {
        this.sound.playUiClick();
        this.startEndgamePuzzle(pz);
      });
      grid.appendChild(card);
    }
  }

  private renderArmoryContent(): void {
    const container = document.getElementById('armory-content')!;
    container.innerHTML = '';
    this.refreshCurrenciesAndBadges();
    (document.getElementById('toggle-vip-unlock') as HTMLInputElement).checked =
      this.progression.data.vipAllUnlocked;

    if (this.armoryActiveTab === 'skins') {
      for (const skin of Object.values(ARMY_SKINS)) {
        const owned = this.progression.isArmySkinUnlocked(skin.id);
        const equipped = this.progression.data.equippedArmySkin === skin.id;
        const priceHtml =
          skin.costJade > 0
            ? `${relicImg('relic_jade')} ${skin.costJade} 玉璧`
            : `${relicImg('relic_coin')} ${skin.costCoins} 铜钱`;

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
            <span class="reward-hint">${owned ? '已拥有' : priceHtml}</span>
            <button type="button" class="lp-btn btn-compact ${
              equipped ? 'btn-amber' : 'btn-crimson'
            }">
              ${equipped ? '使用中' : owned ? '穿戴' : '解锁'}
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
            this.showBossIntroToast('军械藏馆', '资材不足', '可闯关赢取铜钱玉璧，或开启右上角「全解锁」。');
            return;
          }
          this.refreshCurrenciesAndBadges();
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
            ? `${relicImg('relic_jade')} ${vfx.costJade} 玉璧`
            : `${relicImg('relic_coin')} ${vfx.costCoins} 铜钱`;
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
            <span class="reward-hint">${owned ? '已拥有' : priceHtml}</span>
            <button type="button" class="lp-btn btn-compact ${
              equipped ? 'btn-amber' : 'btn-crimson'
            }">
              ${equipped ? '使用中' : owned ? '装配' : '解锁'}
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
            this.showBossIntroToast('军械藏馆', '资材不足', '可闯关赢取铜钱玉璧，或开启右上角「全解锁」。');
            return;
          }
          this.refreshCurrenciesAndBadges();
          this.renderArmoryContent();
        });
        container.appendChild(card);
      }
    } else {
      for (const mId of MAP_ORDER) {
        const cfg = MAP_THEMES[mId];
        const owned = this.progression.isMapUnlocked(mId);
        const active = this.progression.data.selectedMap === mId;

        const card = document.createElement('div');
        card.className = 'stage-card has-art';
        card.innerHTML = `
          <div class="stage-art-wrap">
            <img src="${MAP_THUMB_URLS[mId]}" alt="${cfg.name}" width="560" height="315" class="stage-art-img" loading="lazy" />
            <div class="stage-art-scrim">
              <div class="stage-art-top">
                <span class="art-glass-pill">${cfg.badge}</span>
                <span class="art-glass-pill">${
                  owned ? '已解锁' : `需 ${cfg.unlockCostCoins} 铜钱`
                }</span>
              </div>
              <div class="stage-art-bottom">
                <span class="art-boss-tag">${cfg.subtitle.split(' · ')[0]}</span>
              </div>
            </div>
          </div>
          <div class="stage-card-body">
            <div>
              <h3>${cfg.name}</h3>
              <p>${cfg.description}</p>
            </div>
            <div class="stage-card-foot">
              <span class="reward-hint">${
                owned ? '主城与演武沙盘' : `通关第 ${cfg.unlockCampaignStage} 章免费得`
              }</span>
              <button type="button" class="lp-btn btn-compact ${
                active && owned ? 'btn-amber' : 'btn-crimson'
              }">
                ${owned ? (active ? '主城展示中' : '设为主城') : '解锁'}
              </button>
            </div>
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
            this.showBossIntroToast(
              '军械藏馆',
              '沙盘尚未解锁',
              `需 ${cfg.unlockCostCoins} 铜钱，或通关战役第 ${cfg.unlockCampaignStage} 章免费解锁。`
            );
            return;
          }
          this.refreshCurrenciesAndBadges();
          this.renderArmoryContent();
        });
        container.appendChild(card);
      }
    }
  }

  private renderAchievementsModal(): void {
    const list = document.getElementById('achievements-list')!;
    list.innerHTML = '';
    this.refreshCurrenciesAndBadges();

    for (const ach of ACHIEVEMENTS) {
      const claimed = Boolean(this.progression.data.claimedAchievements[ach.id]);
      const reached = ach.check(this.progression.data);
      const claimable = reached && !claimed;

      const row = document.createElement('div');
      row.className = `ach-row ${claimable ? 'claimable' : ''}`;
      row.innerHTML = `
        <div class="ach-info">
          <h4>${ach.title}</h4>
          <p>${ach.desc} · 赏：${relicImg('relic_coin')} +${ach.rewardCoins} ${relicImg('relic_jade')} +${
        ach.rewardJade
      }</p>
        </div>
        <div>
          ${
            claimed
              ? '<span class="reward-hint">已领赏</span>'
              : claimable
                ? '<button type="button" class="lp-btn btn-crimson btn-compact">领取</button>'
                : '<span class="reward-hint">进行中</span>'
          }
        </div>
      `;
      if (claimable) {
        row.querySelector('button')!.addEventListener('click', () => {
          if (this.progression.claimAchievement(ach.id)) {
            this.sound.playCoinReward();
            this.refreshCurrenciesAndBadges();
            this.renderAchievementsModal();
          }
        });
      }
      list.appendChild(row);
    }
  }

  private refreshBattleHud(): void {
    const turnBanner = document.getElementById('turn-banner')!;
    const turnTokenImg = document.getElementById('turn-token-img') as HTMLImageElement;
    const turnText = document.getElementById('turn-text')!;
    const checkBadge = document.getElementById('check-badge')!;

    const isRed = this.game.turn === 'red';
    turnBanner.className = `lp-turn-plaque ${isRed ? 'red-turn' : 'black-turn'}`;
    turnTokenImg.src = isRed
      ? './art/relics/token_red.webp'
      : './art/relics/token_black.webp';

    if (this.sessionKind === 'online') {
      const myTurn = this.game.turn === this.playerSide;
      const statusSuffix = !this.online.connected
        ? ' · 已断线'
        : this.online.interrupted
          ? ' · 重连中'
          : myTurn
            ? ' · 请我方落子'
            : ' · 待对手落子';
      turnText.textContent = `${isRed ? '红方' : '黑方'}${statusSuffix}`;
      const mapTag = this.online.round ? MAP_SHORT_NAMES[this.online.round.mapId] : '云海';
      document.getElementById('battle-stage-label')!.textContent =
        `对战 ${this.online.opponentNick} · ${mapTag}`;

      document
        .getElementById('btn-online-reconnect')!
        .classList.toggle('hidden', this.online.connected && !this.online.interrupted);

      const askBar = document.getElementById('online-ask-bar')!;
      const r = this.online.round;
      const incomingAsk =
        this.online.isAvailable && r?.asking && r.asking.by !== r.side ? r.asking : undefined;
      if (incomingAsk && !this.isBusyAnimating) {
        const askMsg =
          incomingAsk.kind === 'undo'
            ? `${this.online.opponentNick} 请求撤回 ${r!.undoCount(otherSide(r!.side))} 手棋`
            : incomingAsk.kind === 'draw'
              ? `${this.online.opponentNick} 提议本局握手言和`
              : `${this.online.opponentNick} 邀你换边再战一局`;
        document.getElementById('online-ask-text')!.textContent = askMsg;
        askBar.classList.remove('hidden');

        if (incomingAsk.kind === 'rematch') {
          document.getElementById('btn-rematch')!.textContent = '同意换边再战';
        }
      } else {
        askBar.classList.add('hidden');
      }
    } else {
      document.getElementById('online-ask-bar')!.classList.add('hidden');
      document.getElementById('btn-online-reconnect')!.classList.add('hidden');
      const aiTag = !this.isHumanTurn() ? ' · 敌帅思考中' : '';
      turnText.textContent = `${isRed ? '红方行棋' : '黑方行棋'}${aiTag}`;
    }

    checkBadge.classList.toggle('hidden', !this.game.isCurrentTurnInCheck());

    const mTitle = document.getElementById('mission-title')!;
    const mDesc = document.getElementById('mission-desc')!;
    const plies = this.game.history.length;
    const roundNum = Math.floor(plies / 2) + 1;

    if (this.sessionKind === 'campaign' && this.activeCampaign) {
      const st = this.activeCampaign;
      mTitle.textContent = `三星目标 · 守将：${st.bossName}`;
      mDesc.innerHTML = `★ ${st.starDescriptions[0]}<br/>★ ${st.starDescriptions[1]}<br/>★ ${st.starDescriptions[2]}`;
    } else if (this.sessionKind === 'puzzle' && this.activePuzzle) {
      const pz = this.activePuzzle;
      const used = this.game.history.filter((h) => h.move.faction === 'red').length;
      const rem = Math.max(0, pz.maxPlayerMoves - used);
      mTitle.textContent = `${pz.tacticTag} · 剩余 ${rem} 步`;
      mDesc.textContent = pz.poemHint;
      document.getElementById('battle-stage-label')!.textContent = `${pz.title} · 剩${rem}步`;
    } else if (this.sessionKind === 'online') {
      const mySideName = this.playerSide === 'red' ? '汉军执红（先行）' : '楚军执黑（后行）';
      mTitle.textContent = `实时联机 · ${this.online.myNick} VS ${this.online.opponentNick}`;
      mDesc.textContent = `${mySideName} · 通道：${this.online.transportBadgeText}`;
    } else if (this.sessionKind === 'ranked') {
      const rank = getRankByElo(this.progression.data.elo);
      mTitle.textContent = `当前军衔：${rank.current.title} (${this.progression.data.elo})`;
      mDesc.textContent = rank.next
        ? `距晋升「${rank.next.title}」还需 ${rank.next.minElo - this.progression.data.elo} 战力分`
        : '已登顶至高霸主军衔！';
    } else {
      mTitle.textContent = `当前战场：${MAP_THEMES[this.diorama.currentMap].name}`;
      mDesc.textContent = MAP_THEMES[this.diorama.currentMap].subtitle;
    }

    document.getElementById('move-counter')!.textContent = `第 ${roundNum} 回合`;
    document.getElementById('move-counter-badge')!.textContent = `${roundNum}`;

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
        '<div class="history-empty">点选棋子悬浮亮起立体落点；隔子架炮可触发高抛轰炮与物理击飞。</div>';
    } else {
      histEl.innerHTML = '';
      this.game.history.forEach((entry, idx) => {
        const row = document.createElement('div');
        row.className = `history-item ${entry.move.faction === 'red' ? 'red-move' : 'black-move'}`;
        const capHtml = entry.move.captured
          ? `<span class="capture-tag">${entry.move.screenCoord ? '炮轰' : '斩'} ${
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
    )!.textContent = `${this.diorama.currentDrawCalls} Calls · ${trisK}k`;
    this.refreshPwaSettingsUi();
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
    setTimeout(() => el.remove(), 1850);
  }

  private closeAllModals(): void {
    if (this.perfTimer !== null) {
      clearInterval(this.perfTimer);
      this.perfTimer = null;
    }
    for (const id of [
      'pause-menu-modal',
      'chronicle-modal',
      'online-modal',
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

  private openUnitInspectorOverlay(): void {
    this.closeAllModals();
    document.getElementById('hub-screen')!.classList.add('hidden');
    document.getElementById('battle-hud')!.classList.add('hidden');
    this.diorama.configureTouchControls('hub_or_free');
    document.getElementById('inspector-modal')!.classList.remove('hidden');
    this.updateInspectorView();
  }

  private updateInspectorView(): void {
    this.diorama.openUnitInspector(this.inspectorFaction, this.inspectorType);
    const lore = UNIT_LORE[this.inspectorType];
    const title = this.inspectorFaction === 'red' ? lore.titleRed : lore.titleBlack;
    const skinName = ARMY_SKINS[this.progression.data.equippedArmySkin].name.split(' · ')[0];
    document.getElementById('inspector-title')!.textContent = `${title} · ${skinName}`;
    document.getElementById('inspector-desc')!.textContent = lore.desc;
  }

  private openSettingsModal(): void {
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
  }

  private bindUI(): void {
    document.getElementById('btn-home-hub')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.enterTitleHub(false);
    });

    // 4 Hub 3D Plaques
    document.getElementById('card-campaign')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.renderCampaignModal();
      document.getElementById('campaign-modal')!.classList.remove('hidden');
    });

    document.getElementById('card-puzzles')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.renderPuzzleModal();
      document.getElementById('puzzle-modal')!.classList.remove('hidden');
    });

    document.getElementById('card-skirmish')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.refreshCurrenciesAndBadges();
      document.getElementById('skirmish-modal')!.classList.remove('hidden');
    });

    document.getElementById('card-online')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      if (!this.pwa.isOnline) {
        this.showBossIntroToast(
          '离线畅玩模式',
          '好友联机需连接网络',
          '当前处于无网离线状态，战役、残局、演武点将台与同屏双人均可离线畅玩！'
        );
        return;
      }
      this.online.openModal();
    });

    // Top-Right 3D Medallions
    document.getElementById('card-armory')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiClick();
      this.renderArmoryContent();
      document.getElementById('armory-modal')!.classList.remove('hidden');
    });

    document.getElementById('btn-open-ach')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.renderAchievementsModal();
      document.getElementById('achievements-modal')!.classList.remove('hidden');
    });

    document.getElementById('btn-open-settings')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.openSettingsModal();
    });

    // In-Battle Single 3D Commander Seal Menu & Pause Commands
    document.getElementById('btn-battle-menu')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('pause-menu-modal')!.classList.remove('hidden');
    });

    document.getElementById('btn-pause-resume')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('pause-menu-modal')!.classList.add('hidden');
    });

    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.restartOfflineOrProposeOnlineDraw();
    });

    document.getElementById('btn-pause-secondary')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('pause-menu-modal')!.classList.add('hidden');
      if (this.sessionKind === 'online') {
        if (!this.online.connected) {
          this.online.openModal();
          return;
        }
        this.online.resignMatch();
      } else {
        this.openUnitInspectorOverlay();
      }
    });

    document.getElementById('btn-open-chronicle')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('pause-menu-modal')!.classList.add('hidden');
      this.refreshBattleHud();
      document.getElementById('chronicle-modal')!.classList.remove('hidden');
    });

    document.getElementById('btn-pause-settings')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('pause-menu-modal')!.classList.add('hidden');
      this.openSettingsModal();
    });

    document.getElementById('btn-online-reconnect')!.addEventListener('click', () => {
      this.sound.playUiClick();
      if (this.online.interrupted) {
        this.online.link?.fail('已主动断开原波动连接，可生成残局续战码邀好友继续。');
      }
      this.online.openModal();
    });

    // Populate Tactical Emote Popover (opens upward from bottom-right #btn-hint in online mode!)
    const emotePop = document.getElementById('online-emote-popover')!;
    TACTICAL_EMOTES.forEach((phrase, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emote-item-btn';
      b.textContent = phrase;
      b.addEventListener('click', () => {
        emotePop.classList.add('hidden');
        this.online.sendEmote(idx);
      });
      emotePop.appendChild(b);
    });

    // Bottom-Right 3D Corner Orbs
    document.getElementById('btn-undo')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.handleUndo();
    });

    document.getElementById('btn-hint')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.playUiClick();
      if (this.sessionKind === 'online') {
        emotePop.classList.toggle('hidden');
      } else {
        this.requestOfflineHint();
      }
    });

    document.addEventListener('click', () => {
      emotePop.classList.add('hidden');
    });

    document.getElementById('btn-cycle-cam')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.cycleBattleCameraMode();
    });

    // 3D Commander Duel Stage (#skirmish-modal)
    document
      .querySelectorAll<HTMLButtonElement>('#commander-stage-grid .lp-commander-card')
      .forEach((card) => {
        card.addEventListener('click', () => {
          this.sound.playUiClick();
          document
            .querySelectorAll('#commander-stage-grid .lp-commander-card')
            .forEach((c) => c.classList.remove('active'));
          card.classList.add('active');
          this.skirmishDiff = Number(card.dataset.val) as 1 | 2 | 3;
        });
      });

    document
      .querySelectorAll<HTMLButtonElement>('#skirmish-side-group .lp-token-choice')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sound.playUiClick();
          document
            .querySelectorAll('#skirmish-side-group .lp-token-choice')
            .forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.skirmishSide = btn.dataset.val as Faction;
        });
      });

    document.getElementById('btn-start-skirmish')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.startCommanderDuel('ranked', this.skirmishSide, this.skirmishDiff);
    });

    document.getElementById('btn-start-local-pvp')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.startCommanderDuel('pvp', 'red', this.skirmishDiff);
    });

    // PWA Install Button inside Settings
    document.getElementById('btn-install-pwa')!.addEventListener('click', () => {
      this.sound.playUiClick();
      void this.pwa.triggerInstall((msg) => {
        this.showBossIntroToast('离线应用 (PWA)', '添加到主屏畅玩', msg);
      });
    });

    // Modal Dismissals
    document.querySelectorAll<HTMLButtonElement>('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        const targetId = btn.dataset.close!;
        if (targetId === 'settings-modal' && this.perfTimer !== null) {
          clearInterval(this.perfTimer);
          this.perfTimer = null;
        }
        if (targetId === 'online-modal' && !this.online.connected) {
          this.online.setupLobbyView(true);
        }
        document.getElementById(targetId)!.classList.add('hidden');
      });
    });

    document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd && bd.id !== 'gameover-modal') {
          this.sound.playUiClick();
          if (bd.id === 'settings-modal' && this.perfTimer !== null) {
            clearInterval(this.perfTimer);
            this.perfTimer = null;
          }
          if (bd.id === 'online-modal' && !this.online.connected) {
            this.online.setupLobbyView(true);
          }
          bd.classList.add('hidden');
        }
      });
    });

    // Armory Tabs & VIP Toggle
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
      this.renderArmoryContent();
      this.refreshHubCards();
    });

    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        const preset = btn.dataset.cam as CameraPreset;
        this.syncCamButtons(preset);
        this.battleViewMode = preset === 'diorama' ? 'diorama' : 'front';
        this.diorama.configureTouchControls('battle_locked');
        this.diorama.setCameraPreset(preset);
        this.updateBattleCamModeLabel();
      });
    });

    const btnKillCam = document.getElementById('btn-killcam')!;
    const killCamLabel = document.getElementById('killcam-label')!;
    btnKillCam.addEventListener('click', () => {
      this.diorama.killCamEnabled = !this.diorama.killCamEnabled;
      killCamLabel.textContent = this.diorama.killCamEnabled ? '特写: 开' : '特写: 关';
      btnKillCam.classList.toggle('btn-amber', this.diorama.killCamEnabled);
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
      btnKillCam.classList.toggle('btn-amber', on);
    });

    document.getElementById('btn-reset-save')!.addEventListener('click', () => {
      this.progression.resetProfile();
      this.diorama.setArmySkin(this.progression.data.equippedArmySkin);
      this.diorama.setVfxSkin(this.progression.data.equippedVfxSkin);
      this.diorama.applyMap(this.progression.data.selectedMap);
      this.enterTitleHub(false);
    });

    document.getElementById('btn-rematch')!.addEventListener('click', () => {
      this.sound.playUiClick();
      if (this.sessionKind === 'online') {
        this.handleOnlineRematchClick();
      } else {
        this.restartOfflineOrProposeOnlineDraw();
      }
    });

    document.getElementById('btn-settlement-hub')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.enterTitleHub(false);
    });

    // 360° Unit Inspector (accessible from Armory & Battle Menu)
    document.getElementById('btn-inspector')!.addEventListener('click', () => {
      this.sound.playUiClick();
      this.openUnitInspectorOverlay();
    });

    document.getElementById('btn-close-inspector')!.addEventListener('click', () => {
      this.sound.playUiClick();
      document.getElementById('inspector-modal')!.classList.add('hidden');
      this.diorama.closeUnitInspector();
      if (this.sessionKind === 'hub') {
        document.getElementById('hub-screen')!.classList.remove('hidden');
        this.diorama.configureTouchControls('hub_or_free');
      } else {
        document.getElementById('battle-hud')!.classList.remove('hidden');
        this.diorama.configureTouchControls(
          this.battleViewMode === 'free' ? 'hub_or_free' : 'battle_locked'
        );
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
