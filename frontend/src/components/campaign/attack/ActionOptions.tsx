// ============================================
// The second step of the attack menu: how the chosen action is made
//
// The slot a spell is cast with, who else it is aimed at, Metamagic and the
// other features that change it, how the attack is rolled, and the button
// that makes it. Only what applies to this action is shown.
// ============================================

import { useEffect, useRef, useState } from 'react';
import type {
  BrutalEffect,
  CombatActionSummary,
  CombatExtraAttack,
  CunningEffect,
} from '@/types';
import { SKILL_LABELS } from '@/components/character/dnd/builderState';
import Button from '@/components/ui/Button';
import LandsAidPicker from '../LandsAidPicker';
import WallPicker from '../WallPicker';
import {
  buffChoiceOf,
  beamsOf,
  dartsOf,
  offeredBy,
  sharedOut,
  EXTRA_LABELS,
  extraTargets,
  sculptCap,
  slotOf,
  verbFor,
  type Choices,
  type Listed,
} from './choices';
import { METAMAGIC, METAMAGIC_TITLE, optionsFor, twinned } from './metamagic';
import {
  areaOf,
  costMarks,
  describe,
  saveText,
  takesSlot,
  type Area,
  type Creature,
  type Unavailable,
} from './menuModel';

/** The damage types the Resistance spell can be cast against. */
const RESISTANCE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'radiant',
  'slashing',
  'thunder',
];
const TRANSMUTED = ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'] as const;

/** A Cunning Strike effect as the menu offers it, with the Sneak Attack dice it costs. */
const CUNNING_OPTIONS: Record<CunningEffect, string> = {
  poison: 'Poison (−1d6)',
  trip: 'Trip (−1d6)',
  withdraw: 'Withdraw (−1d6)',
  daze: 'Daze (−2d6)',
  knockOut: 'Knock Out (−6d6)',
  obscure: 'Obscure (−3d6)',
  stealth: 'Stealth Attack (−1d6)',
};

