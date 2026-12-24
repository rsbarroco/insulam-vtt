// ============================================
// Spells made with a weapon (SRD 5.2.1)
//
// Magic Weapon and Shillelagh change a weapon attack while they last, True
// Strike makes one with the spellcasting ability, and three spells are cast
// right after a hit, as Divine Smite is: Searing Smite, Shining Smite and
// Ensnaring Strike. Conjure Minor Elementals adds to every hit nearby.
//
// Pure: the attacks as the sheet has them in, the attacks as the spells
// make them out.
// ============================================

import type { CombatAction, DamageComponent } from './actions';
import { magicWeaponBonus, shillelaghDice } from './castEffects';
import type { LastingSpell } from './spellEffects';
import { findSpell, type SheetSpellcasting } from './spells';

// ---------- While a spell lasts ----------

export interface WeaponContext {
  /** The character's level, for a cantrip. */
  level: number;
  /** Its spellcasting ability's modifier. */
  casting: number;
  /** The modifier of the ability the sheet makes this attack with. */
  abilityOf: (action: CombatAction) => number;
}

const isWeaponAttack = (action: CombatAction): boolean => action.source !== 'spell' && action.source !== 'unarmed' && action.attack !== undefined && !action.spell && !action.followUp;

/** The attack with another ability's modifier in place of its own, on the roll and on the first damage. */
function withAbility(action: CombatAction, change: number): CombatAction {
  if (!action.attack || change === 0) return action;
  return {
    ...action,
    attack: {
      ...action.attack,
      bonus: action.attack.bonus + change,
      damage: action.attack.damage.map((line, index) => (index === 0 ? { ...line, roll: { ...line.roll, bonus: (line.roll.bonus ?? 0) + change } } : line)),
    },
  };
}

/** Whether Shillelagh can be on a weapon: a Club or a Quarterstaff. */
const shillelaghTakes = (action: CombatAction): boolean => action.attack?.kind === 'melee' && /^(club|quarterstaff)\b/i.test((action.weapon ?? action.name).trim());

/**
 * The weapon attacks under the spells kept on their wielder. Magic Weapon is on the weapon named in its `detail`, and
 * until one is named, on whichever is used first. Shillelagh uses the spellcasting ability when that is the better.
 */
export function withWeaponSpells(actions: readonly CombatAction[], held: readonly LastingSpell[], context: WeaponContext): CombatAction[] {
  const magic = held.find((entry) => entry.id === 'magic-weapon');
  const staff = held.find((entry) => entry.id === 'shillelagh');
  if (!magic && !staff) return [...actions];
  return actions.map((action) => {
    if (!isWeaponAttack(action)) return action;
    let changed = action;
    if (staff && shillelaghTakes(action)) {
      const dice = shillelaghDice(context.level);
      changed = { ...withAbility(changed, Math.max(0, context.casting - context.abilityOf(action))), castingAbility: context.casting > context.abilityOf(action) };
      changed = {
        ...changed,
        attack: {
          ...changed.attack!,
          damage: changed.attack!.damage.map((line, index) =>
            index === 0 ? { roll: { ...line.roll, ...dice }, type: staff.detail === 'Force' ? 'force' : line.type } : line
          ),
        },
      };
    }
    if (magic && (magic.detail === undefined || magic.detail === action.name)) changed = withAbility(changed, magicWeaponBonus(magic.level ?? 2));
    return changed;
  });
}

// ---------- True Strike ----------

/** What True Strike adds from level 5: 1d6, 2d6 from 11, 3d6 from 17. */
export function trueStrikeDice(level: number): number {
  return level >= 17 ? 3 : level >= 11 ? 2 : level >= 5 ? 1 : 0;
}

export const TRUE_STRIKE_TYPES = ['The weapon’s own', 'Radiant'] as const;

