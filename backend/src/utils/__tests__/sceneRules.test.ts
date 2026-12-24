/**
 * What each piece of scenery does in the rules: how high it reaches, the
 * cover it gives and to whom, the sight and light it stops, the ground it
 * makes difficult, and the light it gives.
 */

import { coverBetween, coverWith, type Standing } from '../boardSight';
import { blankScene, LIGHT_KINDS, PROP_KINDS, ROOM_KINDS, type MapScene, type PropKindId, type SceneProp } from '../mapScene';
import {
  difficultScenery, PROP_RULES, propRule, sceneCountsInSight, sceneLights, sceneryFor, wallsBefore, wallsOfRoom, wallsRound, withScenery,
} from '../sceneRules';
import { roomWalls, wallToMap, type PlacedWall } from '../sceneStamp';
import { coverScenery, sightOnMap } from '../sceneOnMap';

const COLS = 12;
const ROWS = 6;
const G = 50;
const piece = (kind: PropKindId, x: number, y: number, more: Partial<SceneProp> = {}): SceneProp =>
  ({ id: `${kind}-${x}-${y}`, kind, x, y, turn: 0, ...more });
const scene = (props: SceneProp[], rules = true): MapScene => {
  const { rules: _on, ...rest } = blankScene(COLS, ROWS, 'grass');
  return { ...rest, props, ...(rules ? { rules: true as const } : {}) };
};
const who = (x: number, y = 2, size = 1): Standing => ({ cell: { x, y }, size: { width: size, height: size } });
const level = (raised: Record<number, number> = {}) => ({
  cols: COLS, rows: ROWS, heights: Array.from({ length: COLS * ROWS }, (_, square) => raised[square] ?? 0),
});
const wall = (x1: number, y1: number, x2: number, y2: number, type: PlacedWall['type'] = 'wall'): PlacedWall =>
  wallToMap({ x1, y1, x2, y2, type }, { rows: ROWS, gridSize: G }, `${type}-${x1}-${y1}`);

/** The cover the creature in column 8 has from the one in column 2, on the same row. */
const between = (props: SceneProp[], { heights = level(), walls = [] as PlacedWall[], rules = true, from = who(2), to = who(8) } = {}) =>
  coverWith(from, to, { heights, others: [], scenery: sceneryFor(scene(props, rules), walls, heights, G) });

describe('the table of kinds', () => {
  it('has a rule for every kind, and one that stops sight gives total cover', () => {
    expect(Object.keys(PROP_RULES).sort()).toEqual(Object.keys(PROP_KINDS).sort());
    for (const rule of Object.values(PROP_RULES)) if (rule.sight) expect(rule.cover).toBe('total');
  });
});

