import { buttonClass } from '../ui/button';
import { randomSeed } from './session';
import './match.css';

export interface NewMatchOptions {
  readonly initialSeed: number;
  /** A valid battle seed was chosen; open mustering for a fresh match. */
  readonly onStart: (seed: number) => void;
}

export interface NewMatchPopover {
  readonly element: HTMLElement;
  toggle(): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  setSeed(seed: number): void;
  destroy(): void;
}

/** Compact popover for starting a fresh match against the AI. */
export function createNewMatchPopover(options: NewMatchOptions): NewMatchPopover {
  const root = document.createElement('div');
  root.className = 'new-match';

  root.innerHTML = `<button type="button" class="view-btn panel-toggle new-match-toggle" id="new-match-toggle" aria-haspopup="dialog" aria-expanded="false" title="Muster a fresh army against the AI.">New match</button>
    <form class="new-match-popover" hidden novalidate aria-label="New match">
      <p class="new-match-title">New match</p>
      <label class="new-match-field"><span>Seed (optional)</span>
        <input id="new-match-seed" type="text" inputmode="numeric" autocomplete="off" placeholder="Random" />
      </label>
      <p class="new-match-error" role="alert" hidden></p>
      <button type="submit" class="${buttonClass({ variant: 'primary' })}">Muster army</button>
    </form>`;

  const toggleButton = root.querySelector<HTMLButtonElement>('#new-match-toggle')!;
  const form = root.querySelector<HTMLFormElement>('.new-match-popover')!;
  const seedInput = root.querySelector<HTMLInputElement>('#new-match-seed')!;
  const errorEl = root.querySelector<HTMLParagraphElement>('.new-match-error')!;

  const setOpen = (open: boolean): void => {
    form.hidden = !open;
    toggleButton.setAttribute('aria-expanded', String(open));
    if (!open) errorEl.hidden = true;
  };

  const setSeed = (seed: number): void => {
    seedInput.value = String(seed);
  };
  setSeed(options.initialSeed);

  toggleButton.addEventListener('click', () => setOpen(form.hidden));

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
    errorEl.hidden = true;
    options.onStart(seed);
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
    setSeed,
    destroy: () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      root.remove();
    },
  };
}
