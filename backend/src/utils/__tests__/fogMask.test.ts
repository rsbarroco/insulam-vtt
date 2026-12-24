/** What manual fog leaves a player, square by square (utils/fogMask.ts). Pure: no database. */

import type { Token } from '../../websocket/shared';
import type { SpellZone } from '../../websocket/initiativeState';
import type { WallSegment } from '../../types/walls';
import { MAX_FOG_CELLS } from '../../validators/maps';
import {
  clearOfFog, filterTokensByFog, fogHides, heightsKnown, knownSquares, lightsKnown, sceneKnown, wallsKnown, zonesKnown,
  type FoggedMap,
} from '../fogMask';

/** A 6 by 4 map, 50 px squares, with the squares named (x, y) from the bottom left revealed. */
const COLS = 6;
const ROWS = 4;
const mapWith = (...clear: Array<[number, number]>): FoggedMap => {
  const revealed = new Array<boolean>(COLS * ROWS).fill(false);
  for (const [x, y] of clear) revealed[(ROWS - 1 - y) * COLS + x] = true;
  return { width: COLS, height: ROWS, fogEnabled: true, fogData: { fogCols: COLS, fogRows: ROWS, cellPx: 50, revealed } };
};
const at = (id: string, x: number, y: number, size = 1, controlledBy: string | null = null) =>
  ({ id, position: { x, y }, size: { width: size, height: size }, controlledBy }) as unknown as Token;
const known = (map: FoggedMap, tokens: Token[] = [], viewer?: string) => knownSquares(map, tokens, viewer)!;

describe('creatures', () => {
  it('goes by the square the centre is on, as the client does', () => {
    // tokenHitTest.ts: column floor(x + (width - 1) / 2), so an even size takes the lower square.
    expect(clearOfFog(at('a', 2, 1), mapWith([2, 1]))).toBe(true);
    expect(clearOfFog(at('a', 2, 1), mapWith([2, 2]))).toBe(false);
    expect(clearOfFog(at('big', 1, 1, 3), mapWith([2, 2]))).toBe(true);
    expect(clearOfFog(at('big', 1, 1, 3), mapWith([1, 1]))).toBe(false);
    expect(clearOfFog(at('large', 1, 1, 2), mapWith([1, 1]))).toBe(true);
    expect(clearOfFog(at('large', 1, 1, 2), mapWith([2, 2]))).toBe(false);
  });

  it('never hides a player’s own, and gives a spectator nothing for free', () => {
    const own = at('own', 0, 0, 1, 'ada');
    const loose = at('loose', 0, 0);
    expect(filterTokensByFog([own, loose], 'ada', mapWith()).map((t) => t.id)).toEqual(['own']);
    expect(filterTokensByFog([own, loose], undefined, mapWith())).toEqual([]);
    expect(fogHides(mapWith(), own, 'ada')).toBe(false);
    expect(fogHides(mapWith(), loose, undefined)).toBe(true);
  });

  it('keeps everything under when the fog is missing, misshapen or the map too large, and nothing without fog', () => {
    const token = at('a', 0, 0);
    expect(clearOfFog(token, { ...mapWith([0, 0]), fogData: null })).toBe(false);
    expect(clearOfFog(token, { ...mapWith([0, 0]), width: 7 })).toBe(false);
    const side = Math.ceil(Math.sqrt(MAX_FOG_CELLS)) + 1;
    const huge = { width: side, height: side, fogEnabled: true, fogData: null };
    expect(clearOfFog(token, huge)).toBe(false);
    expect(known(huge).cells).toBeNull();
    expect(wallsKnown([{ id: 'w', x1: 0, y1: 0, x2: 50, y2: 0, type: 'wall' }], known(huge), 50)).toEqual([]);
    expect(clearOfFog(token, { ...mapWith(), fogEnabled: false })).toBe(true);
    expect(knownSquares({ ...mapWith(), fogEnabled: false }, [], 'ada')).toBeNull();
  });
});

describe('terrain', () => {
  it('opens the square a player’s own token stands on, for that player', () => {
    const tokens = [at('own', 5, 0, 1, 'ada')];
    expect(known(mapWith([0, 0]), tokens, 'ada').cells![5]).toBe(1);
    expect(known(mapWith([0, 0]), tokens, 'bo').cells![5]).toBe(0);
  });

  it('levels and unmarks what is not known, and says nothing of a map left flat', () => {
    const heights = { cols: COLS, rows: ROWS, heights: Array.from({ length: 24 }, (_, i) => i), difficult: new Array(24).fill(1) };
    const sent = heightsKnown(heights, known(mapWith([2, 1])))!;
    expect(sent.heights.filter((h) => h !== 0)).toEqual([8]);
    expect(sent.difficult!.indexOf(1)).toBe(8);
    expect(heightsKnown(heights, known(mapWith()))).toBeNull();
  });

  it('sends scenery that stands on a known square, without the squares it holds', () => {
    const scene = {
      cols: COLS, rows: ROWS, ground: new Array(24).fill(3),
      props: [{ id: 'near', kind: 'oak', x: 1, y: 1, turn: 0, blocks: true, holds: [7] }, { id: 'far', kind: 'oak', x: 4, y: 3, turn: 0, blocks: true }],
    };
    const sent = sceneKnown(scene, known(mapWith([1, 1])))!;
    expect(sent.ground.filter((g) => g !== 0)).toHaveLength(1);
    expect(sent.props.map((p) => p.id)).toEqual(['near']);
    expect(sent.props[0]).not.toHaveProperty('holds');
    // Whether the scenery counts in the rules is told as well: a player's own hints go by it.
    expect(sent).not.toHaveProperty('rules');
    expect(sceneKnown({ ...scene, rules: true }, known(mapWith([1, 1])))!.rules).toBe(true);
    // So is the look of the whole map, which is the same whatever is hidden.
    expect(sceneKnown({ ...scene, wallMaterial: 'brick', backdrop: 'sea' }, known(mapWith([1, 1])))).toMatchObject({ wallMaterial: 'brick', backdrop: 'sea' });
  });

  it('sends a light by the square it stands on', () => {
    const light = (id: string, x: number, y: number) => ({ id, x, y, brightRadius: 1, dimRadius: 2, color: '#fff', enabled: true });
    expect(lightsKnown([light('in', 125, 125), light('out', 175, 125)], known(mapWith([2, 1])), 50).map((l) => l.id)).toEqual(['in']);
  });
});