describe('cover', () => {
  it.each<[PropKindId, string]>([
    ['barrel', 'half'], ['fence', 'half'], ['statue', 'three-quarters'], ['boulder', 'total'], ['wall', 'total'],
    ['tallGrass', 'none'], ['campfire', 'none'],
  ])('of a %s is %s, and names it', (kind, cover) => {
    expect(between([piece(kind, 5, 2)])).toEqual({ cover, by: cover === 'none' ? null : PROP_KINDS[kind].label.toLowerCase() });
  });

  it('is none for scenery beside the line, and where the scene does not count', () => {
    expect(between([piece('boulder', 5, 4)]).cover).toBe('none');
    expect(between([piece('boulder', 5, 2)], { rules: false }).cover).toBe('none');
  });

  it('is lost to an attacker on a cliff, who sees over a table and not over a boulder', () => {
    const cliff = level({ [2 * COLS + 2]: 4 });
    const table = [piece('table', 4, 2)];
    expect(between(table).cover).toBe('half');
    expect(between(table, { heights: cliff }).cover).toBe('none');
    expect(between([piece('boulder', 6, 2)], { heights: cliff }).cover).not.toBe('none');
  });

  it('is lost to a giant, who sees over a barrel', () => {
    expect(between([piece('barrel', 5, 2)], { from: who(0, 1, 3), to: who(8) }).cover).toBe('none');
  });

  it('is what the DM says for a piece', () => {
    expect(between([piece('barrel', 5, 2, { cover: 'none' })]).cover).toBe('none');
    expect(between([piece('barrel', 5, 2, { cover: 'three-quarters' })])).toEqual({ cover: 'three-quarters', by: 'barrel' });
    expect(between([piece('flowers', 5, 2, { cover: 'total' })])).toEqual({ cover: 'total', by: 'flowers' });
  });

  it('is total behind a wall or a shut door, less at a window, none through an open door', () => {
    const across = (type: PlacedWall['type']) => between([], { walls: [wall(5, 0, 5, ROWS, type)] });
    expect(across('wall')).toEqual({ cover: 'total', by: 'wall' });
    expect(across('door-closed')).toEqual({ cover: 'total', by: 'door' });
    expect(across('door-locked')).toEqual({ cover: 'total', by: 'door' });
    expect(across('window')).toEqual({ cover: 'three-quarters', by: 'window' });
    expect(across('door-open').cover).toBe('none');
  });

  it('is the walls\' business for a house whose inside is a room', () => {
    expect(between([piece('houseSmall', 4, 2)]).cover).toBe('total');
    expect(between([piece('houseSmall', 4, 2, { room: true })]).cover).toBe('none');
  });

  it('names nobody the table must not hear of, and gives their cover all the same', () => {
    const board = { heights: level(), others: [{ ...who(5), secret: true }] };
    expect(coverWith(who(2), who(8), board)).toEqual({ cover: 'half', by: null });
    expect(coverBetween(who(2), who(8), board)).toBe('half');
  });
});

describe('the server\'s reading of a map', () => {
  const map = (over: object = {}) => ({
    scene: scene([piece('barrel', 5, 2)]), tileHeights: null, wallSegments: [], gridSize: G, height: ROWS, feetPerSquare: 5, ...over,
  });
  const by = (over: object, seen?: () => boolean) =>
    coverWith(who(2), who(8), { heights: null, others: [], scenery: coverScenery(map(over), seen) });

  it('names a piece out of the fog, not one under it, nor one the attacker cannot make out', () => {
    // Fog squares are counted from the top left: (5, 2) from the bottom is row 3 from the top.
    const fog = (open: number[]) => ({
      fogEnabled: true,
      fogData: { fogCols: COLS, fogRows: ROWS, cellPx: G, revealed: Array.from({ length: COLS * ROWS }, (_, i) => open.includes(i)) },
    });
    expect(by({})).toEqual({ cover: 'half', by: 'barrel' });
    expect(by(fog([3 * COLS + 5]))).toEqual({ cover: 'half', by: 'barrel' });
    expect(by(fog([]))).toEqual({ cover: 'half', by: null });
    expect(by({ fogEnabled: true, fogData: null })).toEqual({ cover: 'half', by: null });
    expect(by({}, () => false)).toEqual({ cover: 'half', by: null });
  });

  it('adds nothing for a stored scene it cannot read', () => {
    expect(coverScenery(map({ scene: { cols: 'x' } }))).toBeUndefined();
    const walls: unknown[] = [];
    expect(sightOnMap(walls, null, { scene: null }, ROWS, G)).toEqual({ walls, lights: null });
  });
});

describe('difficult terrain', () => {
  it('is under the pieces that are, where the scene counts', () => {
    const props = [piece('barrel', 1, 0), piece('oak', 5, 3), piece('table', 3, 1, { room: undefined })];
    const squares = difficultScenery(scene(props));
    expect(squares.has(1)).toBe(true);
    expect(squares.has(COLS + 3)).toBe(true);
    expect(squares.has(3 * COLS + 5)).toBe(false);
    expect(difficultScenery(scene(props, false)).size).toBe(0);
  });
});

