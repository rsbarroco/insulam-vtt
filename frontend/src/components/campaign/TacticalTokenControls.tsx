// ============================================
// The tactical view's own part of a token's menu
//
// What is quick to reach during a fight, above the entries the top-down view
// offers too: attacking the token, its hit points, which way it faces, its
// conditions and its speed. Each is shown to whoever the server lets do it.
// ============================================

import { useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, HeartPulse, Swords } from 'lucide-react';
import { useCharacterHp, useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import { canEditCharacter } from '@/services/permissions';
import type { Token, UpdateTokenRequest } from '@/types';
import type { Facing } from '@/figures/types';
import { conditionsOffered } from '@/utils/conditions';
import { applyHitPointChange } from '@/utils/rules/hitPoints';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { apiErrorMessage } from '@/utils/errors';
import { TOKEN_LIMITS } from '@/constants/tokenLimits';
import Button from '@/components/ui/Button';
import { TokenMenuItem } from './TokenMenu';
import type { TokenMenuState } from './map/useTokenMenu';
import { FIRST_FACING, figureSide } from './map/iso/drawFigures';
import type { IsoView } from './map/iso/projection';
import {
  readSpeedOverride,
  speedPatch,
  TACTICAL_LIMITS,
  walkingSpeedFromLine,
} from './map/iso/tacticalStats';

const HP_STEPS = [-10, -5, -1, 1, 5, 10] as const;
const FACING_NAMES: Record<Facing, string> = { 0: 'North', 1: 'East', 2: 'South', 3: 'West' };
const FACINGS: readonly Facing[] = [0, 1, 2, 3];

interface TacticalTokenControlsProps {
  menu: TokenMenuState;
  /** The camera, so the facing buttons lie and point as the board does. */
  view: IsoView;
  /** The tokens this viewer may attack this one with. */
  attackers: readonly Token[];
  onAttackWith: (attacker: Token) => void;
  /** Those of them beside it, while it is dying: who may give it first aid. */
  helpers: readonly Token[];
}

export default function TacticalTokenControls({
  menu,
  view,
  attackers,
  onAttackWith,
  helpers,
}: TacticalTokenControlsProps) {
  const opened = menu.open!.token;
  // Its numbers and marks as they are now, not as they were when it opened.
  const token = useGameStore((state) => state.tokens[opened.id]) ?? opened;
  const characterHp = useCharacterHp();
  const { campaign, currentMap, user, isDM, socket, showToast } = menu;
  const membership = campaign?.memberships?.find((m) => m.userId === user?.id);
  // Turning a token and marking its conditions go by who controls it, as moving it does.
  const controls = menu.canRotateToken(token);

  /** Change the token, shown at once and put back if the server refuses. */
  const change = async <K extends 'hp' | 'conditions' | 'facing' | 'metadata'>(
    field: K,
    value: Token[K],
    refused: string,
    sent: UpdateTokenRequest = { [field]: value }
  ) => {
    if (!campaign?.id || !currentMap?.id) return;
    const { tokens, patchToken } = useGameStore.getState();
    const before = tokens[token.id]?.[field];
    patchToken(token.id, { [field]: value });
    try {
      await api.updateToken(campaign.id, currentMap.id, token.id, sent);
    } catch (err) {
      patchToken(token.id, { [field]: before });
      showToast(apiErrorMessage(err) || refused, 'error');
    }
  };
  /** The token as it is this moment, so quick presses add up. */
  const latest = () => useGameStore.getState().tokens[token.id] ?? token;

  // A character's hit points are on its sheet, which its owner and the DM
  // change; a creature's are on the token, which is the DM's.
  const character = campaign?.characters?.find((c) => c.id === token.characterId);
  const sheetHp = character ? characterHp[character.id] : undefined;
  const hp = sheetHp ?? (isDM && token.hp && token.hp.max > 0 ? token.hp : null);
  const mayChangeHp = sheetHp
    ? !!user && canEditCharacter(user, character!, membership)
    : isDM && hp !== null;
  const changeHp = (delta: number) => {
    if (sheetHp && character) {
      socket?.emitCharacterHpUpdate({ characterId: character.id, delta });
      return;
    }
    const now = latest().hp;
    if (!now) return;
    void change('hp', applyHitPointChange(now, delta), 'Could not change its hit points');
  };

  const conditions = token.conditions ?? [];
  const offered = conditionsOffered(campaign?.gameSystem ?? null);
  // One the DM typed in is listed while the token has it, so it can be taken off.
  const listed = [...offered, ...conditions.filter((one) => !offered.includes(one))];
  const toggleCondition = (condition: string) => {
    const now = latest().conditions ?? [];
    const next = now.includes(condition)
      ? now.filter((one) => one !== condition)
      : [...now, condition];
    void change('conditions', next, 'Could not change its conditions');
  };

  const speed = readSpeedOverride(token);
  const printedSpeed = walkingSpeedFromLine(token.statBlock?.speed);

  const giveFirstAid = async (helper: Token) => {
    menu.dismiss();
    const answer = await socket?.firstAid(helper.id, token.id);
    if (!answer) return;
    if (answer.ok) showToast(answer.summary, answer.success ? 'success' : 'info');
    else showToast(answer.error, 'error');
  };

  return (
    <>
      {helpers.map((helper) => (
        <TokenMenuItem
          key={helper.id}
          tone="accent"
          className="flex items-center gap-2 font-medium"
          onClick={() => void giveFirstAid(helper)}
        >
          <HeartPulse className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-break-word">
            Give first aid with {tokenDisplayName(helper)}
          </span>
        </TokenMenuItem>
      ))}
      {attackers.map((attacker) => (
        <TokenMenuItem
          key={attacker.id}
          tone="danger"
          className="flex items-center gap-2 font-medium"
          onClick={() => onAttackWith(attacker)}
        >
          <Swords className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-break-word">
            Attack or cast with {tokenDisplayName(attacker)}…
          </span>
        </TokenMenuItem>
      ))}

      {hp && mayChangeHp && (
        <div role="group" aria-label="Hit points" className="px-4 py-1.5 space-y-1">
          <p className="text-sm text-ink" role="status">
            {hp.current} / {hp.max} hit points
            {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp} temporary</span>}
          </p>
          <div className="flex gap-1">
            {HP_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                aria-label={
                  step < 0
                    ? `Take ${-step} damage`
                    : `Regain ${step} hit point${step > 1 ? 's' : ''}`
                }
                className={`flex-1 min-w-9 py-1.5 text-xs font-medium rounded-cozy border transition-colors ${
                  step < 0
                    ? 'border-danger/30 hover:bg-danger/10 text-danger-ink'
                    : 'border-success/30 hover:bg-success/10 text-success-ink'
                }`}
                onClick={() => changeHp(step)}
              >
                {step < 0 ? `−${-step}` : `+${step}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {controls && (
        <FacingButtons
          facing={token.facing ?? FIRST_FACING}
          view={view}
          onFace={(facing) => void change('facing', facing, 'Could not turn the token')}
        />
      )}

      {controls && listed.length > 0 && (
        <Section
          label="Conditions"
          summary={conditions.length > 0 ? conditions.join(', ') : 'none'}
        >
          {() => (
            <div className="flex flex-wrap gap-1 px-4 py-1.5">
              {listed.map((condition) => {
                const on = conditions.includes(condition);
                return (
                  <button
                    key={condition}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && conditions.length >= TOKEN_LIMITS.maxConditions}
                    className={`px-2 py-1.5 text-xs rounded-cozy border transition-colors disabled:opacity-50 ${
                      on
                        ? 'border-warning/50 bg-warning/15 text-warning-ink'
                        : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
                    }`}
                    onClick={() => toggleCondition(condition)}
                  >
                    {condition}
                  </button>
                );
              })}
            </div>
          )}
        </Section>
      )}

      {isDM && (
        <Section
          label="Speed"
          summary={(speed ?? printedSpeed) === null ? 'not set' : `${speed ?? printedSpeed} ft`}
        >
          {(close) => (
            <SpeedForm
              override={speed}
              printed={printedSpeed}
              onClose={close}
              onSave={(value) => {
                close();
                const patch = speedPatch(value);
                void change(
                  'metadata',
                  { ...(latest().metadata ?? {}), ...patch },
                  'The speed could not be saved',
                  { metadata: patch }
                );
              }}
            />
          )}
        </Section>
      )}

      <div className="h-px bg-moss-green/20 my-1 shrink-0" />
    </>
  );
}

/** The four ways to face, laid out as they lie on the board from here. */
function FacingButtons({
  facing,
  view,
  onFace,
}: {
  facing: Facing;
  view: IsoView;
  onFace: (facing: Facing) => void;
}) {
  const ways = FACINGS.map((way) => {
    const { side, mirrored } = figureSide(way, view);
    const up = side === 'back';
    const Icon = up
      ? mirrored
        ? ArrowUpLeft
        : ArrowUpRight
      : mirrored
        ? ArrowDownLeft
        : ArrowDownRight;
    return { way, Icon, place: (up ? 0 : 2) + (mirrored ? 0 : 1) };
  }).sort((a, b) => a.place - b.place);
  return (
    <div role="group" aria-label="Turn to face" className="px-4 py-1.5">
      <p className="text-xs text-ink-muted pb-1" aria-hidden="true">
        Turn to face
      </p>
      <div className="grid grid-cols-2 gap-1">
        {ways.map(({ way, Icon }) => (
          <button
            key={way}
            type="button"
            aria-label={`Face ${FACING_NAMES[way].toLowerCase()}`}
            aria-pressed={way === facing}
            className={`flex items-center justify-center gap-1 px-2 py-1.5 text-xs rounded-cozy border transition-colors ${
              way === facing
                ? 'border-brand bg-moss-green/15 text-brand-ink font-medium'
                : 'border-moss-green/20 hover:border-moss-green/40 text-stone-gray'
            }`}
            onClick={() => onFace(way)}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            {FACING_NAMES[way]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** An entry that opens what it holds under itself; closing it from inside gives focus back to it. */
function Section({
  label,
  summary,
  children,
}: {
  label: string;
  summary: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const entryRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    entryRef.current?.querySelector('button')?.focus();
  };
  return (
    <div ref={entryRef}>
      <TokenMenuItem
        className="flex items-baseline justify-between gap-3"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <span>
          {label}
          <span className="sr-only">: </span>
        </span>
        <span className="text-xs text-ink-muted truncate">{summary}</span>
      </TokenMenuItem>
      {open && <div id={id}>{children(close)}</div>}
    </div>
  );
}

/** The DM's small form for a token's walking speed. */
function SpeedForm({
  override,
  printed,
  onSave,
  onClose,
}: {
  /** The speed the DM set on this token, if any. */
  override: number | null;
  /** The walking speed its stat block gives, if it has one. */
  printed: number | null;
  onSave: (speed: number | null) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(String(override ?? printed ?? 30));
  const value = Number(text);
  const valid =
    text.trim() !== '' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= TACTICAL_LIMITS.maxSpeed;
  return (
    <form
      className="px-4 py-1.5 space-y-1.5"
      aria-label="Speed"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave(value);
      }}
    >
      <label className="flex items-center justify-between gap-2 text-sm text-ink">
        Speed (feet)
        <input
          type="number"
          min={0}
          max={TACTICAL_LIMITS.maxSpeed}
          step={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="input-cozy w-20 text-sm py-1"
          autoFocus
        />
      </label>
      {/* As wide as the menu is without it, not the other way round. */}
      <p className="text-xs text-ink-muted w-0 min-w-full">
        {printed !== null
          ? `Its stat block says ${printed} ft.`
          : 'This token has no stat block speed; set one to see how far it can move.'}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-1 pt-1">
        {override !== null && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onSave(null)}>
            {printed !== null ? 'Use stat block' : 'Clear'}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={!valid}>
          Save
        </Button>
      </div>
    </form>
  );
}
