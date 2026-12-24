// ============================================
// An adventure as a file, and back
//
// Pure: no database. `writeAdventureFile` makes the file from what is stored,
// `readAdventureFile` checks the text of one and answers the rows it makes,
// or the first thing wrong with it.
//
// A file says what was prepared, not what happened: monsters have their full
// Hit Points and no conditions, objectives are open, the players' own tokens
// are left out. Pictures are not carried either (a map's picture, a token's
// art): the maps the table draws itself travel whole.
// ============================================

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import { buildCharacter } from '../rules/dnd/buildCharacter';
import { findMonster } from '../rules/dnd/monsters';
import { jsonHoldsMoreValuesThan, jsonNestsDeeperThan } from '../services/campaignImporter';
import { fogFits, type Token } from '../websocket/shared';
import { DEFAULT_CHARACTER_RULES, RULES_AS_WRITTEN } from '../utils/characterRules';
import { checkScene, readScene, type MapScene } from '../utils/mapScene';
import { heightsWithBlocked, settleBlocking } from '../utils/sceneBlocking';
import { CliffSchema, heightsSchemaFor, marksSchemaFor, readTileHeights, type TileHeights } from '../utils/tileHeights';
import { lightOutsideMap, wallOutsideMap } from '../validators/maps';
import {
  ADVENTURE_FORMAT,
  ADVENTURE_LIMITS,
  ADVENTURE_VERSION,
  AdventureFileSchema,
  type AdventureFile,
  type FileMap,
  type FileToken,
  type ReadyCharacter,
  type Scene,
} from '../validators/adventures';
import type { FogState, LightSource, WallSegment } from '../types/walls';

