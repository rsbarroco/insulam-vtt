/**
 * What lies round the tactical board, how much of the screen the board and
 * the things on it take, and how a token's foot sits on the ground.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({}) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({}) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({}) }));

import { BACKDROPS, blankScene, GROUNDS, type MapScene } from '@/utils/mapScene';
import { buildReadyScene } from '@/utils/readyScenes';
import { fitCamera } from '../../TacticalMapCanvas';
import { BAND, bandAt, surroundings } from '../iso/backdrop';
import { topOfBoard } from '../iso/fitBoard';
import { createHeightGrid, withHeight } from '../iso/heightGrid';
import { projectPoint, type IsoView, type QuarterTurn } from '../iso/projection';
import { squaresUnder, standsInWater } from '../iso/tokenBase';

const COLS = 12;
const ROWS = 9;
const G = 50;
const view = (rotation: QuarterTurn = 0): IsoView => ({
  cols: COLS,
  rows: ROWS,
  gridSize: G,
  rotation,
});
const index = (name: (typeof GROUNDS)[number]) => GROUNDS.indexOf(name);

describe('what lies round the board', () => {
  it('follows the ground along its edge, a river making no sea', () => {
    expect(surroundings(null, false)).toBe('none');
    expect(surroundings(blankScene(COLS, ROWS, 'grass'), false)).toBe('meadow');
    expect(surroundings(blankScene(COLS, ROWS, 'water'), false)).toBe('sea');
    expect(surroundings(blankScene(COLS, ROWS, 'cobble'), false)).toBe('stone');
    const river: MapScene = blankScene(COLS, ROWS, 'grass');
    river.ground = river.ground.map((ground, i) => (i % COLS === 4 ? index('water') : ground));
    expect(surroundings(river, false)).toBe('meadow');
    const pond: MapScene = blankScene(COLS, ROWS, 'grass');
    pond.ground[4 * COLS + 5] = index('lava');
    expect(surroundings(pond, false)).toBe('meadow');
  });

  it('is plain darkness where something is unknown, whatever the known edge is', () => {
    for (const ground of GROUNDS)
      expect(surroundings(blankScene(COLS, ROWS, ground), true)).toBe('dark');
    expect(surroundings(null, true)).toBe('dark');
  });

  it('is what the DM chose, which is the same whatever is hidden', () => {
    for (const backdrop of BACKDROPS)
      for (const unknown of [false, true])
        expect(surroundings({ ...blankScene(COLS, ROWS, 'grass'), backdrop }, unknown)).toBe(
          backdrop
        );
  });

  it('is whole at the edge and gone at the end of its band', () => {
    for (const wobble of [0, 0.5, 1]) {
      expect(bandAt(0, wobble)).toBe(1);
      expect(bandAt(BAND, wobble)).toBe(0);
      let last = 1;
      for (let d = 0; d <= BAND; d += 0.25) {
        const here = bandAt(d, wobble);
        expect(here).toBeLessThanOrEqual(last + 1e-9);
        last = here;
      }
    }
  });
});

describe('fitting the board', () => {
  const nothing = { scene: null, walls: [], figures: [] };

  it('is the board itself with nothing on it, and as high as what stands at the far corner', () => {
    for (const rotation of [0, 1, 2, 3] as QuarterTurn[]) {
      const v = view(rotation);
      const corners = [
        [0, 0],
        [COLS, 0],
        [0, ROWS],
        [COLS, ROWS],
      ].map(([x, y]) => projectPoint(x, y, 0, v).y);
      const flat = topOfBoard(v, null, nothing);
      expect(flat).toBeCloseTo(Math.min(...corners));
      const [fx, fy] = [
        [0, 0],
        [COLS - 1, 0],
        [0, ROWS - 1],
        [COLS - 1, ROWS - 1],
      ].reduce((p, q) =>
        projectPoint(q[0] + 0.5, q[1] + 0.5, 0, v).y < projectPoint(p[0] + 0.5, p[1] + 0.5, 0, v).y
          ? q
          : p
      );
      const pine = { id: 'pine', kind: 'pine' as const, x: fx, y: fy, turn: 0 as const };
      const scene = { ...blankScene(COLS, ROWS, 'grass'), props: [pine] };
      expect(topOfBoard(v, null, { ...nothing, scene })).toBeLessThan(flat - G);
      // Scenery the viewer is not shown says nothing.
      expect(topOfBoard(v, null, { ...nothing, scene, hidden: new Set(['pine']) })).toBe(flat);
      const figures = [{ cell: { x: fx, y: fy }, size: { width: 1, height: 1 } }];
      expect(topOfBoard(v, null, { ...nothing, figures })).toBeLessThan(flat);
      const raised = withHeight(createHeightGrid(COLS, ROWS), fx, fy, 16);
      expect(topOfBoard(v, raised, nothing)).toBeLessThan(flat - G);
    }
  });

  it('leaves the tallest tree below the toolbar, from every side, wide and narrow', () => {
    const { scene, heights } = buildReadyScene('forestClearing');
    const grid = { cols: scene.cols, rows: scene.rows, heights };
    const tallest = Math.max(...heights);
    for (const canvas of [
      { width: 1200, height: 720 },
      { width: 390, height: 620 },
    ])
      for (const rotation of [0, 1, 2, 3] as QuarterTurn[]) {
        const v: IsoView = { cols: scene.cols, rows: scene.rows, gridSize: G, rotation };
        const top = topOfBoard(v, grid, { scene, walls: [], figures: [] });
        const camera = fitCamera(v, canvas, tallest, { top, inset: 110 });
        expect(top * camera.zoom + camera.pan.y).toBeGreaterThan(110);
        const lowest = Math.max(
          ...[0, scene.cols].flatMap((x) => [0, scene.rows].map((y) => projectPoint(x, y, 0, v).y))
        );
        expect(lowest * camera.zoom + camera.pan.y).toBeLessThan(canvas.height);
      }
  });

  it('gives a toolbar no more than a third of a low view', () => {
    const small = { width: 390, height: 300 };
    expect(fitCamera(view(), small, 0, { inset: 280 })).toEqual(
      fitCamera(view(), small, 0, { inset: 90 })
    );
  });
});

describe('the foot of a token', () => {
  const size = { width: 1, height: 1 };
  const pool = blankScene(COLS, ROWS, 'grass');
  for (const x of [4, 5]) for (const y of [3, 4]) pool.ground[y * COLS + x] = index('water');
  const under = (scene: MapScene) => ({ view: view(), heights: null, built: { scene } });

  it('is on each square its body is over, while it walks too', () => {
    expect(squaresUnder({ at: { x: 2, y: 3 }, size })).toEqual([{ x: 2, y: 3 }]);
    expect(squaresUnder({ at: { x: 2.5, y: 3 }, size })).toHaveLength(2);
    expect(squaresUnder({ at: { x: 2, y: 3 }, size: { width: 2, height: 2 } })).toHaveLength(4);
  });

  it('is in the water where most of it is, but not on a bridge', () => {
    const wet = (x: number, y: number, scene = pool, wide = 1) =>
      standsInWater({ at: { x, y }, size: { width: wide, height: wide } }, under(scene));
    expect(wet(4, 3)).toBe(true);
    expect(wet(3, 3)).toBe(false);
    expect(wet(4, 3, pool, 2)).toBe(true);
    // Half in, half out.
    expect(wet(3, 3, pool, 2)).toBe(false);
    const bridge = { id: 'b', kind: 'bridge' as const, x: 4, y: 3, turn: 0 as const };
    expect(wet(4, 3, { ...pool, props: [bridge] })).toBe(false);
    expect(standsInWater({ at: { x: 4, y: 3 }, size }, { view: view(), heights: null })).toBe(
      false
    );
  });
});
