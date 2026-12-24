/**
 * The scenery of a built map in a fight, over the socket: an attack past a
 * barrel says so, one at a creature behind a wall is refused, a switch turns
 * all of it off, and what the players may not know of is not named. On a lit
 * map a house hides who stands behind it, and a lamp shows who stands by it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { filterTokensByLighting } from '../../utils/spirit-layer';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';
import { blankScene, type SceneProp } from '../../utils/mapScene';
import { wallToMap, type StampWall } from '../../utils/sceneStamp';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const [HERO, OGRE] = [randomUUID(), randomUUID()];
const COLS = 12;
const ROWS = 6;
const G = 50;
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let characterId: string;
let mapId: string;
let player: ClientSocket;

interface Answer { ok: boolean; error?: string; summary?: string; cover?: string; coverBy?: string | null; hit?: boolean }
const ask = (event: string, payload: unknown) => new Promise<Answer>((resolve) => player.emit(event, payload, resolve));
const shoot = () => ask('combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });

const token = (id: string, name: string, x: number, extra: object = {}) => ({
  id, name, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, sightRadius: 0, ...extra,
});
const piece = (kind: SceneProp['kind'], x: number, y: number, more: Partial<SceneProp> = {}): SceneProp =>
  ({ id: kind, kind, x, y, turn: 0, ...more });

/** The hero in column 1 and the ogre in column 8 of one row, with this between them. */
async function stage(props: SceneProp[], over: { rules?: boolean; walls?: StampWall[]; tokens?: object[]; map?: object } = {}) {
  const { rules: _on, ...scene } = { ...blankScene(COLS, ROWS, 'grass'), props };
  const block = { ac: 11, abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, actions: [] };
  await prisma.map.update({
    where: { id: mapId },
    data: {
      scene: toJson({ ...scene, ...(over.rules === false ? {} : { rules: true }) }),
      wallSegments: toJson((over.walls ?? []).map((wall) => wallToMap(wall, { rows: ROWS, gridSize: G }, randomUUID()))),
      tokens: toJson([
        token(HERO, 'Hero', 1, { controlledBy: playerId, characterId }),
        token(OGRE, 'Ogre', 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: block }),
        ...(over.tokens ?? []),
      ]),
      fogEnabled: false, lightingEnabled: false, globalIllumination: true,
      ...over.map,
    },
  });
}

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `scn-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (await prisma.user.create({ data: { email: `scn-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Scenery ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })).id;
  const sheet = {
    hp: { current: 30, maximum: 30, temporary: 0 }, armorClass: 16, proficiencyBonus: 2,
    attacks: [{ name: 'Longbow', attackBonus: 5, damageRoll: '1d8+3', damageType: 'piercing', range: '150/600 ft.' }],
  };
  characterId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Yard', imageUrl: '', baseLayerUrl: '', width: COLS, height: ROWS, gridSize: G, annotations: [], tokens: [] },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  jest.spyOn(d20, 'rollDie').mockImplementation(() => 7);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});
afterEach(() => {
  jest.restoreAllMocks();
  player.disconnect();
});
afterAll(async () => {
  await server.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, playerId] } } });
  await prisma.$disconnect();
});

describe('an attack', () => {
  it('past a barrel meets half cover, and says what gave it', async () => {
    await stage([piece('barrel', 4, 2)]);
    const answer = await shoot();
    // 7 + 5 beats AC 11, not 13.
    expect(answer).toMatchObject({ ok: true, hit: false, cover: 'half', coverBy: 'barrel' });
    expect(answer.summary).toContain('Longbow vs Ogre (AC 13, half cover: barrel): miss');
  });

  it('is as before where the scene does not count in the rules', async () => {
    await stage([piece('barrel', 4, 2), piece('boulder', 6, 2)], { rules: false, walls: [{ x1: 3, y1: 0, x2: 3, y2: 6, type: 'wall' }] });
    expect(await shoot()).toMatchObject({ ok: true, hit: true, cover: 'none' });
  });

  it.each(['wall', 'door-closed'] as const)('through a %s is refused', async (type) => {
    await stage([], { walls: [{ x1: 5, y1: 0, x2: 5, y2: 6, type }] });
    const answer = await shoot();
    expect(answer.ok).toBe(false);
    expect(answer.error).toMatch(/total cover/i);
  });

  it('does not name a creature the DM hides, nor a piece under the fog', async () => {
    await stage([], { tokens: [token(randomUUID(), 'Lurker', 5, { visible: false })] });
    expect((await shoot()).summary).toMatch(/half cover\)/);
    const revealed = Array.from({ length: COLS * ROWS }, (_, i) => i % COLS !== 4);
    await stage([piece('barrel', 4, 2)], { map: { fogEnabled: true, fogData: { fogCols: COLS, fogRows: ROWS, cellPx: G, revealed } } });
    const answer = await shoot();
    expect(answer).toMatchObject({ cover: 'half' });
    expect(JSON.stringify(answer)).not.toMatch(/barrel/i);
  });

  it('does not say a creature stands under the fog between them', async () => {
    const revealed = Array.from({ length: COLS * ROWS }, (_, i) => i % COLS !== 5);
    const fogged = { fogEnabled: true, fogData: { fogCols: COLS, fogRows: ROWS, cellPx: G, revealed } };
    const between = [token(randomUUID(), 'Lurker', 5)];
    await stage([], { tokens: between });
    expect((await shoot()).summary).toContain('another creature');
    await stage([], { tokens: between, map: fogged });
    const answer = await shoot();
    expect(answer).toMatchObject({ cover: 'half' });
    expect(JSON.stringify(answer)).not.toMatch(/creature|Lurker/);
  });
});

describe('on a lit map', () => {
  const lit = { lightingEnabled: true, globalIllumination: false };
  const shown = async () => {
    const row = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    return filterTokensByLighting(row.tokens as never, playerId, row.wallSegments, COLS, ROWS, G, true, row.lights, row.globalIllumination, row).map(({ id }) => id);
  };

  it('a creature in the dark is seen by the light of a lamp beside it, while it burns', async () => {
    await stage([piece('lamp', 8, 3, { light: true })], { map: lit });
    expect(await shown()).toEqual([HERO, OGRE]);
    await stage([piece('lamp', 8, 3)], { map: lit });
    expect(await shown()).toEqual([HERO]);
  });

  it('one behind a house is not seen, unless the scene does not count', async () => {
    const house = [piece('houseSmall', 4, 1)];
    await stage(house, { map: { lightingEnabled: true, globalIllumination: true } });
    expect(await shown()).toEqual([HERO]);
    await stage(house, { rules: false, map: { lightingEnabled: true, globalIllumination: true } });
    expect(await shown()).toEqual([HERO, OGRE]);
  });
});
