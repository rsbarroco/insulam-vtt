// ============================================
// What a blow, a shot and a spell look like
//
// Every effect is a few small shapes ("motes") that grow, drift and fade by
// the time alone: nothing is stored between frames, so an effect can be drawn
// at any moment of itself, dropped, or overtaken. Each damage type has its own
// mote and colours: flames rise, ice breaks, acid drips, thunder is rings.
//
// Light comes up once and fades: no effect flickers, so none flashes by
// itself, and motes.ts' caller keeps how many may be bright at a time
// (sceneMotion.ts).
//
// Pure: a context in, paths out. Sizes are in squares of the board.
// ============================================

import type { Point } from './projection';
import { clear, hash } from './artColour';

type Ctx = CanvasRenderingContext2D;

type Mote =
  | 'flame'
  | 'shard'
  | 'zigzag'
  | 'ring'
  | 'drop'
  | 'puff'
  | 'wisp'
  | 'ray'
  | 'facet'
  | 'ripple'
  | 'chip'
  | 'spark'
  | 'leaf';

export interface EffectLook {
  readonly mote: Mote;
  /** From the brightest to the darkest. */
  readonly colours: readonly [string, string, string];
  /** Which way motes go, in squares over their life: up is above 0. */
  readonly rise: number;
}

const LOOKS: Readonly<Record<string, EffectLook>> = {
  fire: { mote: 'flame', colours: ['#fff0b0', '#ffab3a', '#e2502a'], rise: 0.75 },
  cold: { mote: 'shard', colours: ['#f4fdff', '#a5e4f7', '#4b9ccb'], rise: 0.25 },
  lightning: { mote: 'zigzag', colours: ['#ffffff', '#bfe0ff', '#5b7cf2'], rise: 0.1 },
  thunder: { mote: 'ring', colours: ['#f3efff', '#bdb0e6', '#7468b5'], rise: 0 },
  acid: { mote: 'drop', colours: ['#f2ffab', '#b4dd3c', '#62991f'], rise: -0.25 },
  poison: { mote: 'puff', colours: ['#dcefa6', '#8cbf55', '#4b7d40'], rise: 0.4 },
  necrotic: { mote: 'wisp', colours: ['#c9b6da', '#6c4889', '#2c1b3d'], rise: 0.55 },
  radiant: { mote: 'ray', colours: ['#fffdf0', '#ffe58f', '#efb344'], rise: 0.3 },
  force: { mote: 'facet', colours: ['#f5eeff', '#b792ff', '#7343dd'], rise: 0.15 },
  psychic: { mote: 'ripple', colours: ['#ffe6f6', '#ff93d1', '#b63b9b'], rise: 0.1 },
  bludgeoning: { mote: 'chip', colours: ['#fff6e2', '#e0c9a2', '#8d7355'], rise: 0.1 },
  piercing: { mote: 'chip', colours: ['#ffffff', '#dfe3ea', '#8b93a1'], rise: 0.05 },
  slashing: { mote: 'chip', colours: ['#ffffff', '#e6e8ee', '#8b93a1'], rise: 0.05 },
  healing: { mote: 'spark', colours: ['#f0fff2', '#93e8a8', '#3daa68'], rise: 0.9 },
  nature: { mote: 'leaf', colours: ['#dff0a4', '#8dbb55', '#4a7a3c'], rise: 0.3 },
  mist: { mote: 'puff', colours: ['#ffffff', '#d9dde8', '#9aa2b8'], rise: 0.15 },
};

const PHYSICAL = new Set(['bludgeoning', 'piercing', 'slashing']);

/** How a damage type looks; magic with none of its own is force. */
export const lookOfType = (type: string | undefined): EffectLook =>
  (type && LOOKS[type]) || LOOKS.force;

/** The type an effect is drawn by: the first that is not a plain weapon's, so a flaming sword shows its flame. */
export const leadingType = (types: readonly string[]): string | undefined =>
  types.find((type) => !PHYSICAL.has(type)) ?? types[0];

export const isPhysical = (type: string | undefined): boolean =>
  type === undefined || PHYSICAL.has(type);

