/**
 * What the tactical view hides, checked against the top-down view's own rules
 * on the same maps: the shared visibility rule on a lit one, the revealed
 * squares and the token filter on a fogged one, the wall layer for doors.
 * And that two boards which differ only in what is hidden come out the same.
 */

import { describe, it, expect } from 'vitest';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import type { LightSource, WallSegment, WallType } from '@/types/walls';
import type { MapScene, SceneProp } from '@/utils/mapScene';
import { isPointVisible } from '@/utils/raycasting';
import { isSeen } from '@/utils/visibilityRule';
import { drawIsoScene, type IsoScene } from '../iso/drawIsoScene';
import { pickDoor, shownWalls, wallPieces } from '../iso/drawMapWalls';
import { createHeightGrid, withHeight } from '../iso/heightGrid';
import { pickCell, projectPoint, type IsoView, type QuarterTurn } from '../iso/projection';
import { computeReach } from '../iso/reach';
import {
  cellSight,
  dmFogSight,
  guessedHeights,
  knownSquares,
  REMEMBERED,
  sceneSight,
  SEEN,
  shownHeights,
  shownScene,
  showsAll,
  UNKNOWN,
  zonesInSight,
  type SightInput,
} from '../iso/sceneSight';
import { exploredCellsFromRaster, rasterSight } from '../iso/sightRaster';
import { drawWalls } from '../layers/drawWalls';
import { tokensShownInPreview } from '../previewSelection';
import { sightRule } from '../sightRule';
import { isTokenVisibleTo } from '../tokenHitTest';
import { computeVisionState } from '../vision';

const COLS = 12;
const ROWS = 9;
const G = 50;
const board = { cols: COLS, rows: ROWS, gridSize: G };
const viewport = {
  zoom: 1,
  panOffset: { x: 0, y: 0 },
  gridSize: G,
  mapWidth: COLS,
  mapHeight: ROWS,
};
const view = (rotation: QuarterTurn = 0): IsoView => ({ ...board, rotation });

const token = (id: string, x: number, y: number, sightRadius = 0): Token =>
  ({
    id,
    name: id,
    position: { x, y },
    size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN,
    type: TokenType.PLAYER,
    visible: true,
    controlledBy: null,
    characterId: null,
    sightRadius,
  }) as Token;
const wall = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  type: WallType = 'wall'
) => ({ id, x1: x1 * G, y1: y1 * G, x2: x2 * G, y2: y2 * G, type }) as WallSegment;
const light = (id: string, x: number, y: number, brightRadius: number, dimRadius: number) =>
  ({
    id,
    x: x * G,
    y: y * G,
    brightRadius,
    dimRadius,
    color: '#ffcc66',
    enabled: true,
  }) as LightSource;

/** Two rooms and a corridor: a wall across with a door in it, a slanted wall, two lights. */
const walls = (door: WallType) => [
  wall('w1', 6, 0, 6, 3),
  wall('d1', 6, 3, 6, 4, door),
  wall('w2', 6, 4, 6, 9),
  wall('w3', 1, 7, 4, 5.5),
];
const lights = [light('l1', 9.5, 3.5, 2, 4), light('l2', 1.5, 1.5, 1, 2.5)];

function lit(viewers: Token[], door: WallType, globalIllumination = false) {
  const vision = computeVisionState(viewers, lights, walls(door), viewport, { globalIllumination });
  const rule = sightRule(viewers, lights, vision, globalIllumination, G);
  return { rule, raster: rasterSight(rule, board, 4) };
}
const input = (over: Partial<SightInput>): SightInput => ({
  ...board,
  revealed: null,
  own: new Set(),
  raster: null,
  explored: null,
  night: false,
  ...over,
});

const CASES = (['door-closed', 'door-open'] as WallType[]).flatMap((door) =>
  [false, true].flatMap((gi) => [0, 3].map((darkvision) => ({ door, gi, darkvision })))
);