/** A map row, as far as a file carries it. */
export interface StoredMap {
  id: string;
  name: string;
  width: number;
  height: number;
  gridSize: number;
  feetPerSquare: number;
  diagonalRule: string;
  lightingEnabled: boolean;
  fogEnabled: boolean;
  globalIllumination: boolean;
  explorationEnabled: boolean;
  tokens: unknown;
  wallSegments: unknown;
  lights: unknown;
  fogData: unknown;
  tileHeights: unknown;
  scene: unknown;
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
/** JSON columns forget the order of keys, so values are compared without it. */
const same = (a: unknown, b: unknown) => isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

/** Whether a token belongs to the players' party, which an adventure does not carry. */
export const isPartyToken = (token: Token): boolean => Boolean(token.characterId) || Boolean(token.controlledBy) || token.type === 'player';

/** The monster of the reference document a numbered token ("Goblin Warrior 3") stands for, by its stat block. */
function monsterOf(token: Token, creatureName: string | undefined) {
  const block = token.statBlock;
  if (!block) return null;
  for (const guess of [creatureName, token.name, token.name.replace(/\s+\d+$/, '')]) {
    const monster = findMonster(guess);
    if (monster && same(monster.statBlock, block)) return monster;
  }
  return null;
}

function tokenToFile(token: Token, creatureName: string | undefined): FileToken {
  const monster = monsterOf(token, creatureName);
  const figure = token.figure && token.figure.kind !== 'picture' ? token.figure : undefined;
  return {
    name: token.name,
    ...(monster ? { creature: monster.name } : token.statBlock ? { ...(creatureName ? { creature: creatureName } : {}), statBlock: token.statBlock as FileToken['statBlock'] } : {}),
    type: token.type === 'object' ? 'object' : 'npc',
    x: Math.max(0, Math.floor(token.position.x)),
    y: Math.max(0, Math.floor(token.position.y)),
    size: token.size,
    visible: token.visible,
    disposition: token.disposition ?? null,
    ...(token.hp ? { hpMax: token.hp.max } : {}),
    ...(token.sightRadius ? { sightRadius: token.sightRadius } : {}),
    ...(figure ? { figure } : {}),
    ...(token.facing !== undefined ? { facing: token.facing } : {}),
    ...(token.notes ? { notes: token.notes } : {}),
  };
}

function mapToFile(map: StoredMap, creatureNames: ReadonlyMap<string, string>): FileMap {
  const heights = readTileHeights(map.tileHeights);
  const scene = readScene(map.scene);
  const fog = map.fogData as FogState | null;
  const revealed = fog && Array.isArray(fog.revealed) && fog.revealed.length === map.width * map.height ? fog.revealed.flatMap((seen, i) => (seen ? [i] : [])) : [];
  return {
    name: map.name,
    width: map.width,
    height: map.height,
    gridSize: map.gridSize,
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
    lightingEnabled: map.lightingEnabled,
    fogEnabled: map.fogEnabled,
    globalIllumination: map.globalIllumination,
    explorationEnabled: map.explorationEnabled,
    // What a piece closed is worked out again as it is read, so the file's marks are the ones painted by hand.
    scene: scene ? { ground: scene.ground, props: scene.props.map(({ holds: _holds, ...prop }) => prop), ...(scene.rules ? { rules: true } : {}), ...(scene.wallMaterial ? { wallMaterial: scene.wallMaterial } : {}), ...(scene.backdrop ? { backdrop: scene.backdrop } : {}) } : null,
    ...(heights ? marksToFile(heights, scene) : {}),
    walls: list<WallSegment>(map.wallSegments).map(({ x1, y1, x2, y2, type, material }) => ({ x1, y1, x2, y2, type, ...(material ? { material } : {}) })),
    lights: list<LightSource>(map.lights).map(({ x, y, brightRadius, dimRadius, color, enabled }) => ({ x, y, brightRadius, dimRadius, color, enabled })),
    ...(revealed.length > 0 ? { revealed } : {}),
    tokens: list<Token>(map.tokens)
      .filter((token) => !isPartyToken(token))
      .map((token) => tokenToFile(token, token.creatureTemplateId ? creatureNames.get(token.creatureTemplateId) : undefined)),
  };
}

function marksToFile(stored: TileHeights, scene: MapScene | null) {
  const held = new Set((scene?.props ?? []).flatMap((prop) => prop.holds ?? []));
  const painted = stored.blocked?.map((mark, square) => (held.has(square) ? 0 : mark));
  return {
    ...(stored.heights.some((h) => h !== 0) ? { heights: stored.heights } : {}),
    ...(stored.difficult ? { difficult: stored.difficult } : {}),
    ...(painted?.includes(1) ? { blocked: painted } : {}),
    ...(stored.cliff ? { cliff: stored.cliff } : {}),
  };
}

export interface StoredAdventure {
  name: string;
  description: string;
  scenes: Scene[];
  characters: ReadyCharacter[];
}

/** The file of an adventure. A scene whose map was deleted has nothing to travel with, and is left out. */
export function writeAdventureFile(adventure: StoredAdventure, maps: StoredMap[], creatureNames: ReadonlyMap<string, string>): AdventureFile {
  const scenes = adventure.scenes.filter((scene) => maps.some((map) => map.id === scene.mapId));
  const used = maps.filter((map) => scenes.some((scene) => scene.mapId === map.id));
  return {
    format: ADVENTURE_FORMAT,
    version: ADVENTURE_VERSION,
    name: adventure.name,
    description: adventure.description,
    maps: used.map((map) => mapToFile(map, creatureNames)),
    scenes: scenes.map((scene) => ({
      name: scene.name,
      map: used.findIndex((map) => map.id === scene.mapId),
      readAloud: scene.readAloud,
      notes: scene.notes,
      entry: scene.entry,
      objectives: scene.objectives.map(({ text, secret }) => ({ text, secret })),
      challenges: scene.challenges.map(({ id: _id, ...challenge }) => challenge),
    })),
    characters: adventure.characters.map(({ about, figure, single, gestalt }) => ({ about, figure, single, gestalt })),
  };
}

// ── Reading ─────────────────────────────────────────────────────────────────

export interface MapRow {
  id: string;
  name: string;
  width: number;
  height: number;
  gridSize: number;
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
  lightingEnabled: boolean;
  fogEnabled: boolean;
  globalIllumination: boolean;
  explorationEnabled: boolean;
  tokens: Token[];
  wallSegments: WallSegment[];
  lights: LightSource[];
  fogData: FogState | null;
  tileHeights: TileHeights | null;
  scene: MapScene | null;
}

export interface ReadAdventure extends StoredAdventure {
  maps: MapRow[];
}

/** Something in the file is not as it should be; the message is for the person importing it. */
export class AdventureFileProblem extends Error {}

const refuse = (message: string): never => {
  throw new AdventureFileProblem(message);
};

function tokenFromFile(token: FileToken, map: FileMap, templateIds: ReadonlyMap<string, string>): Token {
  const where = `“${token.name}” on the map “${map.name}”`;
  const monster = token.creature && !token.statBlock ? findMonster(token.creature) : null;
  if (token.creature && !token.statBlock && !monster) {
    refuse(`${where} is a “${token.creature}”, which is not in the reference document, and the file has no stat block for it.`);
  }
  const statBlock = (token.statBlock ?? monster?.statBlock ?? null) as unknown as Record<string, unknown> | null;
  const size = token.size ?? monster?.size ?? { width: 1, height: 1 };
  if (token.x + size.width > map.width || token.y + size.height > map.height) refuse(`${where} stands outside the map.`);
  const max = token.hpMax ?? (typeof statBlock?.hpMax === 'number' && statBlock.hpMax > 0 ? statBlock.hpMax : null);
  return {
    id: randomUUID(),
    characterId: null,
    name: token.name,
    imageUrl: '',
    position: { x: token.x, y: token.y },
    size,
    layer: 'token',
    visible: token.visible,
    controlledBy: null,
    rotation: 0,
    conditions: [],
    metadata: {},
    type: token.type,
    disposition: token.disposition,
    hp: max === null ? null : { current: max, max, temp: 0 },
    showHpBar: max !== null,
    notes: token.notes ?? '',
    initiative: null,
    sightRadius: token.sightRadius ?? 0,
    displayMode: 'pog',
    figure: token.figure ?? null,
    ...(token.facing !== undefined ? { facing: token.facing } : {}),
    statBlock,
    creatureTemplateId: (token.creature ? templateIds.get(token.creature.toLowerCase()) : undefined) ?? null,
    obscured: false,
  };
}

function mapFromFile(map: FileMap, templateIds: ReadonlyMap<string, string>): MapRow {
  const at = `The map “${map.name}”: `;
  const size = { cols: map.width, rows: map.height };
  if (!fogFits(map)) refuse(`${at}it has too many squares.`);
  const parse = <T>(schema: { safeParse(value: unknown): { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } } }, value: unknown): T => {
    const parsed = schema.safeParse(value);
    return parsed.success ? (parsed.data as T) : refuse(`${at}${parsed.error?.issues[0]?.message ?? 'it cannot be read'}`);
  };
  const heights = map.heights ? parse<number[]>(heightsSchemaFor(map), map.heights) : null;
  const difficult = map.difficult ? parse<number[]>(marksSchemaFor(map, 'difficult'), map.difficult) : null;
  const painted = map.blocked ? parse<number[]>(marksSchemaFor(map, 'blocked'), map.blocked) : undefined;
  const cliff = map.cliff !== undefined ? parse<number>(CliffSchema, map.cliff) : 0;

