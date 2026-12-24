// ============================================
// What a caster does with a spell on the turns after it cast it (SRD 5.2.1)
//
// "As a Bonus Action on your later turns, you can move the force up to 20
// feet and repeat the attack" (Spiritual Weapon), "you can take a Magic
// action to call down lightning in that way again" (Call Lightning): while
// the spell runs (runningSpells.ts), its caster's menu lists that attack or
// save as an action of its own, with the numbers the spell was cast with, no
// slot and no new concentration. Where the weapon, the sphere or the spirit
// is stays with the table: the range is counted from the caster.
//
// Pure: the spells a creature keeps, or has on it, in; actions out.
// ============================================

import type { Ability } from './conditions';
import type { CombatAction, DamageComponent } from './actions';
import type { DamageType } from './damage';
import { SPELL_NUMBERS } from './spellNumbers';
import { findSpell, spellDamage, spellMechanics } from './spells';

interface FollowUp {
  /** What the menu calls it, after the spell's name. */
  what: string;
  /** What it takes; `free`: no action, when the spell's text says the moment has come. */
  cost: 'action' | 'bonusAction' | 'free';
  kind: 'attack' | 'save' | 'sure';
  /** In place of the spell's own range. */
  rangeFeet?: number;
  /** The creature the spell is on does it, not its caster: Dragon's Breath. */
  holder?: true;
  /** It ends the spell: Delayed Blast Fireball. */
  ends?: true;
  save?: Ability;
  half?: boolean;
  damage?: DamageComponent[];
  area?: CombatAction['area'];
}

export const FOLLOW_UPS: Readonly<Record<string, readonly FollowUp[]>> = {
  'arcane-hand': [{ what: 'Clenched Fist', cost: 'bonusAction', kind: 'attack' }],
  'arcane-sword': [{ what: 'attack again', cost: 'bonusAction', kind: 'attack' }],
  'call-lightning': [{ what: 'another bolt', cost: 'action', kind: 'save' }],
  // Within 30 feet of the creature it leaps from, which can stand at the end of the spell's 90 (websocket/handlers/spellTurns.ts asks both).
  'chromatic-orb': [{ what: 'leap', cost: 'free', kind: 'attack', rangeFeet: 300 }],
  'conjure-animals': [{ what: 'the pack attacks', cost: 'free', kind: 'save', save: 'dex', half: false }],
  'conjure-celestial': [{ what: 'Searing Light', cost: 'free', kind: 'save', half: true, rangeFeet: 300 }],
  'conjure-elemental': [{ what: 'the spirit seizes', cost: 'free', kind: 'save', save: 'dex', half: false }],
  'conjure-fey': [{ what: 'attack again', cost: 'bonusAction', kind: 'attack' }],
  'delayed-blast-fireball': [{ what: 'explode', cost: 'free', kind: 'save', half: true, ends: true, damage: [{ roll: { count: 12, sides: 6 }, type: 'fire' }] }],
  'dragons-breath': [{ what: 'breathe', cost: 'action', kind: 'save', holder: true, rangeFeet: 0 }],
  eyebite: [{ what: 'another creature', cost: 'action', kind: 'save' }],
  'faithful-hound': [{ what: 'the hound bites', cost: 'free', kind: 'save', half: false, rangeFeet: 300 }],
  'flame-blade': [{ what: 'attack', cost: 'action', kind: 'attack', rangeFeet: 5 }],
  'flaming-sphere': [
    { what: 'ram', cost: 'bonusAction', kind: 'save', rangeFeet: 300 },
    { what: 'a creature ends its turn beside it', cost: 'free', kind: 'save', rangeFeet: 300 },
  ],
  'guardian-of-faith': [{ what: 'the guardian strikes', cost: 'free', kind: 'save', half: true, rangeFeet: 300, damage: [{ roll: { count: 0, sides: 1, bonus: 20 }, type: 'radiant' }] }],
  'heat-metal': [{ what: 'burn again', cost: 'bonusAction', kind: 'sure' }],
  'phantasmal-force': [{ what: 'the phantasm hurts', cost: 'free', kind: 'sure', damage: [{ roll: { count: 2, sides: 8 }, type: 'psychic' }] }],
  'produce-flame': [{ what: 'hurl', cost: 'action', kind: 'attack', rangeFeet: 60 }],
  'spiritual-weapon': [{ what: 'attack again', cost: 'bonusAction', kind: 'attack' }],
  sunbeam: [{ what: 'another beam', cost: 'action', kind: 'save' }],
  telekinesis: [{ what: 'move a creature', cost: 'action', kind: 'save' }],
  'vampiric-touch': [{ what: 'touch again', cost: 'action', kind: 'attack' }],
};

