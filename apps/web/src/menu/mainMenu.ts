import { escapeHtml } from '../match/html';
import { PRESETS, type PresetId } from '../match/presets';
import { randomSeed, type MatchConfig } from '../match/session';
import {
  TOKEN_VARIANTS,
  TOKEN_VARIANT_LABELS,
  type TokenVariant,
} from '../tokens/model';
import './menu.css';

export type MenuScreen = 'home' | '1p' | '2p' | 'settings';

export interface MainMenuOptions {
  readonly initialConfig: MatchConfig;
  readonly tokenVariant: TokenVariant;
  readonly onStartMatch: (config: MatchConfig) => void;
  readonly onTokenVariantChange: (variant: TokenVariant) => void;
}

export interface MainMenu {
  readonly element: HTMLElement;
  show(screen?: MenuScreen): void;
  hide(): void;
  getScreen(): MenuScreen | null;
  isOpen(): boolean;
  setConfig(config: MatchConfig): void;
  setTokenVariant(variant: TokenVariant): void;
  destroy(): void;
}

function isPresetId(value: string): value is PresetId {
  return PRESETS.some((preset) => preset.id === value);
}

function presetOptions(): string {
  return PRESETS.map(
    (preset) => `<option value="${preset.id}">${escapeHtml(preset.name)}</option>`,
  ).join('');
}

function tokenOptions(selected: TokenVariant): string {
  return TOKEN_VARIANTS.map(
    (variant) =>
      `<button type="button" class="menu-choice token-option" data-token-variant="${variant}" aria-pressed="${
        variant === selected
      }">${escapeHtml(TOKEN_VARIANT_LABELS[variant])}</button>`,
  ).join('');
}

/** Main menu and its sub-screens: 1P scenarios, 2P placeholder and settings. */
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
              <span class="menu-option-hint">Peer-to-peer multiplayer</span>
            </span>
          </button>
          <button type="button" class="menu-option" data-menu-action="settings">
            <span class="menu-option-key" aria-hidden="true">3</span>
            <span class="menu-option-copy">
              <span class="menu-option-label">Settings</span>
              <span class="menu-option-hint">Token appearance</span>
            </span>
          </button>
        </nav>
      </section>

      <section class="menu-screen" data-screen="1p" aria-label="Single player" hidden>
        <p class="menu-kicker">1P · Single player</p>
        <h2 class="menu-heading">Choose scenario</h2>
        <p class="menu-detail">Pick the armies for both sides and optionally set the battle seed.</p>
        <form class="scenario-form" novalidate aria-label="Scenario">
          <label class="menu-field">
            <span>Your army (Player 1)</span>
            <select id="scenario-p1">${presetOptions()}</select>
          </label>
          <label class="menu-field">
            <span>AI army (Player 2)</span>
            <select id="scenario-p2">${presetOptions()}</select>
          </label>
          <label class="menu-field">
            <span>Seed (optional)</span>
            <input id="scenario-seed" type="text" inputmode="numeric" autocomplete="off" placeholder="Random" />
          </label>
          <p class="scenario-error" role="alert" hidden></p>
          <div class="menu-actions">
            <button type="button" class="menu-btn" data-menu-action="back">Back</button>
            <button type="submit" class="menu-btn menu-btn--primary">Start match</button>
          </div>
        </form>
      </section>

      <section class="menu-screen" data-screen="2p" aria-label="Two player multiplayer" hidden>
        <p class="menu-kicker">2P · Multiplayer</p>
        <h2 class="menu-heading">Peer-to-peer</h2>
        <p class="menu-notice">Peer-to-peer multiplayer has not yet been implemented.</p>
        <div class="menu-actions">
          <button type="button" class="menu-btn" data-menu-action="back">Back</button>
        </div>
      </section>

      <section class="menu-screen" data-screen="settings" aria-label="Settings" hidden>
        <p class="menu-kicker">Main menu</p>
        <h2 class="menu-heading">Settings</h2>
        <div class="menu-setting">
          <div class="menu-setting-copy">
            <h3 class="menu-setting-label">Tokens</h3>
            <p class="menu-detail">Choose how soldier tokens are drawn on the board.</p>
          </div>
          <div class="menu-choices" role="group" aria-label="Token style">
            ${tokenOptions(options.tokenVariant)}
          </div>
        </div>
        <div class="menu-actions">
          <button type="button" class="menu-btn" data-menu-action="back">Back</button>
        </div>
      </section>
    </div>`;

  const screens = [...root.querySelectorAll<HTMLElement>('[data-screen]')];
  const form = root.querySelector<HTMLFormElement>('.scenario-form')!;
  const p1Select = root.querySelector<HTMLSelectElement>('#scenario-p1')!;
  const p2Select = root.querySelector<HTMLSelectElement>('#scenario-p2')!;
  const seedInput = root.querySelector<HTMLInputElement>('#scenario-seed')!;
  const errorEl = root.querySelector<HTMLParagraphElement>('.scenario-error')!;
  const tokenButtons = [...root.querySelectorAll<HTMLButtonElement>('.token-option')];

  let activeScreen: MenuScreen | null = null;
  let currentTokenVariant = options.tokenVariant;

  const hideError = (): void => {
    errorEl.hidden = true;
    errorEl.textContent = '';
  };

  const setConfig = (config: MatchConfig): void => {
    p1Select.value = config.p1Preset;
    p2Select.value = config.p2Preset;
    seedInput.value = String(config.seed);
    hideError();
  };
  setConfig(options.initialConfig);

  const setTokenVariant = (variant: TokenVariant): void => {
    currentTokenVariant = variant;
    for (const button of tokenButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.tokenVariant === variant));
    }
  };

  const setScreen = (screen: MenuScreen): void => {
    activeScreen = screen;
    for (const section of screens) {
      section.hidden = section.dataset.screen !== screen;
    }
    hideError();
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const actionButton = target.closest<HTMLElement>('[data-menu-action]');
    if (actionButton && root.contains(actionButton)) {
      const action = actionButton.dataset.menuAction;
      if (action === '1p' || action === '2p' || action === 'settings') {
        setScreen(action);
      } else if (action === 'back') {
        setScreen('home');
      }
      return;
    }

    const tokenButton = target.closest<HTMLButtonElement>('.token-option');
    if (!tokenButton || !root.contains(tokenButton)) return;
    const variant = tokenButton.dataset.tokenVariant as TokenVariant | undefined;
    if (!variant || !TOKEN_VARIANTS.includes(variant)) return;
    if (variant === currentTokenVariant) return;
    setTokenVariant(variant);
    options.onTokenVariantChange(variant);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const p1 = p1Select.value;
    const p2 = p2Select.value;
    if (!isPresetId(p1) || !isPresetId(p2)) {
      errorEl.textContent = 'Choose an army for both sides.';
      errorEl.hidden = false;
      return;
    }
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
    options.onStartMatch({ p1Preset: p1, p2Preset: p2, seed });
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
    setConfig,
    setTokenVariant,
    destroy: () => {
      root.remove();
    },
  };
}
