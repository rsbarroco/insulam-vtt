// ============================================
// Where a creature under Command walks (SRD 5.2.1)
//
// "Approach. The target moves toward you by the shortest and most direct
// route, ending its turn if it moves within 5 feet of you." "Flee. The
// target spends its turn moving away from you by the fastest available
// means." A search over the squares its Speed reaches, eight ways, a
// diagonal at the price of a straight step as the flat rule counts it.
//
// Pure: `open` says whether a step between two squares can be taken.
// ============================================

export interface Square {
  x: number;
  y: number;
}

export type Steps = (from: Square, to: Square) => boolean;

/** Squares between two squares, a diagonal counted as one. */
export const squaresApart = (a: Square, b: Square): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

const WAYS: readonly Square[] = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
];

const key = (square: Square) => `${square.x},${square.y}`;

/** Every square reached within `most` steps, in the order reached, with the way there. */
function reached(from: Square, most: number, open: Steps): Array<{ at: Square; path: Square[] }> {
  const seen = new Set([key(from)]);
  const found = [{ at: from, path: [] as Square[] }];
  for (let next = 0; next < found.length; next++) {
    const { at, path } = found[next];
    if (path.length >= most) continue;
    for (const way of WAYS) {
      const to = { x: at.x + way.x, y: at.y + way.y };
      if (seen.has(key(to)) || !open(at, to)) continue;
      seen.add(key(to));
      found.push({ at: to, path: [...path, to] });
    }
  }
  return found;
}

/** The squares walked toward a creature: along the shortest way to a square within 5 feet of it, as far as `steps` go. */
export function approachPath(from: Square, goal: (at: Square) => boolean, steps: number, open: Steps, far = 120): Square[] {
  if (goal(from)) return [];
  const way = reached(from, far, open).find((entry) => goal(entry.at));
  return way ? way.path.slice(0, steps) : [];
}

/** The squares walked away from a creature: to the farthest square `steps` reach, by the shortest way. */
export function fleePath(from: Square, away: (at: Square) => number, steps: number, open: Steps): Square[] {
  let best = { at: from, path: [] as Square[] };
  for (const entry of reached(from, steps, open)) if (away(entry.at) > away(best.at)) best = entry;
  return best.path;
}

/** Whether two segments cross or touch. */
export function segmentsCross(a: Square, b: Square, c: Square, d: Square): boolean {
  const side = (p: Square, q: Square, r: Square) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const within = (p: Square, q: Square, r: Square) => Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
  const [one, two, three, four] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  if (one !== two && three !== four) return true;
  return (one === 0 && within(a, b, c)) || (two === 0 && within(a, b, d)) || (three === 0 && within(c, d, a)) || (four === 0 && within(c, d, b));
}
