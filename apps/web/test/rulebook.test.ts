import { beforeEach, describe, expect, it } from 'vitest';
import { createRulebookView } from '../src/rulebook/rulebookView';
import { rulebookHash, rulebookTabFromHash } from '../src/rulebook/route';

function must<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('rulebook route', () => {
  it('parses current and archive deep links', () => {
    expect(rulebookTabFromHash('')).toBeNull();
    expect(rulebookTabFromHash('#')).toBeNull();
    expect(rulebookTabFromHash('#room=ABCDE-FGHJK-MNPQR-STVWX')).toBeNull();
    expect(rulebookTabFromHash('#rulebook')).toBe('current');
    expect(rulebookTabFromHash('#rulebook/current')).toBe('current');
    expect(rulebookTabFromHash('#rulebook/original')).toBe('original');
    expect(rulebookTabFromHash('#rulebook/changes')).toBe('changes');
    expect(rulebookTabFromHash('#other')).toBeNull();
  });

  it('builds canonical hashes', () => {
    expect(rulebookHash('current')).toBe('#rulebook');
    expect(rulebookHash('original')).toBe('#rulebook/original');
    expect(rulebookHash('changes')).toBe('#rulebook/changes');
  });
});

describe('rulebook view', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  function setup() {
    const closed: number[] = [];
    const tabs: string[] = [];
    const view = createRulebookView({
      onClose: () => closed.push(1),
      onTabChange: (tab) => tabs.push(tab),
    });
    document.body.append(view.element);
    return { view, closed, tabs };
  }

  it('starts hidden and renders the current rulebook markdown', () => {
    const { view, tabs } = setup();
    expect(view.isOpen()).toBe(false);
    expect(view.getTab()).toBeNull();
    expect(view.element.hidden).toBe(true);

    view.show();
    expect(view.isOpen()).toBe(true);
    expect(view.getTab()).toBe('current');
    expect(tabs).toEqual(['current']);

    const documentPanel = must<HTMLElement>(view.element, '#rulebook-pane-current');
    const archivePanel = must<HTMLElement>(view.element, '#rulebook-pane-original');
    expect(documentPanel.hidden).toBe(false);
    expect(archivePanel.hidden).toBe(true);
    expect(documentPanel.querySelector('h1')?.textContent).toBe('Arena Commanders Rulebook');
    expect(documentPanel.textContent).toContain('How to Win');
    expect(documentPanel.textContent).toContain('Injury List');
    expect(documentPanel.querySelectorAll('table').length).toBeGreaterThan(0);
    expect(must(view.element, '[data-rulebook-tab="current"]').getAttribute('aria-selected')).toBe('true');
    expect(must(view.element, '[data-rulebook-tab="original"]').getAttribute('aria-selected')).toBe('false');
    expect(must(view.element, '[data-rulebook-tab="changes"]').getAttribute('aria-selected')).toBe('false');
    expect(must<HTMLElement>(view.element, '#rulebook-pane-changes').hidden).toBe(true);
  });

  it('shows the changes tab', () => {
    const { view, tabs } = setup();
    view.show();
    click(must(view.element, '[data-rulebook-tab="changes"]'));
    expect(view.getTab()).toBe('changes');
    expect(tabs).toEqual(['current', 'changes']);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-current').hidden).toBe(true);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-original').hidden).toBe(true);
    const changesPanel = must<HTMLElement>(view.element, '#rulebook-pane-changes');
    expect(changesPanel.hidden).toBe(false);
    expect(changesPanel.querySelector('h1')?.textContent).toBe('Changes from the Original Rulebook');
    expect(changesPanel.textContent).toContain('Halt is removed');
    expect(must(view.element, '[data-rulebook-tab="changes"]').getAttribute('aria-selected')).toBe('true');
  });

  it('switches to the original archive and back', () => {
    const { view, tabs } = setup();
    view.show();
    click(must(view.element, '[data-rulebook-tab="original"]'));
    expect(view.getTab()).toBe('original');
    expect(tabs).toEqual(['current', 'original']);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-current').hidden).toBe(true);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-original').hidden).toBe(false);

    const images = [...view.element.querySelectorAll<HTMLImageElement>('.rulebook-archive-page img')];
    expect(images).toHaveLength(16);
    expect(images[0]?.alt).toBe('Original rulebook page 1');
    expect(images.at(-1)?.alt).toBe('Original rulebook page 16');
    expect(images.every((img) => (img.getAttribute('src') ?? '').length > 0)).toBe(true);
    expect(must<HTMLAnchorElement>(view.element, '.rulebook-archive-pdf').getAttribute('href')).toContain('.pdf');

    click(must(view.element, '[data-rulebook-tab="current"]'));
    expect(view.getTab()).toBe('current');
    expect(tabs).toEqual(['current', 'original', 'current']);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-current').hidden).toBe(false);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-original').hidden).toBe(true);
  });

  it('can open directly on a tab and calls onClose from the back button', () => {
    const { view, closed, tabs } = setup();
    view.show('original');
    expect(view.getTab()).toBe('original');
    expect(tabs).toEqual(['original']);
    expect(must<HTMLElement>(view.element, '#rulebook-pane-original').hidden).toBe(false);

    click(must(view.element, '[data-rulebook-action="back"]'));
    expect(closed).toEqual([1]);
  });

  it('hides, resets, and cleans up', () => {
    const { view } = setup();
    view.show('original');
    view.hide();
    expect(view.isOpen()).toBe(false);
    expect(view.getTab()).toBeNull();
    expect(view.element.hidden).toBe(true);
    view.destroy();
    expect(document.body.contains(view.element)).toBe(false);
  });
});
