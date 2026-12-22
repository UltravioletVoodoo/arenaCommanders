import type { Decision, GameState, Prompt, SoldierState } from '@arena/engine';
import {
  describeOrder,
  directionLabel,
  hideTileNumbers,
  soldierPromptLabel,
} from './presentation';

export interface PromptChoice {
  readonly label: string;
  readonly decision: Decision;
}

export interface PromptPresentation {
  readonly title: string;
  readonly detail: string;
  readonly choices: readonly PromptChoice[];
}

function findSoldier(state: GameState, id: string): SoldierState | undefined {
  return state.soldiers.find((soldier) => soldier.id === id);
}

const BEFORE_ORDER_LABELS: Readonly<Record<'continue' | 'halt' | 'stopBleeding', string>> = {
  continue: 'Execute the order',
  halt: 'Halt (skip this order, spend reaction)',
  stopBleeding: 'Stop bleeding (spend reaction)',
};

function pathLabel(steps: number, distanceToDestination: number, index: number): string {
  const route = `Route ${index + 1}: `;
  if (steps === 0) {
    return distanceToDestination === 0 ? `${route}stay at the destination` : `${route}stay put`;
  }
  const stepPart = `${steps} step${steps === 1 ? '' : 's'}`;
  const endPart =
    distanceToDestination === 0
      ? 'reaches the destination'
      : `${distanceToDestination} tile${distanceToDestination === 1 ? '' : 's'} from destination`;
  return `${route}${stepPart} — ${endPart}`;
}

/** Turn any engine prompt into a title, detail line and labelled decisions. */
export function presentPrompt(state: GameState, prompt: Prompt): PromptPresentation {
  switch (prompt.kind) {
    case 'activation': {
      const chooser = `Player ${prompt.chooser + 1}`;
      return {
        title: `${chooser}: choose a soldier to activate`,
        detail: 'Pick any living soldier that has not acted this round.',
        choices: prompt.options.map((soldierId) => ({
          label: soldierPromptLabel(state, soldierId),
          decision: { kind: 'activation', soldierId },
        })),
      };
    }

    case 'chooseOrder': {
      const soldier = findSoldier(state, prompt.soldierId);
      const orders = soldier?.orders;
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose which order to execute`,
        detail: 'A Punctured Organ allows only one of this soldier’s two orders this activation.',
        choices: prompt.options.map((orderIndex) => ({
          label: orders ? describeOrder(orders[orderIndex], soldier) : `Order ${orderIndex + 1}`,
          decision: { kind: 'chooseOrder', orderIndex },
        })),
      };
    }

    case 'beforeOrder': {
      const soldier = findSoldier(state, prompt.soldierId);
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)} — Order ${prompt.orderIndex + 1}`,
        detail: describeOrder(prompt.order, soldier),
        choices: prompt.options.map((choice) => ({
          label: BEFORE_ORDER_LABELS[choice],
          decision: { kind: 'beforeOrder', choice },
        })),
      };
    }

    case 'stopBleeding':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)} — Stop bleeding?`,
        detail:
          'Stopping bleeding spends this soldier’s reaction. Otherwise they take a Bleeding card at the end of this activation.',
        choices: [
          {
            label: 'Stop bleeding (spend reaction)',
            decision: { kind: 'stopBleeding', use: true },
          },
          { label: 'Keep bleeding', decision: { kind: 'stopBleeding', use: false } },
        ],
      };

    case 'path':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose a path`,
        detail: 'Pick the route this soldier walks toward the destination chosen in planning.',
        choices: prompt.options.map((option, index) => ({
          label: pathLabel(option.steps.length, option.distanceToDestination, index),
          decision: { kind: 'path', steps: [...option.steps] },
        })),
      };

    case 'facing':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose a facing`,
        detail: 'Facing changes only at the end of a Move order. Choose the direction to turn.',
        choices: prompt.options.map((direction) => ({
          label: directionLabel(direction),
          decision: { kind: 'facing', direction },
        })),
      };

    case 'attack':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose an attack`,
        detail: 'Pick the weapon, mode and target for this Attack order.',
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'attack', optionId: option.id },
        })),
      };

    case 'defense': {
      const defender = soldierPromptLabel(state, prompt.defenderId);
      const attacker = soldierPromptLabel(state, prompt.attackerId);
      return {
        title: `${defender}: defend against ${attacker}`,
        detail: 'Declare Dodge, Parry or take the hit before the attack roll is made (D3).',
        choices: prompt.options.map((option) => {
          const decision: Extract<Decision, { kind: 'defense' }> =
            option.reaction === 'parry' && option.itemUid !== undefined
              ? { kind: 'defense', reaction: 'parry', itemUid: option.itemUid }
              : { kind: 'defense', reaction: option.reaction };
          return { label: hideTileNumbers(option.label), decision };
        }),
      };
    }

    case 'severedArm':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: a severed arm`,
        detail: 'Choose which held item drops with the lost arm, or release a grapple instead.',
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'severedArm', optionId: option.id },
        })),
      };

    case 'reaction':
      return {
        title: `Player ${prompt.chooser + 1}: declare a reaction?`,
        detail: `${soldierPromptLabel(state, prompt.moverId)} is moving through a watched hex.`,
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'reaction', optionId: option.id },
        })),
      };

    case 'grapple':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose a grapple`,
        detail: 'Pick what to grapple and how: a free-hand melee hold or a thrown bolas.',
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'grapple', optionId: option.id },
        })),
      };

    case 'loot':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose what to loot`,
        detail: 'Retrieve one item or ammunition pile from an adjacent corpse or the ground.',
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'loot', optionId: option.id },
        })),
      };

    case 'give':
      return {
        title: `${soldierPromptLabel(state, prompt.soldierId)}: choose what to give`,
        detail: 'Transfer one weapon/tool item or some ammunition to an adjacent visible ally.',
        choices: prompt.options.map((option) => ({
          label: hideTileNumbers(option.label),
          decision: { kind: 'give', optionId: option.id },
        })),
      };

    case 'receiveGive': {
      const receiver = soldierPromptLabel(state, prompt.receiverId);
      const giver = soldierPromptLabel(state, prompt.giverId);
      return {
        title: `${receiver}: receive ${prompt.itemName}`,
        detail: `${giver} is giving ${prompt.itemName}. Draw it into a free hand or stow it.`,
        choices: prompt.options.map((choice) => ({
          label: choice === 'draw' ? `Draw ${prompt.itemName}` : `Stow ${prompt.itemName}`,
          decision: { kind: 'receiveGive', choice },
        })),
      };
    }
  }
}
