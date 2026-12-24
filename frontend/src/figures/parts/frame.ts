// ============================================
// What a part is told when it draws itself
// ============================================

import { moved, type Path, type Pen, type Pt } from '../pen';
import { shadeOf } from '../colour';
import type { GroupId } from '../catalogue';
import type { Skeleton } from '../skeleton';
import type { Posed } from './posing';

export type ColourRole =
  | 'skin'
  | 'hair'
  | 'eyes'
  | 'outfit'
  | 'under'
  | 'trim'
  | 'leather'
  | 'metal'
  | 'cloak'
  | 'gem';

/** How the clothes and armour together dress the arms and legs. */
export interface Look {
  sleeve: 'bare' | 'short' | 'puffed' | 'long' | 'shirt' | 'wide' | 'mail' | 'plate';
  hand: 'bare' | 'glove' | 'gauntlet';
  leg: 'trousers' | 'loose' | 'hidden' | 'plate';
  foot: 'boots' | 'tall' | 'shoes' | 'wraps' | 'plate' | 'claws';
  bracers?: boolean;
}

export type NearPose = 'rest' | 'wield' | 'pole';
export type FarPose = 'rest' | 'hold' | 'shield';

export interface Arm {
  shoulder: Pt;
  elbow: Pt;
  hand: Pt;
}

export interface Frame {
  pen: Pen;
  sk: Skeleton;
  front: boolean;
  colour: (role: ColourRole) => string;
  /** The id of the part chosen in a group; 'none' when there is none. */
  part: (group: GroupId) => string;
  look: Look;
  near: Arm;
  far: Arm;
  /** What the pose makes of the body, beside the joints above. */
  motion: Posed;
  /** A point given in head units from the head's centre: 42 units reach the crown. */
  h: (x: number, y: number, corner?: 1) => Pt;
  hp: (points: Path) => Path;
}

/** The shadow of `caster` on `onto`, a little below and away from the light. */
export function castOn(
  f: Frame,
  layer: string,
  onto: Path,
  caster: Path,
  base: string,
  dx = 2,
  dy = 5,
  alpha = 0.5
): void {
  f.pen
    .on(layer)
    .within(onto, (b) => b.fill(moved(caster, dx * b.lit, dy), shadeOf(base, 0.5), alpha));
}

// ── Shapes many clothes are cut from ────────────────────────────────────────

/** The torso from the neck to the hips, `grow` pixels outside the body. */
export function torso(sk: Skeleton, grow = 0, bottom = sk.hipY + 6, neck = 13): Path {
  const { cx } = sk;
  const g = grow;
  const n = neck * Math.min(1, sk.shoulders / 66);
  const lower = Math.min(1, (bottom - sk.waistY) / (sk.hipY - sk.waistY));
  const half = sk.waist + (sk.hips - sk.waist) * lower;
  return [
    [cx - n + 3, sk.shoulderY - 6 - g * 0.3, 1],
    [cx - sk.shoulders * 0.36, sk.shoulderY - 2 - g * 0.6],
    [cx - sk.shoulders * 0.5 - g, sk.shoulderY + 8 * sk.k],
    [cx - sk.chest * 0.52 - g, sk.chestY + 2],
    [cx - sk.waist * 0.52 - g, sk.waistY],
    [cx - half * 0.53 - g, bottom, 1],
    [cx + 2, bottom + 4],
    [cx + half * 0.5 + g, bottom - 1, 1],
    [cx + sk.waist * 0.49 + g, sk.waistY],
    [cx + sk.chest * 0.51 + g, sk.chestY + 1],
    [cx + sk.shoulders * 0.45 + g, sk.shoulderY + 7 * sk.k],
    [cx + sk.shoulders * 0.34, sk.shoulderY - 2 - g * 0.6],
    [cx + n + 3, sk.shoulderY - 6 - g * 0.3, 1],
    [cx + 5, sk.shoulderY + 1],
  ];
}

/** Cloth hanging from `top` to `hem`: wide by `flare` pixels more on each side, with a waved hem. */
export function skirt(
  sk: Skeleton,
  top: number,
  hem: number,
  flare: number,
  grow = 1,
  waves = 3
): Path {
  const { cx } = sk;
  const w = sk.waist * 0.52 + grow;
  const mid = top + (hem - top) * 0.42;
  const hip = Math.max(sk.hips * 0.53 + grow, w + flare * 0.42);
  const left = cx - w - flare - (sk.hips - sk.waist) * 0.3;
  const right = cx + w + flare * 0.92 + (sk.hips - sk.waist) * 0.3;
  const hemline: Pt[] = [];
  for (let i = 1; i < waves * 2; i++) {
    const t = i / (waves * 2);
    hemline.push([
      left + (right - left) * t,
      hem + Math.sin(Math.PI * t) * 4 + (i % 2 ? 2.4 : -1.8),
    ]);
  }
  return [
    [cx - w, top, 1],
    [cx - hip, mid],
    [left, hem - 2, 1],
    ...hemline,
    [right, hem - 4, 1],
    [cx + hip * 0.97, mid],
    [cx + w * 0.96, top - 1, 1],
  ];
}

/** Fold lines rising from a hem. */
export function folds(
  f: Frame,
  layer: string,
  onto: Path,
  base: string,
  top: number,
  hem: number,
  xs: readonly number[]
): void {
  const dark = shadeOf(base, 0.55);
  const { cx } = f.sk;
  f.pen.on(layer).within(onto, (b) => {
    for (const x of xs) {
      const start = cx + x * 0.55;
      b.stroke(
        [
          [cx + x * 1.04, hem + 4],
          [cx + x * 0.86, hem - (hem - top) * 0.4],
          [start, top + (hem - top) * 0.14],
        ],
        3.4,
        dark,
        0.55,
        'end'
      );
    }
  });
}

/** A band round the body at height `y`: belts, sashes and hems. */
export function band(sk: Skeleton, y: number, height: number, grow = 2, width = sk.waist): Path {
  const l = sk.cx - width * 0.52 - grow;
  const r = sk.cx + width * 0.49 + grow;
  return [
    [l, y - height / 2, 1],
    [sk.cx, y - height / 2 + 4],
    [r, y - height / 2 - 1, 1],
    [r + 0.5, y + height / 2 - 1, 1],
    [sk.cx, y + height / 2 + 4],
    [l - 0.5, y + height / 2, 1],
  ];
}
