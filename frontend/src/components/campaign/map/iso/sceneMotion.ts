// ============================================
// Life in the scene: who moves, and what is seen of a fight
//
// The board's state is always the newest one; this only says how it is shown.
// It is given three things: the tokens as they now are (observe), the plays of
// combat rolls (play), and the clock. From those it answers, for any moment,
// which frame of which motion each figure is in, which effects are in the air
// and which numbers stand over whose head. Nothing waits for it: a play that
// comes while another runs begins soon after it, and once too much has piled
// up the rest begins at once.
//
// What the server says comes in two parts, in this order: the hit points and
// conditions as they now are, then the roll that explains them. A change is
// therefore held a moment for its roll. If one comes, the creature falls when
// the blow lands; if none does (the DM typed the number, or this viewer is not
// told of the roll), the change is shown by itself.
//
// Pure: no React, no canvas, no clock of its own.
// ============================================

import { frameAt, LANDS_AT, MOTIONS, type Act, type MotionName } from '@/figures/motion';
import { handlingOf } from '@/figures/parts/posing';
import { stepFacing } from '@/figures/tokenWalk';
import type { Facing } from '@/figures/types';
import type { CombatPlay, PlayTarget } from '@/types/combatPlay';
import { areaCells, type AreaBoard } from '@/utils/boardArea';
import type { MotionLevel } from '@/utils/motionSetting';
import { hash } from './artColour';
import type { IsoToken } from './drawFigures';
import {
  isPhysical,
  leadingType,
  lookOfType,
  lookOfZone,
  type EffectLook,
  type Missile,
} from './effectArt';

/** The frame of a motion a figure is in. `share` is how far on to the next one, for what can be drawn between them. */
export interface TokenMotion {
  readonly name: MotionName;
  readonly index: number;
  readonly share: number;
}

/** A place on the board: a token, wherever it is by then, or a square. */
export interface Spot {
  readonly id?: string;
  /** The middle, in map squares, for when the token is no longer there. */
  readonly x: number;
  readonly y: number;
}

export type Effect = { readonly from: number; readonly ms: number; readonly seed: number } & (
  | { readonly kind: 'gather'; readonly at: Spot; readonly look: EffectLook }
  | {
      readonly kind: 'missile';
      readonly start: Spot;
      readonly end: Spot;
      /** One that missed flies on past. */
      readonly wide: boolean;
      readonly missile: Missile;
      readonly look: EffectLook;
    }
  | {
      readonly kind: 'blow';
      readonly by: Spot | null;
      readonly at: Spot;
      readonly type: string | undefined;
      readonly strong: boolean;
    }
  | {
      readonly kind: 'impact';
      readonly at: Spot;
      readonly look: EffectLook;
      readonly strong: boolean;
      readonly soft: boolean;
    }
  | {
      readonly kind: 'area';
      /** The squares it covers, and when it reaches each. */
      readonly cells: ReadonlyMap<string, number>;
      readonly look: EffectLook;
      readonly tall: boolean;
      readonly soft: boolean;
      /** Not moving: a tint that stays a moment and goes. */
      readonly still: boolean;
    }
);

export type Saying = 'damage' | 'crit' | 'miss' | 'saved' | 'heal' | 'condition' | 'plain';

/** Words over a creature's head. */
export interface Remark {
  readonly spot: Spot;
  readonly text: string;
  readonly saying: Saying;
  readonly from: number;
  /** How many others were over the same head already. */
  readonly row: number;
}

/** How long a square of an area burns, and words stand. */
export const CELL_MS = 620;
export const REMARK_MS = 1250;
/** How long a change waits for the roll that explains it. */
const WAIT_MS = 320;
/** The longest a play waits for the ones before it. */
const MOST_BEHIND_MS = 900;
/** From one blow landing to the next play beginning. */
const BREATHER_MS = 140;
/** An amount shown by itself is not shown again by a roll that comes this much later (a reaction was asked for in between). */
const TOLD_MS = 90_000;
/** After an undo, what the points go back to is not news. */
const UNDO_MS = 1500;

