// ============================================
// Keeping token names off each other on the tactical board
//
// Names are placed one at a time, the most important first. One that would
// lie on something already placed is raised just clear of it, and one that
// would have to go too far up is left out: pointing at its token shows it.
//
// Pure. Everything is in CSS pixels at the board's zoom with the camera's pan
// left out, so moving the camera cannot change a placement. `before`, the last
// placement, makes a name that has given way take more room before it comes
// back, so one at the edge of fitting does not come and go as tokens walk by.
// ============================================

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A name, and the marks above it, that wants to stand centred on `x` with its foot at `bottom`. */
export interface LabelWish {
  readonly id: string;
  readonly x: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/** How far each label is raised; null leaves it out. */
export type LabelPlacement = ReadonlyMap<string, number | null>;

/** The furthest a name is raised: two lines, beyond which it reads as another token's. */
export const MAX_LIFT = 34;
/** Space left between a raised label and what it clears. */
const GAP = 1;
/** Extra room, sideways and in lift, a label that gave way needs before it comes back. */
const RETURN_ROOM = 6;

export function placeLabels(
  /** Most important first. */
  labels: readonly LabelWish[],
  /** What is already there and does not move, such as hit point bars. */
  fixed: readonly Rect[],
  before?: LabelPlacement | null
): Map<string, number | null> {
  const taken: Rect[] = [...fixed];
  const placement = new Map<string, number | null>();
  for (const { id, x, bottom, width, height } of labels) {
    const last = before?.get(id);
    const room = last !== undefined && last !== 0 ? RETURN_ROOM : 0;
    const most = last === null ? MAX_LIFT - RETURN_ROOM : MAX_LIFT;
    const left = x - width / 2;
    const right = x + width / 2;
    let lift = 0;
    for (;;) {
      const foot = bottom - lift;
      let clear = lift;
      for (const rect of taken) {
        if (
          rect.left < right + room &&
          rect.right > left - room &&
          rect.top < foot &&
          rect.bottom > foot - height
        )
          clear = Math.max(clear, bottom - rect.top + GAP);
      }
      if (clear === lift || clear > most) {
        lift = clear;
        break;
      }
      lift = clear;
    }
    if (lift > most) {
      placement.set(id, null);
      continue;
    }
    placement.set(id, lift);
    taken.push({ left, right, top: bottom - lift - height, bottom: bottom - lift });
  }
  return placement;
}
