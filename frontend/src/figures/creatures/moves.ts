// ============================================
// Creatures in motion
//
// What a pose does to a body that is not a person's. The drawing of a plan is
// left as it is: its points are moved. The whole body breathes, lunges, rears
// and sinks by how high and how far forward each point is, so that feet stay
// where they stand; legs, arms, tails and wings are moved on their own by the
// plans that have them, through the helpers of Clay.
// ============================================

import type { Pt, Warp } from '../pen';
import { drive, held, TAU, through, type Pose } from '../motion';

/** How a body goes down: onto its belly, over on its side, or flat into a puddle. */
type Fall = 'slump' | 'topple' | 'sink' | 'roll';

export interface Build {
  /** How high it is carried on its legs, and how tall it is; in the plan's own units. */
  readonly hip: number;
  readonly tall: number;
  /** From its middle to its chest. */
  readonly half: number;
  readonly fall: Fall;
  /** How far it leaps at what it strikes. */
  readonly reach?: number;
  /** How much it leans with the parts of it that never rest: weed, flame, a rearing snake. */
  readonly sway?: number;
  /** Its feet do not hold it: the whole of it moves, and it bobs in the air or the water. */
  readonly floats?: number;
}

export const BUILDS: Readonly<Record<string, Build>> = {
  quadruped: { hip: 62, tall: 150, half: 60, fall: 'slump' },
  dragon: { hip: 66, tall: 200, half: 62, fall: 'slump' },
  biped: { hip: 100, tall: 200, half: 60, fall: 'slump', reach: 30 },
  bird: { hip: 56, tall: 170, half: 40, fall: 'slump' },
  stirge: { hip: 1, tall: 170, half: 40, fall: 'roll', floats: 9 },
  manta: { hip: 1, tall: 250, half: 70, fall: 'sink', floats: 8, sway: 3 },
  bug: { hip: 46, tall: 90, half: 44, fall: 'slump', reach: 24 },
  serpent: { hip: 40, tall: 150, half: 50, fall: 'sink', reach: 34, sway: 6 },
  frog: { hip: 40, tall: 110, half: 46, fall: 'slump' },
  fish: { hip: 1, tall: 120, half: 80, fall: 'roll', floats: 4 },
  seahorse: { hip: 1, tall: 200, half: 40, fall: 'roll', floats: 5 },
  tentacled: { hip: 50, tall: 190, half: 60, fall: 'sink', floats: 3 },
  ooze: { hip: 40, tall: 130, half: 70, fall: 'sink', reach: 26, sway: 3 },
  elemental: { hip: 60, tall: 240, half: 60, fall: 'sink', reach: 30, sway: 5 },
  spirit: { hip: 30, tall: 220, half: 50, fall: 'sink', reach: 30, sway: 7, floats: 4 },
  plant: { hip: 60, tall: 240, half: 60, fall: 'topple', sway: 4 },
  golem: { hip: 100, tall: 290, half: 60, fall: 'topple' },
  ape: { hip: 90, tall: 240, half: 60, fall: 'topple' },
  thing: { hip: 50, tall: 170, half: 60, fall: 'sink', reach: 24, sway: 2 },
  swarm: { hip: 1, tall: 160, half: 80, fall: 'sink', reach: 26, floats: 2 },
};

const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** Forwards on the drawing, for one unit forwards. */
export const aheadOf = (front: boolean): Pt => (front ? [0.93, 0.3] : [0.93, -0.26]);

/** How far a creature's attack has come: it draws back, then goes for its target. */
export function thrust({ act, t }: Pose): number {
  if (act === 'strike') return drive(t);
  if (act === 'shoot')
    return through(
      [
        [0, 0],
        [0.4, -0.8],
        [0.6, 0.55],
        [0.74, 0.45],
        [1, 0],
      ],
      t
    );
  return 0;
}

/** How high a creature has raised itself to cast, 0 to 1. */
export const raised = ({ act, t }: Pose): number => (act === 'cast' ? held(t, 0.42, 0.68) : 0);

/** The body's own movement, for all it is drawn with; null when it stands still. */
export function bodyWarp(
  build: Build | undefined,
  pose: Pose,
  front: boolean,
  ox: number,
  oy: number,
  k: number
): Warp | null {
  if (!build) return null;
  const { hip, tall, half, fall, reach = 22, sway = 0, floats = 0 } = build;
  const { breath, phase, step, flinch, prop } = pose;
  const lie = Math.min(1.06, pose.lie);
  const go = thrust(pose);
  const lunge = Math.max(0, go);
  const windup = Math.max(0, -go);
  const rear = raised(pose);
  const swing = Math.sin(phase * TAU);
  const [ex, ey] = aheadOf(front);
  const forward = lunge * reach - windup * reach * 0.45 - flinch * 15;
  const thrusting = lunge * reach * 0.6 - windup * 8 - flinch * 9;
  const pitch = rear * 26 + windup * 11 + flinch * 9 - lunge * 9;
  const bob =
    (step === null ? 0 : Math.abs(Math.sin(step * TAU)) * 3.2) +
    floats * swing * (step === null ? 0.7 : 1);
  const alive = lie > 0 ? prop : 1;
  const sag = lie * (floats > 5 ? 0 : hip * 0.62);
  const flat = fall === 'sink' ? lie * (0.66 - prop * 0.3) : 0;
  return (x, y) => {
    const h = (oy - y) / k;
    const a = (x - ox) / k;
    const w = floats ? 1 : clamp(h / hip);
    const up = Math.max(0, h) / tall;
    const u = clamp(a / half);
    const push = forward * w + thrusting * u * u * w;
    let nx = a + push * ex + a * breath * 0.009 * w;
    let nh = h - push * ey + breath * 2 * w * (0.4 + up) + bob * w + pitch * u * w;
    // What is behind the middle goes down a little as the front comes up.
    nh -= rear * 7 * clamp(-a / half) * w;
    const bend = (sway * swing * alive - (step === null ? 0 : sway * 1.4)) * up * up;
    nx += bend * 2 + forward * 0.35 * up * up * ex;
    if (lie > 0) {
      if (fall === 'slump') {
        nh -= sag * w;
        // A dead head lies on the ground, a wary one is held up.
        nh -= (1 - prop) * lie * Math.min(tall * 0.17, Math.max(0, nh - 6)) * u;
        nx += (1 - prop) * lie * 12 * u;
      } else if (fall === 'roll') {
        const high = floats > 5 ? 112 : 66;
        const angle = -0.62 * lie * (1 - prop);
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const [da, dh] = [nx, high - nh];
        nx = da * c - dh * s;
        nh = high - (da * s + dh * c) - lie * (floats > 5 ? 76 : 16);
      } else if (flat > 0) {
        nh *= 1 - flat;
        nx *= 1 + flat * 0.34;
      }
    }
    return [ox + nx * k, oy - nh * k];
  };
}