/** The scene ticks this often when nothing but breath and water moves: 6 or 7 pictures a second. */
export const TICK_MS = MOTIONS.idle.ms / MOTIONS.idle.frames / 2;
/** With nobody touching the view and nothing happening, everything comes to rest after this. */
export const REST_MS = 60_000;
/** Ticks in a round of what is not a figure: water, flames, cloth. */
export const ROUND_TICKS = 16;

type Lying = NonNullable<IsoToken['lies']>;
interface Body {
  lies: Lying | null;
  before: Lying | null;
  /** When it goes from one to the other. */
  at: number;
}
interface Known {
  hp: { current: number; temp: number } | null;
  conditions: readonly string[];
}
interface Acting {
  readonly id: string;
  readonly motion: Act | 'hit';
  readonly from: number;
  readonly facing?: Facing;
}

const middle = (token: Pick<IsoToken, 'cell' | 'size'>) => ({
  x: token.cell.x + token.size.width / 2,
  y: token.cell.y + token.size.height / 2,
});
const footprint = ({ cell, size }: IsoToken): string[] =>
  Array.from(
    { length: size.width * size.height },
    (_, i) => `${cell.x + (i % size.width)},${cell.y + Math.floor(i / size.width)}`
  );
const spotOf = (token: IsoToken): Spot => ({ id: token.id, ...middle(token) });
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** What leaves the attacker's hand. */
function missileOf(play: CombatPlay, actor: IsoToken): Missile {
  const type = leadingType(play.types);
  if (play.move === 'bolt') return type === 'lightning' || type === 'radiant' ? 'beam' : 'magic';
  if (play.move === 'thrown') return 'thrown';
  const main = actor.figure?.kind === 'made' ? (actor.figure.recipe.parts.main ?? 'none') : 'none';
  if (handlingOf(main) === 'bow') return 'arrow';
  if (main === 'sling') return 'stone';
  if (handlingOf(main) === 'gun') return 'bolt';
  if (!isPhysical(type)) return 'magic';
  return type === 'bludgeoning' ? 'stone' : 'bolt';
}

export class SceneMotion {
  level: MotionLevel = 'full';

  private acts: Acting[] = [];
  private effectList: Effect[] = [];
  private remarkList: Remark[] = [];
  private readonly bodies = new Map<string, Body>();
  private known = new Map<string, Known>();
  /** Changes seen and not yet explained, and when they are shown without. */
  private changes = new Map<string, { by: number; at: number }>();
  private gained: { id: string; condition: string; at: number }[] = [];
  /** Amounts a play has shown or a change has, so that each is shown once. */
  private explained = new Map<string, { amount: number; until: number }>();
  private told = new Map<string, { amount: number; until: number }>();
  /** When the last play strikes each creature, for one that falls to it. */
  private struck = new Map<string, number>();
  private knownZones: Set<string> | null = null;
  private mapId: string | null = null;
  private nextPlay = 0;
  private undoneUntil = -Infinity;
  private brightAt: number[] = [];
  private hidden = false;
  private stirredAt = 0;
  private wokeAt = 0;
  private seeds = 0;

  get effects(): readonly Effect[] {
    return this.effectList;
  }
  get remarks(): readonly Remark[] {
    return this.remarkList;
  }

  // ── What happens ─────────────────────────────────────────────────────────

  /** Someone moved the pointer, pressed a key, or something happened on the board. */
  stir(now: number): void {
    if (now - this.stirredAt > REST_MS) this.wokeAt = now;
    this.stirredAt = now;
  }

  /** Drop everything that is running; creatures are at once as they now are. */
  clear(): void {
    this.acts = [];
    this.effectList = [];
    this.remarkList = [];
    this.changes.clear();
    this.gained = [];
    this.nextPlay = 0;
    for (const body of this.bodies.values()) body.at = -Infinity;
  }

  /** The DM took an action back: the map that comes with it is not news. */
  undo(now: number): void {
    this.clear();
    this.undoneUntil = now + UNDO_MS;
  }

  /** While the tab is hidden nothing is kept to be shown later. */
  setHidden(hidden: boolean, now: number): void {
    this.hidden = hidden;
    this.clear();
    this.stir(now);
  }

