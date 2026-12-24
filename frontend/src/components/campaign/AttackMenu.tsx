// ============================================
// The attack menu of the tactical view
//
// Opens on a target, or on an empty square, while a token is held. Two steps:
// the list of what the held token can do (attack/ActionList.tsx), as the
// server reads it from its sheet or stat block, then the options of the one
// chosen (attack/ActionOptions.tsx). The server makes it and decides
// everything; this only asks. On a phone it is a sheet at the bottom of the
// board, which leaves the target in sight.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import type { CombatActionSummary, CombatExtraAttack } from '@/types';
import type socketService from '@/services/socket';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import { useGameStore } from '@/stores/gameStore';
import ActionList, { type OtherAction } from './attack/ActionList';
import ActionOptions, { type Targets } from './attack/ActionOptions';
import {
  buffChoiceOf,
  beamsOf,
  dartsOf,
  sharedOut,
  extraTargets,
  FRESH,
  sacredFor,
  slotOf,
  type Choices,
  type Listed,
} from './attack/choices';
import { metamagicOf, twinned } from './attack/metamagic';
import {
  areaOf,
  helpUnavailable,
  offered,
  reachingFirst,
  reachOf,
  rememberUse,
  unavailable,
  usesOf,
  type Area,
  type Creature,
  type Moment,
} from './attack/menuModel';

type Outcome = { ok: true; summary: string; landed: boolean } | { ok: false; error: string };

interface AttackMenuProps {
  socket: typeof socketService;
  attacker: {
    id: string;
    name: string;
    /** What the uses remembered in this browser are kept under: its character, or its token when left out. */
    usesKey?: string;
    /** It stands in a Silence. */
    silenced?: boolean;
  };
  /** `dying`: at 0 Hit Points and making death saves, so it can be given first aid. */
  target: { id: string; name: string; dying?: boolean };
  /** Distance and cover as the board shows them, for the heading. */
  situation: string | null;
  /** How far the target is, in feet, to say what cannot reach it. */
  distanceFeet?: number | null;
  /** Shown as a sheet at the bottom, for a narrow screen; `style` is then not used. */
  sheet?: boolean;
  style: React.CSSProperties;
  /** The creatures standing in an area aimed from the attacker at the target. */
  caughtBy: (area: Area) => Creature[];
  /** Show an area on the board while its action is pointed at, or clear it with null. */
  onAim: (area: Area | null) => void;
  /** The outcome in one line, and whether it went the acting creature's way. */
  onResolved: (answer: Outcome) => void;
  onClose: () => void;
  /** Says what to do next when the menu closes with a spell half placed. */
  onHint?: (text: string) => void;
  /** An empty square the area is aimed at, rather than a creature: only area effects are offered. */
  point?: { x: number; y: number };
  /** Open the target's own menu instead. Left out when it has none for this viewer. */
  onOther?: () => void;
  /** Put the carried attacker down on the square clicked after all, where that is allowed. */
  onPutDown?: () => void;
}

/** How long a running spell has left, in words: rounds in a fight's scale, minutes and hours above it. */
function lastsFor(rounds: number | null): string {
  if (rounds === null) return '';
  if (rounds < 20) return `, ${rounds} ${rounds === 1 ? 'round' : 'rounds'} left`;
  return rounds < 1200
    ? `, ${Math.round(rounds / 10)} min left`
    : `, ${Math.round(rounds / 600)} h left`;
}

