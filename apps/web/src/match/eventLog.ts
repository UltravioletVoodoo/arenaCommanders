import { escapeHtml } from './html';
import { HUMAN_SEAT, type MatchView } from './session';
import './match.css';

export interface EventLog {
  readonly element: HTMLElement;
  render(view: MatchView): void;
  destroy(): void;
}

/** Scrolling player-facing event log; notes seed reveals and notable highlights. */
export function createEventLog(): EventLog {
  const root = document.createElement('aside');
  root.className = 'event-log';
  root.setAttribute('aria-label', 'Event log');

  const header = document.createElement('header');
  header.className = 'event-log-head';
  const meta = document.createElement('p');
  meta.className = 'event-log-kicker';
  const title = document.createElement('h2');
  title.className = 'event-log-title';
  title.textContent = 'Event log';
  header.append(meta, title);

  const list = document.createElement('ol');
  list.className = 'event-log-list';
  list.setAttribute('aria-live', 'polite');

  root.append(header, list);

  return {
    element: root,
    render: (view) => {
      meta.textContent = `Round ${view.round} · Player ${(view.localSeat ?? HUMAN_SEAT) + 1}`;
      if (view.logEntries.length === 0) {
        list.innerHTML =
          '<li class="event-log-empty">No events yet. Lock both plans to reveal the round seed.</li>';
        return;
      }
      const items: string[] = [];
      let lastRound: number | null = null;
      for (const entry of view.logEntries) {
        if (entry.round !== lastRound) {
          items.push(
            `<li class="event-log-divider" role="presentation" aria-hidden="true">Round ${entry.round}</li>`,
          );
          lastRound = entry.round;
        }
        items.push(
          `<li class="event-log-entry${entry.notable ? ' is-notable' : ''}" data-event-type="${escapeHtml(entry.type)}"><span class="event-log-text">${escapeHtml(entry.text)}</span></li>`,
        );
      }
      list.innerHTML = items.join('');
      list.scrollTop = list.scrollHeight;
    },
    destroy: () => {
      root.remove();
    },
  };
}
