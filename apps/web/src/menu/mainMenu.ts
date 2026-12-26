import { randomSeed } from '../match/session';
import { formatRoomCode, validRoomCode } from '../online/code';
import './menu.css';

export type MenuScreen = 'home' | '1p' | '2p';

export interface MainMenuOptions {
  readonly initialSeed: number;
  /** The seed was chosen; open the muster screen next. */
  readonly onStartMatch: (seed: number) => void;
  /** Open a fresh peer-to-peer room. */
  readonly onCreateOnline?: () => void;
  /** Join an existing room by code. */
  readonly onJoinOnline?: (code: string) => void;
}

export interface MainMenu {
  readonly element: HTMLElement;
  show(screen?: MenuScreen): void;
  hide(): void;
  getScreen(): MenuScreen | null;
  isOpen(): boolean;
  setSeed(seed: number): void;
  setJoinCode(code: string): void;
  readonly onlineRoom: HTMLElement;
  setOnlineRoomVisible(visible: boolean): void;
  destroy(): void;
}

/** Main menu and its 1P/2P sub-screens. */
export function createMainMenu(options: MainMenuOptions): MainMenu {
  const root = document.createElement('div');
  root.className = 'main-menu';
  root.hidden = true;

  root.innerHTML = `
    <div class="menu-panel">
      <section class="menu-screen menu-home" data-screen="home" aria-label="Main menu">
        <p class="menu-kicker">Tactical arena duel</p>
        <h1 class="menu-title">Arena Commanders</h1>
        <p class="menu-subtitle">Command your soldiers. Outmanoeuvre your opponent.</p>
        <nav class="menu-options" aria-label="Main menu options">
          <button type="button" class="menu-option" data-menu-action="1p">
            <span class="menu-option-key" aria-hidden="true">1</span>
            <span class="menu-option-copy">
              <span class="menu-option-label">1P</span>
              <span class="menu-option-hint">Single player vs AI</span>
            </span>
          </button>
          <button type="button" class="menu-option" data-menu-action="2p">
            <span class="menu-option-key" aria-hidden="true">2</span>
            <span class="menu-option-copy">
              <span class="menu-option-label">2P</span>
              <span class="menu-option-hint">Online peer-to-peer</span>
            </span>
          </button>
        </nav>
      </section>

      <section class="menu-screen" data-screen="1p" aria-label="Single player" hidden>
        <p class="menu-kicker">1P · Single player</p>
        <h2 class="menu-heading">Muster your army</h2>
        <p class="menu-detail">Spend 50 coins on four soldiers from your own shop, then face a randomly mustered AI army. A seed fixes both the dice and which preset the AI fields.</p>
        <form class="scenario-form" novalidate aria-label="Battle seed">
          <label class="menu-field">
            <span>Seed (optional)</span>
            <input id="scenario-seed" type="text" inputmode="numeric" autocomplete="off" placeholder="Random" />
          </label>
          <p class="scenario-error" role="alert" hidden></p>
          <div class="menu-actions">
            <button type="button" class="menu-btn" data-menu-action="back">Back</button>
            <button type="submit" class="menu-btn menu-btn--primary">Muster army</button>
          </div>
        </form>
      </section>

      <section class="menu-screen" data-screen="2p" aria-label="Online multiplayer" hidden>
        <p class="menu-kicker">2P · Multiplayer</p>
        <h2 class="menu-heading">Online play</h2>
        <div class="online-split" data-online-entry>
          <section class="online-panel" aria-labelledby="online-create-heading">
            <h3 class="online-panel-heading" id="online-create-heading">Create Room</h3>
            <div class="menu-actions online-panel-actions">
              <button type="button" class="menu-btn menu-btn--primary" data-menu-action="create-online">Create Room</button>
            </div>
          </section>
          <form class="online-panel online-join-form" novalidate aria-labelledby="online-join-heading">
            <h3 class="online-panel-heading" id="online-join-heading">Join Room</h3>
            <label class="menu-field">
              <span>Room code</span>
              <input id="online-code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />
            </label>
            <p class="scenario-error online-code-error" role="alert" hidden></p>
            <div class="menu-actions online-panel-actions">
              <button type="submit" class="menu-btn">Join Room</button>
            </div>
          </form>
        </div>
        <div class="online-room" data-online-room hidden></div>
        <div class="menu-actions" data-online-back>
          <button type="button" class="menu-btn" data-menu-action="back">Back</button>
        </div>
      </section>
    </div>`;

  const screens = [...root.querySelectorAll<HTMLElement>('[data-screen]')];
  const form = root.querySelector<HTMLFormElement>('.scenario-form')!;
  const seedInput = root.querySelector<HTMLInputElement>('#scenario-seed')!;
  const errorEl = root.querySelector<HTMLParagraphElement>('.scenario-error')!;
  const joinForm = root.querySelector<HTMLFormElement>('.online-join-form')!;
  const joinInput = root.querySelector<HTMLInputElement>('#online-code')!;
  const joinError = root.querySelector<HTMLParagraphElement>('.online-code-error')!;
  const onlineEntry = root.querySelector<HTMLElement>('[data-online-entry]')!;
  const onlineRoom = root.querySelector<HTMLElement>('[data-online-room]')!;
  const onlineBack = root.querySelector<HTMLElement>('[data-online-back]')!;
  let activeScreen: MenuScreen | null = null;

  const hideError = (): void => {
    errorEl.hidden = true;
    errorEl.textContent = '';
  };

  const hideJoinError = (): void => {
    joinError.hidden = true;
    joinError.textContent = '';
  };

  const setJoinCode = (code: string): void => {
    joinInput.value = code;
    hideJoinError();
  };

  const setSeed = (seed: number): void => {
    seedInput.value = String(seed);
    hideError();
  };
  setSeed(options.initialSeed);

  const setOnlineRoomVisible = (visible: boolean): void => {
    onlineEntry.hidden = visible;
    onlineRoom.hidden = !visible;
    onlineBack.hidden = visible;
    if (!visible) onlineRoom.replaceChildren();
  };

  const setScreen = (screen: MenuScreen): void => {
    activeScreen = screen;
    for (const section of screens) {
      section.hidden = section.dataset.screen !== screen;
    }
    if (screen !== '2p') setOnlineRoomVisible(false);
    hideError();
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionButton = target.closest<HTMLElement>('[data-menu-action]');
    if (actionButton && root.contains(actionButton)) {
      const action = actionButton.dataset.menuAction;
      if (action === '1p' || action === '2p') {
        setScreen(action);
        hideJoinError();
      } else if (action === 'create-online') {
        options.onCreateOnline?.();
      } else if (action === 'back') {
        setScreen('home');
      }
      return;
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = seedInput.value.trim();
    let seed: number;
    if (raw === '') {
      seed = randomSeed();
    } else if (/^\d+$/.test(raw)) {
      seed = Number(raw) >>> 0;
    } else {
      errorEl.textContent = 'Seed must be a non-negative whole number, or left blank.';
      errorEl.hidden = false;
      return;
    }
    hideError();
    options.onStartMatch(seed);
  });

  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = joinInput.value.trim();
    if (!validRoomCode(raw)) {
      joinError.textContent = 'Enter the full room code from the invitation, including all four groups.';
      joinError.hidden = false;
      return;
    }
    hideJoinError();
    joinInput.value = formatRoomCode(raw);
    options.onJoinOnline?.(formatRoomCode(raw));
  });

  return {
    element: root,
    show: (screen = 'home') => {
      root.hidden = false;
      setScreen(screen);
    },
    hide: () => {
      root.hidden = true;
      activeScreen = null;
    },
    getScreen: () => activeScreen,
    isOpen: () => !root.hidden,
    setSeed,
    setJoinCode,
    onlineRoom,
    setOnlineRoomVisible,
    destroy: () => {
      root.remove();
    },
  };
}
