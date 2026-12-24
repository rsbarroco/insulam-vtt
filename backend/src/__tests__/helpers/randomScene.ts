/**
 * Random built maps, the same ones every time: every kind of scenery with and
 * without the DM's changes, houses with a room inside, drawn walls and doors,
 * uneven ground, lights and creatures. The rule agreement tests of both
 * projects are made from them (sceneRulesAgree.test.ts).
 */

import type { LightSource } from '../../types/walls';
import {
  COVERS, GROUNDS, LIGHT_KINDS, PROP_KINDS, propFits, ROOM_KINDS,
  type MapScene, type PropKindId, type SceneProp,
} from '../../utils/mapScene';
import { roomWalls, wallToMap, type PlacedWall } from '../../utils/sceneStamp';

export interface CaseToken {
  id: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  sightRadius: number;
}

/** A die that rolls the same every time the tests run. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS = Object.keys(PROP_KINDS) as PropKindId[];
export const G = 50;

export function randomMap(seed: number) {
  const next = dice(seed);
  const upTo = (n: number) => Math.floor(next() * n);
  const cols = 10 + upTo(8);
  const rows = 8 + upTo(8);
  const props: SceneProp[] = [];
  const walls: PlacedWall[] = [];
  for (let i = 0; i < 26; i++) {
    const kind = KINDS[upTo(KINDS.length)];
    const prop: SceneProp = {
      id: `p${i}`,
      kind,
      x: upTo(cols),
      y: upTo(rows),
      turn: upTo(4) as SceneProp['turn'],
    };
    if (!propFits(prop, { cols, rows })) continue;
    if (next() < 0.15) prop.cover = COVERS[upTo(COVERS.length)];
    if (next() < 0.15) prop.sight = next() < 0.5;
    if (LIGHT_KINDS.includes(kind) && next() < 0.8) prop.light = true;
    if (ROOM_KINDS.includes(kind) && next() < 0.5) {
      prop.room = true;
      for (const [n, wall] of roomWalls(prop).entries())
        walls.push(wallToMap(wall, { rows, gridSize: G }, `${prop.id}-${n}`));
    }
    props.push(prop);
  }
  const types = ['wall', 'window', 'door-closed', 'door-open', 'door-locked'] as const;
  for (let i = 0; i < 5; i++) {
    const [x, y] = [upTo(cols), upTo(rows)];
    const [dx, dy] = next() < 0.5 ? [1 + upTo(3), 0] : [0, 1 + upTo(3)];
    const line = { x1: x, y1: y, x2: Math.min(cols, x + dx), y2: Math.min(rows, y + dy) };
    walls.push(wallToMap({ ...line, type: types[upTo(5)] }, { rows, gridSize: G }, `w${i}`));
  }
  const heights = Array.from({ length: cols * rows }, () => (next() < 0.12 ? 1 + upTo(9) : 0));
  const scene: MapScene = {
    cols,
    rows,
    ground: new Array(cols * rows).fill(GROUNDS.indexOf('grass')),
    props,
    rules: true,
  };
  const lights: LightSource[] =
    next() < 0.5
      ? [
          {
            id: 'l',
            x: (upTo(cols) + 0.5) * G,
            y: (upTo(rows) + 0.5) * G,
            brightRadius: 2,
            dimRadius: 4,
            color: '#ffcc66',
            enabled: true,
          },
        ]
      : [];
  const token = (id: string, size: number): CaseToken =>
    ({
      id,
      position: { x: upTo(cols - size + 1), y: upTo(rows - size + 1) },
      size: { width: size, height: size },
      sightRadius: upTo(4),
    });
  const tokens = [
    token('hero', next() < 0.2 ? 2 : 1),
    ...Array.from({ length: 10 }, (_, i) => token(`t${i}`, next() < 0.2 ? 2 : 1)),
  ];
  return { cols, rows, scene, walls, heights, lights, tokens };
}
