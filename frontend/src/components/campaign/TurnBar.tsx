// ============================================
// The acting combatant's turn, under the map
//
// What the rules give a creature on its turn and how much of it is spent:
// movement, an action, a bonus action and a reaction. The DM sees and
// changes it for whoever is acting; a player for a token they control, and
// a player can end their own turn. A player also keeps track here of the
// reaction of each of their tokens while others act.
//
// The server holds the counts and sends them to the whole table; nothing is
// enforced. Movement is counted for moves made in the tactical view.
// ============================================

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Footprints,
  HeartPulse,
  SkipForward,
  Sparkles,
  Swords,
  Undo2,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useCharacterHp, useCombatState, useTokenList } from '@/stores/gameStore';
import { useToast } from '@/contexts/ToastContext';
import type { CombatActionSummary, CombatFeatureName, CombatFeatureOption, CombatResource, LayOnHandsCure, Token } from '@/types';
import { controlsToken } from '@/utils/tokenOwnership';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import {
  actionChange,
  fightSpeed,
  formatFeet,
  movementBudget,
  movementLeft,
  steadiedSpeed,
  STANDARD_ACTIONS,
} from '@/utils/turn';
import Button from '@/components/ui/Button';
import CheckRoller from './CheckRoller';
import LayOnHands from './LayOnHands';
import PreserveLife from './PreserveLife';
import ConcentrationControl from './ConcentrationControl';
import WildShapeControl from './WildShapeControl';
import WildShapeExtras from './WildShapeExtras';
import BardicInspiration from './BardicInspiration';
import SorceryControl from './SorceryControl';
import HeroicInspiration from './HeroicInspiration';
import HasteAction from './HasteAction';
import TurnFeatures from './TurnFeatures';
import SpellZoneList from './SpellZoneList';
import TurnMore from './TurnMore';
import FightOver from './FightOver';
import { helpTargets, hostilesDown, hostilesWaiting } from './turnTargets';
import { isProne, movingSpeed, standUpCost } from './map/iso/tacticalStats';

/** The class features the server counts and the table applies: a button each, while uses are left. */
const COUNTED_FEATURES = [
  'Channel Divinity',
  'Focus Points',
  'Sorcery Points',
  'Favored Enemy',
  'Tireless',
  "Nature's Veil",
] as const satisfies readonly CombatFeatureName[];
type CountedFeature = (typeof COUNTED_FEATURES)[number];
const COUNTED_TITLES: Record<CountedFeature, string> = {
  'Channel Divinity': 'One use of Channel Divinity. One back on a Short Rest, all on a Long Rest.',
  'Focus Points': 'Spend one Focus Point. All back on a Short or Long Rest.',
  'Sorcery Points': 'Spend one Sorcery Point. All back on a Long Rest.',
  'Favored Enemy': "Cast Hunter's Mark without a spell slot. All back on a Long Rest.",
  Tireless: 'A Magic action: Temporary Hit Points of 1d8 plus your Wisdom modifier. All uses back on a Long Rest.',
  "Nature's Veil": 'A Bonus Action: you are Invisible until the end of your next turn. All uses back on a Long Rest.',
};

/** Where the viewer's choice to collapse the bar is kept, in this browser. */
export const TURN_BAR_COLLAPSED_KEY = 'insulam.turnBar.collapsed';
/** The app's narrow-screen breakpoint (as in CampaignPage): the bar starts collapsed below it. */
const NARROW_SCREEN = '(max-width: 1023.98px)';

/** The viewer's saved choice, or collapsed on a narrow screen and expanded on a wide one. */
function initiallyCollapsed(): boolean {
  try {
    const saved = window.localStorage.getItem(TURN_BAR_COLLAPSED_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // No storage (private window, blocked site data): fall back to the screen width.
  }
  return onNarrowScreen();
}

const onNarrowScreen = () =>
  typeof window !== 'undefined' && window.matchMedia?.(NARROW_SCREEN).matches === true;

function saveCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(TURN_BAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Not remembered; the bar still works.
  }
}

