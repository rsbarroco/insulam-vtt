/**
 * The built scene of a map: the ground of each square and the scenery on it.
 *
 * Set by the DM as a whole and read by every member who can see the map, as
 * tile heights are. These pin who may read and write it, what is refused, how
 * scenery closes and opens squares, that the table is told, that a scene
 * follows the squares when the map is resized, and maps made without a picture.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';

import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { GROUNDS, SCENE_LIMITS, type MapScene, type SceneProp } from '../../utils/mapScene';
import { READY_SCENES } from '../../utils/readyScenes';
import type { TileHeights } from '../../utils/tileHeights';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let dmId: string;
let playerId: string;
let strangerId: string;
let campaignId: string;
let dmRest: ReturnType<typeof request.agent>;
let playerRest: ReturnType<typeof request.agent>;
let strangerRest: ReturnType<typeof request.agent>;

const COLS = 5;
const ROWS = 4;
const bare = () => new Array<number>(COLS * ROWS).fill(0);
const grass = () => new Array<number>(COLS * ROWS).fill(GROUNDS.indexOf('grass'));
const at = (x: number, y: number) => y * COLS + x;
const oak = (fields: Partial<SceneProp> = {}): SceneProp => ({ id: 'oak-1', kind: 'oak', x: 1, y: 2, turn: 0, ...fields });

async function newMap(shown = true, fields: object = {}) {
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Scene', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x',
      width: COLS, height: ROWS, gridSize: 50, tokens: [], annotations: [], fogEnabled: false, ...fields,
    },
  });
  if (shown) await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  return map.id;
}
const url = (mapId: string) => `/api/campaigns/${campaignId}/maps/${mapId}/scene`;
const heightsUrl = (mapId: string) => `/api/campaigns/${campaignId}/maps/${mapId}/heights`;
const stored = async (mapId: string) => {
  const row = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { scene: true, tileHeights: true } });
  return { scene: row.scene as MapScene | null, heights: row.tileHeights as TileHeights | null };
};
const closed = async (mapId: string) =>
  ((await stored(mapId)).heights?.blocked ?? []).flatMap((mark, square) => (mark ? [square] : []));
const save = (mapId: string, props: unknown[], ground: unknown = grass()) => dmRest.put(url(mapId)).send({ ground, props });

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const users = [];
  for (const who of ['dm', 'player', 'stranger'])
    users.push(await createTestUser({ email: `scene-${who}-${stamp}@test.cozyvtt.local`, displayName: who }));
  [dmId, playerId, strangerId] = users.map((user) => user.id);
  campaignId = (await createTestCampaign(dmId, { name: `Scene ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  const agents = [];
  for (const user of users) {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
    agents.push(agent);
  }
  [dmRest, playerRest, strangerRest] = agents;
  server = await createWsTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([dmId, playerId, strangerId]);
  await prisma.$disconnect();
});

describe('who may read and write it', () => {
  it('gives a player the scene of the map on screen, on its own and with the map', async () => {
    const mapId = await newMap();
    expect((await playerRest.get(url(mapId)).expect(200)).body).toEqual({ scene: null });
    await save(mapId, [oak()]).expect(200);
    const expected = { cols: COLS, rows: ROWS, ground: grass(), props: [oak()] };

    expect((await playerRest.get(url(mapId))).body).toEqual({ scene: expected });
    expect((await playerRest.get(`/api/campaigns/${campaignId}/maps/${mapId}`)).body.map.scene).toEqual(expected);
  });

  it('hides a prepared map from a player, and every map from someone outside the campaign', async () => {
    const shown = await newMap();
    const prepared = await newMap(false);
    await save(prepared, [oak()]).expect(200);

    expect((await playerRest.get(url(prepared))).status).toBe(404);
    expect([403, 404]).toContain((await strangerRest.get(url(shown))).status);
  });

  it('refuses a player', async () => {
    const mapId = await newMap();

    const res = await playerRest.put(url(mapId)).send({ ground: grass(), props: [] });

    expect(res.status).toBe(403);
    expect((await stored(mapId)).scene).toBeNull();
  });
});

describe('what is refused', () => {
  const cases: [string, unknown, unknown][] = [
    ['a square short', bare().slice(1), []],
    ['a ground that does not exist', [...bare().slice(1), GROUNDS.length], []],
    ['a ground that is not a number', [...bare().slice(1), 'grass'], []],
    ['props that are not a list', bare(), {}],
    ['a kind that does not exist', bare(), [oak({ kind: 'castle' as 'oak' })]],
    ['a kind named after an object method', bare(), [oak({ kind: 'constructor' as 'oak' })]],
    ['a piece reaching off the board', bare(), [oak({ kind: 'houseSmall', x: 3, y: 0 })]],
    ['a turned piece reaching off the board', bare(), [oak({ kind: 'houseLarge', x: 0, y: 0, turn: 1 })]],
    ['half a square', bare(), [oak({ x: 0.5 })]],
    ['a turn past the fourth', bare(), [oak({ turn: 4 as 0 })]],
    ['a giant', bare(), [oak({ scale: 9 })]],
    ['a tint that is not a colour', bare(), [oak({ tint: 'url(x)' })]],
    ['an id with markup', bare(), [oak({ id: '<b>' })]],
    ['a long id', bare(), [oak({ id: 'x'.repeat(SCENE_LIMITS.maxIdLength + 1) })]],
    ['two pieces with one id', bare(), [oak(), oak({ x: 3 })]],
    ['too many pieces', bare(), Array.from({ length: SCENE_LIMITS.maxProps + 1 }, (_, i) => oak({ id: `p${i}` }))],
  ];
  it.each(cases)('%s', async (_name, ground, props) => {
    const mapId = await newMap();

    const res = await dmRest.put(url(mapId)).send({ ground, props });

    expect(res.status).toBe(400);
    expect(typeof res.body.message).toBe('string');
    expect((await stored(mapId)).scene).toBeNull();
  });

  it('takes as many pieces as the limit, and keeps only the fields it knows', async () => {
    const mapId = await newMap();
    const many = Array.from({ length: SCENE_LIMITS.maxProps }, (_, i) => ({ ...oak({ id: `p${i}` }), extra: 'no' }));

    await save(mapId, many).expect(200);

    const { scene } = await stored(mapId);
    expect(scene!.props).toHaveLength(SCENE_LIMITS.maxProps);
    expect(scene!.props[0]).toEqual(oak({ id: 'p0' }));
  });
});

describe('scenery that blocks', () => {
  it('closes the squares it covers, and opens them again when it goes', async () => {
    const mapId = await newMap();

    const res = await save(mapId, [oak({ kind: 'boulder', x: 0, y: 0, blocks: true })]).expect(200);

    const squares = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
    expect(await closed(mapId)).toEqual(squares);
    expect(res.body.scene.props[0].holds).toEqual(squares);
    expect(res.body.tileHeights.blocked[at(1, 1)]).toBe(1);

    await save(mapId, []).expect(200);
    expect(await stored(mapId)).toMatchObject({ heights: null });
  });

  it('leaves a square the DM closed by hand closed, and does not trust holds from the request', async () => {
    const mapId = await newMap();
    const painted = bare();
    painted[at(1, 0)] = 1;
    await dmRest.put(heightsUrl(mapId)).send({ heights: bare(), blocked: painted }).expect(200);

    const boulder = oak({ kind: 'boulder', x: 0, y: 0, blocks: true, holds: [at(1, 0)] });
    await save(mapId, [boulder]).expect(200);
    await save(mapId, []).expect(200);

    expect(await closed(mapId)).toEqual([at(1, 0)]);
  });

  it('keeps a square closed by hand after the DM opened it under the piece', async () => {
    const mapId = await newMap();
    await save(mapId, [oak({ blocks: true })]).expect(200);
    await dmRest.put(heightsUrl(mapId)).send({ heights: bare(), blocked: bare() }).expect(200);
    expect((await stored(mapId)).scene!.props[0].holds).toBeUndefined();
    const painted = bare();
    painted[at(1, 2)] = 1;
    await dmRest.put(heightsUrl(mapId)).send({ heights: bare(), blocked: painted }).expect(200);

    await save(mapId, []).expect(200);

    expect(await closed(mapId)).toEqual([at(1, 2)]);
  });

  it('moves the closed squares with the piece, and hands a shared one over', async () => {
    const mapId = await newMap();
    await save(mapId, [oak({ blocks: true }), oak({ id: 'b', blocks: true })]).expect(200);

    await save(mapId, [oak({ x: 3, blocks: true }), oak({ id: 'b', blocks: true })]).expect(200);

    expect(await closed(mapId)).toEqual([at(1, 2), at(3, 2)]);
    await save(mapId, []).expect(200);
    expect(await closed(mapId)).toEqual([]);
  });

  it('leaves heights and Difficult Terrain alone', async () => {
    const mapId = await newMap();
    const heights = bare().map((_, i) => i % 3);
    const difficult = bare().map((_, i) => (i === 4 ? 1 : 0));
    await dmRest.put(heightsUrl(mapId)).send({ heights, difficult, cliff: 6 }).expect(200);

    await save(mapId, [oak({ blocks: true })]).expect(200);
    await save(mapId, []).expect(200);

    expect((await stored(mapId)).heights).toEqual({ cols: COLS, rows: ROWS, heights, difficult, cliff: 6 });
  });
});

it('stores an empty scene as none, unless the map has no picture', async () => {
  const pictured = await newMap();
  await save(pictured, [], bare()).expect(200);
  expect((await stored(pictured)).scene).toBeNull();

  const built = await newMap(true, { imageUrl: '', baseLayerUrl: '' });
  await save(built, [], bare()).expect(200);
  expect((await stored(built)).scene).toMatchObject({ ground: bare(), props: [] });
});

describe('telling the table', () => {
  let player: ClientSocket;
  beforeEach(async () => {
    player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  });
  afterEach(() => player.disconnect());

  it('sends the scene, and the impassable squares with it', async () => {
    const mapId = await newMap();
    const scene = waitForEvent(player, 'scene:replaced');
    const heights = waitForEvent(player, 'heights:replaced');

    const { body } = await save(mapId, [oak({ blocks: true })]).expect(200);

    expect(await scene).toEqual({ mapId, scene: body.scene });
    expect(await heights).toEqual({ mapId, tileHeights: body.tileHeights });
  });

  it('says nothing to a player about a map that is not on screen', async () => {
    const shown = await newMap();
    const prepared = await newMap(false);
    const heard: unknown[] = [];
    player.on('scene:replaced', (payload) => heard.push(payload));

    await save(prepared, [oak()]).expect(200);
    const after = waitForEvent(player, 'scene:replaced');
    await save(shown, []).expect(200);
    await after;

    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ mapId: shown });
  });
});

it('follows the squares when the map is resized, and drops scenery that no longer fits', async () => {
  const mapId = await newMap();
  const ground = bare().map((_, i) => i % 5);
  await save(mapId, [oak({ x: 0, y: 1, blocks: true }), oak({ id: 'far', x: 4, y: 3, blocks: true })], ground).expect(200);

  await dmRest.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ width: 3, height: 6 }).expect(200);

  const { scene, heights } = await stored(mapId);
  expect(scene).toMatchObject({ cols: 3, rows: 6 });
  expect(scene!.ground).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 0, 0, 0, 0, 0]);
  expect(scene!.props).toEqual([oak({ x: 0, y: 1, blocks: true, holds: [3] })]);
  expect(heights!.blocked!.flatMap((mark, i) => (mark ? [i] : []))).toEqual([3]);
});

describe('a map without a picture', () => {
  const create = (body: object) => dmRest.post(`/api/campaigns/${campaignId}/maps`).send({ name: 'Built', ...body });

  it('starts covered in one ground', async () => {
    const res = await create({ width: 7, height: 6, baseGround: 'sand' }).expect(201);

    expect(res.body.map).toMatchObject({ imageUrl: '', width: 7, height: 6, tileHeights: null });
    expect(res.body.map.scene).toEqual({
      cols: 7, rows: 6, ground: new Array(42).fill(GROUNDS.indexOf('sand')), props: [],
    });
  });

  it.each(READY_SCENES)('starts from the ready scene %s, its scenery already blocking', async (readyScene) => {
    const res = await create({ readyScene }).expect(201);

    const { scene, tileHeights, width, height } = res.body.map;
    expect([scene.cols, scene.rows]).toEqual([width, height]);
    const held = scene.props.flatMap((prop: SceneProp) => prop.holds ?? []);
    expect(held.length).toBeGreaterThan(10);
    expect(held.every((square: number) => tileHeights.blocked[square] === 1)).toBe(true);
  });

  it.each([
    [{ width: 7, height: 6 }],
    [{ width: 7, height: 6, baseGround: 'none' }],
    [{ width: 7, height: 6, baseGround: 'cheese' }],
    [{ width: 0, height: 6, baseGround: 'grass' }],
    [{ readyScene: 'toString' }],
    [{ readyScene: READY_SCENES[0], baseGround: 'grass', width: 7, height: 6 }],
    [{ readyScene: READY_SCENES[0], imageUrl: 'x' }],
  ])('refuses %j', async (body) => {
    expect((await create(body)).status).toBe(400);
  });

  it('is not for a player to make', async () => {
    const res = await playerRest.post(`/api/campaigns/${campaignId}/maps`).send({ name: 'x', readyScene: READY_SCENES[0] });
    expect(res.status).toBe(403);
  });

  it('can be renamed and resized, its new squares taking the ground', async () => {
    const { body } = await create({ width: 4, height: 4, baseGround: 'snow' }).expect(201);

    await dmRest.put(`/api/campaigns/${campaignId}/maps/${body.map.id}`).send({ name: 'Wider', width: 6 }).expect(200);

    const { scene } = await stored(body.map.id);
    expect(scene!.ground).toEqual(new Array(24).fill(GROUNDS.indexOf('snow')));
  });
});
