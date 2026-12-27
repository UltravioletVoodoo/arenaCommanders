import type { Decision, GameState, OrderPlan, PlayerId } from '@arena/engine';
import type { MatchFrame, OnlineMatch } from '@arena/net';
import type { FramePlayer } from '../animation/animator';
import { createFrameSequence, type FrameSequence } from '../animation/playback';
import type { FrameSoundPlayer } from '../audio/player';
import { eventText } from '../match/presentation';
import { createReplayTimelineRecorder, type ReplayTimeline } from '../match/replayTimeline';
import type { LogEntry, MatchView } from '../match/session';
import './online.css';

let nextOnlineMatchId = 1_000_000;

export interface OnlinePresenterOptions {
  readonly match: OnlineMatch;
  readonly seat: PlayerId;
  readonly player: FramePlayer;
  /** Client-local combat sounds, offered every presented frame. */
  readonly sound?: FrameSoundPlayer;
  readonly reducedMotion?: boolean;
  readonly schedule?: (callback: () => void, delayMs: number) => unknown;
}

/**
 * Drives the existing board UI from verified OnlineMatch state. Local input
 * only records a signed choice; a view transition appears when OnlineMatch has
 * accepted it. Remote decisions arrive through the same callback path.
 */
export function createOnlinePresenter(options: OnlinePresenterOptions) {
  const match = options.match;
  const seat = options.seat;
  const player = options.player;
  const sound = options.sound;
  const reducedMotion = options.reducedMotion === true;
  const schedule =
    options.schedule ??
    ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs));

  const config = {
    p1Roster: { soldiers: [] },
    p2Preset: 'men-at-arms' as const,
    seed: match.descriptor.seed,
  };
  // Never collide with the local AI presenter's incrementing small ids: the
  // planning layer keys draft/stance resets on (matchId, round, seat).
  const uiMatchId = nextOnlineMatchId++;

  const listeners = new Set<(view: MatchView) => void>();
  let queue: MatchFrame[] = [];
  let sequence: FrameSequence | null = null;
  let previousState: GameState = match.state!;
  let shownState: GameState = match.state!;
  let shownLogEnd = -1;
  let busy = false;
  let runId = 0;
  let notice: string | null = null;
  let speed = 1;
  let currentView: MatchView;

  const allLogEntries = (state: GameState): LogEntry[] =>
    state.events.map((event, index) => ({
      id: index,
      type: event.type,
      text: eventText(event, state),
      notable: event.notable === true,
      round: typeof event.round === 'number' ? event.round : state.round,
    }));

  const openingState = match.state!;
  const recorder = createReplayTimelineRecorder({
    opening: openingState,
    config,
    matchId: uiMatchId,
    localSeat: seat,
    openingLogs: allLogEntries(openingState),
    // Only the initial gameStart belongs to the opening position. Any later
    // event means this workspace was restored mid-match and missed the start.
    replayable: openingState.events.length <= 1,
  });

  const publish = (view: MatchView): void => {
    currentView = view;
    for (const listener of listeners) listener(view);
  };

  const waitingNotice = (): string | null => {
    if (notice) return notice;
    if (match.blocked) return `Match paused: ${match.blocked}`;
    return null;
  };

  const restingView = (): MatchView => {
    const state = match.state!;
    const logEntries = allLogEntries(state);
    const log = { logEntries, matchId: uiMatchId, round: state.round, config, localSeat: seat };
    const paused = waitingNotice();

    if (match.phase === 'finished' || match.resignedBy !== null) {
      return {
        ...log,
        state,
        screen: 'victory',
        prompt: null,
        result: match.result,
        ...(paused ? { notice: paused } : {}),
      };
    }
    if (match.blocked) {
      return { ...log, state, screen: 'waiting', prompt: null, notice: waitingNotice()!, waitKind: 'paused' };
    }
    if (state.phase === 'planning' && match.hasPlanCommitted(state.round)) {
      return {
        ...log,
        state,
        screen: 'waiting',
        prompt: null,
        waitKind: 'opponent-plan',
        ...(paused ? { notice: paused } : {}),
      };
    }
    const prompt = match.pending;
    if (prompt) {
      if (prompt.chooser === seat) {
        return { ...log, state, screen: 'prompt', prompt, ...(paused ? { notice: paused } : {}) };
      }
      return {
        ...log,
        state,
        screen: 'waiting',
        prompt: null,
        waitKind: 'opponent-decision',
        ...(paused ? { notice: paused } : {}),
      };
    }
    return { ...log, state, screen: 'planning', prompt: null, ...(paused ? { notice: paused } : {}) };
  };

  const presentingView = (state: GameState, logEnd: number): MatchView => {
    const authoritative = match.state!;
    const logEntries = allLogEntries(authoritative);
    return {
      state,
      screen: 'presenting',
      prompt: null,
      logEntries: logEnd >= 0 ? logEntries.slice(0, logEnd + 1) : [],
      matchId: uiMatchId,
      round: state.round,
      config,
      localSeat: seat,
    };
  };

  const play = async (id: number): Promise<void> => {
    busy = true;
    const active = createFrameSequence({
      player,
      ...(sound ? { sound } : {}),
      getSpeed: () => speed,
      schedule,
      isCurrent: () => id === runId,
      beforeAnimation: (state, logEnd) => {
        publish(presentingView(state, logEnd));
      },
      commit: (state, logEnd) => {
        previousState = state;
        shownState = state;
        shownLogEnd = logEnd;
        publish(presentingView(shownState, shownLogEnd));
      },
    });
    sequence = active;
    while (queue.length > 0 && id === runId) {
      const batch = queue.splice(0);
      const result = await active.run(batch, {
        state: previousState,
        logEnd: shownLogEnd,
      });
      if (id !== runId) return;
      previousState = result.state;
      shownState = result.state;
      shownLogEnd = result.logEnd;
      if (!result.completed) return;
    }
    if (id !== runId) return;
    if (sequence === active) sequence = null;
    busy = false;
    publish(restingView());
  };

  const onMatchChange = (): void => {
    const frames = match.consumeFrames();
    if (frames.length > 0 && match.state) {
      queue.push(...frames);
      recorder.append(frames, allLogEntries(match.state));
    }
    if (!match.state) return;
    if (queue.length > 0 && !reducedMotion) {
      if (!busy) {
        shownState = previousState;
        runId += 1;
        void play(runId);
      }
      return;
    }
    if (busy) return; // Playback will publish the terminal view.
    previousState = match.state;
    shownState = match.state;
    shownLogEnd = match.state.events.length - 1;
    queue = [];
    publish(restingView());
  };

  currentView = restingView();

  return {
    get view(): MatchView {
      return currentView;
    },
    get busy(): boolean {
      return busy;
    },
    lockOrders(plan: OrderPlan): void {
      if (busy || !match.state || match.phase !== 'planning') return;
      notice = null;
      void match.commitPlan(plan).catch((error: unknown) => {
        notice = error instanceof Error ? error.message : String(error);
        publish(restingView());
      });
    },
    answer(decision: Decision): void {
      if (busy) return;
      notice = null;
      void match.decide(decision).catch((error: unknown) => {
        notice = error instanceof Error ? error.message : String(error);
        publish(restingView());
      });
    },
    subscribe(listener: (view: MatchView) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setSpeed(next: number): void {
      speed = Number.isFinite(next) && next > 0 ? next : 1;
    },
    /** Complete match timeline when this tab observed the match from its opening. */
    replayTimeline(): ReplayTimeline | null {
      return recorder.timeline(match.result);
    },
    /** Called after the room reports any match or connection change. */
    refresh(): void {
      onMatchChange();
    },
    setNotice(next: string | null): void {
      notice = next;
      if (!busy) publish(restingView());
    },
    dispose(): void {
      runId += 1;
      sequence?.cancel();
      sequence = null;
      queue = [];
      busy = false;
      player.cancel();
      sound?.cancel();
      recorder.clear();
      listeners.clear();
    },
  };
}

export type OnlinePresenter = ReturnType<typeof createOnlinePresenter>;
