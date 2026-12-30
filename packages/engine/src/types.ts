import type { ArmorId } from './data/armor';
import type { AmmunitionId, WeaponId } from './data/weapons';
import type { ToolId } from './data/tools';
import type { DamageType } from './combat/damage';
import type { ArmorStack } from './combat/armor';
import type { Direction, TileId } from './board';
import type { AttackModeKind, AttackProfile, AttackWeaponId, Item } from './inventory';
import type { Order } from './orders';

export type PlayerId = 0 | 1;

/** Which physical side of a soldier an arm occupies. */
export type ArmSide = 'left' | 'right';

export interface GroundItem {
  readonly tile: TileId;
  readonly item: Item;
}

/** A loose pile of one ammunition type on a tile. */
export interface GroundAmmo {
  readonly tile: TileId;
  readonly ammo: AmmunitionId;
  readonly count: number;
}

export type Grapple =
  | { readonly kind: 'melee'; readonly grapplerId: string }
  | { readonly kind: 'bolas'; readonly bolas: Item };

export type InjuryKind =
  | 'bleeding'
  | 'fleshWound'
  | 'severedArm'
  | 'impaled'
  | 'blinded'
  | 'puncturedOrgan'
  | 'dazed'
  | 'brokenLeg'
  | 'concussed';

export interface InjuryCard {
  readonly uid: string;
  readonly kind: InjuryKind;
  /**
   * Only for Dazed. Undefined means queued for the soldier's next activation.
   * Once applied, it is the round at whose end the card expires.
   */
  readonly expiresRound?: number;
}

/**
 * A planned aggressive reaction profile: which held weapon, mode and damage
 * type the soldier uses at their first Opportunity Attack / Pre-Emptive Strike.
 * A null damage type means the weapon chooses it automatically from the
 * target's outermost armour vulnerability (the longsword's Versatile mode).
 */
export interface ReactionAttackPreference {
  readonly weaponUid: string;
  readonly mode: AttackModeKind;
  readonly damageType: DamageType | null;
}

/** A planned defensive reaction, resolved against live eligibility. */
export type DefensePreference =
  | { readonly kind: 'dodge' }
  | { readonly kind: 'parry'; readonly itemUid: string };

/**
 * A soldier's reaction posture for the round, chosen with their orders and
 * kept secret until the reaction is consumed (D56). The preference lists are
 * ordered: the first entry that is legal when the trigger arrives is used.
 * `reactions` applies while aggressive, `defenses` while defensive.
 */
export interface Stance {
  readonly mode: 'aggressive' | 'defensive';
  readonly reactions: readonly ReactionAttackPreference[];
  readonly defenses: readonly DefensePreference[];
}

export interface SoldierState {
  readonly id: string;
  readonly owner: PlayerId;
  readonly index: number;
  readonly name: string;
  alive: boolean;
  tile: TileId;
  facing: Direction;
  armsLost: number;
  /** The side of the lost arm when `armsLost` is 1; null while both remain. */
  lostArm: ArmSide | null;
  held: Item[];
  stowed: Item[];
  ammo: Record<AmmunitionId, number>;
  armor: ArmorStack;
  injuries: InjuryCard[];
  /**
   * null when not bleeding. Otherwise, the round from whose activation-end
   * the bleeding starts ticking (D47).
   */
  bleedingFromRound: number | null;
  grapple: Grapple | null;
  blindness: { left: boolean; right: boolean };
  reactionAvailable: boolean;
  actedThisRound: boolean;
  orders: [Order, Order] | null;
  /** Sticky reaction posture; starts defensive/dodge and persists between rounds. */
  stance: Stance;
}

/* ------------------------------------------------------------------ */
/* Prompts and decisions                                               */
/* ------------------------------------------------------------------ */

export interface AttackOption {
  readonly id: string;
  readonly label: string;
  readonly weaponUid: string;
  readonly profile: AttackProfile;
  /** One target, or two declared Flurry targets. */
  readonly targets: string[];
  /**
   * Ordered soldiers on each equally-direct line from attacker to target.
   * Empty for melee/reactions; one variant per distinct blocker sequence for
   * distance attacks. A tie is resolved by a random engine roll at execution.
   */
  readonly blockerVariants: readonly (readonly string[])[];
}

export interface ShortestPath {
  /** Steps from the soldier's origin, excluding the origin itself. */
  readonly steps: TileId[];
  readonly endTile: TileId;
  readonly distanceToDestination: number;
}

export interface GrappleOption {
  readonly id: string;
  readonly label: string;
  readonly mode: 'melee' | 'bolas';
  readonly targetId: string;
  /** Distinct blocker lines for bolas; empty for melee grapples. */
  readonly blockerVariants: readonly (readonly string[])[];
  /** The bolas being thrown, for ranged grapple options. */
  readonly itemUid?: string;
}

export type LootSource =
  | { readonly kind: 'groundItem'; readonly itemUid: string }
  | { readonly kind: 'groundAmmo'; readonly ammo: AmmunitionId };

export interface LootOption {
  readonly id: string;
  readonly label: string;
  readonly targetTile: TileId;
  readonly source: LootSource;
  readonly place: 'stow' | 'draw' | 'ammo';
}