  /** The tokens as this viewer now sees them. */
  observe(mapId: string | null, tokens: readonly IsoToken[], now: number): void {
    const fresh = mapId !== this.mapId;
    if (fresh) {
      this.clear();
      this.bodies.clear();
      this.known.clear();
      this.explained.clear();
      this.told.clear();
      this.struck.clear();
      this.knownZones = null;
      this.mapId = mapId;
    }
    const silent = this.hidden || now < this.undoneUntil;
    const known = new Map<string, Known>();
    for (const token of tokens) {
      const { id } = token;
      const lies = token.lies ?? null;
      const hp = token.hp ? { current: token.hp.current, temp: token.hp.temp } : null;
      const conditions = token.conditions ?? [];
      known.set(id, { hp, conditions });
      const before = this.known.get(id);
      const body = this.bodies.get(id);
      if (!body || !before) {
        // Not seen until now: it is as it is.
        this.bodies.set(id, { lies, before: null, at: -Infinity });
        continue;
      }
      if (body.lies !== lies) {
        const at = silent ? -Infinity : Math.max(now, this.struck.get(id) ?? now + WAIT_MS);
        // Still waiting to go down, and up again already: it never lay.
        const from = body.at > now ? body.before : body.lies;
        this.bodies.set(id, { lies, before: from, at });
        if (!silent) this.stir(now);
      }
      if (silent || token.stiff) continue;
      if (hp && before.hp) {
        const lost = before.hp.current - hp.current;
        // Temporary hit points that only ran out are no wound.
        const by = lost > 0 ? -(lost + Math.max(0, before.hp.temp - hp.temp)) : -lost;
        if (by !== 0) {
          const due = this.explained.get(id);
          if (due && due.until > now && due.amount === by) this.explained.delete(id);
          else
            this.changes.set(id, { by: (this.changes.get(id)?.by ?? 0) + by, at: now + WAIT_MS });
          this.stir(now);
        }
      }
      for (const condition of conditions) {
        if (before.conditions.some((had) => had.toLowerCase() === condition.toLowerCase()))
          continue;
        this.gained.push({ id, condition, at: now + WAIT_MS });
        this.stir(now);
      }
    }
    for (const id of this.bodies.keys()) if (!known.has(id)) this.bodies.delete(id);
    this.known = known;
  }

  /** The spell areas on the board: one that was not there rises. */
  observeZones(
    zones: ReadonlyArray<{
      readonly id: string;
      readonly spell: string;
      readonly cells: ReadonlySet<string>;
      readonly blocks?: boolean;
      readonly hot?: ReadonlySet<string>;
    }>,
    now: number
  ): void {
    const before = this.knownZones;
    this.knownZones = new Set(zones.map(({ id }) => id));
    if (!before || this.hidden || now < this.undoneUntil || this.level !== 'full') return;
    for (const zone of zones) {
      if (before.has(zone.id) || zone.cells.size === 0) continue;
      const cells = [...zone.cells].map((key) => key.split(',').map(Number));
      const cx = cells.reduce((sum, [x]) => sum + x, 0) / cells.length;
      const cy = cells.reduce((sum, [, y]) => sum + y, 0) / cells.length;
      this.spread(
        zone.cells,
        { x: cx + 0.5, y: cy + 0.5 },
        now + 120,
        lookOfZone(zone.spell),
        zone.blocks === true || zone.hot !== undefined
      );
      this.stir(now);
    }
  }