describe('a lit map, against the shared visibility rule', () => {
  it.each(CASES)('sees the same points: $door, daylight $gi, darkvision $darkvision', (c) => {
    const { rule, raster } = lit([token('a', 3, 5, c.darkvision)], c.door, c.gi);
    const inside = (p: { x: number; y: number }, poly: { points: { x: number; y: number }[] }) =>
      poly.points.length >= 3 && isPointVisible(p, poly);
    let seen = 0;
    for (let row = 0; row < raster.height; row++) {
      for (let col = 0; col < raster.width; col++) {
        const p = { x: ((col + 0.5) * G) / 4, y: ((row + 0.5) * G) / 4 };
        const truth = isSeen(p, rule.viewers, rule.lits, c.gi, inside);
        expect(raster.seen[row * raster.width + col] === 1, `${p.x},${p.y}`).toBe(truth);
        if (truth) seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it.each(CASES)('never shows a creature on a square it hides: $door $gi $darkvision', (c) => {
    const { rule, raster } = lit([token('a', 3, 5, c.darkvision)], c.door, c.gi);
    const sight = sceneSight(input({ raster }));
    const crowd = Array.from({ length: COLS * ROWS }, (_, i) =>
      token(`t${i}`, i % COLS, Math.floor(i / COLS))
    );
    const shown = tokensShownInPreview(
      crowd,
      () => false,
      rule.canSee,
      { gridSize: G, mapHeight: ROWS },
      'material'
    );
    expect(shown.length).toBeGreaterThan(0);
    for (const { position } of shown) expect(cellSight(sight, position)).toBe(SEEN);
  });

  it('shows the far room only once the door is open', () => {
    const viewer = [token('a', 3, 5)];
    const far = { x: 8, y: 5 };
    expect(cellSight(sceneSight(input({ raster: lit(viewer, 'door-closed').raster })), far)).toBe(
      UNKNOWN
    );
    expect(cellSight(sceneSight(input({ raster: lit(viewer, 'door-open').raster })), far)).toBe(
      SEEN
    );
  });

  it('remembers what it saw, darker, and hides the rest', () => {
    const before = lit([token('a', 3, 5)], 'door-open').raster;
    const explored = exploredCellsFromRaster(before);
    const now = sceneSight(
      input({ raster: lit([token('a', 3, 5)], 'door-closed').raster, explored })
    );
    expect(cellSight(now, { x: 8, y: 5 })).toBe(REMEMBERED);
    expect(now.shade[5 * COLS + 8]).toBeCloseTo(0.72, 1);
    expect(cellSight(now, { x: 11, y: 0 })).toBe(UNKNOWN);
  });

  it('sees nothing without a token to see through', () => {
    const { raster } = lit([], 'door-open', true);
    expect([...sceneSight(input({ raster })).cells].every((cell) => cell === UNKNOWN)).toBe(true);
  });
});

describe('a fogged map, against the top-down view', () => {
  // Numbered from the top left, as the server sends them.
  const revealed = new Set([0, 1, 2, COLS, COLS + 1, 3 * COLS + 5, 8 * COLS + 11]);

  it('knows exactly the squares a creature would be drawn on', () => {
    const sight = sceneSight(input({ revealed }));
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const drawn = isTokenVisibleTo(token('t', x, y), {
          isDM: false,
          revealedCells: revealed,
          isOwnToken: () => false,
          dmShowSpiritTokens: false,
          mapWidth: COLS,
          mapHeight: ROWS,
        });
        expect(cellSight(sight, { x, y }), `${x},${y}`).toBe(drawn ? SEEN : UNKNOWN);
      }
    }
  });

  it('leaves the square under one of its own tokens clear', () => {
    const sight = sceneSight(input({ revealed, own: new Set([4 * COLS + 7]) }));
    expect(cellSight(sight, { x: 7, y: 4 })).toBe(SEEN);
  });

  it('hides fogged squares of a lit map even when they are in sight', () => {
    const { raster } = lit([token('a', 3, 5)], 'door-open', true);
    const sight = sceneSight(input({ raster, revealed, explored: new Set([50]) }));
    sight.cells.forEach((cell, i) => {
      const down = ROWS - 1 - Math.floor(i / COLS);
      if (!revealed.has(down * COLS + (i % COLS))) expect(cell).toBe(UNKNOWN);
    });
  });

  it('hides nothing when all of it is revealed, and says so', () => {
    const all = new Set(Array.from({ length: COLS * ROWS }, (_, i) => i));
    expect(showsAll(sceneSight(input({ revealed: all })))).toBe(true);
    expect(showsAll(sceneSight(input({ revealed })))).toBe(false);
  });

  it('hides nothing from the DM, who is shown where the fog lies', () => {
    const grid = Array.from({ length: COLS * ROWS }, (_, i) => revealed.has(i));
    const sight = dmFogSight(COLS, ROWS, grid)!;
    expect([...sight.cells].every((cell) => cell === SEEN)).toBe(true);
    expect(sight.veil.data[3]).toBe(0);
    expect(sight.veil.data[5 * 4 + 3]).toBeGreaterThan(0);
    expect(
      dmFogSight(
        COLS,
        ROWS,
        grid.map(() => true)
      )
    ).toBeNull();
  });
});

describe('what is hidden cannot be told from the board', () => {
  const revealed = new Set<number>();
  for (let down = 3; down < 7; down++) for (let x = 2; x < 7; x++) revealed.add(down * COLS + x);
  const sight = sceneSight(input({ revealed }));
  const known = knownSquares(sight);
  const plain = createHeightGrid(COLS, ROWS);
  // A tower of 12 steps in front of the known part, a wall behind it, and marks.
  const towering = {
    ...withHeight(withHeight(withHeight(plain, 4, 1, 12), 7, 3, 12), 4, 7, 12),
    difficult: plain.heights.map((_, i) => (known[i] ? 0 : 1)),
    blocked: plain.heights.map((_, i) => (known[i] ? 0 : 1)),
  };

  /** Everything put on the canvas, with where. */
  function drawn(scene: Partial<IsoScene>, rotation: QuarterTurn) {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (kept, key: string) =>
        key in kept
          ? kept[key]
          : (...args: unknown[]) => calls.push(`${key}(${args.map(String).join()})`),
      set: (kept, key: string, value) => {
        kept[key] = value;
        calls.push(`${key}=${String(value)}`);
        return true;
      },
    });
    drawIsoScene(
      ctx as unknown as CanvasRenderingContext2D,
      {
        view: view(rotation),
        heights: null,
        mapImage: null,
        showGrid: true,
        tokens: [],
        hoverCell: null,
        drop: null,
        sight,
        ...scene,
      },
      { zoom: 1, pan: { x: 400, y: 400 } },
      { width: 3000, height: 3000 }
    );
    return calls;
  }

  it.each([0, 1, 2, 3] as QuarterTurn[])('draws no silhouette of a tall tile, turn %i', (turn) => {
    const flat = drawn({ heights: shownHeights(plain, known) }, turn);
    expect(drawn({ heights: shownHeights(towering, known) }, turn)).toEqual(flat);
    // The masking is what does it: the whole heights would show.
    expect(drawn({ heights: towering }, turn)).not.toEqual(flat);
  });

  it('points at the ground in front of a hidden tower, not at the tower', () => {
    const at = projectPoint(4.5, 1.5, 12, view());
    expect(pickCell(at.x, at.y, view(), shownHeights(towering, known))).toEqual(
      pickCell(at.x, at.y, view(), plain)
    );
  });

  it('takes out scenery that stands wholly on hidden squares, and nothing else', () => {
    const tree = (id: string, x: number, y: number): SceneProp => ({
      id,
      kind: 'oak',
      x,
      y,
      turn: 0,
    });
    const scene = {
      cols: COLS,
      rows: ROWS,
      ground: new Array(COLS * ROWS).fill(1),
      props: [tree('seen', 3, 4), tree('hidden', 10, 1)],
    } as unknown as MapScene;
    expect(shownScene(scene, known).props.map(({ id }) => id)).toEqual(['seen']);
    expect(
      shownScene(
        scene,
        known.map(() => 1)
      )
    ).toBe(scene);
  });

  it('works out the same reach whatever is hidden, with no fall at the edge of the dark', () => {
    // The known part is a plateau: taking the dark for height 0 would ring it with falls.
    const plateau = { ...plain, heights: plain.heights.map((_, i) => (known[i] ? 6 : 0)) };
    const secret = { ...towering, heights: towering.heights.map((h, i) => (known[i] ? 6 : h)) };
    const reach = (heights: typeof plain) =>
      computeReach(
        { cell: { x: 4, y: 4 }, size: { width: 1, height: 1 }, speed: 30, crawling: false },
        {
          ...board,
          heights: guessedHeights(heights, known),
          feetPerSquare: 5,
          diagonalRule: 'flat',
          occupied: () => false,
          blocked: () => false,
        }
      );
    const stops = [...reach(plateau).stops];
    expect([...reach(secret).stops]).toEqual(stops);
    expect(stops.every(([, stop]) => stop.fallFeet === 0)).toBe(true);
    expect(stops.length).toBeGreaterThan(20);
  });

  it('keeps only the seen squares of a spell area, and drops one wholly out of sight', () => {
    const [zone, ...rest] = zonesInSight(
      [
        {
          cells: [
            { x: 3, y: 4 },
            { x: 0, y: 4 },
          ],
          label: { x: 0, y: 4 },
          hot: [{ x: 0, y: 4 }],
        },
        { cells: [{ x: 11, y: 0 }], label: { x: 11, y: 0 } },
      ],
      sight
    );
    expect(rest).toEqual([]);
    expect(zone).toEqual({ cells: [{ x: 3, y: 4 }], label: { x: 3, y: 4 }, hot: [] });
  });
});