describe('walls', () => {
  const wall = (x1: number, y1: number, x2: number, y2: number, type: WallSegment['type'] = 'wall'): WallSegment => ({ id: 'w', x1, y1, x2, y2, type });

  it('cuts a wall to the lengths beside a known square, on either side of it', () => {
    // Along the line under row 3 (y = 50 px from the top), between y = 3 and y = 2.
    const long = wall(0, 50, 300, 50);
    expect(wallsKnown([long], known(mapWith([1, 3], [4, 2])), 50)).toEqual([
      { ...long, x1: 50, x2: 100 },
      { ...long, id: 'w~1', x1: 200, x2: 250 },
    ]);
    expect(wallsKnown([long], known(mapWith([1, 0])), 50)).toEqual([]);
  });

  it('leaves each length what the wall is made of', () => {
    const long = { ...wall(0, 50, 300, 50), material: 'brick' as const };
    expect(wallsKnown([long], known(mapWith([1, 3], [4, 2])), 50).map(({ material }) => material)).toEqual(['brick', 'brick']);
  });

  it('keeps a wall drawn the other way running the way it did', () => {
    expect(wallsKnown([wall(300, 50, 0, 50)], known(mapWith([1, 3])), 50)).toEqual([wall(100, 50, 50, 50)]);
  });

  it('cuts a slanted wall by the squares it crosses, and sends a wholly known one as it is', () => {
    const slant = wall(0, 200, 200, 0);
    expect(wallsKnown([slant], known(mapWith([1, 1])), 50)).toEqual([wall(50, 150, 100, 100)]);
    expect(wallsKnown([slant], known(mapWith([0, 0], [1, 1], [2, 2], [3, 3])), 50)).toEqual([slant]);
  });

  it('sends a door whole when any of it is known, so that it can be opened', () => {
    const door = wall(100, 50, 200, 50, 'door-closed');
    expect(wallsKnown([door], known(mapWith([2, 2])), 50)).toEqual([door]);
    expect(wallsKnown([door], known(mapWith([5, 0])), 50)).toEqual([]);
  });

  it('is not held up by a wall that runs far past the map', () => {
    const began = Date.now();
    expect(wallsKnown([wall(0, 50, 1e9, 50)], known(mapWith([1, 3])), 50)).toHaveLength(1);
    expect(Date.now() - began).toBeLessThan(200);
  });
});

describe('spell areas', () => {
  const board = { feetPerSquare: 5, diagonalRule: 'flat' as const };
  const caster = at('caster', 5, 3, 1, 'bo');
  const zone = (extra: Partial<SpellZone>): SpellZone => ({
    id: 'z', spell: 'Web', casterId: 'caster', mapId: 'm', shape: 'cube', sizeFeet: 10, center: { x: 2, y: 1 }, save: null,
    slotLevel: 2, spared: [], concentration: true, ...extra,
  });
  const told = (one: SpellZone, map: FoggedMap, viewer?: string) => zonesKnown([one], known(map, [caster], viewer), [caster], viewer, map, board);

  it('goes whole, in part by its known squares, or not at all', () => {
    const all = mapWith(...Array.from({ length: 24 }, (_, i): [number, number] => [i % COLS, Math.floor(i / COLS)]));
    expect(told(zone({}), all)).toEqual([zone({})]);
    expect(told(zone({}), mapWith([2, 1], [0, 3]))).toEqual([{ ...zone({}), center: { x: 2, y: 1 }, cells: [{ x: 2, y: 1 }] }]);
    expect(told(zone({}), mapWith([5, 0]))).toEqual([]);
    expect(told(zone({}), mapWith(), 'bo')).toEqual([zone({})]);
  });

  it('tells of an Emanation while its caster can be seen, and of a wall by the squares it stands on', () => {
    const aura = zone({ shape: 'emanation', center: null });
    expect(told(aura, mapWith([4, 3]))).toEqual([]);
    expect(told(aura, mapWith([5, 3]))).toEqual([aura]);
    const fire = zone({ shape: 'wall', center: { x: 0, y: 0 }, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }], hot: [{ x: 0, y: 1 }, { x: 1, y: 1 }] });
    expect(told(fire, mapWith([1, 0], [1, 1]))).toEqual([{ ...fire, center: { x: 1, y: 0 }, cells: [{ x: 1, y: 0 }], hot: [{ x: 1, y: 1 }] }]);
  });
});
