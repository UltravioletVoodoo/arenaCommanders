import { createPlayerIdentity } from '@arena/net';
import type { FramePlayer } from '../animation/animator';
import type { MusterRoster } from '../muster/roster';
import {
  formatRoomCode,
  generateRoomCode,
  normalizeRoomCode,
  roomCodeFromLocation,
  roomLink,
  setRoomLocation,
  validRoomCode,
} from './code';
import { createOnlineView, type OnlineView } from './onlineView';
import { createOnlinePresenter, type OnlinePresenter } from './presenter';
import { OnlineRoom, type OnlineRoomSave, type RoomRole } from './room';
import { deleteOnlineRoom, loadOnlineRoom, saveOnlineRoom } from './storage';
import type { RoomTransport } from './transport';

export interface OnlineFlowDeps {
  readonly createTransport: (code: string) => RoomTransport;
  readonly player: FramePlayer;
  readonly reducedMotion: boolean;
  /** Hide menu/battle/muster so the online panel is the only stage. */
  readonly enterOnlineStage: () => void;
  /** Hide the online panel and open the existing Muster Board. */
  readonly beginOnlineMuster: (draft: MusterRoster | undefined) => void;
  /** Hide muster/menu and show the battle shell with the online presenter. */
  readonly beginOnlineBattle: (presenter: OnlinePresenter) => void;
  readonly hideMuster: () => void;
  readonly showMainMenu: () => void;
}

/**
 * Coordinates room connection, private muster, battle presentation, local
 * resume snapshots and the online-only panels. Main owns the existing board
 * and muster components; this class only switches between them.
 */
export class OnlineFlow {
  readonly panel: HTMLElement;
  readonly banner: HTMLElement;
  private readonly deps: OnlineFlowDeps;
  private readonly view: OnlineView;
  private roomValue: OnlineRoom | null = null;
  private presenterValue: OnlinePresenter | null = null;
  private draft: MusterRoster | undefined;
  private musterShown = false;
  private battleShown = false;
  private openedMatchId: string | null = null;
  private persistQueue: Promise<unknown> = Promise.resolve();
  private generation = 0;

  constructor(deps: OnlineFlowDeps) {
    this.deps = deps;
    this.view = createOnlineView({
      onAdmit: () => void this.admit(),
      onReject: () => this.roomValue?.rejectGuest(),
      onLeave: () => void this.leave(),
    });
    this.panel = this.view.element;
    this.banner = this.view.banner;
  }

  get room(): OnlineRoom | null {
    return this.roomValue;
  }

  get active(): boolean {
    return this.roomValue !== null;
  }

  get inBattle(): boolean {
    return this.presenterValue !== null;
  }

  /** The host can offer a fresh match once the current one is over. */
  get canRematch(): boolean {
    return this.roomValue?.role === 'host' && this.roomValue.canStartRematch;
  }

