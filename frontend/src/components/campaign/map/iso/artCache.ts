// ============================================
// Pictures the scene draws once and keeps
//
// Ground blocks and scenery are drawn on canvases of their own and laid on
// the board from there. The ones used longest ago go first when they take
// more room than allowed.
//
// A frame has a little time to draw new pictures. When it runs out, a picture
// already drawn at another size stands in, or nothing does, and the frame says
// it is not finished, so the view draws another one soon.
// ============================================

/** Pixels kept: about four bytes each. */
const DEFAULT_ROOM = 40_000_000;

export class PictureCache<T> {
  private readonly kept = new Map<string, { value: T; weight: number }>();
  private weight = 0;

  constructor(
    private readonly weigh: (value: T) => number,
    private readonly room = DEFAULT_ROOM
  ) {}

  get(key: string): T | undefined {
    const entry = this.kept.get(key);
    if (!entry) return undefined;
    this.kept.delete(key);
    this.kept.set(key, entry);
    return entry.value;
  }

  has(key: string): boolean {
    return this.kept.has(key);
  }

  set(key: string, value: T): void {
    const old = this.kept.get(key);
    if (old) this.weight -= old.weight;
    this.kept.delete(key);
    const weight = this.weigh(value);
    this.kept.set(key, { value, weight });
    this.weight += weight;
    for (const [oldest, entry] of this.kept) {
      if (this.weight <= this.room || oldest === key) break;
      this.kept.delete(oldest);
      this.weight -= entry.weight;
    }
  }

  get size(): number {
    return this.kept.size;
  }
}

/** The time one frame may spend drawing new pictures. */
export interface ArtFrame {
  /** Milliseconds left for it; what else the frame does is not counted. */
  left: number;
  /** Set when something was drawn with a stand-in: draw again. */
  unfinished: boolean;
}

const FRAME_MS = 12;
/** How far over its time a frame may go for a picture nothing can stand in for. */
const OVERTIME_MS = 25;

export function startFrame(limit = FRAME_MS): ArtFrame {
  return { left: limit, unfinished: false };
}

/** A frame that draws everything at its best, however long it takes. */
export const unhurried = (): ArtFrame => ({ left: Infinity, unfinished: false });

/**
 * The picture under one of `keys`, best first, drawn when there is time for
 * it. Null when there was no time and nothing to show instead.
 */
export function pictureFor<T>(
  cache: PictureCache<T>,
  keys: readonly string[],
  frame: ArtFrame,
  draw: () => T
): T | null {
  const best = cache.get(keys[0]);
  if (best !== undefined) return best;
  if (frame.left <= 0) {
    for (const key of keys.slice(1)) {
      const other = cache.get(key);
      if (other !== undefined) {
        frame.unfinished = true;
        return other;
      }
    }
    if (frame.left < -OVERTIME_MS) {
      frame.unfinished = true;
      return null;
    }
  }
  const start = performance.now();
  const drawn = draw();
  frame.left -= performance.now() - start;
  cache.set(keys[0], drawn);
  return drawn;
}
