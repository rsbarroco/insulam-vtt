// ============================================
// A stored map's scenery, as the server's rules ask for it
//
// sceneRules.ts says what scenery does; this reads it from the map's row once
// per read of the row, and decides which pieces may be named to players.
// ============================================

import type { FogState } from '../types/walls';
import type { Scenery } from './boardSight';
import { readScene, type MapScene } from './mapScene';
import { sceneryFor, withScenery } from './sceneRules';
import { readTileHeights } from './tileHeights';

/** The columns of a map its scenery is read from. */
export interface BuiltTerrain {
  scene?: unknown;
  tileHeights?: unknown;
  feetPerSquare?: number;
}

interface Read {
  scene: MapScene | null;
  sight?: { walls: unknown; lights: unknown; heights: unknown; out: { walls: unknown; lights: unknown } };
}
/** By the scene as the row was read with it, so a later read never sees an old answer. */
const reads = new WeakMap<object, Read>();

function readOnce(stored: unknown): Read {
  if (typeof stored !== 'object' || stored === null) return { scene: null };
  let read = reads.get(stored);
  if (!read) reads.set(stored, (read = { scene: readScene(stored) }));
  return read;
}

/** The scene of a map's row, checked once per read of the row. */
export function sceneOnMap(terrain: BuiltTerrain | null | undefined): MapScene | null {
  return readOnce(terrain?.scene).scene;
}

/**
 * The walls and lights sight is worked out from: the drawn ones and what the
 * scenery stands for among them. The same lists while they are asked of one
 * read of the row, as the caches behind the raycasts need.
 */
export function sightOnMap(
  walls: unknown,
  lights: unknown,
  terrain: BuiltTerrain | null,
  rows: number,
  gridSize: number
): { walls: unknown; lights: unknown } {
  const read = readOnce(terrain?.scene);
  if (!read.scene) return { walls, lights };
  const heights = terrain?.tileHeights;
  const kept = read.sight;
  if (kept && kept.walls === walls && kept.lights === lights && kept.heights === heights) return kept.out;
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const out = withScenery(list(walls), list(lights), {
    scene: read.scene,
    heights: readTileHeights(heights),
    rows,
    gridSize,
    feetPerSquare: terrain?.feetPerSquare ?? 5,
  });
  read.sight = { walls, lights, heights, out };
  return out;
}

/** What the cover on a map is worked out from, besides its heights and creatures. */
export interface CoverMap extends BuiltTerrain {
  wallSegments: unknown;
  gridSize: number;
  height: number;
  fogEnabled?: boolean;
  fogData?: unknown;
}

/** Whether a point in map pixels is under fog the players have not had lifted. */
function underFog(map: CoverMap, x: number, y: number): boolean {
  if (!map.fogEnabled) return false;
  const fog = map.fogData as FogState | null;
  if (!fog || !Array.isArray(fog.revealed) || !(fog.cellPx > 0)) return true;
  const col = Math.floor(x / fog.cellPx);
  const row = Math.floor(y / fog.cellPx);
  return fog.revealed[row * fog.fogCols + col] !== true;
}

/**
 * What gives cover on a map where the scene counts in the rules: `board.scenery`.
 * A summary goes to the whole table, so a piece is named only when some of
 * the ground it stands on is out of the fog and `seen` says the attacker can
 * make it out. Its cover counts all the same.
 */
export function coverScenery(map: CoverMap, seen?: (x: number, y: number) => boolean): Scenery | undefined {
  const scene = sceneOnMap(map);
  if (!scene?.rules) return undefined;
  const { gridSize: g, height: rows } = map;
  const walls = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as Parameters<typeof sceneryFor>[1];
  return sceneryFor(scene, walls, readTileHeights(map.tileHeights), g, (squares) => {
    const middles = squares.map(({ x, y }) => ({ x: (x + 0.5) * g, y: (rows - y - 0.5) * g }));
    if (middles.every((at) => underFog(map, at.x, at.y))) return true;
    return !!seen && !middles.some((at) => seen(at.x, at.y));
  });
}