const BRUTAL_OPTIONS: Record<BrutalEffect, string> = {
  forceful: 'Forceful Blow (push 15 ft)',
  hamstring: 'Hamstring Blow (−15 ft Speed)',
  staggering: 'Staggering Blow (Disadvantage on its next save)',
  sundering: 'Sundering Blow (+5 to another’s next attack on it)',
};

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** A list to choose from, with its name at the left. */
function Choice<T extends string>({
  label,
  title,
  value,
  options,
  onChange,
  accessible,
}: {
  label: string;
  title?: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
  /** The name for a screen reader, when the label alone does not say enough. */
  accessible?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm text-ink" title={title}>
      {label}
      <select
        aria-label={accessible}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="input-cozy min-w-0 py-1 text-sm"
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tick({
  label,
  title,
  checked,
  disabled,
  accessible,
  onChange,
}: {
  label: React.ReactNode;
  title?: string;
  checked: boolean;
  disabled?: boolean;
  accessible?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 py-0.5 text-sm text-ink" title={title}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={accessible}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** Creatures to tick, up to a number. */
function Picks({
  legend,
  title,
  creatures,
  picked,
  most,
  accessible,
  onChange,
}: {
  legend: string;
  title?: string;
  creatures: ReadonlyArray<Creature & { label?: string }>;
  picked: readonly string[];
  most: number;
  accessible?: (name: string) => string;
  onChange: (picked: string[]) => void;
}) {
  if (creatures.length === 0) return null;
  const ticked = picked.filter((id) => creatures.some((creature) => creature.id === id));
  return (
    <fieldset title={title}>
      <legend className="text-xs text-ink-muted">{legend}</legend>
      <div className="flex flex-wrap gap-x-4">
        {creatures.map((creature) => (
          <Tick
            key={creature.id}
            label={`${creature.label ?? creature.name}${creature.dead ? ' (dead)' : ''}`}
            accessible={accessible?.(creature.name)}
            checked={ticked.includes(creature.id)}
            disabled={!ticked.includes(creature.id) && ticked.length >= most}
            onChange={(on) =>
              onChange(on ? [...ticked, creature.id] : ticked.filter((id) => id !== creature.id))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

export interface Targets {
  /** Everyone the action's area catches, the dead too. */
  caught: Creature[];
  /** The other creatures an action that chooses several can also be aimed at. */
  others: Array<Creature & { label?: string }>;
  /** Everyone near enough to be spared by Spirit Guardians. */
  near: Creature[];
}

export default function ActionOptions({
  action,
  listed,
  attacker,
  target,
  point,
  targets,
  choices,
  busy,
  reason,
  onChange,
  onMake,
  onMakeAll,
  onBeams,
  onReady,
  onAid,
  onStarted,
}: {
  action: CombatActionSummary;
  listed: Listed;
  attacker: { id: string; name: string };
  target: { id: string; name: string };
  point?: { x: number; y: number };
  targets: Targets;
  choices: Choices;
  busy: boolean;
  /** Why the turn does not allow it, when the server would still make it. */
  reason: Unavailable | null;
  onChange: (change: Partial<Choices>) => void;
  onMake: (extra?: CombatExtraAttack) => void;
  onMakeAll: () => void;
  onBeams: () => void;
  onReady: () => void;
  onAid: (targetIds: string[], healId: string | undefined) => void;
  /** A wall's first square was chosen: what to do next. */
  onStarted: (next: string) => void;
}) {
  const makeRef = useRef<HTMLButtonElement>(null);
  const [readying, setReadying] = useState(false);
  // The cursor goes to the button that makes it, so Enter twice from the list attacks.
  useEffect(() => makeRef.current?.focus({ preventScroll: true }), []);

  const slot = slotOf(action, choices);
  const levels = takesSlot(action) ? action.spell!.slotLevels : [];
  const alive = <T extends Creature>(creatures: T[]) =>
    creatures.filter((creature) => choices.withDead || !creature.dead);
  const area: Area | null = areaOf(action);
  const caught = alive(targets.caught);
  const others = alive(targets.others);
  const deadCount = new Set(
    [
      ...(area ? targets.caught : []),
      ...targets.others,
      ...(action.zone?.spares ? targets.near : []),
    ]
      .filter((creature) => creature.dead)
      .map((creature) => creature.id)
  ).size;
  const more = extraTargets(action, slot, twinned(choices));
  const sculptable = action.sculpt ? caught.filter((creature) => creature.id !== attacker.id) : [];
  const sculpted = choices.sculpted.filter((id) => sculptable.some((who) => who.id === id));
  const weapon = action.attack !== null && action.spell === null && !action.followUp;
  const offered = offeredBy(action);
  const multi = (action.multiattack ?? []).length > 0;
  const nameOf = (index: number) =>
    listed.actions.find((entry) => entry.index === index)?.name ?? `#${index}`;
  const metaOptions = optionsFor(action, listed.metamagic ?? []);
  const brutal = listed.brutalEffects ?? (['forceful', 'hamstring'] as const);
  const overchannelUses =
    (listed.resources ?? []).find((entry) => entry.name === 'Overchannel')?.used ?? 0;
  const cunning = weapon ? (listed.cunningStrike ?? []) : [];
  const beams = beamsOf(action, slot);
  // Scorching Ray hurls every ray with the one slot; the beams of a cantrip can be made one at a time.
  const rays = beams > 1 && slot !== undefined;
  const struck = [target.name, ...others.filter((entry) => choices.alsoAt.includes(entry.id)).map((entry) => entry.name)];
  const each = (count: number) =>
    sharedOut(count, struck.length)
      .map((share, index) => `${share} at ${struck[index]}`)
      .join(', ');
  const title =
    slot === undefined
      ? `${verbFor(action)} ${action.name}`
      : `Cast ${action.name} with a level ${slot} slot`;

  if (action.areaHeal && action.save) {
    return (
      <LandsAidPicker
        name={action.name}
        detail={saveText(action.save)}
        dice={action.areaHeal}
        creatures={caught.length > 0 || point ? caught : [target]}
        busy={busy}
        onUse={onAid}
      />
    );
  }

  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-semibold text-ink">{action.name}</p>
        <p className="text-xs text-ink-muted">
          {[...costMarks(action), describe(action)].filter(Boolean).join(' · ')}
        </p>
        {reason && (
          <p className="text-xs text-danger-ink">{reason.reason}. Make it if the DM allows it.</p>
        )}
      </div>

      {levels.length > 0 && (
        <fieldset>
          <legend className="text-xs text-ink-muted">Spell slot</legend>
          <div className="flex flex-wrap gap-1">
            {levels.map((level) => (
              <label
                key={level}
                className="flex cursor-pointer items-center gap-1 rounded-md border border-ink/25 px-2 py-1 text-sm text-ink has-checked:border-brand has-checked:bg-brand/15"
              >
                <input
                  type="radio"
                  name="slot"
                  checked={slot === level}
                  aria-label={`Level ${level} slot`}
                  onChange={() => onChange({ slot: level })}
                />
                {level}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {action.darts && (
        <p className="text-xs text-ink-muted">
          {dartsOf(action, slot)} darts: {each(dartsOf(action, slot))}.
        </p>
      )}

      {area && !(action.zone && !action.zone.castSave) && (
        <p className="text-xs text-ink">
          {caught.length > 0
            ? `Catches ${caught.map((creature) => creature.name).join(', ')}`
            : 'Catches nobody'}
        </p>
      )}
      {more > 0 && !area && (
        <Picks
          legend={action.cast?.point ? `Taking along, up to ${more}:` : `Also, up to ${more} more:`}
          creatures={others}
          picked={choices.alsoAt}
          most={more}
          accessible={(name) => `${action.name}: also ${name}`}
          onChange={(alsoAt) => onChange({ alsoAt })}
        />
      )}
      {action.zone?.spares && (
        <>
          <Picks
            legend="Unaffected:"
            creatures={alive(targets.near)}
            picked={choices.spared}
            most={Infinity}
            accessible={(name) => `${action.name}: spare ${name}`}
            onChange={(spared) => onChange({ spared })}
          />
          <Tick
            label="Necrotic"
            title="An evil caster's spirits deal Necrotic damage instead of Radiant."
            checked={choices.necrotic}
            onChange={(necrotic) => onChange({ necrotic })}
          />
        </>
      )}
      {sculptable.length > 0 && (
        <Picks
          legend={`Sculpt Spells spares up to ${sculptCap(action, slot)}`}
          title="Sculpt Spells: 1 + the level of the slot of the other creatures you can see succeed on the save and take no damage."
          creatures={sculptable}
          picked={sculpted}
          most={Math.max(sculptCap(action, slot), sculpted.length)}
          accessible={(name) => `${action.name}: Sculpt Spells spares ${name}`}
          onChange={(picked) => onChange({ sculpted: picked })}
        />
      )}
      {deadCount > 0 && (
        <Tick
          label={`Count the dead too (${deadCount})`}
          checked={choices.withDead}
          onChange={(withDead) => onChange({ withDead })}
        />
      )}

      {action.zone?.wall && (
        <WallPicker
          attackerId={attacker.id}
          action={action}
          point={point}
          onChange={(wall) => onChange({ wall })}
          onStarted={onStarted}
        />
      )}
      {action.save?.chooseCondition && (
        <Choice
          label="Condition"
          accessible={`${action.name}: condition`}
          value={choices.condition ?? action.save.chooseCondition[0]}
          options={action.save.chooseCondition.map((condition) => [condition, condition] as const)}
          onChange={(condition) => onChange({ condition })}
        />
      )}
      {action.buff?.choice && (
        <Choice
          label={action.buff.choice === 'skill' ? 'Skill' : 'Damage type'}
          accessible={`${action.name}: ${action.buff.choice === 'skill' ? 'skill' : 'damage type'}`}
          value={buffChoiceOf(action, choices)}
          options={
            action.buff.choice === 'skill'
              ? Object.entries(SKILL_LABELS)
              : RESISTANCE_TYPES.map((type) => [type, capital(type)] as const)
          }
          onChange={(buffChoice) => onChange({ buffChoice })}
        />
      )}
      {offered && (
        <Choice
          label={offered.label}
          accessible={`${action.name}: ${offered.label}`}
          value={buffChoiceOf(action, choices)}
          options={offered.options.map((option) => [option, option] as const)}
          onChange={(buffChoice) => onChange({ buffChoice })}
        />
      )}
      {action.cast &&
        !point &&
        !action.cast.self &&
        !action.cast.others &&
        (more === 0 || choices.onSelf) &&
        action.cast.maxTargets === 1 &&
        target.id !== attacker.id && (
          <Tick
            label={`On ${attacker.name} (yourself), not ${target.name}`}
            checked={choices.onSelf}
            onChange={(onSelf) => onChange({ onSelf })}
          />
        )}
      {action.cast?.ritual && (
        <Tick
          label="As a Ritual (10 minutes more, no slot)"
          checked={choices.ritual}
          onChange={(ritual) => onChange({ ritual })}
        />
      )}
      {action.cast && (
        <details open={action.cast.kind === 'text'}>
          <summary className="cursor-pointer text-xs text-ink-muted">What the spell says</summary>
          <p className="max-h-40 overflow-y-auto text-xs whitespace-pre-line text-ink">
            {action.cast.text}
          </p>
        </details>
      )}
      {multi && (
        <div className="space-y-1 text-sm text-ink">
          {action.multiattack!.map(({ count, choices: open }, step) => (
            <div key={step} className="flex items-center gap-2">
              {count}×
              {open.length > 1 ? (
                <select
                  aria-label={`${action.name}: attack ${step + 1}`}
                  className="input-cozy py-0.5 text-sm"
                  value={choices.picks[step] ?? open[0]}
                  onChange={(event) =>
                    onChange({ picks: { ...choices.picks, [step]: Number(event.target.value) } })
                  }
                >
                  {open.map((index) => (
                    <option key={index} value={index}>
                      {nameOf(index)}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{nameOf(open[0])}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {metaOptions.length > 0 && (
        <Choice
          label="Metamagic"
          title={METAMAGIC_TITLE}
          value={choices.meta}
          options={[
            ['', 'None'] as const,
            ...metaOptions.map((option) => [option, METAMAGIC[option]] as const),
          ]}
          onChange={(meta) => onChange({ meta, metaSecond: '' })}
        />
      )}
      {choices.meta && (listed.metamagicLimit ?? 1) > 1 && metaOptions.length > 1 && (
        <Choice
          label="Second option"
          title="Sorcery Incarnate: two Metamagic options on each of your spells while Innate Sorcery is active."
          value={choices.metaSecond}
          options={[
            ['', 'None'] as const,
            ...metaOptions
              .filter((option) => option !== choices.meta)
              .map((option) => [option, METAMAGIC[option]] as const),
          ]}
          onChange={(metaSecond) => onChange({ metaSecond })}
        />
      )}
      {(choices.meta === 'transmuted' || choices.metaSecond === 'transmuted') && (
        <Choice
          label="Damage becomes"
          value={choices.transmuteTo}
          options={TRANSMUTED.map((type) => [type, capital(type)] as const)}
          onChange={(transmuteTo) => onChange({ transmuteTo })}
        />
      )}
      {action.overchannel && (
        <Tick
          label={
            <>
              Overchannel
              {overchannelUses > 0 && (
                <span className="text-xs text-ink-muted">
                  {' '}
                  <span>({overchannelUses + 1}d12 Necrotic a slot level to you)</span>
                </span>
              )}
            </>
          }
          title={`Overchannel: a Wizard spell cast with a slot of level 1 to 5 deals its maximum damage. ${
            overchannelUses === 0
              ? 'Free this time; each later use before a Long Rest deals you Necrotic damage.'
              : `Used ${overchannelUses} ${overchannelUses === 1 ? 'time' : 'times'} since the last Long Rest: this one deals you ${overchannelUses + 1}d12 Necrotic damage for each level of the slot, past Resistance and Immunity.`
          }`}
          checked={choices.overchannel}
          onChange={(overchannel) => onChange({ overchannel })}
        />
      )}
      {(weapon || multi) && listed.reckless && (
        <Tick
          label="Attack recklessly"
          title="Reckless Attack, with the first attack roll of your turn: Advantage on attack rolls using Strength, and attack rolls against you have Advantage, until your next turn."
          checked={choices.reckless}
          onChange={(reckless) => onChange({ reckless })}
        />
      )}
      {weapon && action.attack!.kind === 'melee' && listed.sacredWeapon && (
        <>
          <Tick
            label={`Sacred Weapon${listed.sacredWeapon.imbued ? ` (now: ${listed.sacredWeapon.imbued})` : ''}`}
            title="Sacred Weapon, as you take the Attack action: a use of Channel Divinity imbues the Melee weapon you attack with for 10 minutes. Add your Charisma modifier (at least +1) to attack rolls with it."
            checked={choices.imbue}
            onChange={(imbue) => onChange({ imbue })}
          />
          {(choices.imbue || listed.sacredWeapon.imbued === action.name) && (
            <Tick
              label="Radiant damage"
              title="A hit with the Sacred Weapon deals Radiant damage instead of the weapon's own type."
              checked={choices.radiant}
              onChange={(radiant) => onChange({ radiant })}
            />
          )}
        </>
      )}
      {cunning.length > 0 && (
        <Choice
          label="Cunning Strike"
          title="Cunning Strike: forgo dice of your Sneak Attack for an effect, if this attack deals Sneak Attack. Saves are against 8 + Dexterity modifier + Proficiency Bonus."
          value={choices.cunning}
          options={[
            ['', 'No Cunning Strike'] as const,
            ...cunning.map((effect) => [effect, CUNNING_OPTIONS[effect]] as const),
          ]}
          onChange={(effect) => onChange({ cunning: effect, cunningSecond: '' })}
        />
      )}
      {choices.cunning && (listed.cunningStrikeLimit ?? 1) > 1 && cunning.length > 1 && (
        <Choice
          label="Second effect"
          title="Improved Cunning Strike: a second effect on the same Sneak Attack, paying the dice of each."
          value={choices.cunningSecond}
          options={[
            ['', 'None'] as const,
            ...cunning
              .filter((effect) => effect !== choices.cunning)
              .map((effect) => [effect, CUNNING_OPTIONS[effect]] as const),
          ]}
          onChange={(cunningSecond) => onChange({ cunningSecond })}
        />
      )}
      {weapon && listed.brutalStrike && (
        <Choice
          label="Brutal Strike"
          title="Brutal Strike, once on a turn you attack recklessly: give up Advantage on this Strength attack (it must not have Disadvantage). A hit deals an extra 1d10 and the effect."
          value={choices.brutal}
          options={[
            ['', 'No Brutal Strike'] as const,
            ...brutal.map((effect) => [effect, BRUTAL_OPTIONS[effect]] as const),
          ]}
          onChange={(effect) => onChange({ brutal: effect, brutalSecond: '' })}
        />
      )}
      {choices.brutal && listed.brutalLimit === 2 && (
        <Choice
          label="Second effect"
          title="Improved Brutal Strike at Barbarian level 17: two different effects on the same hit."
          accessible="Brutal Strike: second effect"
          value={choices.brutalSecond}
          options={[
            ['', 'None'] as const,
            ...brutal
              .filter((effect) => effect !== choices.brutal)
              .map((effect) => [effect, BRUTAL_OPTIONS[effect]] as const),
          ]}
          onChange={(brutalSecond) => onChange({ brutalSecond })}
        />
      )}
      {listed.tacticalMaster?.includes(action.index) && (
        <Choice
          label="Mastery"
          title="Tactical Master: Push, Sap or Slow in place of this weapon's mastery, for this attack."
          value={choices.mastery}
          options={[
            ['', 'The weapon’s own'],
            ['Push', 'Push'],
            ['Sap', 'Sap'],
            ['Slow', 'Slow'],
          ]}
          onChange={(mastery) => onChange({ mastery })}
        />
      )}
      {listed.warlock?.pactWeapons.includes(action.index) && (
        <Choice
          label="Pact weapon deals"
          title="Pact of the Blade: your pact weapon can deal Necrotic, Psychic or Radiant damage instead of its own type."
          value={choices.pactDamage}
          options={[
            ['', 'Its own damage type'],
            ['necrotic', 'Necrotic'],
            ['psychic', 'Psychic'],
            ['radiant', 'Radiant'],
          ]}
          onChange={(pactDamage) => onChange({ pactDamage })}
        />
      )}
      {(action.attack || multi) && (
        <Choice
          label="Roll with"
          value={choices.mode}
          options={[
            ['normal', 'What the rules give'],
            ['advantage', 'Advantage'],
            ['disadvantage', 'Disadvantage'],
          ]}
          onChange={(mode) => onChange({ mode })}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {beams > 1 && (
          <Button
            ref={makeRef}
            type="button"
            size="sm"
            disabled={busy || choices.meta !== ''}
            title={
              choices.meta === ''
                ? `${action.name}: a separate attack roll each, ${each(beams)}.`
                : 'With Metamagic, fire the beams one at a time.'
            }
            onClick={onBeams}
          >
            All {beams} {rays ? 'rays' : 'beams'}
          </Button>
        )}
        {!rays && (
          <Button
            ref={beams > 1 ? undefined : makeRef}
            type="button"
            size="sm"
            variant={beams > 1 ? 'secondary' : 'primary'}
            disabled={busy || (action.sculpt === true && sculpted.length > sculptCap(action, slot))}
            aria-label={title}
            onClick={() => (multi ? onMakeAll() : onMake())}
          >
            {beams > 1 && !rays ? 'One beam' : slot === undefined ? title : `Cast (level ${slot} slot)`}
          </Button>
        )}
        {(action.extras ?? []).map((extra) => (
          <Button
            key={extra}
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            title={EXTRA_LABELS[extra].title}
            aria-label={`${action.name}: ${EXTRA_LABELS[extra].label}`}
            onClick={() => onMake(extra)}
          >
            {EXTRA_LABELS[extra].label}
          </Button>
        ))}
        {weapon && !readying && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            title="The Ready action: hold this attack for a trigger, and make it later with your reaction."
            onClick={() => setReadying(true)}
          >
            Ready…
          </Button>
        )}
      </div>
      {readying && (
        <div className="space-y-1">
          <label className="block text-sm text-ink">
            Readied for
            <input
              type="text"
              value={choices.trigger}
              maxLength={200}
              placeholder="when it comes into reach"
              onChange={(event) => onChange({ trigger: event.target.value })}
              className="input-cozy mt-1 w-full py-1 text-sm"
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-label={`Ready ${action.name}`}
            title="Hold this attack for the trigger, and make it later with your reaction."
            onClick={onReady}
          >
            Ready it
          </Button>
        </div>
      )}
    </div>
  );
}