  /** A combat roll, as much of it as this viewer is told. */
  play(play: CombatPlay, tokens: readonly IsoToken[], board: AreaBoard, now: number): void {
    if (this.hidden || play.mapId !== this.mapId) return;
    const find = (id: string | undefined) => tokens.find((token) => token.id === id);
    const actor = find(play.by) ?? null;
    const targets = play.targets.flatMap((target) => {
      const token = find(target.id);
      return token ? [{ target, token }] : [];
    });
    if (!actor && targets.length === 0) return;
    this.stir(now);

    const aimed = play.area && (find(play.area.on) ?? null);
    const aim = play.area?.at
      ? { x: play.area.at.x + 0.5, y: play.area.at.y + 0.5 }
      : aimed
        ? middle(aimed)
        : targets[0]
          ? middle(targets[0].token)
          : null;
    const area = this.areaOf(play, actor, aim, board);
    const look = lookOfType(
      targets.some(({ target }) => target.outcome === 'healed') && play.types.length === 0
        ? 'healing'
        : leadingType(play.types)
    );

    if (this.level !== 'full') {
      if (area && this.level === 'reduced') {
        this.effectList.push({
          kind: 'area',
          from: now,
          ms: 900,
          seed: 0,
          cells: new Map([...area.cells].map((key) => [key, 0])),
          look,
          tall: false,
          soft: true,
          still: true,
        });
      }
      for (const { target, token } of targets) this.tell(target, token, now, now);
      return;
    }

    const start = Math.max(now, Math.min(this.nextPlay, now + MOST_BEHIND_MS));
    let away = start;
    if (actor && play.move) {
      const act: Act =
        play.move === 'melee'
          ? 'strike'
          : play.move === 'shot' || play.move === 'thrown'
            ? 'shoot'
            : 'cast';
      this.acts.push({
        id: actor.id,
        motion: act,
        from: start,
        facing: aim ? stepFacing(middle(actor), aim, actor.facing) : actor.facing,
      });
      away = start + MOTIONS[act].ms * LANDS_AT[act];
      if (act === 'cast')
        this.add({
          kind: 'gather',
          from: start + 60,
          ms: away - start - 60,
          at: spotOf(actor),
          look,
        });
    }

    /** When it reaches one of them, and what flies there. */
    const flight = (to: Spot, leaves: number, wide: boolean): number => {
      const from = actor && middle(actor);
      if (!actor || !from || play.move === 'melee' || play.move === 'touch') return leaves;
      const missile = missileOf(play, actor);
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      const ms = missile === 'beam' ? 260 : clamp(80 + far * 26, 130, 380);
      this.add({
        kind: 'missile',
        from: leaves,
        ms,
        start: spotOf(actor),
        end: to,
        wide,
        missile,
        look,
      });
      return missile === 'beam' ? leaves + 50 : leaves + ms;
    };

    let first = away;
    if (area) {
      if (!area.fromCaster && aim) first = flight({ id: aimed?.id, ...aim }, away, false);
      const delays = this.spread(area.cells, area.origin, first, look, false);
      if (play.area?.shape === 'line' && actor) {
        // One bolt or jet down its whole length, over what lies in its squares.
        const [key] = [...delays].reduce(
          (last, entry) => (entry[1] > last[1] ? entry : last),
          ['', -1]
        );
        if (key) {
          const [x, y] = key.split(',').map(Number);
          const end = { x: x + 0.5, y: y + 0.5 };
          this.add({
            kind: 'missile',
            from: first,
            ms: 420,
            start: spotOf(actor),
            end,
            wide: false,
            missile: 'beam',
            look,
          });
        }
      }
      for (const { target, token } of targets) {
        const reached = footprint(token).flatMap((key) => delays.get(key) ?? []);
        // One the DM counts in although the squares drawn miss it is struck by itself.
        const delay = reached.length > 0 ? Math.min(...reached) : 0;
        this.land(target, token, first + delay + 90, null, play, look, reached.length > 0, now);
      }
    } else {
      const flies = play.move === 'shot' || play.move === 'thrown' || play.move === 'bolt';
      targets.forEach(({ target, token }, index) => {
        const leaves = away + index * 70;
        const at = flies ? flight(spotOf(token), leaves, target.outcome === 'miss') : leaves + 40;
        if (index === 0) first = at;
        this.land(target, token, at, actor, play, look, false, now);
      });
    }
    this.nextPlay = first + BREATHER_MS;
  }

  private areaOf(
    play: CombatPlay,
    actor: IsoToken | null,
    aim: { x: number; y: number } | null,
    board: AreaBoard
  ) {
    const { area } = play;
    if (!area || (!aim && area.shape !== 'emanation')) return null;
    const fromCaster =
      area.shape === 'cone' ||
      area.shape === 'line' ||
      area.shape === 'emanation' ||
      area.fromCaster === true;
    if (fromCaster && !actor) return null;
    const at = aim ?? middle(actor!);
    // A square, or a creature of any size: the same middle either way.
    const target = { cell: { x: at.x - 0.5, y: at.y - 0.5 }, size: { width: 1, height: 1 } };
    const cells = areaCells(area, actor ?? target, target, board);
    return { cells, fromCaster, origin: fromCaster ? middle(actor!) : at };
  }