  let scene: MapScene | null = null;
  let blocked = painted;
  if (map.scene) {
    const checked = checkScene(map.scene, size);
    if (!checked.ok) return refuse(`${at}${checked.message}`);
    ({ scene, blocked } = settleBlocking(null, checked.value, painted));
  }
  const bare: TileHeights = {
    ...size,
    heights: heights ?? new Array<number>(size.cols * size.rows).fill(0),
    ...(difficult?.includes(1) ? { difficult } : {}),
    ...(cliff > 0 ? { cliff } : {}),
  };
  const wallSegments = map.walls.map((wall) => ({ ...wall, id: randomUUID() }));
  const lights = map.lights.map((light) => ({ ...light, id: randomUUID() }));
  if (wallOutsideMap(wallSegments, map)) refuse(`${at}a wall reaches too far outside it.`);
  if (lightOutsideMap(lights, map)) refuse(`${at}a light is too far outside it.`);
  if (lights.some((light) => light.dimRadius < light.brightRadius)) refuse(`${at}a light is brighter further away than near.`);
  const squares = map.width * map.height;
  let fogData: FogState | null = null;
  if (map.revealed?.length) {
    const revealed = new Array<boolean>(squares).fill(false);
    for (const square of map.revealed) {
      if (square >= squares) refuse(`${at}it uncovers a square it does not have.`);
      revealed[square] = true;
    }
    fogData = { fogCols: map.width, fogRows: map.height, cellPx: map.gridSize, revealed };
  }
  return {
    id: randomUUID(),
    name: map.name,
    width: map.width,
    height: map.height,
    gridSize: map.gridSize,
    feetPerSquare: map.feetPerSquare,
    diagonalRule: map.diagonalRule,
    lightingEnabled: map.lightingEnabled,
    fogEnabled: map.fogEnabled,
    globalIllumination: map.globalIllumination,
    explorationEnabled: map.explorationEnabled,
    tokens: map.tokens.map((token) => tokenFromFile(token, map, templateIds)),
    wallSegments,
    lights,
    fogData,
    tileHeights: heightsWithBlocked(bare, size, blocked ?? []),
    scene,
  };
}

