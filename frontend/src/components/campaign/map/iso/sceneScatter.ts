// ============================================
// Scattering trees, rocks and grass over a painted area
//
// Each square the brush comes over is decided once a stroke: whether something
// grows there, what, how large and which way it is turned. Nothing is put on
// a square that has something already, nor in water or lava.
//
// Pure, with the dice handed in: no React.
// ============================================

import {
  GROUNDS,
  PROP_KINDS,
  propSquares,
  type MapScene,
  type PropKindId,
  type PropTurn,
} from '@/utils/mapScene';
import type { Cell } from './projection';
import { addProp, newPropId } from './sceneBrush';

/** What is scattered, each kind as often as its number says. */
export const SCATTERS = {
  trees: {
    label: 'Trees',
    kinds: { pine: 4, birch: 3, oak: 2, bush: 2, deadTree: 0.5, stump: 0.5 },
    /** Of ten squares painted, how many get something at the middle setting. */
    share: 0.26,
  },
  rocks: { label: 'Rocks', kinds: { rocks: 5, boulder: 1 }, share: 0.18 },
  grass: { label: 'Grass', kinds: { tallGrass: 5, flowers: 2, bush: 0.7 }, share: 0.4 },
} as const satisfies Record<
  string,
  { label: string; kinds: Partial<Record<PropKindId, number>>; share: number }
>;
export type ScatterTheme = keyof typeof SCATTERS;

export const DENSITIES = { sparse: 0.45, medium: 1, dense: 1.9 } as const;
export type Density = keyof typeof DENSITIES;

const WET = new Set([GROUNDS.indexOf('water'), GROUNDS.indexOf('lava')]);

/** The scene with something scattered over these squares. */
export function scatter(
  scene: MapScene,
  cells: readonly Cell[],
  theme: ScatterTheme,
  density: Density,
  random: () => number = Math.random
): MapScene {
  const { kinds, share } = SCATTERS[theme];
  const list = Object.entries(kinds) as [PropKindId, number][];
  const whole = list.reduce((sum, [, weight]) => sum + weight, 0);
  const taken = new Set(scene.props.flatMap((prop) => propSquares(prop, scene.cols)));
  let next = scene;
  for (const cell of cells) {
    if (random() >= share * DENSITIES[density]) continue;
    let at = random() * whole;
    const kind = (list.find(([, weight]) => (at -= weight) < 0) ?? list[0])[0];
    const prop = {
      id: newPropId(),
      kind,
      ...cell,
      turn: Math.floor(random() * 4) as PropTurn,
      scale: Math.round((0.8 + random() * 0.4) * 20) / 20,
      ...(PROP_KINDS[kind].blocks ? { blocks: true as const } : {}),
    };
    const squares = propSquares(prop, scene.cols);
    if (squares.some((square) => taken.has(square) || WET.has(scene.ground[square]))) continue;
    const added = addProp(next, prop);
    if (added === 'full') break;
    if (typeof added === 'string') continue;
    for (const square of squares) taken.add(square);
    next = added;
  }
  return next;
}