/** What fills a spell's lasting area, by its name. */
export function lookOfZone(spell: string): EffectLook {
  const name = spell.toLowerCase();
  const found = (
    [
      [/fire|incendiary|flam/, 'fire'],
      [/ice|sleet|frost|snow/, 'cold'],
      [/cloudkill|stinking|insect/, 'poison'],
      [/thorn|spike|entangl|web|plant/, 'nature'],
      [/moonbeam|guardian|dawn|sun|day/, 'radiant'],
      [/darkness|tentacle/, 'necrotic'],
      [/fog|silence|grease|stone|wind/, 'mist'],
      [/blade/, 'slashing'],
    ] as const
  ).find(([words]) => words.test(name));
  return LOOKS[found?.[1] ?? 'force'];
}

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Up fast and down slowly, 0 at both ends. */
const swell = (t: number): number => (t <= 0 || t >= 1 ? 0 : Math.min(1, t * 5) * (1 - t) ** 0.8);

/** One mote, `size` pixels across, in the middle of its life at t = 0.5. */
function drawMote(
  ctx: Ctx,
  look: EffectLook,
  x: number,
  y: number,
  size: number,
  t: number,
  seed: number
): void {
  const alpha = swell(t);
  if (alpha <= 0.02 || size <= 0.4) return;
  const [bright, middle, dark] = look.colours;
  const turn = hash(seed, 7) * TAU;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= alpha;
  ctx.lineCap = ctx.lineJoin = 'round';
  switch (look.mote) {
    case 'flame': {
      const lean = Math.sin(t * 7 + turn) * 0.16;
      const tongue = (k: number, colour: string) => {
        const w = size * 0.42 * k;
        const h = size * 1.15 * k;
        ctx.beginPath();
        ctx.moveTo(lean * size, -h);
        ctx.bezierCurveTo(w * 0.4, -h * 0.6, w * 1.2, -h * 0.35, w * 0.7, 0);
        ctx.quadraticCurveTo(0, w * 0.55, -w * 0.7, 0);
        ctx.bezierCurveTo(-w * 1.2, -h * 0.35, -w * 0.2, -h * 0.5, lean * size, -h);
        ctx.fillStyle = colour;
        ctx.fill();
      };
      tongue(1, t > 0.62 ? dark : middle);
      if (t < 0.7) tongue(0.55, bright);
      break;
    }
    case 'shard': {
      ctx.rotate((hash(seed, 3) - 0.5) * 1.1);
      const w = size * 0.22;
      const h = size * 0.62;
      const half = (side: number, colour: string) => {
        ctx.beginPath();
        ctx.moveTo(0, -h);
        ctx.lineTo(w * side, -h * 0.15);
        ctx.lineTo(0, h * 0.7);
        ctx.closePath();
        ctx.fillStyle = colour;
        ctx.fill();
      };
      half(-1, bright);
      half(1, middle);
      ctx.strokeStyle = clear(dark, 0.7);
      ctx.lineWidth = size * 0.04;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(w, -h * 0.15);
      ctx.lineTo(0, h * 0.7);
      ctx.lineTo(-w, -h * 0.15);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'zigzag': {
      const far = { x: Math.cos(turn) * size * 0.8, y: Math.sin(turn) * size * 0.55 };
      strikeLine(ctx, { x: 0, y: 0 }, far, size * 0.1, look, seed);
      break;
    }
    case 'ring':
    case 'ripple': {
      const r = size * lerp(0.2, 0.85, t);
      ctx.lineWidth = size * 0.12 * (1 - t * 0.6);
      ctx.strokeStyle = look.mote === 'ring' ? middle : dark;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.55, 0, 0, TAU);
      ctx.stroke();
      ctx.lineWidth *= 0.45;
      ctx.strokeStyle = bright;
      ctx.beginPath();
      if (look.mote === 'ring') ctx.ellipse(0, 0, r * 0.94, r * 0.51, 0, Math.PI, TAU);
      else {
        // A soft wave round the ring, for a mind and not for a drum.
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * TAU;
          const k = r * (0.72 + Math.sin(a * 6 + turn + t * 5) * 0.07);
          ctx.lineTo(Math.cos(a) * k, Math.sin(a) * k * 0.55);
        }
        ctx.closePath();
      }
      ctx.stroke();
      break;
    }
    case 'drop': {
      const r = size * 0.24;
      ctx.beginPath();
      ctx.moveTo(0, -r * 2);
      ctx.bezierCurveTo(r * 0.3, -r, r, -r * 0.5, r, r * 0.1);
      ctx.arc(0, r * 0.1, r, 0, Math.PI);
      ctx.bezierCurveTo(-r, -r * 0.5, -r * 0.3, -r, 0, -r * 2);
      ctx.fillStyle = middle;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = size * 0.05;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 0.3, -r * 0.1, r * 0.3, 0, TAU);
      ctx.fillStyle = bright;
      ctx.fill();
      break;
    }
    case 'puff': {
      const r = size * lerp(0.28, 0.5, t);
      ctx.globalAlpha *= 0.6;
      for (const [dx, dy, k, colour] of [
        [0.25, 0.12, 0.8, dark],
        [-0.3, 0.05, 0.75, middle],
        [0.02, -0.18, 0.95, middle],
        [-0.12, -0.26, 0.5, bright],
      ] as const) {
        ctx.beginPath();
        ctx.arc(dx * size * 0.6, dy * size * 0.6, r * k * 0.7, 0, TAU);
        ctx.fillStyle = colour;
        ctx.fill();
      }
      break;
    }
    case 'wisp': {
      const w = Math.sin(t * 5 + turn) * size * 0.3;
      const line = (width: number, colour: string) => {
        ctx.beginPath();
        ctx.moveTo(-w * 0.6, size * 0.4);
        ctx.bezierCurveTo(w, size * 0.15, -w, -size * 0.2, w * 0.8, -size * 0.6);
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
      };
      line(size * 0.24, dark);
      line(size * 0.12, middle);
      line(size * 0.04, bright);
      break;
    }
    case 'ray': {
      const h = size * lerp(0.6, 1.25, Math.min(1, t * 2));
      const w = size * 0.13 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.moveTo(-w, 0);
      ctx.lineTo(-w * 0.35, -h);
      ctx.lineTo(w * 0.35, -h);
      ctx.lineTo(w, 0);
      ctx.quadraticCurveTo(0, w * 0.9, -w, 0);
      ctx.fillStyle = clear(middle, 0.75);
      ctx.fill();
      ctx.fillStyle = bright;
      ctx.fillRect(-w * 0.28, -h, w * 0.56, h);
      break;
    }
    case 'facet': {
      ctx.rotate(turn + t * 1.2);
      const r = size * 0.36;
      ctx.beginPath();
      for (let i = 0; i < 6; i++)
        ctx.lineTo(Math.cos((i / 6) * TAU) * r, Math.sin((i / 6) * TAU) * r);
      ctx.closePath();
      ctx.fillStyle = clear(middle, 0.35);
      ctx.fill();
      ctx.lineWidth = size * 0.07;
      ctx.strokeStyle = t < 0.4 ? bright : dark;
      ctx.stroke();
      break;
    }
    case 'chip': {
      ctx.rotate(turn);
      ctx.beginPath();
      ctx.moveTo(-size * 0.22, 0);
      ctx.lineTo(size * 0.02, -size * 0.07);
      ctx.lineTo(size * 0.26, 0);
      ctx.lineTo(size * 0.02, size * 0.07);
      ctx.closePath();
      ctx.fillStyle = bright;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = size * 0.035;
      ctx.stroke();
      break;
    }
    case 'spark': {
      const r = size * 0.32;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const k = i % 2 === 0 ? r : r * 0.28;
        ctx.lineTo(Math.cos((i / 8) * TAU) * k, Math.sin((i / 8) * TAU) * k);
      }
      ctx.closePath();
      ctx.fillStyle = middle;
      ctx.strokeStyle = clear(dark, 0.8);
      ctx.lineWidth = size * 0.04;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.26, 0, TAU);
      ctx.fillStyle = bright;
      ctx.fill();
      break;
    }
    case 'leaf': {
      ctx.rotate(turn + Math.sin(t * 4) * 0.4);
      ctx.beginPath();
      ctx.moveTo(-size * 0.26, 0);
      ctx.quadraticCurveTo(0, -size * 0.2, size * 0.28, 0);
      ctx.quadraticCurveTo(0, size * 0.2, -size * 0.26, 0);
      ctx.fillStyle = middle;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = size * 0.04;
      ctx.beginPath();
      ctx.moveTo(-size * 0.26, 0);
      ctx.lineTo(size * 0.24, 0);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/** A jagged line, bright inside. It holds its shape while it is there: one that jumped about would flicker. */
function strikeLine(
  ctx: Ctx,
  from: Point,
  to: Point,
  width: number,
  look: EffectLook,
  seed: number
): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1) return;
  const nx = -(to.y - from.y) / length;
  const ny = (to.x - from.x) / length;
  const bends = Math.max(3, Math.min(12, Math.round(length / (width * 5))));
  const points = [from];
  for (let i = 1; i < bends; i++) {
    const off = (hash(seed, i) - 0.5) * width * 5;
    points.push({
      x: lerp(from.x, to.x, i / bends) + nx * off,
      y: lerp(from.y, to.y, i / bends) + ny * off,
    });
  }
  points.push(to);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [k, colour] of [
    [2.4, clear(look.colours[2], 0.5)],
    [1.2, look.colours[1]],
    [0.5, look.colours[0]],
  ] as const) {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.lineWidth = width * k;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
}