export default function AttackMenu({
  socket,
  attacker,
  target,
  situation,
  distanceFeet = null,
  sheet = false,
  style,
  caughtBy,
  onAim,
  onResolved,
  onClose,
  onHint,
  point,
  onOther,
  onPutDown,
}: AttackMenuProps) {
  const [listed, setListed] = useState<Listed | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The action whose options are open; null while the list is. */
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [choices, setChoices] = useState<Choices>(FRESH);
  const usesKey = attacker.usesKey ?? attacker.id;
  // Read once: the list does not change its order under the pointer.
  const [uses] = useState(() => usesOf(usesKey));
  const combat = useGameStore((s) => s.combat);
  const headingRef = useRef<HTMLParagraphElement>(null);

  const actions = reachingFirst(
    offered(listed?.actions ?? [], point !== undefined),
    point ? null : distanceFeet
  );
  const open = actions.find((action) => action.index === openIndex) ?? null;

  const backToList = () => {
    setOpenIndex(null);
    onAim(null);
    headingRef.current?.focus();
  };
  const leave = open ? backToList : onClose;
  const dialogRef = useFocusTrap(true, leave);

  useEffect(() => {
    let current = true;
    void socket.listCombatActions(attacker.id).then((answer) => {
      if (!current) return;
      if (answer.ok) setListed(answer);
      else setProblem(answer.error);
    });
    return () => {
      current = false;
    };
  }, [socket, attacker.id]);

  const acting = combat.active && combat.currentTokenId === attacker.id;
  const moment: Moment = {
    turn: acting ? combat.turn : null,
    reactionSpent: combat.active && combat.reactionsSpent.includes(attacker.id),
    attacksPerAction: listed?.attacksPerAction ?? null,
    distanceFeet: point ? null : distanceFeet,
    silenced: attacker.silenced === true,
    raging: combat.marks.some((mark) => mark.kind === 'rage' && mark.attackerId === attacker.id),
    slotCast: listed?.slotCast === true,
    metamagic: listed?.metamagic ?? [],
  };

  // ── Who it is aimed at ─────────────────────────────────────────────────
  /** The creatures an action's area or choice can take, the dead marked. */
  const targetsFor = (action: CombatActionSummary): Targets => {
    const area = areaOf(action);
    const around = (sizeFeet: number) => caughtBy({ shape: 'emanation', sizeFeet });
    const notTarget = (creature: Creature) => creature.id !== target.id;
    const notSelf = (creature: Creature) => creature.id !== attacker.id;
    const highest = Math.max(0, ...(action.spell?.slotLevels ?? []));
    const several =
      extraTargets(action, highest || undefined, moment.metamagic.includes('twinned') ? 1 : 0) > 0;
    const others = !several
      ? []
      : action.buff
        ? [
            // An Emanation leaves its caster out, and the spell does not.
            { ...attacker, label: `${attacker.name} (yourself)` },
            ...around(Math.max(5, action.buff.rangeFeet)).filter((one) => notSelf(one) && !one.foe),
          ].filter(notTarget)
        : action.cast
          ? [
              ...(action.cast.others
                ? []
                : [{ ...attacker, label: `${attacker.name} (yourself)` }]),
              // Who a teleport takes along stands beside its caster.
              ...around(action.cast.point ? 5 : Math.max(5, action.cast.rangeFeet)).filter(notSelf),
            ].filter(notTarget)
          : around(action.save?.rangeFeet ?? reachOf(action) ?? 0).filter(
              (creature) => notSelf(creature) && notTarget(creature)
            );
    return {
      caught: area ? caughtBy(area) : [],
      others,
      near: action.zone?.spares ? around(300).filter(notSelf) : [],
    };
  };
  /** The ids chosen, or caught, for an action: the living, unless the dead are counted too. */
  const idsFor = (action: CombatActionSummary, chosen: Choices): string[] => {
    const { caught, others } = targetsFor(action);
    const counted = (creatures: Creature[]) =>
      creatures
        .filter((creature) => chosen.withDead || !creature.dead)
        .map((creature) => creature.id);
    if (action.save?.area && (point || caught.length > 0)) {
      const ids = counted(caught);
      // The creature aimed at goes first: the board shows the area where it was aimed.
      return ids.includes(target.id) ? [target.id, ...ids.filter((id) => id !== target.id)] : ids;
    }
    const near = counted(others);
    const most = extraTargets(action, slotOf(action, chosen), twinned(chosen));
    const also = chosen.alsoAt.filter((id) => near.includes(id)).slice(0, most);
    if (action.cast?.point) return also;
    if (action.cast && chosen.onSelf) return [attacker.id];
    return [target.id, ...chosen.alsoAt.filter((id) => near.includes(id)).slice(0, most)];
  };

  // ── Making it ──────────────────────────────────────────────────────────
  type Answer = { ok: true; summary: string } | { ok: false; error: string };
  /** Ask the server, and tell the board what came of it. */
  const ask = async <T extends Answer>(
    name: string | null,
    request: () => Promise<T>,
    landed: (answer: Extract<T, { ok: true }>) => boolean = () => true
  ) => {
    setBusy(true);
    const answer = await request();
    setBusy(false);
    if (!answer.ok) return onResolved(answer);
    if (name) rememberUse(usesKey, name);
    const made = answer as Extract<T, { ok: true }>;
    onResolved({ ok: true, summary: made.summary, landed: landed(made) });
  };

  /** Attack rolls one after another, until one is refused: a Multiattack, or a cantrip's beams. */
  const oneAfterAnother = async (
    name: string,
    attacks: Array<Parameters<typeof socket.resolveAttack>[0]>
  ) => {
    setBusy(true);
    const lines: string[] = [];
    let landed = false;
    for (const attack of attacks) {
      const answer = await socket.resolveAttack(attack);
      if (!answer.ok) {
        if (lines.length === 0) {
          setBusy(false);
          return onResolved(answer);
        }
        lines.push(answer.error);
        break;
      }
      lines.push(answer.summary);
      landed = landed || answer.hit;
    }
    setBusy(false);
    rememberUse(usesKey, name);
    onResolved({ ok: true, summary: lines.join(' · '), landed });
  };

  const makeAll = (multi: CombatActionSummary, chosen: Choices) =>
    oneAfterAnother(
      multi.name,
      (multi.multiattack ?? [])
        .flatMap(({ count, choices: may }, step) =>
          Array.from({ length: count }, () => chosen.picks[step] ?? may[0])
        )
        .map((action, made) => ({
          attackerId: attacker.id,
          targetId: target.id,
          action,
          ...(chosen.mode !== 'normal' ? { mode: chosen.mode } : {}),
          // A Legendary Action's attacks spend one use, with the first of them.
          ...(multi.cost === 'legendary' && made === 0 ? { legendary: multi.index } : {}),
          ...(chosen.reckless && made === 0 ? { reckless: true as const } : {}),
        }))
    );

  /** Eldritch Blast's beams and Scorching Ray's rays, one each in turn at the creatures chosen. The slot goes with the first ray. */
  const makeBeams = (action: CombatActionSummary, chosen: Choices) => {
    const slotLevel = slotOf(action, chosen);
    const ids = idsFor(action, chosen);
    return oneAfterAnother(
      action.name,
      Array.from({ length: beamsOf(action, slotLevel) }, (_, beam) => ({
        attackerId: attacker.id,
        targetId: ids[beam % ids.length] ?? target.id,
        action: action.index,
        ...(action.spell?.level
          ? beam > 0
            ? { ray: true as const }
            : slotLevel === undefined
              ? {}
              : { slotLevel }
          : {}),
        ...(chosen.mode !== 'normal' ? { mode: chosen.mode } : {}),
      }))
    );
  };

  /** Make the attack, cast the spell or call for the saves, as chosen. */
  const make = (action: CombatActionSummary, chosen: Choices, extra?: CombatExtraAttack) => {
    /** The Metamagic chosen, with the creatures it picks among those aimed at. */
    const meta = (ids: readonly string[] = [target.id]) =>
      metamagicOf(action, chosen, target.id, ids);
    const slotLevel = slotOf(action, chosen);
    const slot = slotLevel === undefined ? {} : { slotLevel };
    // Overchannel changes a spell cast with a slot of level 1 to 5.
    const maximum =
      chosen.overchannel && action.overchannel && (slotLevel ?? action.spell?.level ?? 0) <= 5
        ? { overchannel: true as const }
        : {};
    const choice = action.choice ? { choice: buffChoiceOf(action, chosen) } : {};
    // Magic Missile: the darts shared out among the creature the menu is on and the others ticked.
    if (action.darts) {
      const struck = idsFor(action, chosen);
      return ask(action.name, () =>
        socket.resolveSave({
          sourceId: attacker.id,
          targetIds: struck,
          action: action.index,
          ...slot,
          darts: sharedOut(dartsOf(action, slotLevel), struck.length),
          ...maximum,
          ...meta(struck),
        })
      );
    }
    // Bless, Haste, Mage Armor, Aid…: the creature the menu is on and the others ticked, or the caster alone.
    if (action.buff) {
      const { self, choice } = action.buff;
      return ask(action.name, () =>
        socket.heal({
          casterId: attacker.id,
          action: action.index,
          targetIds: self ? [attacker.id] : idsFor(action, chosen),
          ...slot,
          ...(choice === 'skill' ? { skill: buffChoiceOf(action, chosen) } : {}),
          ...(choice === 'damageType' ? { damageType: buffChoiceOf(action, chosen) } : {}),
          ...meta(),
        })
      );
    }
    if (action.cast) {
      const { self, maxTargets, choice, point: aimed } = action.cast;
      const targetIds = self || maxTargets === 0 ? [] : idsFor(action, chosen);
      return ask(action.name, () =>
        socket.castSpell({
          casterId: attacker.id,
          action: action.index,
          ...slot,
          ...(targetIds.length > 0 ? { targetIds } : {}),
          ...(aimed && point ? { point } : {}),
          ...(choice ? { choice: buffChoiceOf(action, chosen) } : {}),
          ...(chosen.ritual ? { ritual: true as const } : {}),
          ...meta(targetIds),
        })
      );
    }
    if (action.heal) {
      return ask(action.name, () =>
        socket.heal({
          casterId: attacker.id,
          targetId: target.id,
          action: action.index,
          ...slot,
          ...meta(),
        })
      );
    }
    if (action.attack) {
      const { kind } = action.attack;
      const weapon = !action.spell && !action.followUp;
      return ask(
        action.name,
        () =>
          socket.resolveAttack({
            attackerId: attacker.id,
            targetId: target.id,
            action: action.index,
            ...(chosen.mode !== 'normal' ? { mode: chosen.mode } : {}),
            ...slot,
            ...(extra ? { extra } : {}),
            ...(chosen.reckless ? { reckless: true as const } : {}),
            ...(chosen.brutal && weapon
              ? {
                  brutal: chosen.brutalSecond
                    ? [chosen.brutal, chosen.brutalSecond]
                    : chosen.brutal,
                }
              : {}),
            ...(chosen.mastery && weapon ? { mastery: chosen.mastery } : {}),
            ...(chosen.cunning && weapon
              ? {
                  cunning: chosen.cunningSecond
                    ? [chosen.cunning, chosen.cunningSecond]
                    : chosen.cunning,
                }
              : {}),
            ...(chosen.imbue && listed?.sacredWeapon && !extra && kind === 'melee' && weapon
              ? { sacredWeapon: true as const }
              : {}),
            ...(chosen.radiant && listed && sacredFor(action, chosen, listed)
              ? { radiant: true as const }
              : {}),
            ...(chosen.pactDamage && listed?.warlock?.pactWeapons.includes(action.index)
              ? { pactDamage: chosen.pactDamage }
              : {}),
            ...meta(),
            ...maximum,
            ...choice,
          }),
        (answer) => answer.hit
      );
    }
    const failed = (answer: { targets: Array<{ saved: boolean }> }) =>
      answer.targets.some((creature) => !creature.saved);
    // A wall: the server lays its squares and finds the creatures in them.
    if (action.zone?.wall) {
      const plan = chosen.wall;
      if (!plan) {
        return onResolved({
          ok: false,
          error: `Place ${action.name} first: start a line, or choose a ring`,
        });
      }
      return ask(
        action.name,
        () =>
          socket.resolveSave({
            sourceId: attacker.id,
            targetIds: [],
            action: action.index,
            ...slot,
            point: plan.point,
            zone: { wall: plan.wall },
            ...meta([]),
          }),
        failed
      );
    }
    // A spell that leaves an area: the creatures in it save only when the spell says so as it appears.
    if (action.zone) {
      const { castSave, follows, spares } = action.zone;
      const spared = chosen.spared.length > 0 ? { spared: chosen.spared } : {};
      const necrotic = spares && chosen.necrotic ? { damageType: 'necrotic' as const } : {};
      return ask(
        action.name,
        () =>
          socket.resolveSave({
            sourceId: attacker.id,
            targetIds: castSave ? idsFor(action, chosen) : point || follows ? [] : [target.id],
            action: action.index,
            ...slot,
            ...(point ? { point } : {}),
            ...(chosen.spared.length > 0 || (spares && chosen.necrotic)
              ? { zone: { ...spared, ...necrotic } }
              : {}),
            ...meta(castSave ? idsFor(action, chosen) : []),
          }),
        failed
      );
    }
    const targetIds = idsFor(action, chosen);
    if (targetIds.length === 0) {
      return onResolved({ ok: false, error: `Nobody stands in the ${action.name}` });
    }
    // Sculpt Spells protects the creatures ticked under the spell, among those it catches.
    const sculpted = targetIds.filter((id) => chosen.sculpted.includes(id));
    return ask(
      action.name,
      () =>
        socket.resolveSave({
          sourceId: attacker.id,
          targetIds,
          action: action.index,
          ...slot,
          ...(point ? { point } : {}),
          ...meta(targetIds),
          ...(action.sculpt && sculpted.length > 0 ? { sculpt: { targetIds: sculpted } } : {}),
          ...(action.save?.chooseCondition
            ? {
                condition: (chosen.condition ?? action.save.chooseCondition[0]) as
                  | 'Blinded'
                  | 'Deafened',
              }
            : {}),
          ...maximum,
          ...choice,
        }),
      failed
    );
  };

  /** Make an action as it stands, from its row in the list. */
  const makeNow = (action: CombatActionSummary) => {
    if ((action.multiattack ?? []).length > 0) void makeAll(action, FRESH);
    else if ((action.beams ?? 1) > 1) void makeBeams(action, FRESH);
    else void make(action, FRESH);
  };

  // ── What is not one of its own actions ─────────────────────────────────
  const huntersMark = (listed?.concentrationSpells ?? []).find((spell) =>
    /^hunter[’']?s mark$/i.test(spell)
  );
  const others: OtherAction[] = point
    ? []
    : [
        ...(target.dying
          ? [
              {
                name: 'Give first aid',
                detail: 'Wisdom (Medicine) check, DC 10: Stable on a success · within 5 ft',
                marks: ['Action'],
                title: `The Help action: a DC 10 Wisdom (Medicine) check to stabilize ${target.name}, who then makes no more death saves.`,
                first: true,
                ...helpUnavailable(moment),
                run: () =>
                  void ask(
                    null,
                    () => socket.firstAid(attacker.id, target.id),
                    (answer) => answer.success === true
                  ),
              },
            ]
          : []),
        ...(huntersMark
          ? [
              {
                name: huntersMark,
                detail: `your attack hits on ${target.name} deal 1d6 Force more`,
                marks: ['Bonus Action', 'Concentration'],
                title: `${huntersMark} (a Bonus Action, with Concentration): your attack hits on ${target.name} deal an extra 1d6 Force damage. Cast it with a slot, or a use of Favored Enemy.`,
                spent: moment.turn?.bonusAction ? 'Bonus Action already used' : undefined,
                run: () =>
                  void ask(null, () =>
                    socket.concentrate(attacker.id, { spell: huntersMark, targetId: target.id })
                  ),
              },
            ]
          : []),
        {
          name: 'Help against it',
          detail: 'an ally’s next attack roll against it has Advantage · within 5 ft',
          marks: ['Action'],
          title: `The Help action: distract ${target.name} (within 5 feet) so an ally's next attack roll against it has Advantage, until your next turn.`,
          ...helpUnavailable(moment),
          run: () => void ask(null, () => socket.help(attacker.id, target.id)),
        },
      ];
  // Moonbeam and its like: an area already on the map, moved to the square aimed at.
  const movable = point
    ? combat.zones.filter(
        (zone) =>
          zone.casterId === attacker.id &&
          zone.center !== null &&
          (listed?.actions ?? []).some(
            (action) => action.name === zone.spell && action.zone?.movable
          )
      )
    : [];

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label={`${attacker.name} attacks ${target.name}`}
      data-sheet={sheet || undefined}
      className={cn(
        'glass-panel z-30 flex flex-col bg-parchment/95 shadow-lg backdrop-blur-xs',
        sheet
          ? 'absolute inset-x-0 bottom-0 max-h-[55%] rounded-b-none border-t border-ink/20'
          : 'absolute w-80 overflow-hidden'
      )}
      style={sheet ? undefined : style}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          leave();
        }
      }}
    >
      <div className="flex items-center gap-1 px-3 pt-2 pb-1">
        {open && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconOnly
            icon={ChevronLeft}
            aria-label="Back to the list"
            onClick={backToList}
          />
        )}
        <div className="min-w-0 flex-1">
          <p
            ref={headingRef}
            className="truncate text-sm font-medium text-ink outline-none"
            data-autofocus
            tabIndex={-1}
          >
            Against {target.name}
          </p>
          {situation && <p className="text-xs text-ink-muted">{situation}</p>}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconOnly
          icon={X}
          aria-label="Cancel"
          title="Close the menu"
          onClick={onClose}
        />
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pb-2">
        {problem && <p className="text-sm text-danger-ink">{problem}</p>}
        {!problem && listed === null && <p className="text-sm text-ink-muted">Loading attacks…</p>}
        {listed !== null && actions.length === 0 && (
          <p className="text-sm text-ink-muted">
            {point
              ? `${attacker.name} has nothing the VTT can aim at a square.`
              : `${attacker.name} has no attack or saving-throw effect the VTT can roll. Add attacks to its character sheet, or actions to its stat block.`}
          </p>
        )}
        {!open &&
          movable.map((zone) => (
            <Button
              key={zone.id}
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              title="A Magic action: the area moves up to its spell's distance, and each creature it moves onto makes the save."
              onClick={() =>
                void ask(null, () =>
                  socket.changeZone({ zoneId: zone.id, op: 'move', point: point! })
                )
              }
            >
              Move {zone.spell} here
            </Button>
          ))}
        {!open &&
          (listed?.running ?? []).map((spell) => (
            <Button
              key={spell.id}
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              title={`End ${spell.spell}: no action. What it put on the map goes with it.`}
              onClick={() =>
                void ask(null, () => socket.castSpell({ casterId: attacker.id, end: spell.id }))
              }
            >
              End {spell.spell}
              {spell.detail ? ` (${spell.detail})` : ''}
              {lastsFor(spell.rounds)}
            </Button>
          ))}
        {/* Kept while the options are open, so the search and the place in the list are there on the way back. */}
        {listed !== null && (
          <div hidden={open !== null}>
            <ActionList
              actions={actions}
              others={others}
              moment={moment}
              uses={uses}
              busy={busy}
              onOpen={(action) => {
                // A creature out of the spell's reach is not the one meant: it starts on the caster.
                const cast = action.cast;
                const beyond =
                  distanceFeet !== null &&
                  distanceFeet > Math.max(5, cast?.rangeFeet ?? Infinity) &&
                  !cast?.others &&
                  cast?.maxTargets === 1;
                setChoices(beyond ? { ...FRESH, onSelf: true } : FRESH);
                setOpenIndex(action.index);
                onAim(areaOf(action));
              }}
              onNow={makeNow}
              onAim={(area) => {
                if (!open) onAim(area);
              }}
            />
          </div>
        )}
        {open && listed && (
          <div className="px-1">
            <ActionOptions
              key={open.index}
              action={open}
              listed={listed}
              attacker={attacker}
              target={target}
              point={point}
              targets={targetsFor(open)}
              choices={choices}
              busy={busy}
              reason={unavailable(open, moment)}
              onChange={(change) => setChoices((now) => ({ ...now, ...change }))}
              onMake={(extra) => void make(open, choices, extra)}
              onMakeAll={() => void makeAll(open, choices)}
              onBeams={() => void makeBeams(open, choices)}
              onReady={() =>
                void ask(open.name, () =>
                  socket.ready(
                    attacker.id,
                    target.id,
                    open.index,
                    choices.trigger.trim() || 'when the trigger comes'
                  )
                )
              }
              onAid={(targetIds, healId) =>
                void ask(open.name, () =>
                  socket.resolveSave({
                    sourceId: attacker.id,
                    targetIds,
                    action: open.index,
                    ...(point ? { point } : {}),
                    ...(healId ? { healId } : {}),
                  })
                )
              }
              onStarted={(next) => {
                onHint?.(next);
                onClose();
              }}
            />
          </div>
        )}
      </div>

      {!open && (onOther || onPutDown) && (
        <div className="flex flex-wrap gap-2 border-t border-ink/15 px-2 py-1">
          {onOther && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              title={`Open the menu of ${target.name}`}
              onClick={onOther}
            >
              Other actions…
            </Button>
          )}
          {onPutDown && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              title={`Put ${attacker.name} down on the square you clicked`}
              onClick={onPutDown}
            >
              Move here instead
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
