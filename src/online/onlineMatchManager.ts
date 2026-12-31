import qrcode from 'qrcode-generator';

import { Faction, XiangqiMove } from '../game/types';
import { MAP_ORDER, MAP_THEMES, MapId } from '../scene/mapThemes';
import {
  AskKind,
  encodeXiangqiMove,
  factionToSide,
  mapFromPreset,
  OnlineMetaPacket,
  OnlinePacket,
  otherSide,
  presetFromMap,
  SavedOnlineRoundState,
  TACTICAL_EMOTES,
  xiangqiOnline,
  XiangqiOnlineRound,
} from './xiangqiRound';
import {
  GameRoom,
  LinkError,
  newRoomCode,
  publicBase,
  roomId,
  type RoomResume,
  type Side,
} from './yijing';

const NICK_KEY = 'chuhan_xiangqi_online_nick_v1';
const RESUME_KEY = `${xiangqiOnline.storageKey}:resume`;

interface SavedOnlineSession {
  time: number;
  room: RoomResume;
  round: SavedOnlineRoundState;
  opponentNick: string;
}

export interface OnlineCallbacks {
  onPlayUiClick(): void;
  onPreviewMap(mapId: MapId): void;
  onMatchConnected(round: XiangqiOnlineRound, isResume: boolean): void;
  onSyncBoard(): void;
  onRoundResetOrUndo(kind: 'undo' | 'rematch'): void;
  onRoundSettled(winner: Faction | 'draw' | null, reason: string): void;
  onStatusChanged(): void;
  onToast(title: string, subtitle?: string): void;
  onEmoteReceived(senderLabel: string, text: string): void;
}

export class OnlineMatchManager {
  private readonly cb: OnlineCallbacks;

  public hosting = true;
  public chosenSide: Side = 1; // 1 = Red (first), 2 = Black (second)
  public chosenMap: MapId = 'autumn_frontier';
  public preferCloudRelay = false;

  public myNick = '汉阵统帅';
  public opponentNick = '远征棋友';

  public link?: GameRoom;
  public round?: XiangqiOnlineRound;
  public connected = false;
  public interrupted = false;
  public lastDisconnectReason = '';

  private code = '';
  private shareUrl = '';
  private attempt = 0;
  private returning?: SavedOnlineSession;

  constructor(callbacks: OnlineCallbacks) {
    this.cb = callbacks;
    const savedNick = localStorage.getItem(NICK_KEY);
    if (savedNick && savedNick.trim()) {
      this.myNick = savedNick.trim().slice(0, 12);
    }
  }

