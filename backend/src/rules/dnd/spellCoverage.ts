// ============================================
// What the server does with each spell of the SRD 5.2.1, read off the tables
// that resolve them. data/spell-coverage.json keeps the answer for every
// spell, with what is left to the table and why; a test holds the two
// together, so that a spell nobody resolves and nobody lists fails it.
//
// Pure: a spell in, what is resolved out.
// ============================================

import { AFTER_HIT_EFFECTS, FAILED_SAVE_EFFECTS } from './castEffects';
import { castProfileOf } from './spellCasts';
import { spellConditionsOf } from './spellConditions';
import { BUFF_SPELLS } from './spellEffects';
import { FOLLOW_UPS } from './spellFollowUps';
import { actionFromSpell, type Spell } from './spells';
import { RELEASES } from './spellTurns';
import { zoneSpellOf } from './spellZones';
import { castAfterHit } from './weaponSpells';

export type Resolved =
  | 'attack'
  | 'save'
  | 'damage'
  | 'healing'
  | 'condition'
  | 'effect'
  | 'area'
  | 'push'
  | 'rider'
  | 'later turns'
  | 'after a hit'
  | 'reaction'
  | 'cure'
  | 'revival'
  | 'dispelling'
  | 'hit points decide'
  | 'teleport'
  | 'creatures'
  | 'form'
  /** The slot, the time and the concentration are kept and the text is shown; the rest is the table's. */
  | 'cast only';

/** The spells asked of a creature when their trigger comes (reactionSpells.ts). */
const REACTIONS: ReadonlySet<string> = new Set(['shield', 'counterspell', 'hellish-rebuke', 'feather-fall']);

/** Kept on the creatures that fail as marks of the fight (spellEffects.ts). */
const SAVED_MARKS: ReadonlySet<string> = new Set(['bane', 'faerie-fire', 'slow']);

const PUSHES: ReadonlySet<string> = new Set(['thunderwave', 'gust-of-wind']);

/** The spells whose attack or save does something more, or something else, than damage and a condition (websocket/handlers/spellAftermath.ts). */
const RIDERS: ReadonlySet<string> = new Set([
  'acid-arrow', 'chill-touch', 'command', 'conjure-fey', 'dissonant-whispers', 'divine-word', 'guiding-bolt', 'harm', 'heat-metal', 'ice-knife', 'prismatic-spray', 'ray-of-frost',
  'shocking-grasp', 'starry-wisp', 'telekinesis', 'vampiric-touch', 'vicious-mockery', 'vitriolic-sphere',
]);

/** What they do on the turns after their cast is websocket/handlers/spellTurns.ts's. */
const LATER: ReadonlySet<string> = new Set(['blink', 'command', 'gust-of-wind', 'haste']);

const BY_KIND: Readonly<Record<ReturnType<typeof castProfileOf>['kind'], Resolved | null>> = {
  text: null,
  feature: null,
  effect: 'effect',
  restore: 'healing',
  cure: 'cure',
  revive: 'revival',
  stabilize: 'effect',
  dispel: 'dispelling',
  powerWord: 'hit points decide',
  teleport: 'teleport',
  summon: 'creatures',
  transform: 'form',
};

/** What the server does as this spell is cast from the attack menu, and after. Never empty. */
export function resolvedBy(spell: Spell): Resolved[] {
  const does = new Set<Resolved>();
  const action = actionFromSpell(spell, { spellAttackBonus: 5, spellSaveDC: 13, level: 1, abilityModifier: 3 });
  if (REACTIONS.has(spell.id)) does.add('reaction');
  if (castAfterHit(spell.id)) does.add('after a hit').add('damage');
  if (SAVED_MARKS.has(spell.id)) does.add('effect');
  if (AFTER_HIT_EFFECTS.has(spell.id) || FAILED_SAVE_EFFECTS.has(spell.id) || BUFF_SPELLS[spell.id]) does.add('effect');
  if (action?.attack) does.add('attack');
  if (action?.save && !REACTIONS.has(spell.id)) does.add('save');
  if (action?.darts || (action?.attack ?? action?.save)?.damage.length) does.add('damage');
  if (action?.heal) does.add('healing');
  if (action && spellConditionsOf(spell)) does.add('condition');
  if (action && !action.cast && zoneSpellOf(spell)) does.add('area');
  if (PUSHES.has(spell.id)) does.add('push');
  if (RIDERS.has(spell.id)) does.add('rider');
  if (spell.id in FOLLOW_UPS || spell.id in RELEASES || LATER.has(spell.id)) does.add('later turns');
  if (spell.id === 'true-strike') does.add('attack').add('damage');
  const kind = action?.cast ? BY_KIND[castProfileOf(spell).kind] : null;
  if (spell.id === 'goodberry') does.add('healing');
  if (kind) does.add(kind);
  // A save that leaves nothing the server keeps is still rolled; a cast with nothing at all is its text.
  return does.size > 0 ? [...does] : ['cast only'];
}