/** One True Strike for each weapon attack of a sheet that has the cantrip, in place of the cantrip itself. */
export function withTrueStrike(actions: readonly CombatAction[], context: WeaponContext): CombatAction[] {
  if (!actions.some((action) => action.spell?.id === 'true-strike')) return [...actions];
  const extra = trueStrikeDice(context.level);
  const strikes = actions.filter((action) => action.source === 'sheet' && isWeaponAttack(action)).map((action): CombatAction => {
    const swung = withAbility(action, context.casting - context.abilityOf(action));
    return {
      ...swung,
      name: `True Strike (${action.name})`,
      cost: 'action',
      spell: { id: 'true-strike', level: 0 },
      castingAbility: true,
      choice: { label: 'Damage type', options: TRUE_STRIKE_TYPES },
      attack: {
        ...swung.attack!,
        damage: [...swung.attack!.damage, ...(extra > 0 ? [{ roll: { count: extra, sides: 6 }, type: 'radiant' as const }] : [])],
      },
    };
  });
  return [...actions.filter((action) => action.spell?.id !== 'true-strike'), ...strikes];
}

/** A True Strike's damage with the type chosen: Radiant throughout, or the weapon's own. */
export function trueStrikeAs(damage: readonly DamageComponent[], choice: string | undefined): DamageComponent[] {
  return choice === 'Radiant' ? damage.map((line) => ({ ...line, type: 'radiant' })) : [...damage];
}

// ---------- Cast right after a hit ----------

export interface HitSpell {
  id: string;
  name: string;
  level: number;
  /** Added to the hit, with one die more for each slot level above the spell's. */
  damage?: DamageComponent;
  /** Any weapon's hit, and no Unarmed Strike's: Ensnaring Strike. */
  weaponOnly?: true;
}

export const HIT_SPELLS: readonly HitSpell[] = [
  { id: 'searing-smite', name: 'Searing Smite', level: 1, damage: { roll: { count: 1, sides: 6 }, type: 'fire' } },
  { id: 'shining-smite', name: 'Shining Smite', level: 2, damage: { roll: { count: 2, sides: 6 }, type: 'radiant' } },
  { id: 'ensnaring-strike', name: 'Ensnaring Strike', level: 1, weaponOnly: true },
];

/** Whether a spell is cast only right after a hit, so that no menu lists it: the smites and Ensnaring Strike. */
export function castAfterHit(id: string): boolean {
  return /immediately after hitting/.test(findSpell(id)?.castingTime ?? '');
}

/** The spells a sheet has ready to cast after this hit, with the slot levels left for each: "Searing Smite (level 2)". */
export function hitSpellOptions(sheet: SheetSpellcasting | null, action: CombatAction, slots: readonly number[]): string[] {
  if (!sheet || action.source === 'spell' || !action.attack) return [];
  const ready = new Set(
    (sheet.spellcasting?.spells ?? []).filter((entry) => typeof entry?.name === 'string' && entry.prepared !== false).map((entry) => entry.name.trim().toLowerCase())
  );
  const unarmed = action.unarmed === 'damage';
  return HIT_SPELLS.filter((spell) => ready.has(spell.name.toLowerCase()) && (spell.weaponOnly ? !unarmed : unarmed || action.attack!.kind === 'melee')).flatMap((spell) =>
    slots.filter((level) => level >= spell.level).map((level) => `${spell.name} (level ${level})`)
  );
}

/** The spell an answer names, and its slot; null for another answer. */
export function hitSpellChosen(choice: string | null | undefined): { spell: HitSpell; slotLevel: number } | null {
  const found = /^(.+) \(level (\d)\)$/.exec(choice ?? '');
  const spell = found ? HIT_SPELLS.find((entry) => entry.name === found[1]) : undefined;
  return spell ? { spell, slotLevel: Number(found![2]) } : null;
}

/** The damage such a spell adds to the hit, cast with this slot. */
export function hitSpellDamage(spell: HitSpell, slotLevel: number): DamageComponent | null {
  if (!spell.damage) return null;
  return { ...spell.damage, roll: { ...spell.damage.roll, count: spell.damage.roll.count + Math.max(0, slotLevel - spell.level) } };
}
