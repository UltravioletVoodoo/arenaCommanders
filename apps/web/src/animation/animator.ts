import type { ArmSide, GameState, TileId } from '@arena/engine';
import type { BoardView } from '../board/board';
import type { Point } from '../board/geometry';
import { tokenFromSoldier } from '../match/boardTokens';
import { facingAngleDeg } from '../tokens/model';
import { resolveDetachedArmArt } from '../tokens/appearance';
import { renderSoldierArtLayers, TOKEN_ART_FRAME } from '../tokens/render';
import {
  CUE_TIMING,
  type AttackCue,
  type CuePlan,
  type MoveCue,
  type ReactionCue,
  type SeveredArmCue,
  type TurnCue,
} from './cues';
import type { PresentationFrame } from '../match/frames';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The presentation layer only needs these two operations from an animator. */
export interface FramePlayer {
  /** Start the visuals for one frame. The presenter waits out the frame duration. */
  play(previous: GameState, frame: PresentationFrame, plan: CuePlan): void;
  /** Cancel every in-flight tween and transient effect (used by reset). */
  cancel(): void;
}

type SvgNode<K extends keyof SVGElementTagNameMap> = SVGElementTagNameMap[K];

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SvgNode<K> {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function between(from: Point, to: Point): { readonly x: number; readonly y: number; readonly distance: number } {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const distance = Math.hypot(x, y);
  if (distance < 0.001) return { x: 0, y: -1, distance: 0 };
  return { x: x / distance, y: y / distance, distance };
}

function transformOf(point: Point): string {
  return `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`;
}

function tileOf(state: GameState, soldierId: string | undefined): TileId | null {
  if (!soldierId) return null;
  return state.soldiers.find((soldier) => soldier.id === soldierId)?.tile ?? null;
}

/**
 * Board animator: translates declarative cues into short SVG tweens and
 * transient effects. State commits stay with the presenter and board, so an
 * animation can never change the logical board state.
 */
export function createBoardAnimator(board: BoardView): FramePlayer {
  interface Tween {
    readonly start: number;
    readonly delay: number;
    readonly duration: number;
    readonly ease: (t: number) => number;
    readonly update: (t: number) => void;
    readonly done?: () => void;
  }

  const tweens = new Set<Tween>();
  const touchedAnchors = new Set<SVGGElement>();
  let anchorBaselines = new Map<SVGGElement, { transform: string | null; opacity: string }>();
  const hiddenMarkers = new Map<SVGElement, string | null>();
  let rafId: number | null = null;

  const now = (): number =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  const scheduleFrame = (callback: () => void): number => {
    if (typeof requestAnimationFrame === 'function') {
      return requestAnimationFrame(() => callback());
    }
    return window.setTimeout(callback, 16);
  };

  const cancelFrame = (handle: number): void => {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
    else window.clearTimeout(handle);
  };

  const requestTick = (): void => {
    if (rafId !== null || tweens.size === 0) return;
    rafId = scheduleFrame(tick);
  };

  const tick = (): void => {
    rafId = null;
    const time = now();
    for (const tween of [...tweens]) {
      const elapsed = time - tween.start;
      if (elapsed < tween.delay) continue;
      const raw = tween.duration <= 0 ? 1 : clamp01((elapsed - tween.delay) / tween.duration);
      tween.update(tween.ease(raw));
      if (raw >= 1) {
        tweens.delete(tween);
        tween.done?.();
      }
    }
    if (tweens.size > 0) rafId = scheduleFrame(tick);
  };

  const tween = (
    duration: number,
    update: (t: number) => void,
    options: { readonly delay?: number; readonly ease?: (t: number) => number; readonly done?: () => void } = {},
  ): void => {
    const delay = Math.max(0, options.delay ?? 0);
    const safeDuration = Math.max(0, duration);
    if (safeDuration <= 0 && delay <= 0) {
      update(1);
      options.done?.();
      return;
    }
    const entry: Tween = {
      start: now(),
      delay,
      duration: safeDuration,
      ease: options.ease ?? easeOutCubic,
      update,
      ...(options.done ? { done: options.done } : {}),
    };
    tweens.add(entry);
    requestTick();
  };

  const layer = (): SVGGElement | null => board.effectLayer;

  const trackAnchor = (anchor: SVGGElement): void => {
    touchedAnchors.add(anchor);
  };

  const placeAnchor = (anchor: SVGGElement, center: Point, offsetX: number, offsetY: number): void => {
    anchor.setAttribute(
      'transform',
      `translate(${(center.x + offsetX).toFixed(2)} ${(center.y + offsetY).toFixed(2)})`,
    );
  };

  const animateOffset = (
    anchor: SVGGElement,
    center: Point,
    direction: { readonly x: number; readonly y: number },
    distance: number,
    duration: number,
    options: {
      readonly delay?: number;
      readonly perpendicular?: number;
      readonly waves?: number;
      readonly damped?: boolean;
      readonly ease?: (t: number) => number;
    } = {},
  ): void => {
    trackAnchor(anchor);
    const delay = options.delay ?? 0;
    const waves = options.waves ?? 1;
    tween(
      duration,
      (t) => {
        const envelope = options.damped ? 1 - t : t;
        const wave = Math.sin(Math.PI * waves * envelope);
        const side = options.perpendicular ?? 0;
        const ox = direction.x * distance * wave + -direction.y * side * wave;
        const oy = direction.y * distance * wave + direction.x * side * wave;
        placeAnchor(anchor, center, ox, oy);
      },
      { delay, ease: options.ease ?? easeOutCubic },
    );
  };

  /** Run an effect once a cue's start offset has elapsed (cancellable). */
  const afterDelay = (delay: number, action: () => void): void => {
    if (delay <= 0) {
      action();
      return;
    }
    tween(0, () => undefined, { delay, done: action });
  };

  const addEffect = (node: SVGGElement): void => {
    layer()?.append(node);
  };

  const removeNode = (node: Element): void => {
    node.remove();
  };

  /** Keep a dropped item off the ground until its arm animation has finished. */
  const hideMarker = (markerId: string): void => {
    const node = [...board.element.querySelectorAll<SVGElement>('[data-marker-id]')].find(
      (candidate) => candidate.getAttribute('data-marker-id') === markerId,
    );
    if (!node || hiddenMarkers.has(node)) return;
    hiddenMarkers.set(node, node.getAttribute('visibility'));
    node.setAttribute('visibility', 'hidden');
  };

  const restoreHiddenMarkers = (): void => {
    for (const [node, visibility] of hiddenMarkers) {
      if (visibility === null) node.removeAttribute('visibility');
      else node.setAttribute('visibility', visibility);
    }
    hiddenMarkers.clear();
  };

  const floatingLabel = (point: Point, label: string, color: string, duration: number): void => {
    if (!layer()) return;
    const group = svgEl('g', {
      class: 'animation-label',
      transform: `translate(${point.x.toFixed(2)} ${(point.y - 78).toFixed(2)})`,
    });
    const text = svgEl('text', {
      class: 'animation-label-text',
      fill: color,
      x: 0,
      y: 0,
    });
    text.textContent = label;
    group.append(text);
    addEffect(group);
    tween(
      Math.max(duration, 460),
      (t) => {
        group.setAttribute(
          'transform',
          `translate(${point.x.toFixed(2)} ${(point.y - 78 - 22 * t).toFixed(2)})`,
        );
        const opacity = t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45);
        group.setAttribute('opacity', opacity.toFixed(3));
      },
      { ease: easeOutCubic, done: () => removeNode(group) },
    );
  };

  const impactRing = (
    point: Point,
    color: string,
    fromRadius: number,
    toRadius: number,
    duration: number,
    delay = 0,
    strokeWidth = 4,
  ): void => {
    if (!layer()) return;
    const circle = svgEl('circle', {
      class: 'animation-ring',
      cx: point.x.toFixed(2),
      cy: point.y.toFixed(2),
      r: fromRadius,
      fill: 'none',
      stroke: color,
      'stroke-width': strokeWidth,
      opacity: 0.9,
    });
    addEffect(circle);
    tween(
      duration,
      (t) => {
        circle.setAttribute('r', (fromRadius + (toRadius - fromRadius) * t).toFixed(2));
        circle.setAttribute('opacity', (0.9 * (1 - t)).toFixed(3));
      },
      { delay, done: () => removeNode(circle) },
    );
  };

  const flashDisc = (point: Point, color: string, radius: number, duration: number, delay = 0): void => {
    if (!layer()) return;
    const circle = svgEl('circle', {
      class: 'animation-flash',
      cx: point.x.toFixed(2),
      cy: point.y.toFixed(2),
      r: radius,
      fill: color,
      opacity: 0.55,
    });
    addEffect(circle);
    tween(
      duration,
      (t) => {
        circle.setAttribute('opacity', (0.55 * (1 - t)).toFixed(3));
        circle.setAttribute('r', (radius * (0.82 + 0.25 * t)).toFixed(2));
      },
      { delay, done: () => removeNode(circle) },
    );
  };

  const sparkBurst = (point: Point, color: string, count: number, duration: number, delay = 0): void => {
    if (!layer()) return;
    const group = svgEl('g', {
      class: 'animation-sparks',
      transform: transformOf(point),
    });
    const rays: { line: SVGLineElement; ux: number; uy: number }[] = [];
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (i % 2 === 0 ? 0.2 : -0.15);
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const line = svgEl('line', {
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        stroke: color,
        'stroke-width': 2.6,
        'stroke-linecap': 'round',
      });
      rays.push({ line, ux, uy });
      group.append(line);
    }
    addEffect(group);
    tween(
      duration,
      (t) => {
        const inner = 14 + 22 * t;
        const outer = inner + 12 * (1 - t);
        for (const ray of rays) {
          ray.line.setAttribute('x1', (ray.ux * inner).toFixed(2));
          ray.line.setAttribute('y1', (ray.uy * inner).toFixed(2));
          ray.line.setAttribute('x2', (ray.ux * outer).toFixed(2));
          ray.line.setAttribute('y2', (ray.uy * outer).toFixed(2));
        }
        group.setAttribute('opacity', (1 - t).toFixed(3));
      },
      { delay, done: () => removeNode(group) },
    );
  };

  const projectile = (
    from: Point,
    to: Point,
    color: string,
    mode: 'ranged' | 'thrown',
    duration: number,
  ): void => {
    if (!layer()) return;
    const group = svgEl('g', { class: 'animation-projectile', transform: transformOf(from) });
    if (mode === 'thrown') {
      const strip = svgEl('rect', {
        x: -12,
        y: -2.5,
        width: 24,
        height: 5,
        rx: 2.5,
        fill: '#e9d9b8',
        stroke: color,
        'stroke-width': 1.6,
      });
      group.append(strip);
    } else {
      group.append(
        svgEl('line', {
          x1: -26,
          y1: 0,
          x2: 0,
          y2: 0,
          stroke: color,
          'stroke-width': 3,
          'stroke-linecap': 'round',
          opacity: 0.55,
        }),
        svgEl('circle', { cx: 0, cy: 0, r: 4.2, fill: color }),
      );
    }
    addEffect(group);
    const arc = mode === 'thrown' ? 0 : 10;
    tween(
      duration,
      (t) => {
        const x = from.x + (to.x - from.x) * t;
        const y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * arc;
        const angle = mode === 'thrown' ? t * 720 : (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
        group.setAttribute(
          'transform',
          `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(1)})`,
        );
        const fade = t > 0.85 ? Math.max(0, (1 - t) / 0.15) : 1;
        group.setAttribute('opacity', fade.toFixed(3));
      },
      { ease: (t) => t, done: () => removeNode(group) },
    );
  };

  const playMove = (cue: MoveCue): void => {
    const anchor = board.getTokenNode(cue.soldierId);
    const from = board.getTileCenter(cue.from);
    const to = board.getTileCenter(cue.to);
    if (!anchor || !from || !to) return;
    trackAnchor(anchor);
    tween(
      cue.duration,
      (t) => {
        const x = from.x + (to.x - from.x) * t;
        const y = from.y + (to.y - from.y) * t;
        const lift = Math.sin(Math.PI * t) * 5;
        anchor.setAttribute('transform', `translate(${x.toFixed(2)} ${(y - lift).toFixed(2)})`);
      },
      { delay: cue.at, ease: easeInOutCubic },
    );
  };

  const playTurn = (cue: TurnCue): void => {
    const anchor = board.getTokenNode(cue.soldierId);
    if (!anchor) return;
    trackAnchor(anchor);
    const orientation = board.getOrientation();
    const fromAngle = facingAngleDeg(cue.fromFacing, orientation);
    const toAngle = facingAngleDeg(cue.toFacing, orientation);
    let delta = toAngle - fromAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    const facings = [...anchor.querySelectorAll<SVGGElement>('.token-facing')];
    const bases = facings.map((node) => {
      const match = /rotate\(\s*(-?[\d.]+)/.exec(node.getAttribute('transform') ?? '');
      return match ? Number(match[1]) : 0;
    });
    tween(
      cue.duration,
      (t) => {
        facings.forEach((node, index) => {
          const angle = (bases[index] ?? 0) + delta * t;
          node.setAttribute('transform', `rotate(${angle.toFixed(1)})`);
        });
      },
      { delay: cue.at, ease: easeInOutCubic },
    );
  };

  const playAttack = (cue: AttackCue, previous: GameState): void => {
    const anchor = board.getTokenNode(cue.attackerId);
    const attackerTile = tileOf(previous, cue.attackerId);
    const targetTile = tileOf(previous, cue.targetId);
    if (!anchor || attackerTile === null || targetTile === null) return;
    const from = board.getTileCenter(attackerTile);
    const target = board.getTileCenter(targetTile);
    if (!from || !target) return;
    const dir = between(from, target);

    if (cue.phase === 'windup') {
      const pull = cue.mode === 'melee' ? 10 : 6;
      tween(
        cue.duration,
        (t) => {
          const wave = Math.sin(Math.PI * t);
          placeAnchor(anchor, from, -dir.x * pull * wave, -dir.y * pull * wave);
        },
        {
          delay: cue.at,
          ease: (t) => t,
          done: () => placeAnchor(anchor, from, 0, 0),
        },
      );
      return;
    }

    const mode = cue.mode;
    if (mode === 'melee') {
      const lunge = dir.distance > 0 ? 24 : 0;
      tween(
        cue.duration,
        (t) => {
          const wave = Math.sin(Math.PI * t);
          placeAnchor(anchor, from, dir.x * lunge * wave, dir.y * lunge * wave);
        },
        {
          delay: cue.at,
          ease: (t) => t,
          done: () => placeAnchor(anchor, from, 0, 0),
        },
      );
      return;
    }

    // Ranged/thrown: the attacker braces/recoils while the missile crosses.
    tween(
      cue.duration,
      (t) => {
        const wave = Math.sin(Math.PI * Math.min(1, t * 2));
        placeAnchor(anchor, from, -dir.x * 8 * wave, -dir.y * 8 * wave);
      },
      {
        delay: cue.at,
        ease: (t) => t,
        done: () => placeAnchor(anchor, from, 0, 0),
      },
    );
    afterDelay(cue.at, () =>
      projectile(
        from,
        target,
        mode === 'thrown' ? '#e3c789' : '#b8a8ff',
        mode,
        CUE_TIMING.rangedImpactDelay,
      ),
    );
  };

  const reactionColor = (cue: ReactionCue): string => {
    switch (cue.outcome) {
      case 'dodged':
        return '#9fe7f2';
      case 'parried':
        return '#ffe8ad';
      case 'armor-held':
        return '#d9dfe8';
      case 'hit':
        return (cue.severity ?? 1) >= 3 ? '#ff8a72' : '#ffb07a';
      case 'died':
        return '#ff9b8d';
      case 'missed':
        return '#d8cfbf';
      case 'stumbled':
        return '#ffd08a';
      default:
        return '#e8dfcf';
    }
  };

  const playReaction = (cue: ReactionCue, previous: GameState): void => {
    const anchor = board.getTokenNode(cue.soldierId);
    const tile = tileOf(previous, cue.soldierId);
    if (!anchor || tile === null) return;
    const center = board.getTileCenter(tile);
    if (!center) return;
    const towardTile = tileOf(previous, cue.towardId);
    const towardCenter = towardTile !== null ? board.getTileCenter(towardTile) : null;
    // Direction pointing from the attacker toward the target (the blow direction).
    const dir = towardCenter ? between(towardCenter, center) : { x: 0, y: -1, distance: 0 };
    const color = reactionColor(cue);

    afterDelay(cue.at, () => {
      switch (cue.outcome) {
        case 'hit': {
          animateOffset(anchor, center, dir, 13, cue.duration, {
            perpendicular: 3,
            waves: 1,
          });
          flashDisc(
            center,
            cue.severity !== undefined && cue.severity >= 3 ? '#ff5548' : '#ff8c66',
            56,
            cue.duration * 0.6,
          );
          impactRing(center, color, 24, 58, cue.duration * 0.65, 0, 4.5);
          if (cue.armorHit) {
            impactRing(center, '#d9dfe8', 30, 50, cue.duration * 0.5, 0, 3);
            if (cue.armorFailed) sparkBurst(center, '#e8edf5', 7, cue.duration * 0.7);
          }
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'dodged': {
          animateOffset(anchor, center, dir, 4, cue.duration, {
            perpendicular: 21,
            waves: 1,
          });
          impactRing(center, color, 36, 54, cue.duration * 0.55, cue.duration * 0.25, 2.5);
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'stumbled': {
          animateOffset(anchor, center, dir, 5, cue.duration, {
            perpendicular: 8,
            waves: 2.5,
            damped: true,
            ease: (t) => t,
          });
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'parried': {
          animateOffset(anchor, center, dir, 5, cue.duration, { waves: 1 });
          const deflect = { x: center.x - dir.x * 34, y: center.y - dir.y * 34 };
          sparkBurst(deflect, '#ffe8ad', cue.itemBroken ? 9 : 6, cue.duration * 0.65);
          impactRing(deflect, '#fff2c8', 8, 34, cue.duration * 0.5, 0, 3);
          if (cue.itemBroken) sparkBurst(center, '#e5d7b9', 8, cue.duration * 0.8, 40);
          if (cue.severity !== undefined && cue.severity > 0) {
            flashDisc(center, '#ff8c66', 52, cue.duration * 0.55);
          }
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'armor-held': {
          animateOffset(anchor, center, dir, 3, cue.duration, { waves: 1 });
          impactRing(center, '#d9dfe8', 34, 60, cue.duration * 0.7, 0, 5);
          impactRing(center, '#fff6df', 22, 42, cue.duration * 0.5, 20, 2.5);
          if (cue.armorFailed) sparkBurst(center, '#e8edf5', 9, cue.duration * 0.75);
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'missed': {
          animateOffset(anchor, center, dir, 2, cue.duration, {
            perpendicular: 5,
            waves: 1,
          });
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'unharmed': {
          animateOffset(anchor, center, dir, 2, cue.duration, { waves: 1 });
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }

        case 'died': {
          trackAnchor(anchor);
          tween(
            cue.duration,
            (t) => {
              const x = center.x;
              const y = center.y + 9 * t;
              const scale = 1 - 0.3 * t;
              anchor.setAttribute(
                'transform',
                `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(18 * t).toFixed(1)}) scale(${scale.toFixed(3)})`,
              );
              anchor.style.opacity = String((1 - 0.55 * t).toFixed(3));
            },
            { ease: easeOutCubic },
          );
          flashDisc(center, '#ff7b6e', 46, cue.duration * 0.45);
          if (cue.label) floatingLabel(center, cue.label, color, cue.duration);
          break;
        }
      }
    });
  };

  const ARM_SHOULDER_PIVOT: Readonly<Record<ArmSide, { readonly x: number; readonly y: number }>> = {
    left: { x: 105, y: 270 },
    right: { x: 395, y: 270 },
  };

  const playSeveredArm = (cue: SeveredArmCue, previous: GameState): void => {
    const soldier = previous.soldiers.find((candidate) => candidate.id === cue.soldierId);
    const layer = board.effectLayer;
    if (!soldier || !layer) return;
    const center = board.getTileCenter(soldier.tile);
    if (!center) return;

    const layers = resolveDetachedArmArt(
      { held: soldier.held, armor: soldier.armor.map((entry) => entry.id) },
      cue.side,
    );
    const pivot = ARM_SHOULDER_PIVOT[cue.side];
    const angle = facingAngleDeg(soldier.facing, board.getOrientation());
    const outer = svgEl('g', {
      class: `severed-arm${soldier.owner === 1 ? ' token--p2' : ''}`,
      'data-severed-arm': soldier.id,
      'aria-hidden': 'true',
      transform: `translate(${center.x.toFixed(2)} ${center.y.toFixed(2)})`,
    });
    const facing = svgEl('g', { transform: `rotate(${angle})` });
    const art = svgEl('g', {
      class: 'token-art',
      transform: `scale(${TOKEN_ART_FRAME.scale}) translate(${-TOKEN_ART_FRAME.pivotX} ${-TOKEN_ART_FRAME.pivotY})`,
    });
    const spin = svgEl('g', { transform: `rotate(0 ${pivot.x} ${pivot.y})` });
    spin.append(renderSoldierArtLayers(layers));
    art.append(spin);
    facing.append(art);
    outer.append(facing);
    layer.append(outer);

    if (cue.dropUid) hideMarker(`item-${cue.dropUid}`);

    // Screen-space outward direction after the token's facing rotation. The
    // arm falls away from its own side of the body, whichever way it faces.
    const direction = cue.side === 'left' ? -1 : 1;
    const radians = (angle * Math.PI) / 180;
    const outwardX = direction * Math.cos(radians);
    const outwardY = direction * Math.sin(radians);
    const spinDegrees = cue.side === 'left' ? -58 : 58;

    tween(
      cue.duration,
      (t) => {
        const x = center.x + outwardX * 58 * t;
        const y = center.y + outwardY * 42 * t + 56 * t * t;
        outer.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
        spin.setAttribute(
          'transform',
          `rotate(${(spinDegrees * easeOutCubic(t)).toFixed(2)} ${pivot.x} ${pivot.y})`,
        );
        const fadeStart = 0.35;
        const opacity = t < fadeStart ? 1 : Math.max(0, 1 - (t - fadeStart) / (1 - fadeStart));
        outer.setAttribute('opacity', opacity.toFixed(3));
      },
      {
        ease: (t) => t,
        done: () => {
          removeNode(outer);
          restoreHiddenMarkers();
        },
      },
    );
  };

  return {
    play(previous, frame, plan) {
      // Remember where each token was committed before this frame so a cancel
      // (new match / reset) can restore the board without waiting for a re-render.
      anchorBaselines = new Map();
      for (const anchor of board.element.querySelectorAll<SVGGElement>('.token-anchor')) {
        anchorBaselines.set(anchor, {
          transform: anchor.getAttribute('transform'),
          opacity: anchor.style.opacity,
        });
      }
      for (const cue of plan.cues) {
        switch (cue.kind) {
          case 'move':
            playMove(cue);
            break;
          case 'turn':
            playTurn(cue);
            break;
          case 'attack':
            playAttack(cue, previous);
            break;
          case 'reaction':
            playReaction(cue, previous);
            break;
          case 'severedArm': {
            // Show the surviving body immediately; the detached limb overlay
            // starts underneath the arm's old pose, so the cut is seamless.
            const after = frame.state.soldiers.find((soldier) => soldier.id === cue.soldierId);
            if (after) board.replaceToken(tokenFromSoldier(after));
            playSeveredArm(cue, previous);
            break;
          }
        }
      }
      void frame;
    },

    cancel() {
      tweens.clear();
      if (rafId !== null) {
        cancelFrame(rafId);
        rafId = null;
      }
      for (const [anchor, baseline] of anchorBaselines) {
        if (baseline.transform === null) anchor.removeAttribute('transform');
        else anchor.setAttribute('transform', baseline.transform);
        anchor.style.opacity = baseline.opacity;
      }
      anchorBaselines = new Map();
      touchedAnchors.clear();
      restoreHiddenMarkers();
      board.effectLayer?.replaceChildren();
    },
  };
}