/** The text of a file as an adventure file, or why it is not one. */
export function parseAdventureText(text: string): AdventureFile {
  if (Buffer.byteLength(text) > ADVENTURE_LIMITS.fileBytes) refuse('The file is too large for an adventure.');
  if (jsonNestsDeeperThan(text, ADVENTURE_LIMITS.fileDepth) || jsonHoldsMoreValuesThan(text, ADVENTURE_LIMITS.fileValues)) {
    refuse('The file holds far more than an adventure does.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refuse('This is not an adventure file: it is not readable data.');
  }
  const parsed = AdventureFileSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  return refuse(`${issue?.message ?? 'The file cannot be read'}${issue?.path.length ? ` (${issue.path.join('.')})` : ''}`);
}

/** The rows a file makes. `templateIds` are the creature library's ids by lower-case name, for the links. */
export function readAdventureFile(file: AdventureFile, templateIds: ReadonlyMap<string, string>): ReadAdventure {
  const maps = file.maps.map((map) => mapFromFile(map, templateIds));
  const scenes = file.scenes.map((scene): Scene => {
    const map = maps[scene.map] ?? refuse(`The scene “${scene.name}” is on a map the file does not have.`);
    if (scene.entry.some(({ x, y }) => x >= map.width || y >= map.height)) refuse(`The scene “${scene.name}” has an entry square outside its map.`);
    return {
      id: randomUUID(),
      name: scene.name,
      mapId: map.id,
      readAloud: scene.readAloud,
      notes: scene.notes,
      entry: scene.entry,
      objectives: scene.objectives.map((objective) => ({ ...objective, id: randomUUID(), done: false })),
      challenges: scene.challenges.map((challenge) => ({ ...challenge, id: randomUUID() })),
      left: {},
    };
  });
  for (const character of file.characters) {
    for (const [choices, rules] of [[character.single, RULES_AS_WRITTEN], [character.gestalt, DEFAULT_CHARACTER_RULES]] as const) {
      const built = buildCharacter(choices, rules);
      if (!built.ok) refuse(`The character “${choices.name}”: ${built.errors[0]}`);
      else if (built.open.length > 0) refuse(`The character “${choices.name}” still has to choose: ${built.open[0].title}`);
    }
  }
  return { name: file.name, description: file.description, maps, scenes, characters: file.characters };
}
