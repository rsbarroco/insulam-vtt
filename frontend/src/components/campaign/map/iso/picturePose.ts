// ============================================
// The motions of a picture
//
// An uploaded picture and a round marker have no arms or legs to move, so
// they are moved, tilted and squashed as a whole, round the point they stand
// on: a hop and a sway for a walk, a lean into a blow, a stretch to cast.
// ============================================

import { drive, held, MOTIONS, poseOf, TAU, type Pose } from '@/figures/motion';
import type { Point } from './projection';
import type { FigureSide } from './figureRaster';
import type { TokenMotion } from './sceneMotion';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The pose between two frames: nothing has to be drawn and kept for a picture, so it moves smoothly. */
function poseNow({ name, index, share }: TokenMotion): Pose {
  const from = poseOf(name, index);
  if (share === 0) return from;
  const { loops, frames } = MOTIONS[name];
  if (!loops && index === frames - 1) return from;
  const to = poseOf(name, index + 1);
  const step =
    from.step === null || to.step === null
      ? null
      : mix(from.step, to.step < from.step ? to.step + 1 : to.step, share);
  return {
    ...from,
    step,
    t: mix(from.t, to.t, share),
    flinch: mix(from.flinch, to.flinch, share),
    lie: mix(from.lie, to.lie, share),
    prop: mix(from.prop, to.prop, share),
  };
}

export interface PicturePose {
  /** Along the way it faces, and up, in heights of the picture. */
  readonly ahead: number;
  readonly up: number;
  /** Radians, forwards. */
  readonly tilt: number;
  readonly wide: number;
  readonly tall: number;
}

/** How a picture is moved for a pose. `disc`: a round marker, which lies flat where a picture falls over. */
export function picturePose(motion: TokenMotion, disc = false): PicturePose {
  const { breath, step, act, t, flinch, lie, prop } = poseNow(motion);
  const stride = step === null ? 0 : step * TAU;
  const blow = act === 'strike' ? drive(t) : 0;
  const drawn = act === 'shoot' ? held(t, 0.3, 0.6) : 0;
  const raised = act === 'cast' ? held(t, 0.35, 0.6) : 0;
  const flat = Math.min(1, lie);
  return {
    ahead: blow * 0.13 - drawn * 0.035 - flinch * 0.06,
    up: (step === null ? 0 : Math.abs(Math.sin(stride)) * 0.045) + raised * 0.03,
    tilt:
      (step === null ? 0 : Math.sin(stride) * 0.06) +
      blow * 0.15 -
      drawn * 0.05 -
      flinch * 0.13 -
      // Limp on its back, or down on its front and looking up.
      (disc ? 0 : lie * (1.4 - prop * 0.25)),
    wide: 1 - breath * 0.006 - raised * 0.03 + flinch * 0.03 + (disc ? 0 : -flat * 0.1),
    tall:
      (1 + breath * 0.014 + raised * 0.05 - flinch * 0.05) *
      (disc ? 1 - flat * 0.62 : 1 - flat * 0.1),
  };
}

/** Set the context so that a picture drawn standing on `foot` is drawn in its pose. */
export function posePicture(
  ctx: CanvasRenderingContext2D,
  motion: TokenMotion,
  side: FigureSide,
  mirrored: boolean,
  foot: Point,
  height: number,
  disc = false
): void {
  const pose = picturePose(motion, disc);
  const way = mirrored ? -1 : 1;
  const ahead = pose.ahead * height;
  ctx.translate(
    foot.x + ahead * way * 0.9,
    foot.y + ahead * (side === 'front' ? 0.45 : -0.45) - pose.up * height
  );
  ctx.rotate(pose.tilt * way);
  ctx.scale(pose.wide, pose.tall);
  ctx.translate(-foot.x, -foot.y);
}
