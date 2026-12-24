/**
 * What the server rules on random built maps: the cover each creature has
 * from the hero, with what gives it, and which creatures the hero sees when
 * the map is lit. The answers are kept in fixtures/sceneRules.json, and the
 * frontend's test of the same name works the hints out from the same maps and
 * must come to the same answers.
 *
 * After a change to the rules, write the answers anew with
 *   UPDATE_SCENE_CASES=1 npx jest src/__tests__/sceneRulesAgree.test.ts
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { coverWith } from '../utils/boardSight';
import { sceneryBefore } from '../utils/coverOnMap';
import { COVERS } from '../utils/mapScene';
import { filterTokensByLighting } from '../utils/spirit-layer';
import type { Token } from '../websocket/shared';
import { G, randomMap, type CaseToken } from './helpers/randomScene';

const FILE = join(__dirname, 'fixtures', 'sceneRules.json');
const PLAYER = 'pim';

const standing = ({ position, size }: CaseToken) => ({ cell: position, size });

function ruled(seed: number) {
  const made = JSON.parse(JSON.stringify(randomMap(seed))) as ReturnType<typeof randomMap>;
  const { cols, rows, scene, walls, lights, heights, tokens } = made;
  const row = {
    width: cols, height: rows, gridSize: G, feetPerSquare: 5, scene, wallSegments: walls, lights,
    tileHeights: { cols, rows, heights }, fogEnabled: false, fogData: null, lightingEnabled: false, globalIllumination: false,
  };
  const [hero, ...rest] = tokens;
  const cover = rest.map((target) => {
    const others = rest.filter((token) => token !== target).map(standing);
    const found = coverWith(standing(hero), standing(target), {
      heights: row.tileHeights, others, scenery: sceneryBefore(hero, row),
    });
    return `${found.cover}: ${found.by}`;
  });
  const all = tokens.map((token) => ({ ...token, layer: 'token', visible: true, controlledBy: token === hero ? PLAYER : null })) as unknown as Token[];
  const seen = filterTokensByLighting(all, PLAYER, walls, cols, rows, G, true, lights, false, row).map(({ id }) => id);
  return { ...made, seed, gridSize: G, cover, seen };
}

const cases = Array.from({ length: 40 }, (_, i) => ruled(i + 1));

it('rules as the answers both projects are tested against say', () => {
  // One map to a line, so that a change shows which maps it touches.
  const text = `[\n${cases.map((one) => JSON.stringify(one)).join(',\n')}\n]\n`;
  if (process.env.UPDATE_SCENE_CASES) {
    if (!existsSync(dirname(FILE))) mkdirSync(dirname(FILE));
    writeFileSync(FILE, text);
  }
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(text));
});

it('covers what the rules can say', () => {
  const answers = new Set(cases.flatMap(({ cover }) => cover));
  for (const cover of COVERS) expect([...answers].some((answer) => answer.startsWith(`${cover}: `))).toBe(true);
  expect(answers.size).toBeGreaterThan(12);
  const seen = cases.flatMap((one) => one.seen).length - cases.length;
  expect(seen).toBeGreaterThan(40);
  expect(cases.length * 10 - seen).toBeGreaterThan(40);
});