  /** An area opening from a point. Answers when it reaches each square, from its start. */
  private spread(
    cells: ReadonlySet<string>,
    origin: { x: number; y: number },
    from: number,
    look: EffectLook,
    tall: boolean
  ): ReadonlyMap<string, number> {
    const away = new Map<string, number>();
    let farthest = 1;
    for (const key of cells) {
      const [x, y] = key.split(',').map(Number);
      const far = Math.hypot(x + 0.5 - origin.x, y + 0.5 - origin.y);
      farthest = Math.max(farthest, far);
      away.set(key, far);
    }
    const each = Math.min(45, 320 / farthest);
    const delays = new Map([...away].map(([key, far]) => [key, far * each]));
    this.add({
      kind: 'area',
      from,
      ms: farthest * each + CELL_MS,
      cells: delays,
      look,
      tall,
      soft: !this.mayFlash(from),
      still: false,
    });
    return delays;
  }

  /** At most two bright effects begin in any second, one below the three flashes WCAG 2.3.1 allows; more are drawn soft. */
  private mayFlash(at: number): boolean {
    this.brightAt = this.brightAt.filter((other) => other > at - 5000);
    if (this.brightAt.filter((other) => Math.abs(other - at) < 1000).length >= 2) return false;
    this.brightAt.push(at);
    return true;
  }

  private add(effect: DistributiveOmit<Effect, 'seed'>): void {
    this.effectList.push({ ...effect, seed: ++this.seeds } as Effect);
  }

  /** One target of a play: what strikes it, how it takes it, and what is said over it. */
  private land(
    target: PlayTarget,
    token: IsoToken,
    at: number,
    actor: IsoToken | null,
    play: CombatPlay,
    look: EffectLook,
    inArea: boolean,
    now: number
  ): void {
    const { outcome, amount = 0 } = target;
    const spot = spotOf(token);
    const type = leadingType(play.types);
    const strong = outcome === 'crit';
    const struck =
      outcome === 'hit' ||
      outcome === 'crit' ||
      (outcome !== 'miss' && outcome !== 'healed' && amount > 0);
    if (outcome === 'healed')
      this.add({ kind: 'impact', from: at, ms: 800, at: spot, look, strong: false, soft: true });
    else if (struck && !inArea) {
      const weapon = play.types.find(isPhysical);
      if (play.move === 'melee' || (play.move === undefined && weapon))
        this.add({
          kind: 'blow',
          from: at - 60,
          ms: 380,
          by: actor && spotOf(actor),
          at: spot,
          type: weapon ?? 'bludgeoning',
          strong,
        });
      if (!isPhysical(type) || play.move === 'shot' || play.move === 'thrown')
        this.add({
          kind: 'impact',
          from: at,
          ms: 480,
          at: spot,
          look,
          strong,
          soft: !strong || !this.mayFlash(at),
        });
    } else if (outcome === 'touched' || (outcome === 'failed' && !inArea && play.move !== 'melee'))
      // A spell with no damage takes hold.
      this.add({ kind: 'impact', from: at, ms: 620, at: spot, look, strong: false, soft: true });
    if (struck && !token.stiff) this.acts.push({ id: token.id, motion: 'hit', from: at });
    this.tell(target, token, at + 40, now);
  }