/** The part of a spell being kept that its follow-ups need. */
export interface KeptSpell {
  id: string;
  spellId: string;
  level: number;
  dc?: number;
  bonus?: number;
  modifier?: number;
  detail?: string;
  /** Rounds gone since it was cast, for the bead that grows. */
  age?: number;
}

const CHOSEN_TYPE = /\b(Acid|Cold|Fire|Lightning|Poison|Thunder)\b/;

/** The actions the spells a creature keeps (`own`), or has on it (`held`, Dragon's Breath), give it. `level`: the caster's, and `cantrip` what its features do to one. */
export function followUpActions(own: readonly KeptSpell[], held: readonly KeptSpell[], level = 1, cantrip: (action: CombatAction) => CombatAction = (action) => action): CombatAction[] {
  const actions: CombatAction[] = [];
  const seen = new Set<string>();
  const list = (kept: KeptSpell, holder: boolean) => {
    const spell = findSpell(kept.spellId);
    for (const row of FOLLOW_UPS[kept.spellId] ?? []) {
      const key = `${kept.spellId}:${row.what}:${kept.detail ?? ''}`;
      if (!spell || (row.holder === true) !== holder || seen.has(key)) continue;
      seen.add(key);
      const mechanics = spellMechanics(spell);
      const numbers = SPELL_NUMBERS[spell.id];
      let damage = spellDamage(spell, row.damage ? { ...mechanics, damage: row.damage } : mechanics, kept.level, level);
      if (numbers?.modifier) damage = damage.map((line, index) => (index === 0 ? { ...line, roll: { ...line.roll, bonus: kept.modifier ?? 0 } } : line));
      if (row.ends && damage[0]) damage = [{ ...damage[0], roll: { ...damage[0].roll, count: damage[0].roll.count + (kept.age ?? 0) } }];
      // The type chosen as it was cast: Dragon's Breath, Conjure Elemental's spirit.
      const chosen = CHOSEN_TYPE.exec(/\((\w+)\)/.exec(kept.detail ?? '')?.[1] ?? kept.detail ?? '')?.[1]?.toLowerCase() as DamageType | undefined;
      if (chosen) damage = damage.map((line) => (line.type === null ? { ...line, type: chosen } : line));
      const rangeFeet = row.rangeFeet ?? mechanics.rangeFeet ?? undefined;
      const action: CombatAction = {
        name: `${spell.name}: ${row.what}`,
        cost: row.cost === 'free' ? 'action' : row.cost,
        source: 'spell',
        text: spell.description.join('\n\n'),
        followUp: { running: kept.id, spellId: spell.id, level: kept.level, ...(row.cost === 'free' ? { free: true as const } : {}), ...(row.ends ? { ends: true as const } : {}) },
        ...(rangeFeet !== undefined ? { rangeFeet } : {}),
      };
      if (row.kind === 'attack') {
        const melee = mechanics.attack !== 'ranged';
        action.attack = melee
          ? { kind: 'melee', bonus: kept.bonus ?? 0, reachFeet: Math.max(5, rangeFeet ?? 5), damage }
          : { kind: 'ranged', bonus: kept.bonus ?? 0, rangeFeet: { normal: rangeFeet ?? 60, long: null }, damage };
      } else {
        const area = row.area ?? mechanics.area;
        if (area) action.area = area;
        else action.maxTargets = 1;
        action.save = {
          ability: row.save ?? mechanics.save ?? 'con',
          dc: kept.dc ?? 10,
          damage,
          halfOnSuccess: row.half ?? mechanics.halfOnSuccess,
          ...(row.kind === 'sure' ? { sure: true as const } : {}),
        };
        if (numbers?.choice) action.choice = numbers.choice;
      }
      if (spell.level > 0) actions.push(action);
      else {
        // A feature that adds to its cantrip (Potent Spellcasting) adds to what the cantrip does later.
        const { spell: _cast, ...changed } = cantrip({ ...action, spell: { id: spell.id, level: 0 } });
        actions.push(changed);
      }
    }
  };
  for (const kept of own) list(kept, false);
  for (const kept of held) list(kept, true);
  return actions;
}
