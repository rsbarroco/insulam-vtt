// ============================================
// The motions of a figure, as frames
//
// A motion is a few numbers that change with time: how far through a step the
// legs are, how far an attack has come, how flat the body lies. A frame is
// those numbers at one moment. Every body draws itself from them in its own
// way (parts/posing.ts for people, creatures/moves.ts for the rest), so the
// same motion suits a knight, a spider and a slime, and a frame can be drawn
// once and kept.
//
// Pure: no canvas, no clock.
// ============================================

export type Act = 'strike' | 'shoot' | 'cast';

export interface Pose {
  /** Breath: 1 in, -1 out. */
  readonly breath: number;
  /** Where in their round the parts that never rest are (wings, tails, flames, cloth), 0 to 1. */
  readonly phase: number;
  /** Where in its stride a walking body is, 0 to 1; null while it stands. */
  readonly step: number | null;
  readonly act: Act | null;
  /** How far the act has come, 0 to 1. */
  readonly t: number;
  /** Knocked back by a blow, 0 to 1. */
  readonly flinch: number;
  /** 0 standing, 1 lying on the ground. */
  readonly lie: number;
  /** While it lies: 0 limp, 1 up on an elbow. */
  readonly prop: number;
}

export const STILL: Pose = {
  breath: 0,
  phase: 0,
  step: null,
  act: null,
  t: 0,
  flinch: 0,
  lie: 0,
  prop: 0,
};

export type MotionName = 'idle' | 'walk' | Act | 'hit' | 'fall' | 'down' | 'drop' | 'prone';

interface Motion {
  readonly frames: number;
  /** How long it takes once through. */
  readonly ms: number;
  readonly loops: boolean;
  readonly pose: (index: number, frames: number) => Partial<Pose>;
}

const ease = (t: number): number => t * t * (3 - 2 * t);

/** Down to the ground, faster and faster, with a small bounce at the end. */
const FALLING = [0.12, 0.36, 0.72, 1.05, 1] as const;

const act = (name: Act, times: readonly number[], ms: number): Motion => ({
  frames: times.length,
  ms,
  loops: false,
  pose: (i) => ({ act: name, t: times[i], phase: 0.25 }),
});

/** When, as a share of the whole, a blow lands, a shot leaves the hand and a spell is let go. */
export const LANDS_AT: Readonly<Record<Act, number>> = { strike: 0.5, shoot: 0.6, cast: 0.5 };

export const MOTIONS: Readonly<Record<MotionName, Motion>> = {
  idle: {
    frames: 8,
    ms: 2400,
    loops: true,
    pose: (i, n) => ({ breath: Math.sin((i / n) * Math.PI * 2), phase: i / n }),
  },
  walk: {
    frames: 8,
    ms: 560,
    loops: true,
    pose: (i, n) => ({ step: i / n, phase: i / n }),
  },
  // More of the frames go to the blow itself than to getting ready for it.
  strike: act('strike', [0.14, 0.28, 0.42, 0.5, 0.6, 0.74, 0.9], 560),
  shoot: act('shoot', [0.14, 0.3, 0.45, 0.58, 0.64, 0.8, 0.92], 640),
  cast: act('cast', [0.14, 0.3, 0.44, 0.54, 0.68, 0.86], 640),
  hit: { frames: 3, ms: 300, loops: false, pose: (i) => ({ flinch: [0.7, 1, 0.45][i] }) },
  fall: { frames: 5, ms: 420, loops: false, pose: (i) => ({ lie: FALLING[i] }) },
  down: { frames: 1, ms: 1000, loops: true, pose: () => ({ lie: 1 }) },
  drop: {
    frames: 4,
    ms: 340,
    loops: false,
    pose: (i) => ({ lie: ease((i + 1) / 4), prop: (i + 1) / 4 }),
  },
  // Prone and alive: it breathes, slowly, where it lies.
  prone: {
    frames: 4,
    ms: 2400,
    loops: true,
    pose: (i, n) => ({ lie: 1, prop: 1, breath: Math.sin((i / n) * Math.PI * 2), phase: i / n }),
  },
};

const poses = new Map<string, Pose>();

/** The pose of one frame of a motion; the same object each time it is asked for. */
export function poseOf(motion: MotionName, index: number): Pose {
  const { frames, loops, pose } = MOTIONS[motion];
  const at = loops
    ? ((index % frames) + frames) % frames
    : Math.max(0, Math.min(frames - 1, index));
  const key = `${motion}${at}`;
  let kept = poses.get(key);
  if (!kept) {
    kept = { ...STILL, ...pose(at, frames) };
    poses.set(key, kept);
  }
  return kept;
}

/** Which frame of a motion shows this long after it began; past its end, one that does not loop is null. */
export function frameAt(motion: MotionName, ms: number): number | null {
  const { frames, ms: whole, loops } = MOTIONS[motion];
  const index = Math.floor((ms / whole) * frames);
  if (loops) return ((index % frames) + frames) % frames;
  return index >= frames ? null : Math.max(0, index);
}

// ── Reading a pose ──────────────────────────────────────────────────────────

/**
 * A value led through marks of time: `keys` are [when, value], in order, and
 * it eases from each to the next.
 */
export function through(
  keys: ReadonlyArray<readonly [at: number, value: number]>,
  t: number
): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [at, value] = keys[i];
    if (t > at) continue;
    const [from, before] = keys[i - 1];
    return before + (value - before) * ease((t - from) / (at - from));
  }
  return keys[keys.length - 1][1];
}

/** How far a blow is drawn back (below 0) or driven home (up to 1). */
export const drive = (t: number): number =>
  through(
    [
      [0, 0],
      [0.28, -1],
      [0.5, 1],
      [0.66, 0.85],
      [1, 0],
    ],
    t
  );

/** From 0 up to 1 and down again, held between two times. */
export const held = (t: number, up: number, down: number): number =>
  through(
    [
      [0, 0],
      [up, 1],
      [down, 1],
      [1, 0],
    ],
    t
  );

export const TAU = Math.PI * 2;
