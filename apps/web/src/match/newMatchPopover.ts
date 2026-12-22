import { PRESETS, type PresetId } from './presets';
import { randomSeed, type MatchConfig } from './session';
import { escapeHtml } from './html';
import './match.css';

export interface NewMatchOptions {
  readonly initialConfig: MatchConfig;
  readonly onStart: (config: MatchConfig) => void;
}

export interface NewMatchPopover {
  readonly element: HTMLElement;
  toggle(): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  setConfig(config: MatchConfig): void;
  destroy(): void;
}

function isPresetId(value: string): value is PresetId {
  return PRESETS.some((preset) => preset.id === value);
}

/** Compact popover for starting a fresh match against the AI with chosen armies. */
export function createNewMatchPopover(options: NewMatchOptions): NewMatchPopover {
  const root = document.createElement('div');
  root.className = 'new-match';

  const presetOptions = PRESETS.map(
    (preset) => `<option value="${preset.id}">${escapeHtml(preset.name)}</option>`,
  ).join('');

  root.innerHTML = `<button type="button" class="view-btn new-match-toggle" id="new-match-toggle" aria-haspopup="dialog" aria-expanded="false" title="Start a fresh match against the AI.">New match</button>
    <form class="new-match-popover" hidden novalidate aria-label="New match">
      <p class="new-match-title">New match</p>
      <label class="new-match-field"><span>Your army (Player 1)</span>
        <select id="new-match-p1">${presetOptions}</select>
      </label>
      <label class="new-match-field"><span>AI army (Player 2)</span>
        <select id="new-match-p2">${presetOptions}</select>
      </label>
      <label class="new-match-field"><span>Seed (optional)</span>
        <input id="new-match-seed" type="text" inputmode="numeric" autocomplete="off" placeholder="Random" />
      </label>
      <p class="new-match-error" role="alert" hidden></p>
      <button type="submit" class="panel-btn panel-btn--primary">Start match</button>
    </form>`;

  const toggleButton = root.querySelector<HTMLButtonElement>('#new-match-toggle')!;
  const form = root.querySelector<HTMLFormElement>('.new-match-popover')!;
  const p1Select = root.querySelector<HTMLSelectElement>('#new-match-p1')!;
  const p2Select = root.querySelector<HTMLSelectElement>('#new-match-p2')!;
  const seedInput = root.querySelector<HTMLInputElement>('#new-match-seed')!;
  const errorEl = root.querySelector<HTMLParagraphElement>('.new-match-error')!;

  const setOpen = (open: boolean): void => {
    form.hidden = !open;
    toggleButton.setAttribute('aria-expanded', String(open));
    if (!open) errorEl.hidden = true;
  };

  const setConfig = (config: MatchConfig): void => {
    p1Select.value = config.p1Preset;
    p2Select.value = config.p2Preset;
    seedInput.value = String(config.seed);
  };
  setConfig(options.initialConfig);

  toggleButton.addEventListener('click', () => setOpen(form.hidden));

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
    errorEl.hidden = true;
    options.onStart({ p1Preset: p1, p2Preset: p2, seed });
    setOpen(false);
  });

  const handlePointerDown = (event: PointerEvent): void => {
    if (form.hidden) return;
    const target = event.target;
    if (target instanceof Node && !root.contains(target)) setOpen(false);
  };
  document.addEventListener('pointerdown', handlePointerDown);

  return {
    element: root,
    toggle: () => setOpen(form.hidden),
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => !form.hidden,
    setConfig,
    destroy: () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      root.remove();
    },
  };
}