export default function TurnBar() {
  const { userRole } = useCampaign();
  const { socket } = useWebSocket();
  const { user } = useAuth();
  const combat = useCombatState();
  const tokens = useTokenList();
  const characterHp = useCharacterHp();
  const { showToast } = useToast();
  const isDM = userRole === 'DM';

  // What the acting character's features give its turn: how many attacks the
  // Attack action makes, and what it can do with a Bonus Action or a Reaction.
  // The server answers only for a token the viewer may act for.
  const [abilities, setAbilities] = useState<{
    tokenId: string;
    attacksPerAction: number | null;
    features: CombatFeatureOption[];
    passivePerception: number | null;
    resources: CombatResource[];
    concentrationSpells: string[];
    wildShapeForms: string[];
    wildShape: string | null;
    fontOfInspiration: number[];
    preserveLife: { index: number; pool: number } | null;
    cures: LayOnHandsCure[];
    fontOfMagic: { create: Array<{ level: number; cost: number }>; convert: number[] } | null;
    fiendishVigor: boolean;
    heroicInspiration: boolean | null;
  } | null>(null);
  // Asked again after a feature is used, so its uses left are the sheet's.
  const [listed, setListed] = useState(0);
  const [showFeatures, setShowFeatures] = useState(false);
  /** How often something in the More panel was used, for it to close by on a phone. */
  const [used, setUsed] = useState(0);
  // The melee attacks to choose between for an Opportunity Attack, once asked.
  const [weapons, setWeapons] = useState<{
    attackerId: string;
    targetId: string;
    actions: CombatActionSummary[];
  } | null>(null);
  const watching = combat.active ? combat.currentTokenId : null;

  // Collapsed to a slim strip so the board under it can be reached on a phone.
  // Collapsing unmounts the bar's controls, which closes their popups too.
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const setBarCollapsed = (next: boolean) => {
    if (next) {
      setShowFeatures(false);
      setWeapons(null);
    }
    setCollapsed(next);
    saveCollapsed(next);
  };
  // A player's own creature starts its turn: the bar opens once so the turn
  // is not missed. Collapsing it again holds until the turn changes. Not on a
  // phone, where the open bar covers the token that is to act: there it folds,
  // and the strip says whose turn it is, how far it can still go, and ends it.
  const watchedToken = watching ? (tokens.find((token) => token.id === watching) ?? null) : null;
  const ownTurn =
    userRole !== 'DM' && watchedToken !== null && controlsToken(watchedToken, user?.id, userRole);
  const turnKey = watching ? `${combat.round}:${watching}` : null;
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!ownTurn || !turnKey || openedFor.current === turnKey) return;
    openedFor.current = turnKey;
    setCollapsed(onNarrowScreen());
  }, [ownTurn, turnKey]);

  useEffect(() => {
    setShowFeatures(false);
    if (!watching) {
      setAbilities(null);
      return;
    }
    let current = true;
    void socket.listCombatActions(watching).then((answer) => {
      if (!current) return;
      setAbilities(
        answer.ok
          ? {
              tokenId: watching,
              attacksPerAction: answer.attacksPerAction,
              features: answer.features,
              passivePerception: answer.passivePerception ?? null,
              resources: answer.resources ?? [],
              concentrationSpells: answer.concentrationSpells ?? [],
              wildShapeForms: answer.wildShapeForms ?? [],
              wildShape: answer.wildShape ?? null,
              fontOfInspiration: answer.fontOfInspiration ?? [],
              fiendishVigor: answer.warlock?.fiendishVigor === true,
              preserveLife: (() => {
                const found = answer.actions.find((action) => action.divide);
                return found?.divide ? { index: found.index, pool: found.divide.pool } : null;
              })(),
              cures: answer.cures ?? ['Poisoned'],
              fontOfMagic: answer.fontOfMagic ?? null,
              heroicInspiration: answer.heroicInspiration ?? null,
            }
          : null
      );
    });
    return () => {
      current = false;
    };
  }, [socket, watching, listed]);

  // The acting character's sheet changed (Heroic Inspiration gained or expended, a use spent): ask again.
  const watchedCharacterId = tokens.find((token) => token.id === watching)?.characterId ?? null;
  useEffect(() => {
    if (!watchedCharacterId) return;
    const relist = (data: { characterId?: string }) => {
      if (data?.characterId === watchedCharacterId) setListed((count) => count + 1);
    };
    socket.on('character.updated', relist);
    return () => {
      socket.off('character.updated', relist);
    };
  }, [socket, watchedCharacterId]);

  if (!combat.active || !combat.turn || !combat.currentTokenId) return null;
  const turn = combat.turn;
  const actingId = combat.currentTokenId;
  const acting = tokens.find((token) => token.id === actingId) ?? null;
  const entry = combat.combatants.find((combatant) => combatant.tokenId === actingId);
  const actingName = acting ? tokenDisplayName(acting) : (entry?.name ?? 'Someone');
  const mine = (token: Token) => isDM || controlsToken(token, user?.id, userRole);
  const canAct = acting !== null && mine(acting);

  // The tokens whose reaction this viewer keeps: the acting one if it is
  // theirs, and for a player each of their own combatants waiting its turn.
  const inOrder = new Set(combat.combatants.map((combatant) => combatant.tokenId));
  const reactionTokens = tokens.filter(
    (token) =>
      inOrder.has(token.id) &&
      (token.id === actingId ? canAct : !isDM && controlsToken(token, user?.id, userRole))
  );

  // A character at 0 Hit Points spends its turn on a death saving throw.
  const actingHp = acting?.characterId ? characterHp[acting.characterId] : undefined;
  const down = actingHp !== undefined && actingHp.current <= 0;
  // One each turn; the DM may roll another. None for the dead, nor for one who is Stable.
  const dying = canAct && down && (actingHp.down ?? 'dying') === 'dying' && (isDM || !turn.deathSaved);
  const rollDeathSave = async () => {
    const answer = await socket.rollDeathSave(actingId);
    if (answer.ok) showToast(answer.summary, answer.result === 'dead' ? 'error' : 'info');
    else showToast(answer.error, 'error');
  };

  const known = abilities?.tokenId === actingId ? abilities : null;
  const features = canAct ? (known?.features ?? []) : [];
  const attacksAllowed = known?.attacksPerAction ?? null;
  const resources = canAct ? (known?.resources ?? []) : [];
  const resource = (name: string) => resources.find((entry) => entry.name === name) ?? null;
  /** A feature the server applies: it spends the use, and Second Wind its Bonus Action. */
  /** Something in the More panel was used, or refused: say so, and count the uses for the panel to close by. */
  const say = (message: string, type: 'success' | 'info' | 'error' = 'info') => {
    showToast(message, type);
    if (type !== 'error') setUsed((count) => count + 1);
  };
  const applyOnServer = async (feature: CombatFeatureName) => {
    const answer = await socket.useFeature(actingId, feature);
    say(answer.ok ? answer.summary : answer.error, answer.ok ? 'success' : 'error');
    if (answer.ok) setListed((count) => count + 1);
  };
  const spendFeature = (feature: CombatFeatureOption) => {
    if (feature.name === 'Lay on Hands' && resource('Lay on Hands')) {
      return showToast('Choose the creature and the Hit Points with the Lay on Hands button', 'info');
    }
    if (feature.name === 'Bardic Inspiration' && resource('Bardic Inspiration')) {
      return showToast('Choose the creature with the Bardic Inspiration button', 'info');
    }
    // Steady Aim is the server's to apply: Advantage on the next attack roll, Speed 0.
    if (feature.name === 'Steady Aim' || feature.name === 'Adrenaline Rush') return void applyOnServer(feature.name);
    if (feature.name === 'Innate Sorcery' && resource('Innate Sorcery')) return void applyOnServer('Innate Sorcery');
    const counted = COUNTED_FEATURES.find((name) => name === feature.name);
    const healing = feature.name === 'Second Wind' || feature.name === 'Wholeness of Body';
    if ((healing || counted) && resource(feature.name)) return void applyOnServer(feature.name as CombatFeatureName);
    if (feature.cost === 'bonusAction') socket.emitTurnUpdate({ bonusAction: true });
    else socket.emitTurnUpdate({ reaction: { tokenId: actingId, spent: true } });
    say(`${actingName} uses ${feature.name}`, 'info');
  };
  const spent = (feature: CombatFeatureOption) => {
    const counted = resource(feature.name);
    if (counted && counted.used >= counted.max) return true;
    return feature.cost === 'bonusAction' ? turn.bonusAction : combat.reactionsSpent.includes(actingId);
  };
  const surge = resource('Action Surge');
  const counted = COUNTED_FEATURES.flatMap((name) => {
    const found = resource(name);
    return found ? [{ ...found, name }] : [];
  });
  const rage = resource('Rage');
  const persistentRage = resource('Persistent Rage');
  const layOnHands = resource('Lay on Hands');
  const inspiration = resource('Bardic Inspiration');
  const preserveLife = canAct ? (known?.preserveLife ?? null) : null;
  const helped = helpTargets(acting, combat, tokens, characterHp, isDM);
  const raging = combat.marks.some((mark) => mark.kind === 'rage' && mark.attackerId === actingId);

  // The Opportunity Attacks this viewer may take: the attacker is theirs.
  const offers = combat.opportunities.flatMap((offer) => {
    const attacker = tokens.find((token) => token.id === offer.attackerId);
    const target = tokens.find((token) => token.id === offer.targetId);
    return attacker && target && mine(attacker) ? [{ attacker, target, reason: offer.reason }] : [];
  });
  // The attacks this viewer's creatures have readied: made with the reaction when the trigger comes.
  const readied = combat.marks.flatMap((mark) => {
    if (mark.kind !== 'ready') return [];
    const attacker = tokens.find((token) => token.id === mark.attackerId);
    const target = tokens.find((token) => token.id === mark.targetId);
    return attacker && target && mine(attacker) ? [{ attacker, target }] : [];
  });
  const release = async (attackerId: string, targetId: string) => {
    const answer = await socket.resolveAttack({ attackerId, targetId, action: 0, readied: true });
    if (answer.ok) showToast(answer.summary, answer.hit ? 'success' : 'info');
    else showToast(answer.error, 'error');
  };
  const strike = async (attackerId: string, targetId: string, action: number) => {
    setWeapons(null);
    const answer = await socket.resolveAttack({ attackerId, targetId, action, opportunity: true });
    if (answer.ok) showToast(answer.summary, answer.hit ? 'success' : 'info');
    else showToast(answer.error, 'error');
  };
  /** One melee weapon makes the attack at once; with several, the bar asks which. */
  const takeOpportunity = async (attackerId: string, targetId: string) => {
    const answer = await socket.listCombatActions(attackerId);
    if (!answer.ok) return showToast(answer.error, 'error');
    const melee = answer.actions.filter((action) => action.attack?.kind === 'melee' && !action.spell);
    if (melee.length === 0) return showToast('It has no melee attack to make', 'error');
    if (melee.length === 1) return strike(attackerId, targetId, melee[0].index);
    setWeapons({ attackerId, targetId, actions: melee });
  };

  const baseSpeed = acting ? movingSpeed(acting, down) : null;
  const speed = baseSpeed === null ? null : steadiedSpeed(fightSpeed(baseSpeed, combat.marks, actingId, acting?.metadata), turn);
  // Prone: it crawls, or gets up for half its Speed.
  const prone = acting !== null && isProne(acting);
  const standCost = speed === null ? 0 : standUpCost(speed);
  // A token with no speed set counts no movement, so standing costs it none.
  const canStand = speed === null || (speed > 0 && movementLeft(speed, turn) >= standCost);
  const standUp = async () => {
    const answer = await socket.standUp(actingId);
    if (!answer.ok) return showToast(answer.error, 'error');
    if (speed !== null) socket.emitTurnUpdate({ movementSpent: turn.movementSpent + standCost });
  };
  const movement =
    speed === null
      ? `${formatFeet(turn.movementSpent)} ft moved`
      : `${formatFeet(movementLeft(speed, turn))} of ${formatFeet(movementBudget(speed, turn))} ft left`;

  const concentrating =
    combat.marks.find((mark) => mark.kind === 'concentration' && mark.attackerId === actingId)?.action ?? null;
  // On the bar while a spell is held; the choice of one to hold is with the rest of the turn.
  const concentration = (
    <ConcentrationControl
      key={actingId}
      concentrating={concentrating}
      spells={known?.concentrationSpells ?? []}
      concentrate={(change) => socket.concentrate(actingId, change)}
      onResult={(message, ok) => showToast(message, ok ? 'success' : 'error')}
    />
  );
  const fightOver = isDM && (
    <FightOver
      over={hostilesDown(combat, tokens, characterHp)}
      waiting={hostilesWaiting(combat, tokens, characterHp).map(tokenDisplayName)}
      end={() => socket.emitInitiativeEnd()}
    />
  );

  const toggle = (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      icon={collapsed ? ChevronUp : ChevronDown}
      aria-label={collapsed ? 'Show turn bar' : 'Hide turn bar'}
      aria-expanded={!collapsed}
      title={collapsed ? 'Show turn bar' : 'Hide turn bar'}
      onClick={() => setBarCollapsed(!collapsed)}
    />
  );

  // The dead creatures passed over just now: the DM sees it, and may give one its turn.
  const skipped = isDM
    ? (combat.skipped ?? []).flatMap((id) => combat.combatants.find((entry) => entry.tokenId === id) ?? [])
    : [];
  const skippedLine = skipped.length > 0 && (
    <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 w-full text-xs text-ink-muted">
      Dead, turn skipped:
      {skipped.map((entry) => (
        <button
          key={entry.tokenId}
          type="button"
          className="text-accent-ink font-medium underline max-w-40 truncate"
          title={`Give ${entry.name} its turn now; this turn goes on afterwards`}
          aria-label={`Back to ${entry.name}'s turn`}
          onClick={() => socket.emitInitiativeNext(entry.tokenId)}
        >
          {entry.name}
        </button>
      ))}
    </span>
  );

  if (collapsed) {
    // Reactions this viewer may take stay visible as a cue to open the bar.
    const waiting = offers.length + readied.length;
    return (
      <div
        className="absolute bottom-4 inset-x-4 mx-auto w-fit z-20 glass-panel px-2 py-1 flex flex-wrap items-center justify-center gap-2 bg-parchment/95 backdrop-blur-xs text-sm text-ink max-w-[calc(100%-2rem)]"
        role="group"
        aria-label={`Turn of ${actingName}`}
      >
        {fightOver}
        <span className="font-medium truncate min-w-0 max-w-40">{actingName}</span>
        {ownTurn && <span className="font-semibold text-brand-ink whitespace-nowrap">Your turn</span>}
        {ownTurn && (
          <span className="flex items-center gap-1 whitespace-nowrap" title="Movement this turn">
            <Footprints className="w-4 h-4" aria-hidden="true" />
            {movement}
          </span>
        )}
        {waiting > 0 && (
          <button
            type="button"
            className="text-accent-ink font-medium underline whitespace-nowrap"
            onClick={() => setBarCollapsed(false)}
          >
            {waiting === 1 ? 'Reaction offered' : `${waiting} reactions offered`}
          </button>
        )}
        {down && <span className="text-danger-ink whitespace-nowrap">Unconscious</span>}
        {ownTurn && dying && (
          <Button
            variant="secondary"
            size="sm"
            icon={HeartPulse}
            onClick={() => void rollDeathSave()}
          >
            Death save
          </Button>
        )}
        {ownTurn && canAct && (
          <Button variant="primary" size="sm" onClick={() => socket.emitTurnEnd(actingId)}>
            End turn
          </Button>
        )}
        {toggle}
        {skippedLine}
      </div>
    );
  }

  return (
    <div
      className="absolute bottom-4 inset-x-4 mx-auto w-fit z-20 glass-panel px-3 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-parchment/95 backdrop-blur-xs text-sm text-ink max-w-[calc(100%-2rem)]"
      role="group"
      aria-label={`Turn of ${actingName}`}
    >
      {fightOver}
      {toggle}
      <span className="font-medium truncate max-w-40">{actingName}</span>
      {down && <span className="text-danger-ink">Unconscious</span>}

      <span className="flex items-center gap-1" title="Movement this turn">
        <Footprints className="w-4 h-4" aria-hidden="true" />
        {movement}
      </span>

      <SpellZoneList isDM={isDM} />

      {canAct ? (
        <>
          <label className="flex items-center gap-1">
            <span className="max-sm:sr-only">Action</span>
            <select
              className="input-cozy text-sm py-1 w-40"
              value={turn.action ?? ''}
              onChange={(event) =>
                socket.emitTurnUpdate(actionChange(turn, event.target.value || null))
              }
            >
              <option value="">No action yet</option>
              {STANDARD_ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
              {turn.action && !(STANDARD_ACTIONS as readonly string[]).includes(turn.action) && (
                <option value={turn.action}>{turn.action}</option>
              )}
            </select>
          </label>
          {prone && (
            <Button
              variant="secondary"
              size="sm"
              disabled={!canStand}
              title={
                canStand
                  ? 'Prone: every foot crawled costs a foot more. Standing up costs half its Speed.'
                  : 'Standing up costs half its Speed, which it does not have left'
              }
              onClick={() => void standUp()}
            >
              {speed === null ? 'Stand up' : `Stand up (${standCost} ft)`}
            </Button>
          )}
          {combat.dodging.includes(actingId) && (
            <span title="Until its next turn starts, unless it is Incapacitated or its Speed is 0">
              Dodging: attacks against it have Disadvantage
            </span>
          )}
          {turn.action === 'Attack' && turn.attacks > 0 && (
            <span title="Attacks made with the Attack action this turn">
              {attacksAllowed !== null
                ? `Attack ${turn.attacks} of ${attacksAllowed}`
                : `${turn.attacks} ${turn.attacks === 1 ? 'attack' : 'attacks'} made`}
            </span>
          )}
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={turn.bonusAction}
              onChange={(event) => socket.emitTurnUpdate({ bonusAction: event.target.checked })}
            />
            <span>
              Bonus <span className="max-sm:sr-only">action </span>used
            </span>
          </label>
        </>
      ) : (
        <span className="text-ink-muted">
          {turn.action ? `Action: ${turn.action}` : 'Action not taken'}
          {turn.bonusAction ? ' · bonus action used' : ''}
        </span>
      )}

      {reactionTokens.map((token) => (
        <label key={token.id} className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={combat.reactionsSpent.includes(token.id)}
            onChange={(event) =>
              socket.emitTurnUpdate({
                reaction: { tokenId: token.id, spent: event.target.checked },
              })
            }
          />
          {token.id === actingId ? 'Reaction used' : `${tokenDisplayName(token)}: reaction used`}
        </label>
      ))}

      {readied.map(({ attacker, target }) => (
        <Button
          key={`ready:${attacker.id}`}
          variant="secondary"
          size="sm"
          icon={Swords}
          title="The trigger came: make the readied attack, with the attacker's reaction"
          onClick={() => void release(attacker.id, target.id)}
        >
          Readied: {tokenDisplayName(attacker)} on {tokenDisplayName(target)}
        </Button>
      ))}

      {offers.map(({ attacker, target, reason }) => {
        const choosing = weapons?.attackerId === attacker.id && weapons.targetId === target.id ? weapons.actions : null;
        const names = `${tokenDisplayName(attacker)} on ${tokenDisplayName(target)}`;
        const offered = reason ?? 'Opportunity Attack';
        return (
          <span
            key={`${attacker.id}:${target.id}`}
            className="flex items-center gap-1"
            role="group"
            aria-label={`${offered}: ${names}`}
          >
            {choosing ? (
              <>
                <span>With:</span>
                {choosing.map((action) => (
                  <Button
                    key={action.index}
                    variant="secondary"
                    size="sm"
                    onClick={() => void strike(attacker.id, target.id, action.index)}
                  >
                    {action.name}
                  </Button>
                ))}
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                icon={Swords}
                title={
                  reason === 'Retaliation'
                    ? "It damaged the attacker from within 5 feet: one melee attack, with the attacker's reaction"
                    : "It left the attacker's reach: one melee attack, with the attacker's reaction"
                }
                onClick={() => void takeOpportunity(attacker.id, target.id)}
              >
                {offered}: {names}
              </Button>
            )}
          </span>
        );
      })}

      {canAct && concentrating && concentration}
      {canAct && <HasteAction socket={socket} combat={combat} onResult={(message, ok) => showToast(message, ok ? 'success' : 'error')} />}

      {canAct && (
        <TurnMore key={`more:${actingId}`} name={actingName} used={used}>
          {!concentrating && concentration}
          <TurnFeatures
            features={features.filter((feature) => feature.cost === 'bonusAction').map((feature) => feature.name)}
            bonusActionSpent={turn.bonusAction}
            use={async (feature, options) => {
              const answer = await socket.useFeature(actingId, feature, undefined, undefined, options);
              if (answer.ok) setListed((count) => count + 1);
              return answer;
            }}
            hide={() => socket.resolveCheck({ tokenId: actingId, hide: true, bonusAction: true })}
            sleight={() => socket.resolveCheck({ tokenId: actingId, skill: 'sleightOfHand', bonusAction: true })}
            moved={turn.movementSpent > 0}
            onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
          />

          {known && (known.wildShapeForms.length > 0 || known.wildShape) && (
            <WildShapeControl
              key={`${actingId}:${known.wildShape ?? ''}`}
              forms={known.wildShapeForms}
              current={known.wildShape}
              uses={resource('Wild Shape')}
              bonusActionSpent={turn.bonusAction}
              change={async (form) => {
                const answer = form
                  ? await socket.useFeature(actingId, 'Wild Shape', undefined, undefined, { form })
                  : await socket.useFeature(actingId, 'End Wild Shape');
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
            />
          )}

          {resource('Wild Shape') && (
            <WildShapeExtras
              resurgence={resource('Wild Resurgence')}
              spend={async (feature, slotLevel) => {
                const answer = await socket.useFeature(
                  actingId,
                  feature,
                  undefined,
                  undefined,
                  slotLevel === undefined ? undefined : { slotLevel }
                );
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
            />
          )}

          <CheckRoller
            tokenId={actingId}
            name={actingName}
            passivePerception={known?.passivePerception ?? null}
            resolve={(check) => socket.resolveCheck(check)}
            onResult={say}
          />

          {rage &&
            (raging ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={turn.bonusAction}
                  title="A Bonus Action: the Rage lasts to the end of your next turn. An attack roll against an enemy, or a save you force on one, extends it too."
                  onClick={() => void applyOnServer('Extend Rage')}
                >
                  Extend Rage
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void applyOnServer('End Rage')}>
                  End Rage
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={rage.used >= rage.max || turn.bonusAction}
                title="A Bonus Action: Resistance to Bludgeoning, Piercing and Slashing damage, Rage Damage on Strength attacks, Advantage on Strength checks and saves. No spells."
                onClick={() => void applyOnServer('Rage')}
              >
                Rage ({rage.max - rage.used}/{rage.max})
              </Button>
            ))}

          {rage && persistentRage && persistentRage.used < persistentRage.max && rage.used > 0 && (
            <Button
              variant="secondary"
              size="sm"
              title="Persistent Rage: when you roll Initiative, regain every use of Rage. Once until a Long Rest."
              onClick={() => void applyOnServer('Persistent Rage')}
            >
              Regain Rages
            </Button>
          )}

          {layOnHands && (
            <LayOnHands
              pool={layOnHands}
              targets={helped.living}
              bonusActionSpent={turn.bonusAction}
              cures={known?.cures ?? ['Poisoned']}
              touch={async (targetId, amount, cure) => {
                const answer = await socket.useFeature(actingId, 'Lay on Hands', amount, { targetId, ...(cure ? { cure } : {}) });
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
            />
          )}

          {preserveLife && (
            <PreserveLife
              pool={preserveLife.pool}
              targets={helped.bloodied}
              actionSpent={turn.action !== null}
              divide={async (shares) => {
                const answer = await socket.heal({ casterId: actingId, action: preserveLife.index, shares });
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
            />
          )}

          {inspiration && (
            <BardicInspiration
              uses={inspiration}
              targets={helped.hearing}
              bonusActionSpent={turn.bonusAction}
              inspire={async (targetId) => {
                const answer = await socket.useFeature(actingId, 'Bardic Inspiration', undefined, { targetId });
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
              fontSlots={known?.fontOfInspiration ?? []}
              regain={async (slotLevel) => {
                const answer = await socket.useFeature(actingId, 'Font of Inspiration', undefined, undefined, { slotLevel });
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
            />
          )}

          {known && (known.fontOfMagic || resource('Innate Sorcery')) && (
            <SorceryControl
              points={resource('Sorcery Points')}
              innate={resource('Innate Sorcery')}
              innateActive={combat.marks.some((mark) => mark.kind === 'innate' && mark.attackerId === actingId)}
              font={known.fontOfMagic}
              bonusActionSpent={turn.bonusAction}
              use={async (feature, options) => {
                const answer = await socket.useFeature(actingId, feature, undefined, undefined, options);
                if (answer.ok) setListed((count) => count + 1);
                return answer;
              }}
              onResult={(message, ok) => say(message, ok ? 'success' : 'error')}
            />
          )}

          {known && known.heroicInspiration !== null && (
            <HeroicInspiration
              name={actingName}
              held={known.heroicInspiration}
              isDM={isDM}
              give={() => void applyOnServer('Heroic Inspiration')}
              spend={() => void applyOnServer('Spend Heroic Inspiration')}
            />
          )}

          {counted.map((entry) => (
            <Button
              key={entry.name}
              variant="secondary"
              size="sm"
              disabled={entry.used >= entry.max}
              title={COUNTED_TITLES[entry.name]}
              onClick={() => void applyOnServer(entry.name)}
            >
              {entry.name} ({entry.max - entry.used}/{entry.max})
            </Button>
          ))}

          {known?.fiendishVigor && (
            <Button
              variant="secondary"
              size="sm"
              disabled={turn.action !== null}
              title="Fiendish Vigor: cast False Life on yourself without a spell slot, a Magic action, for 12 Temporary Hit Points."
              onClick={() => void applyOnServer('Fiendish Vigor')}
            >
              Fiendish Vigor
            </Button>
          )}

          {surge && (
            <Button
              variant="secondary"
              size="sm"
              disabled={surge.used >= surge.max}
              title="One more action this turn, not the Magic action. Back on a Short or Long Rest."
              onClick={() => void applyOnServer('Action Surge')}
            >
              Action Surge ({surge.max - surge.used}/{surge.max})
            </Button>
          )}

          {features.length > 0 && (
            <span className="relative">
              <Button
                variant="ghost"
                size="sm"
                icon={Sparkles}
                aria-expanded={showFeatures}
                onClick={() => setShowFeatures((open) => !open)}
              >
                Features
              </Button>
              {showFeatures && (
                <ul
                  aria-label={`Features of ${actingName}`}
                  className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-80 max-h-80 overflow-y-auto glass-panel bg-parchment/95 backdrop-blur-xs p-2 space-y-2 text-left shadow-lg"
                >
                  {features.map((feature) => (
                    <li key={`${feature.name}:${feature.cost}`} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {feature.name}{' '}
                          <span className="text-xs font-normal text-ink-muted">
                            {feature.cost === 'bonusAction' ? 'Bonus Action' : 'Reaction'}
                            {resource(feature.name) &&
                              ` · ${resource(feature.name)!.max - resource(feature.name)!.used}/${resource(feature.name)!.max} left`}
                          </span>
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={spent(feature)}
                          aria-label={`Use ${feature.name} as a ${feature.cost === 'bonusAction' ? 'Bonus Action' : 'Reaction'}`}
                          onClick={() => spendFeature(feature)}
                        >
                          {spent(feature) ? 'Spent' : 'Use'}
                        </Button>
                      </div>
                      <p className="text-xs text-ink-muted whitespace-pre-line">{feature.text}</p>
                    </li>
                  ))}
                </ul>
              )}
            </span>
          )}
        </TurnMore>
      )}

      {dying && (
        <Button
          variant="secondary"
          size="sm"
          icon={HeartPulse}
          onClick={() => void rollDeathSave()}
        >
          Death save
        </Button>
      )}

      {isDM && (
        <Button
          variant="ghost"
          size="sm"
          icon={Undo2}
          title="Undo the last attack, save, heal, fall or feature the server resolved: Hit Points, conditions, sheets and the turn go back"
          onClick={() =>
            void socket.undoCombat().then((answer) => showToast(answer.ok ? answer.summary : answer.error, answer.ok ? 'info' : 'error'))
          }
        >
          Undo
        </Button>
      )}

      {canAct && (
        <Button
          variant="primary"
          size="sm"
          icon={SkipForward}
          onClick={() => socket.emitTurnEnd(actingId)}
        >
          End turn
        </Button>
      )}
      {skippedLine}
    </div>
  );
}