  /** The words for one target, and what the changes already seen on it were. */
  private tell({ outcome, amount }: PlayTarget, token: IsoToken, at: number, now: number): void {
    const { id } = token;
    const heals = outcome === 'healed';
    const by = amount === undefined ? 0 : heals ? amount : -amount;
    const told = this.told.get(id);
    const already = told !== undefined && told.until > at && told.amount === by && by !== 0;
    if (already) this.told.delete(id);
    if (by !== 0) {
      if (!this.changes.delete(id) && !already)
        this.explained.set(id, { amount: by, until: at + 1500 });
    }
    // It goes down when it is struck, not when the news came.
    const body = this.bodies.get(id);
    if (body && body.at > now) body.at = at;
    else this.struck.set(id, at);
    let gains = false;
    this.gained = this.gained.map((entry) => {
      if (entry.id !== id) return entry;
      gains = true;
      return { ...entry, at: at + 220 };
    });
    if (already || outcome === 'touched') return;
    if (outcome === 'miss') this.say(token, 'Miss', 'miss', at);
    else if (heals) this.say(token, `+${amount ?? 0}`, 'heal', at);
    else {
      if (amount !== undefined)
        this.say(token, String(amount), outcome === 'crit' ? 'crit' : 'damage', at);
      if (outcome === 'saved')
        this.say(token, 'Saved', 'saved', at + (amount === undefined ? 0 : 90));
      else if (outcome === 'failed' && amount === undefined && !gains)
        this.say(token, 'Failed', 'plain', at);
    }
  }

  private say(
    token: Pick<IsoToken, 'id' | 'cell' | 'size'>,
    text: string,
    saying: Saying,
    from: number
  ): void {
    const near = this.remarkList.filter(
      ({ spot, from: other }) => spot.id === token.id && other + REMARK_MS * 0.6 > from
    );
    const rows = new Set(near.map(({ row }) => row));
    let row = 0;
    while (rows.has(row)) row++;
    this.remarkList.push({ spot: { id: token.id, ...middle(token) }, text, saying, from, row });
  }

  // ── What is seen now ─────────────────────────────────────────────────────

  /** Before a picture is drawn: show what nobody explained, and forget what is over. */
  step(tokens: readonly IsoToken[], now: number): void {
    if (this.changes.size > 0 || this.gained.length > 0) {
      const find = (id: string) => tokens.find((token) => token.id === id);
      for (const [id, { by, at }] of this.changes) {
        if (at > now) continue;
        this.changes.delete(id);
        const token = find(id);
        if (!token) continue;
        this.told.set(id, { amount: by, until: now + TOLD_MS });
        this.say(token, by > 0 ? `+${by}` : String(-by), by > 0 ? 'heal' : 'damage', now);
        if (this.level !== 'full') continue;
        if (by < 0) this.acts.push({ id, motion: 'hit', from: now });
        else
          this.add({
            kind: 'impact',
            from: now,
            ms: 800,
            at: spotOf(token),
            look: lookOfType('healing'),
            strong: false,
            soft: true,
          });
      }
      this.gained = this.gained.filter(({ id, condition, at }) => {
        if (at > now) return true;
        const token = find(id);
        if (token) this.say(token, condition, 'condition', now);
        return false;
      });
    }
    for (const [id, at] of this.struck) if (at + 1500 < now) this.struck.delete(id);
    this.acts = this.acts.filter(({ motion, from }) => now < from + MOTIONS[motion].ms);
    this.effectList = this.effectList.filter(({ from, ms }) => now < from + ms);
    this.remarkList = this.remarkList.filter(({ from }) => now < from + REMARK_MS);
  }

  /** The tokens with the motion each is in. */
  dress(tokens: readonly IsoToken[], now: number): readonly IsoToken[] {
    return tokens.map((token) => {
      if (token.stiff) return token;
      const motion = this.motionOf(token, now);
      const act = this.actOf(token.id, now);
      const facing =
        act && act.motion !== 'hit' && !token.walk && !token.lies ? act.facing : undefined;
      if (!motion && facing === undefined) return token;
      return { ...token, motion, ...(facing === undefined ? {} : { facing }) };
    });
  }

  private actOf(id: string, now: number): Acting | null {
    let last: Acting | null = null;
    for (const act of this.acts)
      if (act.id === id && act.from <= now && (!last || act.from >= last.from)) last = act;
    return last;
  }

