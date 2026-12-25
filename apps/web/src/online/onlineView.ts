import './online.css';

export interface OnlineViewOptions {
  readonly onAdmit: () => void;
  readonly onReject: () => void;
  readonly onLeave: () => void;
}

export interface LobbyViewState {
  readonly code: string;
  readonly link: string;
  readonly role: 'host' | 'guest';
  readonly connected: boolean;
  readonly waitingForGuest: boolean;
  readonly pendingGuest: boolean;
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

  const copy = async (text: string, item: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      copyFeedback = `${item} copied.`;
    } catch {
      copyFeedback = 'Copy failed — select the text and copy it manually.';
    }
    root.dispatchEvent(new CustomEvent('online-rerender'));
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>('[data-online-action]');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.onlineAction;
    if (action === 'copy-link' || action === 'copy-code') {
      const input = root.querySelector<HTMLInputElement>('#online-link');
      const code = root.querySelector<HTMLElement>('[data-room-code]')?.textContent ?? '';
      void copy(action === 'copy-link' ? (input?.value ?? '') : code, action === 'copy-link' ? 'Link' : 'Code');
    } else if (action === 'admit') {
      options.onAdmit();
    } else if (action === 'reject') {
      options.onReject();
    } else if (action === 'leave') {
      options.onLeave();
    }
  });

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

  const codeBlock = (state: { code: string; link: string }): string => `
    <div class="online-share">
      <div class="online-code-row">
        <span class="online-label">Room code</span>
        <code class="online-code" data-room-code>${escapeHtml(state.code)}</code>
        <button type="button" class="online-btn online-btn--small" data-online-action="copy-code">Copy code</button>
      </div>
      <label class="online-label" for="online-link">Shareable link</label>
      <div class="online-link-row">
        <input id="online-link" class="online-link" type="text" readonly value="${escapeHtml(state.link)}" />
        <button type="button" class="online-btn online-btn--small" data-online-action="copy-link">Copy link</button>
      </div>
      <p class="online-hint">The code and link are the invitation. Anyone who has them can ask to join this room; the host approves a new opponent.</p>
    </div>`;

  let lastLobby: LobbyViewState | null = null;
  let lastMuster: MusterWaitViewState | null = null;

  const rerender = (): void => {
    if (lastLobby && !root.hidden) renderLobby(lastLobby);
    else if (lastMuster && !root.hidden) renderMuster(lastMuster);
  };
  root.addEventListener('online-rerender', rerender as EventListener);

  function feedbackLine(): string {
    return copyFeedback ? `<p class="online-feedback" role="status">${escapeHtml(copyFeedback)}</p>` : '';
  }

  function renderLobby(state: LobbyViewState): void {
    if (state.error) {
      renderError('Online connection problem', state.error);
      return;
    }
    const heading = state.role === 'host' ? 'Your room is open' : 'Joining the room';
    const status =
      state.role === 'host'
        ? state.pendingGuest
          ? 'A player has the code and wants to join.'
          : state.connected && !state.waitingForGuest
            ? 'Opponent connected. Preparing muster…'
            : 'Waiting for your opponent to open the link or enter the code.'
        : state.connected
          ? 'Connected to the host. Waiting for admission…'
          : 'Looking for the host on the public signaling relays…';
    const pending =
      state.role === 'host' && state.pendingGuest
        ? `<div class="online-request">
            <p><strong>Admit this player?</strong> Only admit someone you shared the room with.</p>
            <div class="online-actions">
              <button type="button" class="online-btn online-btn--primary" data-online-action="admit">Admit player</button>
              <button type="button" class="online-btn" data-online-action="reject">Decline</button>
            </div>
          </div>`
        : '';
    render(`
      <p class="online-kicker">2P · Online arena</p>
      <h2 class="online-title">${heading}</h2>
      <p class="online-status">${escapeHtml(status)}</p>
      ${codeBlock(state)}
      ${pending}
      ${connectionLine(state.connected, state.role === 'host' ? 'Waiting for an opponent to connect' : 'Waiting for the host')}
      <p class="online-privacy">Game data goes directly between the two browsers. Public relays only introduce the peers. Some restrictive networks cannot make a direct WebRTC connection.</p>
      ${feedbackLine()}
      <div class="online-footer">
        <button type="button" class="online-btn" data-online-action="leave">Leave room</button>
      </div>`);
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
      root.hidden = false;
      renderLobby(state);
    },
    showMusterWait: (state) => {
      copyFeedback = '';
      lastMuster = state;
      lastLobby = null;
      root.hidden = false;
      renderMuster(state);
    },
    showError: (title, message) => {
      lastLobby = null;
      lastMuster = null;
      root.hidden = false;
      renderError(title, message);
    },
    hide: () => {
      root.hidden = true;
      root.replaceChildren();
      lastLobby = null;
      lastMuster = null;
    },
    setBanner: (text) => {
      banner.hidden = text === null;
      banner.textContent = text ?? '';
    },
    destroy: () => {
      root.remove();
      banner.remove();
    },
  };
}