export interface GiveOption {
  readonly id: string;
  readonly label: string;
  readonly targetId: string;
  readonly itemUid: string | null;
  /** Ammunition is one quantity choice: the player picks 1..max. */
  readonly ammo: { readonly type: AmmunitionId; readonly max: number } | null;
}

export type Prompt =
  | {
      readonly kind: 'activation';
      readonly chooser: PlayerId;
      readonly options: string[];
    }
  | {
      readonly kind: 'chooseOrder';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: [0, 1];
    }
  | {
      readonly kind: 'stopBleeding';
      readonly chooser: PlayerId;
      readonly soldierId: string;
    }
  | {
      readonly kind: 'attack';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: AttackOption[];
    }
  | {
      readonly kind: 'severedArm';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: {
        id: string;
        label: string;
        /** The arm the victim gives up. */
        side: ArmSide;
        dropUid: string | null;
        /** When the lost arm was maintaining a melee grapple, the victim released. */
        releaseGrappleVictimId?: string;
      }[];
    }
  | {
      readonly kind: 'grapple';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: GrappleOption[];
    }
  | {
      readonly kind: 'loot';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: LootOption[];
    }
  | {
      readonly kind: 'give';
      readonly chooser: PlayerId;
      readonly soldierId: string;
      readonly options: GiveOption[];
    }
  | {
      readonly kind: 'receiveGive';
      readonly chooser: PlayerId;
      readonly receiverId: string;
      readonly giverId: string;
      readonly itemName: string;
      readonly options: ('stow' | 'draw')[];
    };

export type ActivationPrompt = Extract<Prompt, { kind: 'activation' }>;
export type ChooseOrderPrompt = Extract<Prompt, { kind: 'chooseOrder' }>;
export type StopBleedingPrompt = Extract<Prompt, { kind: 'stopBleeding' }>;
export type AttackPrompt = Extract<Prompt, { kind: 'attack' }>;
export type SeveredArmPrompt = Extract<Prompt, { kind: 'severedArm' }>;
export type GrapplePrompt = Extract<Prompt, { kind: 'grapple' }>;
export type LootPrompt = Extract<Prompt, { kind: 'loot' }>;
export type GivePrompt = Extract<Prompt, { kind: 'give' }>;
export type ReceiveGivePrompt = Extract<Prompt, { kind: 'receiveGive' }>;