function glow(ctx: Ctx, at: Point, radius: number, colour: string, alpha: number): void {
  if (alpha <= 0.01 || radius <= 0) return;
  const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, radius);
  g.addColorStop(0, clear(colour, alpha));
  g.addColorStop(1, clear(colour, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, TAU);
  ctx.fill();
}

/**
 * Motes thrown out from a point as something strikes there. `unit` is a
 * square in pixels and `strong` a critical hit.
 */
export function drawImpact(
  ctx: Ctx,
  look: EffectLook,
  at: Point,
  unit: number,
  t: number,
  seed: number,
  { strong = false, soft = false }: { strong?: boolean; soft?: boolean } = {}
): void {
  if (t <= 0 || t >= 1) return;
  const reach = unit * (strong ? 0.85 : 0.55);
  if (!soft) glow(ctx, at, reach * 1.25, look.colours[1], 0.42 * swell(t));
  const rings = look.mote === 'ring' || look.mote === 'ripple';
  if (rings) {
    for (let i = 0; i < 3; i++)
      drawMote(ctx, look, at.x, at.y, unit * (strong ? 1.5 : 1.15), t * 1.25 - i * 0.14, seed + i);
    return;
  }
  const count = strong ? 14 : 8;
  for (let i = 0; i < count; i++) {
    const angle = ((i + hash(seed, i) * 0.7) / count) * TAU;
    const far = reach * (0.35 + hash(seed, i, 2) * 0.75) * (1 - (1 - t) ** 2.4);
    drawMote(
      ctx,
      look,
      at.x + Math.cos(angle) * far,
      at.y + Math.sin(angle) * far * 0.8 - look.rise * unit * 0.6 * t,
      unit * (0.3 + hash(seed, i, 3) * 0.22),
      Math.min(0.999, t + hash(seed, i, 4) * 0.12),
      seed + i
    );
  }
}