  private motionOf(token: IsoToken, now: number): TokenMotion | null {
    const at = (name: MotionName, ms: number): TokenMotion | null => {
      const index = frameAt(name, ms);
      if (index === null) return null;
      const each = MOTIONS[name].ms / MOTIONS[name].frames;
      return { name, index, share: (ms / each) % 1 };
    };
    const lying = (lies: Lying): TokenMotion =>
      lies === 'down'
        ? { name: 'down', index: 0, share: 0 }
        : {
            name: 'prone',
            index: this.level === 'full' ? this.breath(token.id, now, 4) : 0,
            share: 0,
          };
    const body = this.bodies.get(token.id);
    const {
      lies = null,
      before = null,
      at: since = -Infinity,
    } = body ?? { lies: token.lies ?? null };
    if (this.level !== 'full') return lies ? lying(lies) : null;
    if (since > now) {
      if (before) return lying(before);
    } else if (lies) {
      const going =
        before === null && since !== -Infinity
          ? at(lies === 'down' ? 'fall' : 'drop', now - since)
          : null;
      return going ?? lying(lies);
    } else if (before && since !== -Infinity) {
      // Up again: the way down, backwards and slower.
      const name = before === 'down' ? 'fall' : 'drop';
      const { frames, ms } = MOTIONS[name];
      const back = frames - 1 - Math.floor(((now - since) / (ms * 1.5)) * frames);
      if (back >= 0) return { name, index: back, share: 0 };
    }
    if (token.walk) {
      const { frames } = MOTIONS.walk;
      // Two squares to a round of steps, left and right.
      const steps = (token.walk.squares / 2) * frames;
      return { name: 'walk', index: Math.floor(steps) % frames, share: steps % 1 };
    }
    const act = this.actOf(token.id, now);
    if (act) return at(act.motion, now - act.from);
    return { name: 'idle', index: this.breath(token.id, now, MOTIONS.idle.frames), share: 0 };
  }

  private ticks(ms: number): number {
    return Math.floor(ms / TICK_MS);
  }

  /** Which frame of a breath: everyone begins at rest and in their own time, and ends at rest. */
  private breath(id: string, now: number, frames: number): number {
    let sum = 0;
    for (let i = 0; i < id.length; i++) sum = (Math.imul(sum, 31) + id.charCodeAt(i)) | 0;
    const each = (MOTIONS.idle.frames / frames) * 2;
    const delay = Math.floor(hash(sum) * frames);
    const at = (ms: number) => Math.floor(this.ticks(ms - this.wokeAt) / each) - delay;
    const done = Math.max(0, at(now));
    const rest = Math.max(0, at(this.stirredAt + REST_MS));
    return Math.min(done, Math.ceil(rest / frames) * frames) % frames;
  }

  /** Where in its round the water, the fire and the cloth are, in ticks; they stop with the figures. */
  beat(now: number): number {
    if (this.level !== 'full') return 0;
    const rest = this.ticks(this.stirredAt + REST_MS - this.wokeAt);
    return (
      Math.min(this.ticks(now - this.wokeAt), Math.ceil(rest / ROUND_TICKS) * ROUND_TICKS) %
      ROUND_TICKS
    );
  }

  /** Whether everything has come to rest, or is about to. */
  resting(now: number): boolean {
    return now - this.stirredAt > REST_MS;
  }

  /** Whether the next screen refresh would show something new. */
  running(now: number): boolean {
    if (this.changes.size > 0 || this.gained.length > 0) return true;
    if (this.acts.length > 0 || this.effectList.length > 0 || this.remarkList.length > 0)
      return true;
    for (const { at } of this.bodies.values()) if (at + 800 > now && at !== -Infinity) return true;
    return false;
  }

  /**
   * Milliseconds until the scene should be drawn again for breath, water and
   * the like: null when it has come to rest, or nothing in it moves.
   */
  nextTick(now: number, tokens: readonly IsoToken[], lively: boolean): number | null {
    if (this.level !== 'full' || this.hidden) return null;
    const breathes = tokens.some((token) => !token.stiff && token.lies !== 'down');
    if (!breathes && !lively) return null;
    // Everyone's last breath is over by then.
    if (now > this.stirredAt + REST_MS + ROUND_TICKS * TICK_MS * 2) return null;
    const each = lively ? TICK_MS : TICK_MS * 2;
    return each - ((now - this.wokeAt) % each) + 1;
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