describe('walls and doors, against the top-down wall layer', () => {
  const kinds: WallType[] = ['wall', 'window', 'door-closed', 'door-open', 'door-locked'];
  const each = kinds.map((type, i) => wall(type, 2 + i, 2, 3 + i, 2, type));

  /** The walls the top-down layer draws anything for. */
  function drawnTopDown(state: { isDM: boolean; lightingEnabled: boolean }, seen: boolean) {
    return each.filter((one) => {
      let strokes = 0;
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (kept, key: string) => (key in kept ? kept[key] : () => key === 'stroke' && strokes++),
        set: (kept, key: string, value) => ((kept[key] = value), true),
      });
      drawWalls(
        ctx as unknown as CanvasRenderingContext2D,
        {
          wallSegments: [one],
          wallColor: '#ffffff',
          hoveredWallId: null,
          selectedWallIds: new Set(),
          hoveredDoorId: null,
          showEndpoints: false,
          dragEndpoint: null,
          selectedEndpoint: null,
          canSee: () => seen,
          ...state,
        },
        viewport
      );
      return strokes > 0;
    });
  }

  it.each([
    [true, false, true],
    [true, true, false],
    [false, false, false],
    [false, true, true],
    [false, true, false],
  ])('shows the same ones: DM %s, lighting %s, in sight %s', (isDM, lightingEnabled, seen) => {
    const state = { isDM, lightingEnabled };
    expect(shownWalls(each, { ...state, canSee: () => seen })).toEqual(drawnTopDown(state, seen));
  });

  it('leaves out a wall with hidden squares on both sides', () => {
    const sight = sceneSight(input({ revealed: new Set([COLS + 3]) }));
    // One along the revealed square's foot, one far from it.
    const beside = wall('beside', 3, 2, 4, 2, 'door-closed');
    const away = wall('away', 8, 5, 9, 5, 'door-closed');
    const pieces = [...wallPieces([beside, away], view(), null, sight).values()].flat();
    expect(pieces.map((piece) => piece.wall.id)).toEqual(['beside']);
  });

  it('finds a door on its panel and at its foot, and only among those given', () => {
    const door = wall('door', 6, 3, 6, 4, 'door-closed');
    for (const rotation of [0, 1, 2, 3] as QuarterTurn[]) {
      const v = view(rotation);
      const foot = projectPoint(6, ROWS - 3.5, 0, v);
      const pick = (dy: number, doors: WallSegment[]) =>
        pickDoor({ x: foot.x, y: foot.y + dy }, doors, v, null, null, 4)?.id ?? null;
      expect(pick(0, [door])).toBe('door');
      expect(pick(-G * 0.6, [door])).toBe('door');
      expect(pick(-G * 1.5, [door])).toBeNull();
      expect(pick(0, [])).toBeNull();
    }
  });
});