describe('sight and light', () => {
  const board = (built: MapScene, heights = level()) => ({ scene: built, heights, rows: ROWS, gridSize: G, feetPerSquare: 5 });
  const eye = (x: number, y = 2, size = 1) => ({ position: { x, y }, size: { width: size, height: size } });

  it('stop at a boulder, but not for one who stands above it or on it', () => {
    const { walls } = withScenery<PlacedWall, never>([], [], board(scene([piece('boulder', 5, 2)])));
    expect(walls).toHaveLength(2);
    expect(wallsBefore(walls, eye(2))).toHaveLength(2);
    expect(wallsBefore(walls, eye(5))).toHaveLength(0);
    expect(wallsBefore(walls, eye(1, 1, 3))).toHaveLength(0);

    const high = withScenery<PlacedWall, never>([], [], board(scene([piece('boulder', 5, 2)]), level({ [2 * COLS + 2]: 6 })));
    expect(wallsBefore(high.walls, eye(2))).toHaveLength(0);
    expect(wallsBefore(high.walls, eye(3))).toHaveLength(2);
  });

  it('leave the map\'s own lists alone where the scenery changes nothing', () => {
    const [walls, lights] = [[wall(1, 0, 1, 3)], [] as { enabled: boolean }[]];
    for (const built of [scene([piece('barrel', 5, 2)]), scene([piece('boulder', 5, 2)], false), null]) {
      expect(sceneCountsInSight(built)).toBe(false);
      const out = withScenery(walls, lights, { ...board(scene([])), scene: built });
      expect(out.walls).toBe(walls);
      expect(out.lights).toBe(lights);
    }
  });

  it('stop or pass as the DM says for a piece', () => {
    expect(propRule({ kind: 'boulder', sight: false }).sight).toBe(false);
    expect(sceneCountsInSight(scene([piece('fence', 5, 2, { sight: true })]))).toBe(true);
  });

  it('come from a lamp whose switch is on, at its own square, scaled to the map', () => {
    const props = [piece('lamp', 5, 2, { light: true }), piece('candle', 1, 1), piece('barrel', 3, 1)];
    expect(sceneLights(scene(props), G, 5)).toEqual([
      expect.objectContaining({ id: 'scene:lamp-5-2', x: 5.5 * G, y: (ROWS - 2.5) * G, brightRadius: 3, dimRadius: 9, enabled: true }),
    ]);
    expect(sceneLights(scene(props, false), G, 10)[0]).toMatchObject({ brightRadius: 1.5, dimRadius: 4.5 });
    for (const kind of LIGHT_KINDS) expect(sceneLights(scene([piece(kind, 5, 2, { light: true })]), G, 5)).toHaveLength(1);
  });

  it('from a lamp pass over what a candle does not', () => {
    const props = [piece('fence', 5, 2, { sight: true }), piece('lamp', 1, 1, { light: true }), piece('candle', 2, 1, { light: true })];
    const { walls, lights } = withScenery<PlacedWall, never>([], [], board(scene(props)));
    const [lamp, candle] = lights;
    expect(wallsRound(walls, lamp as never)).toHaveLength(0);
    expect(wallsRound(walls, candle as never)).toHaveLength(2);
  });
});

describe('the walls of a room', () => {
  it('are those on its outline, and two houses side by side keep one each', () => {
    const [left, right] = ROOM_KINDS.slice(0, 1).flatMap((kind) => [piece(kind, 0, 0, { room: true }), piece(kind, PROP_KINDS[kind].size[0], 0, { room: true })]);
    const built = scene([left, right]);
    const placed = [left, right].flatMap((prop) =>
      roomWalls(prop).map((line, i) => wallToMap(line, { rows: ROWS, gridSize: G }, `${prop.id}/${i}`))
    );
    const loose = wall(10, 5, 11, 5);
    const all = [...placed, loose];
    const [a, b] = [left, right].map((prop) => wallsOfRoom(prop, built, all, G));
    expect(a.length + b.length).toBe(placed.length);
    expect(a.length).toBe(b.length);
    expect([...a, ...b]).not.toContain(loose);
    expect(wallsOfRoom({ ...left, room: undefined }, built, all, G)).toEqual([]);
  });
});
