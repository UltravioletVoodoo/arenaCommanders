import { marked } from 'marked';
import rulebookSource from '../../../../docs/rulebook.md?raw';
import rulebookChangesSource from '../../../../docs/rulebook-changes.md?raw';
import originalPdfUrl from '../../../../Official Rulebook.pdf?url';
import { buttonClass } from '../ui/button';
import type { RulebookTab } from './route';
import './rulebook.css';

export interface RulebookViewOptions {
  readonly onClose?: () => void;
  readonly onTabChange?: (tab: RulebookTab) => void;
}

export interface RulebookView {
  readonly element: HTMLElement;
  show(tab?: RulebookTab): void;
  hide(): void;
  isOpen(): boolean;
  getTab(): RulebookTab | null;
  destroy(): void;
}

const pageModules = import.meta.glob<string>('./archive/page-*.webp', {
  eager: true,
  import: 'default',
});

const archivePageUrls = Object.entries(pageModules)
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([, url]) => url);

function renderedRulebookHtml(source: string): string {
  return marked.parse(source, { async: false, gfm: true });
}

function archivePagesHtml(): string {
  return archivePageUrls
    .map(
      (url, index) =>
        `<figure class="rulebook-archive-page">` +
        `<img src="${url}" alt="Original rulebook page ${index + 1}" loading="lazy" decoding="async" />` +
        `<figcaption>Page ${index + 1}</figcaption>` +
        `</figure>`,
    )
    .join('');
}

/** Full-screen living rulebook viewer with a tab for the original PDF archive. */
export function createRulebookView(options: RulebookViewOptions = {}): RulebookView {
  const root = document.createElement('div');
  root.className = 'rulebook-view';
  root.hidden = true;

  root.innerHTML = `
    <div class="rulebook-panel" role="dialog" aria-modal="true" aria-labelledby="rulebook-title">
      <header class="rulebook-header">
        <div class="rulebook-heading">
          <p class="rulebook-kicker">Arena Commanders</p>
          <h1 class="rulebook-title" id="rulebook-title">Rulebook</h1>
        </div>
        <div class="rulebook-controls">
          <button type="button" class="${buttonClass({ size: 'small' })}" data-rulebook-action="back">Back</button>
        </div>
      </header>
      <nav class="rulebook-tabs" role="tablist" aria-label="Rulebook edition">
        <button
          type="button"
          class="rulebook-tab"
          id="rulebook-tab-current"
          role="tab"
          aria-controls="rulebook-pane-current"
          aria-selected="true"
          data-rulebook-tab="current"
        >Rulebook</button>
        <button
          type="button"
          class="rulebook-tab"
          id="rulebook-tab-original"
          role="tab"
          aria-controls="rulebook-pane-original"
          aria-selected="false"
          data-rulebook-tab="original"
        >Original Rulebook (Archive)</button>
        <button
          type="button"
          class="rulebook-tab"
          id="rulebook-tab-changes"
          role="tab"
          aria-controls="rulebook-pane-changes"
          aria-selected="false"
          data-rulebook-tab="changes"
        >What Changed</button>
      </nav>
      <div class="rulebook-body">
        <article
          class="rulebook-document"
          id="rulebook-pane-current"
          role="tabpanel"
          aria-labelledby="rulebook-tab-current"
        ></article>
        <section
          class="rulebook-archive"
          id="rulebook-pane-original"
          role="tabpanel"
          aria-labelledby="rulebook-tab-original"
          hidden
        >
          <p class="rulebook-archive-note">
            The original rulebook from the tabletop edition, preserved as a historical record.
            <a class="rulebook-archive-pdf" href="${originalPdfUrl}" target="_blank" rel="noopener">Open the original PDF</a>.
          </p>
          <div class="rulebook-archive-pages">${archivePagesHtml()}</div>
        </section>
        <article
          class="rulebook-document"
          id="rulebook-pane-changes"
          role="tabpanel"
          aria-labelledby="rulebook-tab-changes"
          hidden
        ></article>
      </div>
    </div>`;

  const panels: Record<RulebookTab, HTMLElement> = {
    current: root.querySelector<HTMLElement>('#rulebook-pane-current')!,
    original: root.querySelector<HTMLElement>('#rulebook-pane-original')!,
    changes: root.querySelector<HTMLElement>('#rulebook-pane-changes')!,
  };
  const body = root.querySelector<HTMLElement>('.rulebook-body')!;
  const backButton = root.querySelector<HTMLButtonElement>('[data-rulebook-action="back"]')!;
  const tabButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-rulebook-tab]')];
  panels.current.innerHTML = renderedRulebookHtml(rulebookSource);
  panels.changes.innerHTML = renderedRulebookHtml(rulebookChangesSource);

  let activeTab: RulebookTab | null = null;

  const setTab = (tab: RulebookTab): void => {
    activeTab = tab;
    for (const button of tabButtons) {
      const selected = button.dataset.rulebookTab === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [name, panel] of Object.entries(panels)) {
      panel.hidden = name !== tab;
    }
    body.scrollTop = 0;
    options.onTabChange?.(tab);
  };

  const close = (): void => {
    options.onClose?.();
  };

  root.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const tabButton = target.closest<HTMLElement>('[data-rulebook-tab]');
    if (tabButton && root.contains(tabButton)) {
      const tab = tabButton.dataset.rulebookTab;
      if (tab === 'current' || tab === 'original' || tab === 'changes') setTab(tab);
      return;
    }

    if (target.closest('[data-rulebook-action="back"]') && root.contains(target)) {
      close();
    }
  });

  return {
    element: root,
    show: (tab = 'current') => {
      root.hidden = false;
      setTab(tab);
    },
    hide: () => {
      root.hidden = true;
      activeTab = null;
      body.scrollTop = 0;
    },
    isOpen: () => !root.hidden,
    getTab: () => activeTab,
    destroy: () => {
      root.remove();
    },
  };
}