export type Decision =
  | { readonly kind: 'activation'; readonly soldierId: string }
  | { readonly kind: 'chooseOrder'; readonly orderIndex: 0 | 1 }
  | { readonly kind: 'stopBleeding'; readonly use: boolean }
  | { readonly kind: 'attack'; readonly optionId: string }
  | { readonly kind: 'severedArm'; readonly optionId: string }
  | { readonly kind: 'grapple'; readonly optionId: string }
  | { readonly kind: 'loot'; readonly optionId: string }
  | { readonly kind: 'give'; readonly optionId: string; readonly amount?: number }
  | { readonly kind: 'receiveGive'; readonly choice: 'stow' | 'draw' };

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export interface GameEvent {
  readonly type: string;
  readonly text?: string;
  readonly soldierId?: string;
  readonly targetId?: string;
  readonly intendedTargetId?: string;
  readonly tile?: TileId;
  readonly from?: TileId;
  readonly roll?: number;
  readonly value?: number;
  readonly notable?: boolean;
  /** Attack metadata carried by attack events for presentation. */
  readonly attackMode?: AttackModeKind;
  readonly weaponId?: AttackWeaponId;
  readonly damageType?: DamageType;
  readonly baseSeverity?: number;
  readonly armorReduced?: boolean;
  readonly armorDamaged?: boolean;
  readonly armorFailed?: ArmorId | null;
  /** Set when the attack was parried: the parrying item and whether it broke. */
  readonly parryItem?: string;
  readonly parryBroken?: boolean;
  /** Set on an injury event when applying that injury card is lethal. */
  readonly lethal?: boolean;
  readonly [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Tasks (serializable continuations)                                  */
/* ------------------------------------------------------------------ */

export type Task =
  | ActivationTask
  | ExecuteOrderTask
  | MoveTask
  | AttackOrderTask
  | AttackActionTask
  | AttackRollTask
  | InjuryTask
  | TriggerWindowTask
  | BolasThrowTask
  | GrappleOrderTask
  | LootOrderTask
  | GiveOrderTask;

export interface ActivationTask {
  readonly kind: 'activation';
  readonly soldierId: string;
  stage:
    | 'init'
    | 'chooseOrder'
    | 'executing'
    | 'afterOrder'
    | 'ending'
    | 'bleeding';
  queue: (0 | 1)[];
  idx: number;
}

export interface ExecuteOrderTask {
  readonly kind: 'executeOrder';
  readonly soldierId: string;
  readonly order: Order;
  stage: 'init' | 'waiting';
}

export interface MoveTask {
  readonly kind: 'move';
  readonly soldierId: string;
  readonly destination: TileId;
  /** Final facing committed with the Move order. */
  readonly facing: Direction;
  stage: 'walking' | 'afterTriggers';
  steps: TileId[];
  index: number;
  nextTile: TileId | null;
}

export interface AttackOrderTask {
  readonly kind: 'attackOrder';
  readonly soldierId: string;
  stage: 'choose';
}

export interface AttackActionTask {
  readonly kind: 'attackAction';
  readonly attackerId: string;
  readonly profile: AttackProfile;
  readonly targets: string[];
  readonly blockers: string[];
  readonly isReaction: boolean;
  readonly reactorId?: string;
  stage: 'ready' | 'waiting';
  index: number;
}

export interface AttackRollTask {
  readonly kind: 'attackRoll';
  readonly attackerId: string;
  readonly intendedTargetId: string;
  readonly profile: AttackProfile;
  readonly blockers: string[];
  readonly isFlurryAttack: boolean;
  stage: 'start' | 'blocking' | 'defense' | 'roll' | 'injury' | 'done';
  actualTargetId: string;
  /** null = no successful defense; 'dodge' and 'parry' avoid the blow. */
  defense: 'none' | 'dodge' | 'parry';
  /** The item used to parry (when defense is 'parry'). */
  parryItem?: string;
  /** Whether that parrying item was destroyed by the parry. */
  parryBroken?: boolean;
  /** A thrown item already removed from the attacker, waiting to land. */
  thrownItem: Item | null;
  landingTile: TileId | null;
}

export interface InjuryTask {
  readonly kind: 'injury';
  readonly targetId: string;
  readonly damageType: DamageType;
  readonly severity: number; // Severity value 1..3
  stage: 'apply' | 'severedArm';
}

export interface TriggerWindowTask {
  readonly kind: 'triggerWindow';
  readonly moverId: string;
  readonly prevTile: TileId;
  readonly nextTile: TileId;
}

export interface BolasThrowTask {
  readonly kind: 'bolasThrow';
  readonly throwerId: string;
  readonly intendedTargetId: string;
  readonly blockers: string[];
  readonly bolas: Item;
}

export interface GrappleOrderTask {
  readonly kind: 'grappleOrder';
  readonly soldierId: string;
  stage: 'choose';
}

export interface LootOrderTask {
  readonly kind: 'lootOrder';
  readonly soldierId: string;
  stage: 'choose';
}

export interface GiveOrderTask {
  readonly kind: 'giveOrder';
  readonly soldierId: string;
  stage: 'choose' | 'receive';
  receiverId?: string;
  itemUid?: string;
  /** The transferred item while the receiver chooses stow or draw. */
  item?: Item;
}

/* ------------------------------------------------------------------ */
/* Game state                                                          */
/* ------------------------------------------------------------------ */

export type GamePhase = 'planning' | 'execution' | 'finished';

export interface GameState {
  readonly version: 1;
  seed: number;
  cursor: number;
  round: number;
  phase: GamePhase;
  soldiers: SoldierState[];
  locked: [boolean, boolean];
  stack: Task[];
  pending: Prompt | null;
  events: GameEvent[];
  groundItems: GroundItem[];
  groundAmmo: GroundAmmo[];
  activeSoldierId: string | null;
  winner: PlayerId | 'draw' | null;
  nextInjuryUid: number;
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

export type SetupItem =
  | { readonly kind: 'weapon'; readonly id: WeaponId }
  | { readonly kind: 'tool'; readonly id: ToolId };

/** A setup-time gear reference, or the natural Fist for reaction attacks. */
export type MusterItemRef =
  | SetupItem
  | { readonly kind: 'fist' };

/** Setup-time defensive priority entry, referencing gear by kind and id. */
export type MusterDefensePreference =
  | { readonly kind: 'dodge' }
  | { readonly kind: 'parry'; readonly item: SetupItem };

/**
 * Setup-time aggressive priority profile, referencing carried gear by kind and
 * id. A null damage type means the weapon chooses it automatically from the
 * target's outermost armour vulnerability (the longsword's Versatile mode).
 */
export interface MusterReactionPreference {
  readonly weapon: MusterItemRef;
  readonly mode: AttackModeKind;
  readonly damageType: DamageType | null;
}

/**
 * Serializable stance written during muster. Unlike runtime `Stance`, item
 * references use gear identity because setup items have no runtime uids yet.
 */
export interface MusterStance {
  readonly mode: Stance['mode'];
  readonly reactions: readonly MusterReactionPreference[];
  readonly defenses: readonly MusterDefensePreference[];
}

export interface SoldierSetup {
  readonly tile: TileId;
  readonly facing: Direction;
  /** Display name; omitted or blank falls back to `P<seat> Soldier <n>`. */
  readonly name?: string;
  readonly held: readonly SetupItem[];
  readonly stowed: readonly SetupItem[];
  readonly armor: readonly ArmorId[];
  readonly ammo?: { readonly arrow?: number; readonly bullet?: number };
  /** Optional initial reaction stance; omitted uses the soldier's default. */
  readonly stance?: MusterStance;
}

export interface PlayerSetup {
  readonly soldiers: readonly SoldierSetup[];
}