/** The mark a melee blow leaves in the air: a sweep for an edge, a thrust for a point, a burst for a club. */
export function drawBlow(
  ctx: Ctx,
  type: string | undefined,
  at: Point,
  /** Which way the blow goes, in radians on the screen; null when nobody is seen to strike it. */
  heading: number | null,
  unit: number,
  t: number,
  seed: number,
  strong: boolean
): void {
  if (t <= 0 || t >= 1) return;
  const size = unit * (strong ? 0.95 : 0.7);
  const fade = (1 - t) ** 0.7;
  if (heading !== null && type !== 'bludgeoning') {
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(heading);
    ctx.globalAlpha *= fade;
    if (Math.cos(heading) < 0) ctx.scale(1, -1);
    if (type === 'piercing') {
      const tip = lerp(-size * 0.4, size * 0.75, Math.min(1, t * 2.5));
      const tail = lerp(-size * 1.1, size * 0.45, Math.min(1, t * 1.4));
      ctx.beginPath();
      ctx.moveTo(tail, 0);
      ctx.quadraticCurveTo(lerp(tail, tip, 0.6), -size * 0.1, tip, 0);
      ctx.quadraticCurveTo(lerp(tail, tip, 0.6), size * 0.1, tail, 0);
    } else {
      // A crescent that sweeps downwards.
      const from = -1.9 + t * 0.9;
      const to = lerp(-1.6, 1.15, Math.min(1, t * 2.6));
      ctx.beginPath();
      ctx.ellipse(-size * 0.35, 0, size, size * 0.8, 0, from, to);
      ctx.ellipse(-size * 0.52, size * 0.02, size, size * 0.72, 0, to, from, true);
      ctx.closePath();
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.lineWidth = unit * 0.02;
    ctx.strokeStyle = 'rgba(70, 76, 94, 0.55)';
    ctx.stroke();
    ctx.restore();
  }
  drawImpact(ctx, lookOfType(type ?? 'bludgeoning'), at, unit * 0.8, t, seed, {
    strong,
    soft: true,
  });
}

export type Missile = 'arrow' | 'bolt' | 'stone' | 'thrown' | 'magic' | 'beam';

/** Something on its way from one point to another, `t` of the way there. */
export function drawMissile(
  ctx: Ctx,
  kind: Missile,
  look: EffectLook,
  from: Point,
  to: Point,
  unit: number,
  t: number,
  seed: number
): void {
  if (t <= 0 || t > 1) return;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (kind === 'beam') {
    // There at once, and then thinner and thinner.
    ctx.save();
    const alpha = 1 - t ** 2;
    ctx.globalAlpha *= alpha;
    if (look.mote === 'zigzag')
      strikeLine(ctx, from, to, unit * 0.075 * (1.2 - t * 0.6), look, seed);
    else {
      ctx.lineCap = 'round';
      for (const [k, colour] of [
        [0.3, clear(look.colours[2], 0.35)],
        [0.16, clear(look.colours[1], 0.85)],
        [0.06, look.colours[0]],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.lineWidth = unit * k * (1.15 - t);
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }
  // Things with weight go in an arc; magic goes straight.
  const arc = kind === 'magic' ? 0 : Math.min(unit * 0.9, length * (kind === 'bolt' ? 0.05 : 0.14));
  const at = (s: number): Point => ({
    x: lerp(from.x, to.x, s),
    y: lerp(from.y, to.y, s) - Math.sin(Math.PI * s) * arc,
  });
  const here = at(t);
  const before = at(Math.max(0, t - 0.04));
  const heading = Math.atan2(here.y - before.y, here.x - before.x);
  if (kind === 'magic') {
    glow(ctx, here, unit * 0.42, look.colours[1], 0.6);
    for (let i = 5; i >= 1; i--) {
      const trail = at(Math.max(0, t - (i * unit * 0.13) / Math.max(1, length)));
      drawMote(
        ctx,
        look,
        trail.x + (hash(seed, i) - 0.5) * unit * 0.16,
        trail.y + (hash(seed, i, 1) - 0.5) * unit * 0.16,
        unit * (0.34 - i * 0.035),
        0.25 + i * 0.12,
        seed + i
      );
    }
    ctx.beginPath();
    ctx.arc(here.x, here.y, unit * 0.13, 0, TAU);
    ctx.fillStyle = look.colours[1];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(here.x, here.y, unit * 0.075, 0, TAU);
    ctx.fillStyle = look.colours[0];
    ctx.fill();
    return;
  }
  ctx.save();
  ctx.translate(here.x, here.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'stone') {
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.13, unit * 0.11, heading, 0, TAU);
    ctx.fillStyle = '#a59f97';
    ctx.fill();
    ctx.lineWidth = unit * 0.025;
    ctx.strokeStyle = '#4b4650';
    ctx.stroke();
    ctx.restore();
    return;
  }
  // A thrown blade turns over once on its way.
  ctx.rotate(heading + (kind === 'thrown' ? t * TAU : 0));
  const long = unit * (kind === 'arrow' ? 0.52 : 0.36);
  ctx.beginPath();
  ctx.moveTo(-long * 0.5, 0);
  ctx.lineTo(long * 0.4, 0);
  ctx.lineWidth = unit * 0.075;
  ctx.strokeStyle = '#3c2b2a';
  ctx.stroke();
  ctx.lineWidth = unit * 0.04;
  ctx.strokeStyle = '#a9794b';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(long * 0.62, 0);
  ctx.lineTo(long * 0.32, -unit * 0.06);
  ctx.lineTo(long * 0.38, 0);
  ctx.lineTo(long * 0.32, unit * 0.06);
  ctx.closePath();
  ctx.fillStyle = '#e4e7ee';
  ctx.fill();
  ctx.lineWidth = unit * 0.02;
  ctx.strokeStyle = '#3f4452';
  ctx.stroke();
  if (kind !== 'thrown') {
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(-long * 0.28, 0);
      ctx.lineTo(-long * 0.44, side * unit * 0.07);
      ctx.lineTo(-long * 0.6, side * unit * 0.07);
      ctx.lineTo(-long * 0.5, 0);
    }
    ctx.fillStyle = '#efe6d2';
    ctx.fill();
  }
  ctx.restore();
}

/** Something brewing in the hands of whoever casts. */
export function drawGathering(
  ctx: Ctx,
  look: EffectLook,
  at: Point,
  unit: number,
  t: number,
  seed: number
): void {
  if (t <= 0 || t >= 1) return;
  glow(ctx, at, unit * 0.34 * t, look.colours[1], 0.5 * t);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * TAU + t * 3 + hash(seed, i);
    const far = unit * 0.42 * (1 - t);
    drawMote(
      ctx,
      look,
      at.x + Math.cos(angle) * far,
      at.y + Math.sin(angle) * far * 0.6,
      unit * 0.2,
      0.2 + t * 0.4,
      seed + i
    );
  }
}

/** What an area does to one square as it passes, from the light on the ground to what stands on it. */
export function drawAreaCell(
  ctx: Ctx,
  look: EffectLook,
  diamond: { top: Point; right: Point; bottom: Point; left: Point },
  unit: number,
  t: number,
  seed: number,
  /** A wall stands: its motes are taller. */
  tall: boolean,
  soft: boolean
): void {
  if (t <= 0 || t >= 1) return;
  const { top, right, bottom, left } = diamond;
  const light = swell(t);
  ctx.beginPath();
  for (const p of [top, right, bottom, left]) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fillStyle = clear(look.colours[1], light * (soft ? 0.25 : 0.42));
  ctx.fill();
  const count = tall ? 4 : 3;
  for (let i = 0; i < count; i++) {
    const a = 0.15 + hash(seed, i) * 0.7;
    const b = 0.15 + hash(seed, i, 1) * 0.7;
    const x = left.x + (top.x - left.x) * a + (bottom.x - left.x) * b;
    const y = left.y + (top.y - left.y) * a + (bottom.y - left.y) * b;
    const own = t * 1.25 - hash(seed, i, 2) * 0.25;
    drawMote(
      ctx,
      look,
      x,
      y - look.rise * unit * own * (tall ? 1.1 : 0.45) - (tall ? (i / count) * unit * 0.7 : 0),
      unit * (look.mote === 'puff' ? 0.62 : 0.5),
      own,
      seed + i
    );
  }
}

/** The quiet of a spell that stays: now and then a mote drifts up from one of its squares. */
export function drawZoneCell(
  ctx: Ctx,
  look: EffectLook,
  diamond: { top: Point; right: Point; bottom: Point; left: Point },
  unit: number,
  /** How far through its round the scene is, 0 to 1. */
  beat: number,
  seed: number,
  /** A wall that burns: every square of it, and higher. */
  wall = false
): void {
  if (wall) {
    for (let i = 0; i < 3; i++) {
      const t = (beat * 2 + hash(seed, 12, i)) % 1;
      const along = 0.22 + i * 0.28;
      const y = (diamond.top.y + diamond.bottom.y) / 2 + (i % 2 ? 0.12 : -0.08) * unit;
      const x = diamond.left.x + (diamond.right.x - diamond.left.x) * along;
      drawMote(
        ctx,
        look,
        x,
        y - look.rise * unit * 0.35 * t,
        unit * 0.62,
        0.15 + t * 0.7,
        seed + i
      );
    }
    return;
  }
  if (hash(seed, 11) > 0.6) return;
  const t = (beat + hash(seed, 12)) % 1;
  const across = 0.25 + hash(seed, 13) * 0.5;
  const x = diamond.left.x + (diamond.right.x - diamond.left.x) * across;
  const y = (diamond.top.y + diamond.bottom.y) / 2;
  ctx.save();
  ctx.globalAlpha *= 0.62;
  drawMote(ctx, look, x, y - look.rise * unit * 0.6 * t, unit * 0.36, t, seed);
  ctx.restore();
}

/** Light on water: a short line that comes and goes and drifts with the stream. */
export function drawGlint(
  ctx: Ctx,
  diamond: { top: Point; right: Point; bottom: Point; left: Point },
  unit: number,
  beat: number,
  seed: number,
  lava: boolean
): void {
  const { top, right, bottom, left } = diamond;
  for (let i = 0; i < 2; i++) {
    const t = (beat + hash(seed, i)) % 1;
    const a = 0.25 + hash(seed, i, 1) * 0.5;
    const b = 0.2 + hash(seed, i, 2) * 0.45 + t * 0.15;
    const x = left.x + (top.x - left.x) * a + (bottom.x - left.x) * b;
    const y = left.y + (top.y - left.y) * a + (bottom.y - left.y) * b;
    const alpha = Math.sin(Math.PI * t) * (lava ? 0.6 : 0.5);
    const w = Math.min(unit * 0.17, (right.x - left.x) * 0.2);
    ctx.strokeStyle = lava ? `rgba(255, 226, 130, ${alpha})` : `rgba(236, 252, 255, ${alpha})`;
    ctx.lineWidth = unit * 0.032;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x - w * 0.4, y - unit * 0.05, x, y);
    ctx.quadraticCurveTo(x + w * 0.4, y + unit * 0.05, x + w, y);
    ctx.stroke();
  }
}