/**
 * One leg in its stride. `at` is where in the walk this leg is, 0 to 1; the
 * foot at `gy` on the drawing moves and the hip, `hip` pixels above it, does not.
 */
export function legWarp(
  pose: Pose,
  at: number,
  gy: number,
  hip: number,
  front: boolean,
  stride: number,
  fore = 0
): Warp | null {
  const { step, act, t, flinch, lie, prop } = pose;
  let along = 0;
  let lift = 0;
  if (step !== null) {
    const p = (step + at) * TAU;
    along = Math.sin(p) * stride;
    lift = Math.max(0, Math.cos(p)) * stride * 0.62;
  }
  if (act === 'strike') along += Math.max(0, drive(t)) * stride * 0.7 * fore;
  if (act === 'cast' && fore > 0) lift += raised(pose) * stride * 0.9;
  if (flinch) along -= flinch * stride * 0.3;
  // Down on its belly the legs go out from under it.
  if (lie > 0) along += lie * stride * (1.1 - prop * 0.4) * (fore || 1);
  if (!along && !lift) return null;
  const [ex, ey] = aheadOf(front);
  return (x, y) => {
    const w = clamp(1 - (gy - y) / hip);
    return [x + along * w * ex, y + along * w * ey * 0.8 - lift * w];
  };
}

/** How an arm at a creature's side is turned: back and up, then forwards and down. */
export function armTurn(pose: Pose, near: boolean): number {
  const { act, t, step, flinch, lie, breath, prop } = pose;
  let angle = breath * 0.015 * (near ? 1 : -1);
  if (act === 'strike' && near)
    angle += through(
      [
        [0, 0],
        [0.28, 2.1],
        [0.42, 0.9],
        [0.5, -1.05],
        [0.64, -0.85],
        [1, 0],
      ],
      t
    );
  else if (act === 'strike') angle += Math.max(0, -drive(t)) * 0.3 - Math.max(0, drive(t)) * -0.25;
  if (act === 'shoot' && near)
    angle += through(
      [
        [0, 0],
        [0.42, 2.3],
        [0.6, -1.2],
        [0.74, -0.9],
        [1, 0],
      ],
      t
    );
  if (act === 'cast') angle += held(t, 0.42, 0.68) * (near ? 2.05 : -2.05);
  if (step !== null) angle += Math.sin(step * TAU) * 0.26;
  angle += flinch * (near ? 0.4 : -0.4);
  if (lie > 0) angle += Math.min(1, lie) * (near ? 0.5 : -0.5) * (1 - prop * 0.4);
  return angle;
}

/** How far wings are beaten: hardly at rest, fully in the air. */
export function beatOf(pose: Pose, flying: boolean): number {
  const { phase, act, t, lie, step, flinch, prop } = pose;
  if (lie > 0) return -0.85 * Math.min(1, lie) * (1 - prop * 0.35);
  const wave = Math.cos(phase * TAU * (flying && step === null ? 2 : 1));
  const flap = flying ? wave : step !== null ? wave * 0.16 : wave * 0.07;
  const lift = act === 'cast' ? held(t, 0.42, 0.68) * 0.9 : act ? -thrust(pose) * 0.7 : 0;
  return Math.max(-1.1, Math.min(1.1, flap + lift + flinch * 0.7));
}

/**
 * How the whole drawing is turned as the body goes over, about its feet, in
 * pixels of its own space: null when it stays upright.
 */
export function fallen(
  build: Build,
  lie: number,
  prop: number,
  k: number,
  front: boolean
): { angle: number; dx: number; dy: number; squash: number } | null {
  if (lie <= 0) return null;
  const { fall, tall } = build;
  const down = Math.min(1, lie);
  // On its back when its face is seen, and on its face when its back is.
  const way = front ? 1 : -1;
  if (fall === 'topple') {
    const angle = -(1.12 - prop * 0.34) * lie * way;
    const squash = 1 - 0.14 * down;
    const half = tall * k * 0.42 * down * squash;
    return { angle, dx: Math.sin(-angle) * half, dy: Math.cos(angle) * half * 0.86, squash };
  }
  if (fall === 'slump') return { angle: -0.1 * way * lie * (1 - prop), dx: 0, dy: 0, squash: 1 };
  return null;
}