  async rematch(): Promise<void> {
    if (!this.canRematch) return;
    try {
      await this.roomValue?.startRematch();
    } catch (error) {
      this.view.showError(
        'Could not start a rematch',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  /** Resume a stored match from a #room= link without asking for the code again. */
  async resumeFromLocation(): Promise<boolean> {
    const code = roomCodeFromLocation();
    if (!code) return false;
    const stored = await loadOnlineRoom(code);
    if (!stored) return false;
    await this.startSession(stored.save.code, stored.save.role, stored.save, stored.draft);
    return true;
  }

  async createRoom(): Promise<void> {
    await this.startSession(generateRoomCode(), 'host');
  }

  async joinRoom(rawCode: string): Promise<void> {
    const code = formatRoomCode(rawCode);
    if (!validRoomCode(code)) {
      this.deps.enterOnlineStage();
      this.view.showError('That room code is not valid', 'Enter the full room code shared by your opponent.');
      return;
    }
    const stored = await loadOnlineRoom(code);
    if (stored) {
      await this.startSession(code, stored.save.role, stored.save, stored.draft);
    } else {
      await this.startSession(code, 'guest');
    }
  }

  /** Called by the Muster Board when the local player confirms deployment. */
  submitRoster(roster: MusterRoster): void {
    const room = this.roomValue;
    const match = room?.match;
    if (!room || !match || room.seat === null) return;
    this.draft = roster;
    void match.commitMuster(roster).catch((error: unknown) => {
      this.deps.hideMuster();
      this.musterShown = false;
      this.deps.enterOnlineStage();
      this.view.showError(
        'Could not commit your army',
        error instanceof Error ? error.message : String(error),
      );
    });
  }

  /** Persist the uncommitted roster as the player edits it. */
  noteDraft(roster: MusterRoster): void {
    if (!this.roomValue || this.presenterValue) return;
    this.draft = roster;
    if (!this.roomValue.match?.state) this.persist();
  }

  /** Leave deliberately from the UI: closes the room and clears local resume data. */
  async leave(): Promise<void> {
    const code = this.roomValue?.code ?? null;
    await this.teardown();
    if (code) await deleteOnlineRoom(code);
    setRoomLocation(null);
    this.deps.showMainMenu();
  }

  /** Record a signed concession; it reaches the opponent now or on reconnect. */
  async concede(): Promise<void> {
    const room = this.roomValue;
    if (!room?.match || room.match.phase === 'finished') return;
    try {
      await room.match.resign();
    } catch {
      // A concurrent finish or disconnect is already reflected by the room.
    }
  }

  /** Called by main when leaving the victory overlay or another local route. */
  async leaveSilently(): Promise<void> {
    await this.leave();
  }

  async admit(): Promise<void> {
    const room = this.roomValue;
    if (!room) return;
    try {
      await room.admitGuest();
    } catch (error) {
      this.view.showError(
        'Could not start the match',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  private async startSession(
    code: string,
    role: RoomRole,
    saved?: OnlineRoomSave,
    savedDraft?: MusterRoster,
  ): Promise<void> {
    await this.teardown();
    const generation = ++this.generation;
    this.deps.enterOnlineStage();
    this.view.showLobby({
      code: formatRoomCode(code),
      link: roomLink(code),
      role,
      connected: false,
      waitingForGuest: true,
      pendingGuest: false,
      error: null,
    });
    setRoomLocation(code);

    let identity = saved?.identity;
    if (!identity) identity = await createPlayerIdentity();
    if (generation !== this.generation) return;

    this.draft = savedDraft;
    const transport = this.deps.createTransport(code);
    const room = await OnlineRoom.create({
      code,
      role: saved?.role ?? role,
      identity,
      transport,
      saved,
      onChange: () => {
        if (generation === this.generation) this.handleChange();
      },
      onError: () => {
        if (generation === this.generation) this.handleChange();
      },
    });
    if (generation !== this.generation) {
      await room.leave();
      return;
    }
    this.roomValue = room;
    this.openedMatchId = saved?.descriptor.matchId ?? null;
    // Show restored state immediately, even before the signaling relay answers.
    this.handleChange();
    void room.start();
  }

  private handleChange(): void {
    const room = this.roomValue;
    if (!room) return;
    const matchId = room.descriptor?.matchId ?? null;
    if (matchId !== this.openedMatchId) {
      this.openedMatchId = matchId;
      // A fresh match (or a rematch) starts a fresh draft and presentation.
      this.presenterValue?.dispose();
      this.presenterValue = null;
      this.battleShown = false;
      this.musterShown = false;
      this.draft = undefined;
    }
    this.persist();

    if (room.error && !room.match) {
      this.view.showLobby({
        code: formatRoomCode(room.code),
        link: roomLink(room.code),
        role: room.role,
        connected: room.connected,
        waitingForGuest: true,
        pendingGuest: false,
        error: room.error,
      });
      return;
    }

    const match = room.match;
    if (match?.state) {
      this.showBattle(room);
      return;
    }

    if (room.descriptor && match) {
      if (!match.hasMusterCommitted()) {
        if (!this.musterShown) {
          this.musterShown = true;
          this.view.hide();
          this.deps.beginOnlineMuster(this.draft);
        }
        return;
      }
      if (this.musterShown) {
        this.musterShown = false;
        this.deps.hideMuster();
        this.deps.enterOnlineStage();
      }
      this.view.showMusterWait({
        code: formatRoomCode(room.code),
        connected: room.connected,
        opponentCommitted: match.hasOpponentMusterCommitted(),
      });
      return;
    }

    this.view.showLobby({
      code: formatRoomCode(room.code),
      link: roomLink(room.code),
      role: room.role,
      connected: room.connected,
      waitingForGuest: !room.pendingGuest,
      pendingGuest: room.pendingGuest !== null,
      error: room.error,
    });
  }

  private showBattle(room: OnlineRoom): void {
    const match = room.match!;
    if (!this.battleShown) {
      this.battleShown = true;
      this.musterShown = false;
      const presenter = createOnlinePresenter({
        match,
        seat: room.seat ?? 0,
        player: this.deps.player,
        reducedMotion: this.deps.reducedMotion,
      });
      this.presenterValue = presenter;
      this.view.hide();
      this.deps.beginOnlineBattle(presenter);
    } else {
      // Room changes include newly received match records and frames.
      this.presenterValue?.refresh();
    }
    this.updateBattleConnection(room);
  }

  private updateBattleConnection(room: OnlineRoom): void {
    const presenter = this.presenterValue;
    if (!presenter) return;
    if (!room.connected) {
      this.view.setBanner('Connection lost — waiting for your opponent to reconnect. Your progress is saved.');
      presenter.setNotice('Waiting for your opponent to reconnect.');
      return;
    }
    if (room.error) {
      this.view.setBanner(room.error);
      presenter.setNotice(null);
      return;
    }
    this.view.setBanner(null);
    presenter.setNotice(null);
  }

  private persist(): void {
    const room = this.roomValue;
    if (!room) return;
    const save = room.save();
    if (!save) return;
    const entry = {
      save,
      ...(this.draft && !room.match?.hasMusterCommitted() ? { draft: this.draft } : {}),
    };
    this.persistQueue = this.persistQueue.then(() => saveOnlineRoom(entry)).catch(() => false);
  }

  private async teardown(): Promise<void> {
    this.generation += 1;
    this.view.setBanner(null);
    this.view.hide();
    this.musterShown = false;
    this.battleShown = false;
    this.openedMatchId = null;
    const presenter = this.presenterValue;
    this.presenterValue = null;
    if (presenter) presenter.dispose();
    const room = this.roomValue;
    this.roomValue = null;
    this.draft = undefined;
    if (room) await room.leave();
    await this.persistQueue.catch(() => undefined);
  }
}

export function normalizeOnlineCode(value: string): string {
  return normalizeRoomCode(value);
}