  public initBindings(): void {
    const nickInput = document.getElementById('online-nick-input') as HTMLInputElement;
    nickInput.value = this.myNick;
    nickInput.addEventListener('change', () => {
      const clean = Array.from(nickInput.value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
        .slice(0, 12)
        .join('');
      this.myNick = clean || '汉阵统帅';
      nickInput.value = this.myNick;
      localStorage.setItem(NICK_KEY, this.myNick);
    });

    document.getElementById('online-tab-host')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.setupLobbyView(true);
    });
    document.getElementById('online-tab-join')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.setupLobbyView(false);
    });

    document.getElementById('online-side-red')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.selectSide(1);
    });
    document.getElementById('online-side-black')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.selectSide(2);
    });

    const relayChk = document.getElementById('online-prefer-relay') as HTMLInputElement;
    relayChk.addEventListener('change', () => {
      this.preferCloudRelay = relayChk.checked;
    });

    document.getElementById('btn-online-submit')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      void this.submitLobbyAction();
    });

    document.getElementById('btn-online-reset')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.setupLobbyView(this.hosting);
    });

    document.getElementById('online-room-digits')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      void this.copyText(this.code, '已复制 8 位房间码，快发给好友吧！');
    });

    document.getElementById('btn-online-copy-code')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      void this.copyText(this.code, '已复制 8 位房间码，快发给好友吧！');
    });

    document.getElementById('btn-online-copy-link')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      void this.copyText(this.shareUrl, '已复制专属对局链接，好友点开即可入局！');
    });

    document.getElementById('btn-online-share')!.addEventListener('click', async () => {
      this.cb.onPlayUiClick();
      try {
        await navigator.share({
          title: '楚汉烽火 · 3D 象棋联机邀战',
          text: `房间码 ${this.formattedCode} · 邀你共赴楚河汉界立体沙盘一战！`,
          url: this.shareUrl,
        });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          await this.copyText(this.shareUrl, '已复制专属对局链接！');
        }
      }
    });

    document.getElementById('btn-online-qr')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.toggleQrCanvas();
    });

    const joinInput = document.getElementById('online-join-input') as HTMLInputElement;
    joinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !this.hosting) {
        e.preventDefault();
        const btn = document.getElementById('btn-online-submit') as HTMLButtonElement;
        if (!btn.disabled && !btn.classList.contains('hidden')) {
          btn.click();
        }
      }
    });

    // In-battle negotiation & emote controls
    document.getElementById('btn-online-accept')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.respondToAsk(true);
    });
    document.getElementById('btn-online-decline')!.addEventListener('click', () => {
      this.cb.onPlayUiClick();
      this.respondToAsk(false);
    });

    // Persist seat to sessionStorage on pagehide for 90-second seamless tab refresh recovery
    window.addEventListener('pagehide', () => {
      if (this.connected && this.link && this.round && !this.round.finished) {
        try {
          const payload: SavedOnlineSession = {
            time: Date.now(),
            room: this.link.snapshot(),
            round: this.round.serialize(),
            opponentNick: this.opponentNick,
          };
          sessionStorage.setItem(RESUME_KEY, JSON.stringify(payload));
          this.link.close(true);
          this.connected = false;
          this.link = undefined;
          return;
        } catch {
          // ignore storage quota errors
        }
      }
      if (this.connected) {
        this.link?.fail();
      } else if (this.link) {
        this.link.close();
      }
    });

    window.addEventListener('hashchange', () => {
      this.checkIncomingUrlInvite();
    });
  }

  public get formattedCode(): string {
    if (!this.code) return '';
    return `${this.code.slice(0, 4)} ${this.code.slice(4)}`;
  }

  public get isAvailable(): boolean {
    return this.connected && !this.interrupted;
  }

  public get transportBadgeText(): string {
    if (!this.connected) return '已断线 · 点击重连';
    if (this.interrupted) return '网络波动 · 重连中…';
    return this.link?.relayed ? 'Supabase 云端同步' : 'P2P 极速直连';
  }

  /**
   * Checks URL `#room=12345678` or `?room=12345678`, or 90s sessionStorage refresh recovery.
   */
  public checkInitialEntry(): boolean {
    if (this.checkIncomingUrlInvite()) return true;
    return this.tryOfferRefreshRecovery();
  }

  private checkIncomingUrlInvite(): boolean {
    const hashMatch = /^#room=([^&]+)$/i.exec(window.location.hash);
    const searchParams = new URLSearchParams(window.location.search);
    const queryRoom = searchParams.get('room');
    const raw = hashMatch ? hashMatch[1] : queryRoom;
    if (!raw) return false;

    const parsed = roomId(raw);
    try {
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState(window.history.state, '', cleanUrl);
    } catch {
      // ignore history errors
    }

    if (parsed) {
      this.openModal(parsed);
      return true;
    }
    return false;
  }

  private tryOfferRefreshRecovery(): boolean {
    if (this.link) return false;
    try {
      const raw = sessionStorage.getItem(RESUME_KEY);
      sessionStorage.removeItem(RESUME_KEY);
      if (!raw) return false;
      const saved = JSON.parse(raw) as SavedOnlineSession;
      if (
        !saved ||
        Date.now() - saved.time > 90000 ||
        roomId(saved.room.id) !== saved.room.id ||
        !/^[a-f0-9]{32}$/.test(saved.room.seat)
      ) {
        return false;
      }

      this.openModal();
      this.returning = saved;
      document.getElementById('online-tabs-wrap')!.classList.add('hidden');
      document.getElementById('online-host-config')!.classList.add('hidden');
      document.getElementById('online-incoming')!.classList.add('hidden');
      document.getElementById('btn-online-reset')!.classList.remove('hidden');

      const nextPly = saved.round.moves.length + 1;
      document.getElementById('online-tip-text')!.textContent =
        `检测到上局与「${saved.opponentNick || '好友'}」的对局尚未结束，重连后将从第 ${nextPly} 手继续。`;
      document.getElementById('btn-online-submit-label')!.textContent = '恢复联机对局';
      return true;
    } catch {
      return false;
    }
  }

  public openModal(prefillCode?: string): void {
    document.getElementById('online-modal')!.classList.remove('hidden');
    this.setupLobbyView(prefillCode === undefined);

    if (prefillCode !== undefined) {
      const joinInput = document.getElementById('online-join-input') as HTMLInputElement;
      joinInput.value = `${prefillCode.slice(0, 4)} ${prefillCode.slice(4)}`;
      document.getElementById('online-tip-text')!.textContent =
        `已识别好友房间码 ${prefillCode.slice(0, 4)} ${prefillCode.slice(4)}，点击下方牌匾即可入帐对弈！`;
    }
  }

  private selectSide(side: Side): void {
    this.chosenSide = side;
    document.getElementById('online-side-red')!.classList.toggle('active', side === 1);
    document.getElementById('online-side-black')!.classList.toggle('active', side === 2);
  }

  private rollRandomMap(): MapId {
    return MAP_ORDER[Math.floor(Math.random() * MAP_ORDER.length)];
  }

  public setupLobbyView(host: boolean): void {
    this.cancelPendingSetup();
    this.hosting = host;

    const unfinishedResume = this.round && !this.round.finished ? this.round : undefined;
    if (unfinishedResume) {
      this.selectSide(unfinishedResume.side);
      this.chosenMap = unfinishedResume.mapId;
    } else {
      this.selectSide(this.chosenSide);
    }

    document.getElementById('online-tab-host')!.classList.toggle('active', host);
    document.getElementById('online-tab-join')!.classList.toggle('active', !host);

    document.getElementById('online-tabs-wrap')!.classList.remove('hidden');
    document
      .getElementById('online-host-config')!
      .classList.toggle('hidden', !host || Boolean(unfinishedResume));
    document.getElementById('online-outgoing')!.classList.add('hidden');
    document.getElementById('online-incoming')!.classList.toggle('hidden', host);
    document.getElementById('btn-online-reset')!.classList.add('hidden');

    const submitBtn = document.getElementById('btn-online-submit') as HTMLButtonElement;
    submitBtn.classList.remove('hidden');
    submitBtn.disabled = false;

    document.getElementById('btn-online-submit-label')!.textContent = host
      ? unfinishedResume
        ? '生成残局续战房间码'
        : '创建房间并生成邀请码'
      : '立即入帐对弈';

    document.getElementById('online-tip-text')!.textContent = host
      ? unfinishedResume
        ? `保留当前已走 ${unfinishedResume.moves.length} 手棋局，生成新房间码邀原对手续战。`
        : '选定执子阵营，建房时将自动随机抽取五境 3D 云海沙盘与天气（10 分钟内有效）。'
      : '输入好友发来的 8 位房间码（或直接粘贴完整邀请链接）即可实时同步沙盘。';

    this.setLobbyStatus('');
  }

  private cancelPendingSetup(): void {
    this.attempt++;
    this.returning = undefined;
    const qrCanvas = document.getElementById('online-qr-canvas') as HTMLCanvasElement | null;
    if (qrCanvas) {
      qrCanvas.width = 0;
      qrCanvas.classList.add('hidden');
    }
    if (!this.connected) {
      this.link?.close();
      this.link = undefined;
    }
    this.code = '';
    this.shareUrl = '';
    const joinInput = document.getElementById('online-join-input') as HTMLInputElement | null;
    if (joinInput) joinInput.value = '';
  }

  public leaveOnlineMatch(): void {
    this.connected = false;
    this.interrupted = false;
    this.round = undefined;
    this.opponentNick = '远征棋友';
    sessionStorage.removeItem(RESUME_KEY);
    this.link?.close();
    this.link = undefined;
    this.cancelPendingSetup();
  }

  private setLobbyStatus(msg: string, isError = false): void {
    const el = document.getElementById('online-status-text')!;
    el.textContent = msg;
    el.classList.toggle('is-error', isError);
    el.classList.toggle('hidden', !msg);
  }

  private async copyText(text: string, okMsg: string): Promise<void> {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.setLobbyStatus(okMsg, false);
    } catch {
      const outBox = document.getElementById('online-share-url') as HTMLInputElement;
      outBox.classList.remove('hidden');
      outBox.value = text;
      outBox.focus();
      outBox.select();
      this.setLobbyStatus('已选中内容，请按 Ctrl/Cmd+C 复制。', false);
    }
  }

  private toggleQrCanvas(): void {
    const canvas = document.getElementById('online-qr-canvas') as HTMLCanvasElement;
    if (!this.shareUrl) return;
    if (canvas.classList.contains('hidden')) {
      const qr = qrcode(0, 'M');
      qr.addData(this.shareUrl, 'Byte');
      qr.make();
      const n = qr.getModuleCount();
      const scale = 5;
      canvas.width = canvas.height = (n + 6) * scale;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff9ee';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#3a2110';
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          if (qr.isDark(y, x)) {
            ctx.fillRect((x + 3) * scale, (y + 3) * scale, scale, scale);
          }
        }
      }
      canvas.classList.remove('hidden');
    } else {
      canvas.classList.add('hidden');
    }
  }

  private async submitLobbyAction(): Promise<void> {
    const currentAttempt = ++this.attempt;
    const saved = this.returning;
    const joinInput = document.getElementById('online-join-input') as HTMLInputElement;

    const targetCode = saved?.room.id ?? (this.hosting ? newRoomCode() : roomId(joinInput.value));
    if (!targetCode || targetCode.length !== 8) {
      this.setLobbyStatus('请输入有效的 8 位数字房间码或完整邀请链接。', true);
      return;
    }

    document.getElementById('online-tabs-wrap')!.classList.add('hidden');
    document.getElementById('online-host-config')!.classList.add('hidden');
    document.getElementById('online-incoming')!.classList.add('hidden');
    document.getElementById('btn-online-submit')!.classList.add('hidden');
    document.getElementById('btn-online-reset')!.classList.remove('hidden');

    this.setLobbyStatus(
      saved
        ? '正在通过 Supabase 云端恢复战局…'
        : this.hosting
          ? '正在向云端申请象棋专属房间…'
          : '正在校验房间码并连接对手沙盘…'
    );

    let activeRound: XiangqiOnlineRound;
    const isResume = Boolean(saved);

    const room = xiangqiOnline.open(
      {
        progress: (text) => {
          if (!this.connected && this.link === room) {
            this.setLobbyStatus(text, false);
          }
        },
        connected: () => {
          this.connected = true;
          this.interrupted = false;
          this.round = activeRound;
          // Exchange commander callsign immediately on channel open
          const helloMeta: OnlineMetaPacket = { nick: this.myNick };
          this.link?.send(JSON.stringify(helloMeta));
          document.getElementById('online-modal')!.classList.add('hidden');
          this.cb.onMatchConnected(activeRound, isResume);
        },
        unstable: (paused) => {
          this.interrupted = paused;
          this.cb.onStatusChanged();
        },
        lost: (reason) => {
          this.link = undefined;
          if (!this.connected) {
            this.setupLobbyView(this.hosting);
            this.setLobbyStatus(reason, true);
            return;
          }
          this.connected = false;
          this.interrupted = false;
          if (this.round) {
            this.round.asking = undefined;
          }
          this.lastDisconnectReason = reason;
          this.cb.onStatusChanged();
          this.cb.onToast('联机连接已断开', reason);
        },
        message: (raw) => {
          this.handleIncomingPacket(raw);
        },
      },
      targetCode,
      saved?.room,
      false,
      this.preferCloudRelay
    );

    this.link = room;

    try {
      if (saved) {
        this.opponentNick = saved.opponentNick || '远征棋友';
        activeRound = new XiangqiOnlineRound(
          saved.round.side,
          saved.round.preset,
          saved.round.moves
        );
        activeRound.rev = saved.round.rev;
        activeRound.asking = saved.round.asking;
        room.resume();
        return;
      }

      if (!this.hosting) {
        await room.join((offer) => {
          const [, preset, ...history] = offer.moves;
          activeRound = new XiangqiOnlineRound(otherSide(offer.side), preset, history);
          this.chosenMap = mapFromPreset(preset);
        });
        return;
      }

      // Host creates room (fresh match rolls a random 3D island & weather; continuation keeps map!)
      const contMoves = this.round && !this.round.finished ? this.round.moves : [];
      if (contMoves.length === 0) {
        this.chosenMap = this.rollRandomMap();
        this.cb.onPreviewMap(this.chosenMap);
      }
      const preset = presetFromMap(this.chosenMap);
      activeRound = new XiangqiOnlineRound(this.chosenSide, preset, contMoves);
      const invite = xiangqiOnline.invitation(activeRound.side, preset, contMoves);
      await room.host(invite);

      if (currentAttempt !== this.attempt) return;

      this.code = room.id;
      const fallbackBase = window.location.origin + window.location.pathname;
      const shareBase = publicBase(new URL(window.location.href), fallbackBase);
      this.shareUrl = `${shareBase}#room=${room.id}`;

      document.getElementById('online-room-digits')!.textContent = this.formattedCode;
      (document.getElementById('online-share-url') as HTMLInputElement).value = this.shareUrl;
      document
        .getElementById('btn-online-share')!
        .classList.toggle('hidden', typeof navigator.share !== 'function');
      document.getElementById('online-outgoing')!.classList.remove('hidden');

      const sideLabel = activeRound.side === 1 ? '汉军执红（先行）' : '楚军执黑（后行）';
      const mapLabel = MAP_THEMES[this.chosenMap].name.split(' · ')[0];
      document.getElementById('online-tip-text')!.textContent =
        `随机抽中沙盘「${mapLabel}」· 你执${sideLabel}。请将 8 位房间码或链接发给好友，保持本页开启。`;
      this.setLobbyStatus('等待好友入帐开局…', false);
    } catch (err) {
      if (currentAttempt !== this.attempt) return;
      const msg = err instanceof LinkError ? err.message : '暂时无法接通联机服务，请稍后再试。';
      const prevJoinVal = joinInput.value;
      this.setupLobbyView(this.hosting);
      joinInput.value = prevJoinVal;
      this.setLobbyStatus(msg, true);
    }
  }

  private handleIncomingPacket(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as Partial<OnlinePacket & OnlineMetaPacket>;
      if (typeof parsed.nick === 'string') {
        const clean = Array.from(parsed.nick.replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
          .slice(0, 12)
          .join('');
        if (clean) {
          this.opponentNick = clean;
          this.cb.onStatusChanged();
        }
        return;
      }

      if (
        typeof parsed.emote === 'number' &&
        Number.isInteger(parsed.emote) &&
        parsed.emote >= 0 &&
        parsed.emote < TACTICAL_EMOTES.length
      ) {
        this.cb.onEmoteReceived(this.opponentNick, TACTICAL_EMOTES[parsed.emote]);
        return;
      }

      if (!this.round || typeof parsed.action !== 'string' || typeof parsed.rev !== 'number') {
        throw new Error('无效数据包');
      }

      this.applyPacket(parsed as OnlinePacket, false);
    } catch {
      this.link?.fail('双方棋局状态不一致，已安全断开，请重新邀请。');
    }
  }

  public trySendLocalMove(move: XiangqiMove): boolean {
    if (!this.isAvailable || !this.round || !this.link || !this.round.myTurn) {
      return false;
    }
    if (move.faction !== this.round.myFaction) {
      return false;
    }
    const encoded = encodeXiangqiMove(move.from, move.to);
    return this.sendPacket({
      rev: this.round.rev,
      action: 'move',
      move: encoded,
    });
  }

  public sendEmote(index: number): boolean {
    if (!this.isAvailable || !this.link || index < 0 || index >= TACTICAL_EMOTES.length) {
      return false;
    }
    const ok = this.link.send(JSON.stringify({ emote: index } satisfies OnlineMetaPacket));
    if (ok) {
      this.cb.onEmoteReceived(this.myNick, TACTICAL_EMOTES[index]);
    }
    return ok;
  }

  public requestNegotiation(kind: AskKind): boolean {
    if (!this.isAvailable || !this.round || !this.round.canAsk(this.round.side, kind)) {
      return false;
    }
    const ok = this.sendPacket({
      rev: this.round.rev,
      action: 'ask',
      kind,
    });
    if (ok) {
      const label =
        kind === 'undo'
          ? '已向对手发送悔棋请求…'
          : kind === 'draw'
            ? '已向对手提议握手言和…'
            : '已邀对手换边再战…';
      this.cb.onToast('军使传书', label);
    }
    return ok;
  }

  public respondToAsk(accept: boolean): boolean {
    if (!this.isAvailable || !this.round || !this.round.asking) return false;
    if (this.round.asking.by === this.round.side) return false;
    return this.sendPacket({
      rev: this.round.rev,
      action: accept ? 'accept' : 'decline',
    });
  }

  public resignMatch(): boolean {
    if (!this.isAvailable || !this.round || this.round.finished) return false;
    if (this.round.turnSide !== this.round.side) {
      this.cb.onToast('请稍候', '待对方落子轮到我方回合时即可投子认负（或点击左上角返回主城离开）。');
      return false;
    }
    return this.sendPacket({
      rev: this.round.rev,
      action: 'resign',
    });
  }

  private sendPacket(packet: OnlinePacket): boolean {
    if (!this.isAvailable || !this.round || !this.link) return false;
    const wire = JSON.stringify(packet);
    if (!this.link.send(wire)) return false;
    this.applyPacket(packet, true);
    return true;
  }

  private applyPacket(packet: OnlinePacket, isLocal: boolean): void {
    const r = this.round!;
    const actor: Side = isLocal ? r.side : otherSide(r.side);
    const outcome = r.apply(packet, actor);

    if (outcome === 'undo') {
      this.cb.onRoundResetOrUndo('undo');
      this.cb.onToast('悔棋生效', '双方达成一致，棋盘已回退。');
    } else if (outcome === 'rematch') {
      this.cb.onRoundResetOrUndo('rematch');
      const sideText = r.side === 1 ? '汉军执红（先行）' : '楚军执黑（后行）';
      this.cb.onToast('换边再战', `新局开启 · 本局你执${sideText}`);
    } else if (outcome === 'draw') {
      this.cb.onStatusChanged();
      this.cb.onRoundSettled('draw', r.endReason);
    } else if (outcome === 'resign') {
      this.cb.onStatusChanged();
      this.cb.onSyncBoard();
    } else if (outcome === 'move') {
      this.cb.onStatusChanged();
      this.cb.onSyncBoard();
    } else if (outcome === 'crossed') {
      this.cb.onStatusChanged();
      this.cb.onToast('请求交错', '双方同时发起协商，已自动抵消，请由一方重新发起。');
    } else if (outcome === 'declined') {
      this.cb.onStatusChanged();
      if (!isLocal) {
        this.cb.onToast('对手婉拒', `${this.opponentNick} 婉拒了刚才的请求。`);
      }
    } else {
      this.cb.onStatusChanged();
    }
  }
}
