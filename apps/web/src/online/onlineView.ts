import './online.css';

export interface OnlineViewOptions {
  readonly onLeave: () => void;
  /** Container inside the 2P menu screen for the inline room panel. */
  readonly lobbyElement: HTMLElement;
  /** Toggle the inline room panel against the Create/Join entry panels. */
  readonly setLobbyVisible: (visible: boolean) => void;
}

export interface LobbyViewState {
  readonly code: string;
  readonly link: string;
  readonly role: 'host' | 'guest';
  readonly connected: boolean;
  readonly error: string | null;
}

export interface MusterWaitViewState {
  readonly code: string;
  readonly connected: boolean;
  readonly opponentCommitted: boolean;
}

export interface OnlineView {
  readonly element: HTMLElement;
  readonly banner: HTMLElement;
  showLobby(state: LobbyViewState): void;
  showMusterWait(state: MusterWaitViewState): void;
  showError(title: string, message: string): void;
  hide(): void;
  setBanner(text: string | null): void;
  destroy(): void;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

/** Lobby, waiting and connection-banner UI for online play. */
export function createOnlineView(options: OnlineViewOptions): OnlineView {
  const root = document.createElement('div');
  root.className = 'online-shell';
  root.hidden = true;
  const banner = document.createElement('div');
  banner.className = 'online-banner';
  banner.hidden = true;
  banner.setAttribute('role', 'status');

  let copyFeedback = '';
  let lastLobby: LobbyViewState | null = null;
  let lastMuster: MusterWaitViewState | null = null;

  const copy = async (text: string, item: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      copyFeedback = `${item} copied.`;
    } catch {
      copyFeedback = 'Copy failed — select the text and copy it manually.';
    }
    root.dispatchEvent(new CustomEvent('online-rerender'));
  };

  const handleActionClick = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const container = event.currentTarget;
    if (!(container instanceof HTMLElement)) return;
    const button = target.closest<HTMLElement>('[data-online-action]');
    if (!button || !container.contains(button)) return;
    const action = button.dataset.onlineAction;
    if (action === 'copy-link') {
      void copy(lastLobby?.link ?? '', 'Link');
    } else if (action === 'copy-code') {
      const code = container.querySelector<HTMLElement>('[data-room-code]')?.textContent ?? '';
      void copy(code, 'Code');
    } else if (action === 'leave') {
      options.onLeave();
    }
  };

  root.addEventListener('click', handleActionClick);
  options.lobbyElement.addEventListener('click', handleActionClick);

  const render = (html: string): void => {
    root.innerHTML = `<section class="online-card" aria-live="polite">${html}</section>`;
    root.hidden = false;
  };

  const connectionLine = (connected: boolean, waiting: string): string =>
    `<p class="online-connection ${connected ? 'is-online' : 'is-waiting'}">
      <span class="online-dot" aria-hidden="true"></span>${escapeHtml(
        connected ? 'Peer-to-peer connection active' : waiting,
      )}
    </p>`;

  function feedbackLine(): string {
    return copyFeedback ? `<p class="online-feedback" role="status">${escapeHtml(copyFeedback)}</p>` : '';
  }

  const rerender = (): void => {
    if (lastLobby) renderLobby(lastLobby);
    else if (lastMuster && !root.hidden) renderMuster(lastMuster);
  };
  root.addEventListener('online-rerender', rerender as EventListener);

  function renderLobby(state: LobbyViewState): void {
    if (state.error) {
      options.lobbyElement.innerHTML = `
        <p class="online-error" role="alert">${escapeHtml(state.error)}</p>
        ${feedbackLine()}
        <div class="online-actions">
          <button type="button" class="online-btn" data-online-action="leave">Leave room</button>
        </div>`;
      options.setLobbyVisible(true);
      return;
    }
    const status =
      state.role === 'host'
        ? state.connected
          ? 'Opponent connected. Starting the match…'
          : 'Waiting for your opponent to join…'
        : state.connected
          ? 'Connected. Starting the match…'
          : 'Connecting to the room…';
    const codeBlock =
      state.role === 'host'
        ? `<div class="online-code-row">
            <span class="online-label">Room code</span>
            <code class="online-code" data-room-code>${escapeHtml(state.code)}</code>
            <button type="button" class="online-btn online-btn--small" data-online-action="copy-code">Copy code</button>
            <button type="button" class="online-btn online-btn--small" data-online-action="copy-link">Copy link</button>
          </div>`
        : `<div class="online-code-row">
            <span class="online-label">Room code</span>
            <code class="online-code" data-room-code>${escapeHtml(state.code)}</code>
          </div>`;
    options.lobbyElement.innerHTML = `
      <p class="online-status" role="status">${escapeHtml(status)}</p>
      ${codeBlock}
      ${feedbackLine()}
      <div class="online-actions">
        <button type="button" class="online-btn" data-online-action="leave">Leave room</button>
      </div>`;
    options.setLobbyVisible(true);
  }

  function renderMuster(state: MusterWaitViewState): void {
    const opponent = state.opponentCommitted
      ? 'Both armies are committed. Revealing rosters and preparing the battlefield…'
      : state.connected
        ? 'Your army is committed. Waiting for your opponent to commit theirs.'
        : 'Your army is committed. The connection dropped — it will continue when your opponent reconnects.';
    render(`
      <p class="online-kicker">2P · Private muster</p>
      <h2 class="online-title">Army committed</h2>
      <p class="online-status">${escapeHtml(opponent)}</p>
      <div class="online-request">
        <span class="online-label">Room code</span>
        <code class="online-code" data-room-code>${escapeHtml(state.code)}</code>
      </div>
      <p class="online-hint">Your opponent sees your roster only after both players have committed. Progress is saved in this browser.</p>
      ${connectionLine(state.connected, 'Waiting for your opponent')}
      <div class="online-footer">
        <button type="button" class="online-btn" data-online-action="leave">Leave match</button>
      </div>`);
  }

  function renderError(title: string, message: string): void {
    render(`
      <p class="online-kicker">2P · Online arena</p>
      <h2 class="online-title">${escapeHtml(title)}</h2>
      <p class="online-error" role="alert">${escapeHtml(message)}</p>
      <p class="online-hint">Reload the page to retry this room while keeping saved progress, or leave and create a new room.</p>
      <div class="online-footer">
        <button type="button" class="online-btn" data-online-action="leave">Leave room</button>
      </div>`);
  }

  return {
    element: root,
    banner,
    showLobby: (state) => {
      copyFeedback = '';
      lastLobby = state;
      lastMuster = null;
      root.hidden = true;
      renderLobby(state);
    },
    showMusterWait: (state) => {
      copyFeedback = '';
      lastMuster = state;
      lastLobby = null;
      options.setLobbyVisible(false);
      root.hidden = false;
      renderMuster(state);
    },
    showError: (title, message) => {
      lastLobby = null;
      lastMuster = null;
      options.setLobbyVisible(false);
      root.hidden = false;
      renderError(title, message);
    },
    hide: () => {
      root.hidden = true;
      root.replaceChildren();
      options.setLobbyVisible(false);
      options.lobbyElement.replaceChildren();
      lastLobby = null;
      lastMuster = null;
      copyFeedback = '';
    },
    setBanner: (text) => {
      banner.hidden = text === null;
      banner.textContent = text ?? '';
    },
    destroy: () => {
      root.removeEventListener('click', handleActionClick);
      options.lobbyElement.removeEventListener('click', handleActionClick);
      options.lobbyElement.replaceChildren();
      root.remove();
      banner.remove();
    },
  };
}
