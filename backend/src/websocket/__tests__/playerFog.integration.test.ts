/**
 * What manual fog hides is not sent to players.
 *
 * On a map with fog every creature, and every square's height, ground,
 * scenery, walls and lights, used to reach each player's browser, which drew
 * darkness over them: the browser's own tools read out the DM's ambush. These
 * tests keep everything a player's connection and REST calls receive, as it
 * came, and look in it for the names, ids and numbers of what is under fog.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import type { Socket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { clearState, getState, setState, freshTurn, type SpellZone } from '../initiativeState';
import { askReaction } from '../reactionPrompts';
import { tellTable } from '../handlers/spellHooks';
import { getSocketInstance } from '../utils';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const SIDE = 10;
let server: WsTestServer;
let dmId: string;
let adaId: string;
let boId: string;
let watcherId: string;
let campaignId: string;
let mapId: string;
let adaSheet: string;
const cookies: Record<string, string> = {};
const agents: Record<string, ReturnType<typeof request.agent>> = {};

// Ada stands in the open; Bo's scout stands alone in the fog. The ogre waits under it, the guard does not.
const ADA = randomUUID();
const BO = randomUUID();
const GUARD = randomUUID();
const OGRE = randomUUID();
const OGRE_NAME = `Zog ${runId}`;

const block = {
  ac: 12,
  creatureType: 'Large Giant',
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  actions: [{ name: 'Greatclub', description: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4) Bludgeoning damage.' }],
};
const token = (id: string, name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  type: 'npc', disposition: 'hostile', rotation: 0, conditions: [], metadata: {}, ...extra,
});
const tokens = () => [
  token(ADA, 'Ada', 1, 1, { controlledBy: adaId, characterId: adaSheet, type: 'player', disposition: null, sightRadius: 12 }),
  token(BO, 'Bo', 8, 1, { controlledBy: boId, type: 'player', disposition: null, sightRadius: 12 }),
  token(GUARD, 'Guard', 3, 5, { hp: { current: 11, max: 11, temp: 0 }, statBlock: block }),
  token(OGRE, OGRE_NAME, 8, 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: block, showHpBar: true }),
];

/** Fog squares count from the top left, so a token's square (x, y) is in row 9 - y. */
const cell = (x: number, y: number) => (SIDE - 1 - y) * SIDE + x;
const squares = Array.from({ length: SIDE * SIDE }, (_, i) => i);
/** The left half of the map, columns 0 to 4. */
const LEFT = squares.filter((i) => i % SIDE < 5);

// Terrain with something to find on either side of the fog's edge.
const HIDDEN_HEIGHT = 27;
const OPEN_HEIGHT = 3;
const wall = (x1: number, y1: number, x2: number, y2: number, type = 'wall') => ({ id: randomUUID(), x1, y1, x2, y2, type });
const OPEN_WALL = wall(100, 100, 100, 200);
const LONG_WALL = wall(50, 300, 450, 300);
const FAR_WALL = wall(350, 50, 450, 50);
const FAR_DOOR = wall(400, 200, 400, 250, 'door-locked');
const light = (x: number, y: number) => ({ id: randomUUID(), x, y, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true });
const OPEN_LIGHT = light(75, 75);
const FAR_LIGHT = light(425, 75);
const prop = (id: string, x: number, y: number) => ({ id, kind: 'oak', x, y, turn: 0, blocks: true, holds: [y * SIDE + x] });
const terrain = () => ({
  tileHeights: toJson({
    cols: SIDE, rows: SIDE,
    heights: squares.map((i) => (i % SIDE < 5 ? OPEN_HEIGHT : HIDDEN_HEIGHT)),
    difficult: squares.map((i) => (i % SIDE < 5 ? 0 : 1)),
  }),
  scene: toJson({ cols: SIDE, rows: SIDE, ground: squares.map((i) => (i % SIDE < 5 ? 1 : 9)), props: [prop('open-oak', 0, 0), prop('far-oak', 9, 9)] }),
  wallSegments: toJson([OPEN_WALL, LONG_WALL, FAR_WALL, FAR_DOOR]),
  lights: toJson([OPEN_LIGHT, FAR_LIGHT]),
  annotations: toJson([{ id: 'note', text: `trap ${runId}` }]),
});

const fogOf = (revealed: number[]) => {
  const clear = new Set(revealed);
  return toJson({ fogCols: SIDE, fogRows: SIDE, cellPx: 50, revealed: squares.map((i) => clear.has(i)) });
};
const reset = (data: Record<string, unknown> = {}) =>
  prisma.map.update({
    where: { id: mapId },
    data: {
      tokens: toJson(tokens()), fogEnabled: true, fogData: fogOf(LEFT), lightingEnabled: false, globalIllumination: true,
      width: SIDE, height: SIDE, ...terrain(), ...data,
    },
  });

/** Everything one connection received, as it came. */
interface Ear {
  socket: Socket;
  all: Array<{ event: string; data: Record<string, unknown> }>;
  /** The events of one name. */
  of(event: string): Array<Record<string, unknown>>;
  raw(): string;
  forget(): void;
}
const ears: Ear[] = [];
async function listen(who: string): Promise<Ear> {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  const all: Ear['all'] = [];
  socket.onAny((event: string, data: Record<string, unknown>) => all.push({ event, data }));
  const ear: Ear = {
    socket, all,
    of: (event) => all.filter((heard) => heard.event === event).map((heard) => heard.data),
    raw: () => JSON.stringify(all),
    forget: () => void all.splice(0),
  };
  ears.push(ear);
  return ear;
}
/** Longer than a re-send of the map waits (150 ms) and a pass takes. */
const settled = (ms = 450) => new Promise((resolve) => setTimeout(resolve, ms));
const fog = async (dm: Ear, operation: Record<string, unknown>) => {
  dm.socket.emit('fog:operation', { mapId, operation });
  await settled();
};
const base = () => `/api/campaigns/${campaignId}/maps/${mapId}`;
const ask = (socket: Socket, event: string, data: unknown) =>
  new Promise<Record<string, unknown>>((resolve) => socket.emit(event, data, resolve));

/** Nothing that lies under fog in the map as `reset` leaves it. */
function expectNoSecrets(raw: string): void {
  for (const secret of [OGRE, OGRE_NAME, 'far-oak', FAR_WALL.id, FAR_DOOR.id, FAR_LIGHT.id, `trap ${runId}`, `,${HIDDEN_HEIGHT},`, '9,9']) {
    expect(raw).not.toContain(secret);
  }
}

beforeAll(async () => {
  for (const who of ['dm', 'ada', 'bo', 'watcher']) {
    const user = await createTestUser({ displayName: `Fog ${who}` });
    if (who === 'dm') dmId = user.id;
    if (who === 'ada') adaId = user.id;
    if (who === 'bo') boId = user.id;
    if (who === 'watcher') watcherId = user.id;
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
  campaignId = (await prisma.campaign.create({
    data: { name: `Fog ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E', status: 'ACTIVE' },
  })).id;
  adaSheet = (await prisma.character.create({
    data: {
      userId: adaId, campaignId, name: 'Ada', gameSystem: 'DND_5E',
      data: toJson({
        hp: { current: 30, maximum: 30, temporary: 0 }, armorClass: 15,
        attacks: [{ name: 'Longbow', attackBonus: 9, damage: '1d8+3', damageType: 'piercing', range: '150/600 ft.' }],
      }),
    },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: adaId, campaignId, role: 'PLAYER', characterIds: [adaSheet] },
      { userId: boId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: watcherId, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Ambush', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: SIDE, height: SIDE, gridSize: 50, tokens: [], annotations: [] },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  cookies.dm = await server.loginAs(dmId);
  cookies.ada = await server.loginAs(adaId);
  cookies.bo = await server.loginAs(boId);
  cookies.watcher = await server.loginAs(watcherId);
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, spiritLayerEnabled: false } });
  await reset();
});
afterEach(() => {
  jest.restoreAllMocks();
  for (const ear of ears.splice(0)) ear.socket.disconnect();
});
afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, adaId, boId, watcherId] } } });
  await prisma.$disconnect();
});

const idsOf = (map: unknown) => ((map as { tokens: Array<{ id: string }> }).tokens).map((t) => t.id).sort();

describe('opening a map', () => {
  it('answers the map without what is under fog, and each player with their own tokens', async () => {
    const ada = await agents.ada.get(base());
    expect(ada.status).toBe(200);
    expectNoSecrets(ada.text);
    expect(idsOf(ada.body.map)).toEqual([ADA, GUARD].sort());
    // Bo's scout is his to see in the fog, and opens the square it stands on.
    const bo = await agents.bo.get(base());
    expectNoSecrets(bo.text.replace(`,${HIDDEN_HEIGHT},`, ','));
    expect(idsOf(bo.body.map)).toEqual([ADA, BO, GUARD].sort());
    const heights = bo.body.map.tileHeights.heights as number[];
    expect(heights[1 * SIDE + 8]).toBe(HIDDEN_HEIGHT);
    expect(heights.filter((h) => h === HIDDEN_HEIGHT)).toHaveLength(1);
    // A spectator has no token, whatever a token says.
    const watcher = await agents.watcher.get(base());
    expectNoSecrets(watcher.text);
    // The DM's copy is whole.
    const dm = await agents.dm.get(base());
    for (const kept of [OGRE, 'far-oak', FAR_DOOR.id, FAR_LIGHT.id]) expect(dm.text).toContain(kept);
  });

  it('answers the terrain on its own the same way', async () => {
    for (const part of ['walls', 'lights', 'heights', 'scene']) {
      const answer = await agents.ada.get(`${base()}/${part}`);
      expect(answer.status).toBe(200);
      expectNoSecrets(answer.text);
    }
    const { segments } = (await agents.ada.get(`${base()}/walls`)).body as { segments: Array<Record<string, unknown>> };
    // The wall that runs into the fog stops at its edge.
    expect(segments).toEqual([OPEN_WALL, { ...LONG_WALL, x2: 250 }]);
    const { scene } = (await agents.ada.get(`${base()}/scene`)).body as { scene: { ground: number[]; props: unknown[] } };
    expect(scene.ground.filter((g) => g !== 0)).toHaveLength(50);
    expect(scene.props).toEqual([{ id: 'open-oak', kind: 'oak', x: 0, y: 0, turn: 0, blocks: true }]);
  });

  it('answers a page that joins, or comes back, the same way over its socket', async () => {
    for (let visit = 0; visit < 2; visit++) {
      const ada = await listen('ada');
      for (const event of ['walls:request', 'lights:request', 'fog:request_state', 'exploration:request']) ada.socket.emit(event, { mapId });
      ada.socket.emit('initiative.request_state');
      await settled();
      expect(ada.of('walls:replaced')).toHaveLength(1);
      expect(ada.of('lights:replaced')).toEqual([{ mapId, lights: [OPEN_LIGHT] }]);
      expect(ada.of('fog:cells')[0].revealedCells).toEqual(LEFT);
      expectNoSecrets(ada.raw());
      ada.socket.disconnect();
    }
  });

  it('says nothing is revealed of a map whose fog is missing or of another size', async () => {
    await reset({ fogData: toJson({ fogCols: 3, fogRows: 3, cellPx: 50, revealed: new Array(9).fill(true) }) });
    const ada = (await agents.ada.get(base())).body.map;
    expect(idsOf(ada)).toEqual([ADA]);
    expect(ada.scene.ground.filter((g: number) => g !== 0)).toHaveLength(1);
  });
});

describe('revealing and covering', () => {
  it('sends what the brush uncovers, to each player, and takes back what it covers', async () => {
    const [dm, ada, bo] = [await listen('dm'), await listen('ada'), await listen('bo')];
    await fog(dm, { op: 'reveal', cells: [cell(8, 8)] });
    for (const player of [ada, bo]) {
      const [appeared] = player.of('token:appeared') as Array<{ token: Record<string, unknown>; mapId: string }>;
      expect(appeared.token).toMatchObject({ id: OGRE, position: { x: 8, y: 8 } });
      expect(appeared.token.statBlock).toBeUndefined();
      const heights = player.of('heights:replaced').pop() as { tileHeights: { heights: number[] } };
      expect(heights.tileHeights.heights[8 * SIDE + 8]).toBe(HIDDEN_HEIGHT);
      expect(player.of('fog:cells').pop()!.revealedCells).toContain(cell(8, 8));
      // The square beside it is still the DM's.
      expect(player.raw()).not.toContain('far-oak');
      expect(player.raw()).not.toContain(FAR_DOOR.id);
    }
    // The page learns the terrain and the creature before the square opens.
    const order = ada.all.map(({ event }) => event);
    expect(order.indexOf('fog:cells')).toBeGreaterThan(order.indexOf('token:appeared'));
    expect(order.indexOf('token:appeared')).toBeGreaterThan(order.indexOf('heights:replaced'));

    ada.forget();
    await fog(dm, { op: 'hide', cells: [cell(8, 8)] });
    expect(ada.of('token:disappeared')).toEqual([{ tokenId: OGRE, mapId }]);
    // The list alone: a map's random id can hold the same digits.
    const { tileHeights } = ada.of('heights:replaced').pop() as { tileHeights: { heights: number[] } };
    expect(tileHeights.heights).not.toContain(HIDDEN_HEIGHT);
    // The DM hears of the fog alone, and has the whole grid.
    expect(dm.of('fog:updated')).toHaveLength(2);
    expect(dm.of('token:disappeared')).toEqual([]);
  });

  it('sends everything on reveal all and takes it back on hide all, but a player’s own token', async () => {
    const [dm, bo] = [await listen('dm'), await listen('bo')];
    await fog(dm, { op: 'reveal_all' });
    expect((bo.of('token:appeared') as Array<{ token: { id: string } }>).map((e) => e.token.id)).toEqual([OGRE]);
    expect(JSON.stringify(bo.of('scene:replaced').pop())).toContain('far-oak');
    // A locked door is told as a closed one, as ever.
    expect(bo.of('walls:replaced').pop()!.segments).toContainEqual({ ...FAR_DOOR, type: 'door-closed' });
    bo.forget();
    await fog(dm, { op: 'hide_all' });
    expect((bo.of('token:disappeared') as Array<{ tokenId: string }>).map((e) => e.tokenId).sort()).toEqual([ADA, GUARD, OGRE].sort());
    expect(bo.of('fog:cells').pop()!.revealedCells).toEqual([]);
  });

  it('does the same through the REST route', async () => {
    const ada = await listen('ada');
    expect((await agents.dm.post(`${base()}/fog/operation`).send({ op: 'reveal', cells: [cell(8, 8)] })).status).toBe(200);
    await settled();
    expect(ada.of('token:appeared')).toHaveLength(1);
  });

  it('says nothing of a stroke that uncovers nothing of a kind', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    ada.socket.emit('walls:request', { mapId });
    ada.socket.emit('lights:request', { mapId });
    await fog(dm, { op: 'reveal', cells: [cell(6, 2)] });
    ada.forget();
    await fog(dm, { op: 'reveal', cells: [cell(6, 1)] });
    expect(ada.of('walls:replaced')).toEqual([]);
    expect(ada.of('lights:replaced')).toEqual([]);
    expect(ada.of('token:appeared')).toEqual([]);
    expect(ada.of('heights:replaced')).toHaveLength(1);
  });

  it('keeps up with strokes sent at once, and ends on the last', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    for (let i = 0; i < 4; i++) {
      dm.socket.emit('fog:operation', { mapId, operation: { op: 'reveal', cells: [cell(8, 8), cell(7, i)] } });
      dm.socket.emit('fog:operation', { mapId, operation: { op: 'hide', cells: [cell(8, 8)] } });
    }
    await settled(900);
    expect(ada.of('fog:cells').pop()!.revealedCells).toEqual([...LEFT, ...[0, 1, 2, 3].map((y) => cell(7, y))].sort((a, b) => a - b));
    const seen = (ada.all.filter(({ event }) => event.startsWith('token:')).pop() ?? { event: 'token:disappeared' }).event;
    expect(seen).toBe('token:disappeared');
  });

  it('turns the fog on and off with everything it hides', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    expect((await agents.dm.put(base()).send({ fogEnabled: false })).status).toBe(200);
    await settled();
    expect(idsOf((ada.of('map.changed').pop() as { mapData: unknown }).mapData)).toEqual([ADA, BO, GUARD, OGRE].sort());
    expect(ada.of('walls:replaced').pop()!.segments).toHaveLength(4);
    expect(ada.of('lights:replaced').pop()!.lights).toHaveLength(2);
    ada.forget();
    expect((await agents.dm.put(base()).send({ fogEnabled: true })).status).toBe(200);
    await settled();
    expectNoSecrets(ada.raw());
    expect(idsOf((ada.of('map.changed').pop() as { mapData: unknown }).mapData)).toEqual([ADA, GUARD].sort());
    expect(ada.of('walls:replaced').pop()!.segments).toEqual([OPEN_WALL, { ...LONG_WALL, x2: 250 }]);
    expect(dm.raw()).toContain('fog:updated');
  });
});

describe('a creature moving', () => {
  const start = (dm: Ear, id: string) => dm.socket.emit('token.move.start', { tokenId: id, mapId });
  const frame = async (dm: Ear, id: string, x: number, y: number) => {
    dm.socket.emit('token.move', { tokenId: id, mapId, x, y });
    await settled(60);
  };
  const drop = async (dm: Ear, id: string, x: number, y: number, path?: unknown) => {
    dm.socket.emit('token.move.end', { tokenId: id, mapId, x, y, ...(path ? { path } : {}) });
    await settled();
  };

  it('is not told while it stays under fog: the drag, the drop or the path', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    start(dm, OGRE);
    await frame(dm, OGRE, 8, 7);
    await frame(dm, OGRE, 7, 6);
    await drop(dm, OGRE, 6, 6, [{ x: 7, y: 7 }, { x: 6, y: 6 }]);
    expect(ada.raw()).not.toContain(OGRE);
    expect(ada.of('token.moved')).toEqual([]);
  });

  it('comes into the open and goes back into the fog, frame by frame', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    start(dm, OGRE);
    await frame(dm, OGRE, 6, 6);
    // Pointed at someone in the open from under the fog: only putting it down there shows it.
    await frame(dm, OGRE, 4, 6);
    expect(ada.raw()).not.toContain(OGRE);
    await drop(dm, OGRE, 4, 6);
    expect(ada.of('token:appeared')).toHaveLength(1);
    start(dm, OGRE);
    await frame(dm, OGRE, 4, 7);
    expect(ada.of('token.moved').pop()).toMatchObject({ tokenId: OGRE, x: 4, y: 7, dragging: true });
    await frame(dm, OGRE, 6, 6);
    expect(ada.of('token:disappeared')).toEqual([{ tokenId: OGRE, mapId }]);
    ada.forget();
    await drop(dm, OGRE, 7, 7);
    expect(ada.of('token.moved')).toEqual([]);
    expect(JSON.stringify(ada.of('token:disappeared'))).not.toContain('"x"');
  });

  it('sends the squares it walked only when all of them are revealed', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    const open = [{ x: 3, y: 6 }, { x: 3, y: 7 }];
    await drop(dm, GUARD, 3, 7, open);
    expect(ada.of('token.moved').pop()).toMatchObject({ tokenId: GUARD, path: open });
    ada.forget();
    await drop(dm, GUARD, 4, 9, [{ x: 4, y: 7 }, { x: 5, y: 8 }, { x: 4, y: 9 }]);
    const [round] = ada.of('token.moved');
    expect(round).toMatchObject({ tokenId: GUARD, x: 4, y: 9 });
    expect(round.path).toBeUndefined();
    ada.forget();
    // Out of the fog: it appears, and nothing says where it came from.
    await drop(dm, OGRE, 4, 5, [{ x: 7, y: 7 }, { x: 6, y: 6 }, { x: 5, y: 5 }, { x: 4, y: 5 }]);
    expect(ada.of('token:appeared')).toHaveLength(1);
    expect(ada.of('token.moved')[0].path).toBeUndefined();
    ada.forget();
    // And back into it.
    await drop(dm, OGRE, 8, 8);
    expect(ada.of('token:disappeared')).toEqual([{ tokenId: OGRE, mapId }]);
    expect(ada.of('token.moved')).toEqual([]);
  });

  it('covering its square in the middle of a drag stops its frames at once', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    start(dm, GUARD);
    await frame(dm, GUARD, 3, 6);
    expect(ada.of('token.moved')).toHaveLength(1);
    await fog(dm, { op: 'hide_all' });
    ada.forget();
    await frame(dm, GUARD, 3, 7);
    await frame(dm, GUARD, 3, 8);
    expect(ada.of('token.moved')).toEqual([]);
  });

  it('a player’s own token is theirs in the fog, opens the ground it stands on, and no creature there', async () => {
    const [dm, ada, bo] = [await listen('dm'), await listen('ada'), await listen('bo')];
    void dm;
    await drop(bo, BO, 9, 9, [{ x: 9, y: 9 }]);
    expect(bo.of('token.moved').pop()).toMatchObject({ tokenId: BO, x: 9, y: 9 });
    const heights = (bo.of('heights:replaced').pop() as { tileHeights: { heights: number[] } }).tileHeights.heights;
    expect(heights[9 * SIDE + 9]).toBe(HIDDEN_HEIGHT);
    expect(heights[1 * SIDE + 8]).toBe(0);
    expect(JSON.stringify(bo.of('scene:replaced').pop())).toContain('far-oak');
    expect(bo.raw()).not.toContain(OGRE);
    // Another player is told nothing of it.
    expect(ada.raw()).not.toContain(BO);
    await drop(bo, BO, 8, 8);
    expect(bo.raw()).not.toContain(OGRE);
  });
});

describe('the DM’s changes to creatures and terrain', () => {
  it('a creature made, changed, hurt or deleted under fog is not told', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    const made = await agents.dm.post(`${base()}/tokens`).send({
      name: `Wolf ${runId}`, position: { x: 7, y: 7 }, size: { width: 1, height: 1 }, type: 'npc', disposition: 'hostile',
    });
    expect(made.status).toBe(201);
    await settled();
    const wolf = made.body.token.id as string;
    expect(dm.raw()).toContain(wolf);
    expect((await agents.dm.put(`${base()}/tokens/${OGRE}`).send({ hp: { current: 5, max: 59, temp: 0 }, conditions: ['Prone'] })).status).toBe(200);
    await settled();
    expect((await agents.dm.delete(`${base()}/tokens/${wolf}`)).status).toBe(200);
    await settled();
    expect(ada.of('map.changed').length).toBeGreaterThan(0);
    expectNoSecrets(ada.raw());
    expect(ada.raw()).not.toContain(wolf);
    expect(ada.raw()).not.toContain(`Wolf ${runId}`);
  });

  it('a player’s own change is answered without what is under fog', async () => {
    const answer = await agents.ada.put(`${base()}/tokens/${ADA}`).send({ rotation: 90 });
    expect(answer.status).toBe(200);
    expectNoSecrets(answer.text);
    expect(answer.body.token.id).toBe(ADA);
  });

  it('edits under fog go to the DM alone, and those in the open to everyone', async () => {
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    ada.socket.emit('walls:request', { mapId });
    ada.socket.emit('lights:request', { mapId });
    // Settle what a new page is sent once, before looking at what an edit sends.
    await fog(dm, { op: 'hide', cells: [cell(9, 0)] });
    await fog(dm, { op: 'reveal', cells: [cell(4, 0)] });
    ada.forget();
    dm.forget();
    const added = wall(300, 50, 300, 100);
    dm.socket.emit('wall:add', { mapId, segment: added });
    dm.socket.emit('wall:update', { mapId, segment: { ...FAR_DOOR, type: 'door-open' } });
    dm.socket.emit('light:update', { mapId, light: { ...FAR_LIGHT, enabled: false } });
    await settled();
    const heights = squares.map((i) => (i % SIDE < 5 ? OPEN_HEIGHT : 11));
    expect((await agents.dm.put(`${base()}/heights`).send({ heights })).status).toBe(200);
    const ground = squares.map((i) => (i % SIDE < 5 ? 1 : 8));
    expect((await agents.dm.put(`${base()}/scene`).send({ ground, props: [prop('open-oak', 0, 0), prop('new-oak', 7, 7)] })).status).toBe(200);
    await settled();
    expect(dm.of('wall:added')).toHaveLength(1);
    expect(dm.of('heights:replaced').length).toBeGreaterThan(0);
    // Not even that something changed.
    expect(ada.all).toEqual([]);

    const near = wall(150, 100, 150, 150);
    dm.socket.emit('wall:add', { mapId, segment: near });
    await settled();
    expect(ada.of('walls:replaced').pop()!.segments).toContainEqual(near);
    expect(ada.raw()).not.toContain(added.id);
  });
});

describe('fog and lighting together', () => {
  // Dark but for what each creature sees by itself: twelve squares, so the whole board.
  const dark = (data: Record<string, unknown> = {}) => reset({ lightingEnabled: true, globalIllumination: false, wallSegments: toJson([]), lights: toJson([]), ...data });

  it('a creature is sent only where the fog is clear and a token of the player’s sees it', async () => {
    await dark();
    expect(idsOf((await agents.ada.get(base())).body.map)).toEqual([ADA, GUARD].sort());
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    await fog(dm, { op: 'reveal', cells: [cell(8, 8)] });
    expect(ada.of('token:appeared')).toHaveLength(1);
    // Behind a wall, it stays out of sight however clear the fog.
    await dark({ wallSegments: toJson([wall(350, 0, 350, 500)]) });
    const again = await listen('ada');
    await fog(dm, { op: 'reveal', cells: [cell(8, 8)] });
    expect(again.raw()).not.toContain(OGRE);
    await fog(dm, { op: 'hide', cells: [cell(8, 8)] });
    expect(again.raw()).not.toContain(OGRE);
  });

  it('a player moving their own token is told nothing of what the fog hides', async () => {
    await dark();
    const ada = await listen('ada');
    ada.socket.emit('token.move.end', { tokenId: ADA, mapId, x: 2, y: 2 });
    await settled();
    expect(ada.of('token:appeared').length).toBeGreaterThan(0);
    expect(ada.raw()).not.toContain(OGRE);
  });

  it('the walls go out whole, as the page works out its sight from them, and the rest does not', async () => {
    await dark({ ...terrain() });
    const answer = (await agents.ada.get(base())).body.map;
    expect(answer.wallSegments).toHaveLength(4);
    expect(answer.wallSegments.find((w: { id: string }) => w.id === FAR_DOOR.id).type).toBe('door-closed');
    expect(JSON.stringify(answer.tileHeights)).not.toContain(String(HIDDEN_HEIGHT));
    expect(JSON.stringify(answer.scene)).not.toContain('far-oak');
  });
});

describe('the spirit plane, other maps and roles', () => {
  it('a player who crosses over is sent the spirits the fog leaves clear, and no others', async () => {
    const near = randomUUID();
    const far = randomUUID();
    await reset({
      tokens: toJson([
        ...tokens().map((t) => (t.id === ADA ? { ...t, layer: 'spirit' } : t)),
        token(near, 'Wisp', 2, 7, { layer: 'spirit' }), token(far, 'Wraith', 7, 7, { layer: 'spirit' }),
      ]),
    });
    expect(idsOf((await agents.ada.get(base())).body.map)).toEqual([ADA, near].sort());
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    await fog(dm, { op: 'reveal', cells: [cell(7, 7), cell(8, 8)] });
    expect((ada.of('token:appeared') as Array<{ token: { id: string } }>).map((e) => e.token.id)).toEqual([far]);
    expect(ada.raw()).not.toContain(OGRE);
  });

  it('switching to a map with fog sends it as each player knows it', async () => {
    const other = await prisma.map.create({
      data: { campaignId, name: 'Camp', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: SIDE, height: SIDE, gridSize: 50, tokens: [], annotations: [], fogEnabled: false },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: other.id } });
    const ada = await listen('ada');
    // While the table is elsewhere, the map and its fog are the DM's.
    const dm = await listen('dm');
    await fog(dm, { op: 'hide', cells: [cell(4, 0)] });
    expect(ada.raw()).not.toContain(mapId);
    expect((await agents.dm.put(`${base()}/set-current`).send({})).status).toBe(200);
    await settled();
    expect(idsOf((ada.of('map.changed').pop() as { mapData: unknown }).mapData)).toEqual([ADA, GUARD].sort());
    expectNoSecrets(ada.raw());
  });
});

describe('a fight', () => {
  const fight = (zones: SpellZone[] = []) => {
    const state = getState(campaignId);
    setState(campaignId, {
      ...state, active: true, round: 1, currentTokenId: ADA, turn: freshTurn(), zones,
      combatants: [ADA, GUARD, OGRE].map((tokenId) => ({
        tokenId, mapId, name: 'x', imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null,
      })),
    });
  };
  const area = (extra: Partial<SpellZone>): SpellZone => ({
    id: randomUUID(), spell: 'Moonbeam', casterId: GUARD, mapId, shape: 'cylinder', sizeFeet: 5, center: { x: 8, y: 7 }, save: null,
    slotLevel: 2, spared: [], concentration: true, ...extra,
  });
  const zonesTo = async (player: Ear) => {
    player.forget();
    player.socket.emit('initiative.request_state');
    await settled(200);
    return (player.of('initiative.state').pop() as { zones: SpellZone[] }).zones;
  };

  type Order = { combatants: Array<{ tokenId: string; hp: unknown }>; currentTokenId: string | null; turn: unknown; round: number };
  const orders = (ear: Ear) => ear.of('initiative.state') as unknown as Order[];
  const idsIn = (order: Order) => order.combatants.map((c) => c.tokenId);
  const order = async (ear: Ear) => {
    ear.forget();
    ear.socket.emit('initiative.request_state');
    return heard(() => orders(ear)[0]);
  };
  /** Waits for what is looked for among what was heard. */
  const heard = async <T>(find: () => T | undefined): Promise<T> => {
    for (let tries = 0; tries < 200; tries++) {
      const found = find();
      if (found !== undefined) return found;
      await settled(20);
    }
    throw new Error(`Never heard: ${find.toString()}`);
  };
  const everyone = async () => [await listen('dm'), await listen('ada'), await listen('watcher')] as const;

  it('leaves a creature under fog out of a player’s order, and the party in it wherever it stands', async () => {
    fight();
    const state = getState(campaignId);
    setState(campaignId, {
      ...state,
      combatants: [...state.combatants, { ...state.combatants[0], tokenId: BO }],
      reactionsSpent: [OGRE], marks: [{ kind: 'sap', attackerId: OGRE, targetId: ADA, turnEndsLeft: 1 }],
    });
    const [dm, ada, watcher] = await everyone();
    expect(idsIn(await order(dm))).toEqual([ADA, GUARD, OGRE, BO]);
    for (const player of [ada, watcher]) {
      const seen = await order(player);
      expect(idsIn(seen)).toEqual([ADA, GUARD, BO]);
      expect(JSON.stringify(seen)).not.toContain(OGRE);
      expect(JSON.stringify(seen)).not.toContain('"position"');
      expect(player.raw()).not.toContain(OGRE_NAME);
    }
  });

  it('is nobody’s turn to a player while a creature under fog acts', async () => {
    fight();
    getState(campaignId).currentTokenId = OGRE;
    const [dm, ada] = await everyone();
    expect(await order(dm)).toMatchObject({ currentTokenId: OGRE });
    expect(await order(ada)).toMatchObject({ currentTokenId: null, turn: null, round: 1 });
  });

  it('lists the creature once the fog is lifted, takes it off when it falls again, and sends no order that names the same', async () => {
    fight();
    const [dm, ada] = await everyone();
    await Promise.all([order(dm), order(ada)]);
    ada.forget();
    await fog(dm, { op: 'reveal', cells: [cell(8, 8)] });
    const shown = await heard(() => orders(ada).find((sent) => idsIn(sent).includes(OGRE)));
    expect(shown.combatants.find((c) => c.tokenId === OGRE)?.hp).toEqual({ current: 59, max: 59, temp: 0 });
    // The creature is on the map before it is in the order.
    const events = ada.all.map(({ event }) => event);
    expect(events.indexOf('token:appeared')).toBeLessThan(events.indexOf('initiative.state'));
    ada.forget();
    await fog(dm, { op: 'reveal', cells: [cell(6, 1)] });
    expect(orders(ada)).toEqual([]);
    await fog(dm, { op: 'hide', cells: [cell(8, 8)] });
    await heard(() => orders(ada).find((sent) => !idsIn(sent).includes(OGRE)));
  });

  it('follows a creature that walks out of the fog and back', async () => {
    fight();
    const [dm, ada] = await everyone();
    await Promise.all([order(dm), order(ada)]);
    for (const [x, listed] of [[4, true], [8, false]] as const) {
      ada.forget();
      dm.socket.emit('token.move.end', { tokenId: OGRE, mapId, x, y: 7 });
      await heard(() => orders(ada).find((sent) => idsIn(sent).includes(OGRE) === listed));
    }
  });

  it('follows sight on a lit map: a door, a light and a player’s own step', async () => {
    // A wall across the map with a door in it, between Ada and the creatures.
    const across = (type: string) => [wall(0, 350, 50, 350), wall(100, 350, 500, 350), { ...wall(50, 350, 100, 350, type), id: FAR_DOOR.id }];
    await reset({ fogEnabled: false, lightingEnabled: true, globalIllumination: true, tileHeights: Prisma.DbNull, scene: Prisma.DbNull, wallSegments: toJson(across('door-closed')), lights: toJson([]) });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === OGRE ? { ...t, position: { x: 1, y: 6 } } : t.id === GUARD ? { ...t, position: { x: 9, y: 9 } } : { ...t, sightRadius: 1 }))) } });
    fight();
    const [dm, ada, watcher] = await everyone();
    expect(idsIn(await order(ada))).toEqual([ADA]);
    expect(idsIn(await order(watcher))).toEqual([ADA]);
    ada.forget();
    dm.socket.emit('wall:update', { mapId, segment: across('door-open')[2] });
    await heard(() => orders(ada).find((sent) => idsIn(sent).includes(OGRE)));
    // Out of the doorway's line.
    ada.forget();
    ada.socket.emit('token.move.end', { tokenId: ADA, mapId, x: 6, y: 1 });
    await heard(() => orders(ada).find((sent) => !idsIn(sent).includes(OGRE)));
    ada.socket.emit('token.move.end', { tokenId: ADA, mapId, x: 1, y: 1 });
    await heard(() => orders(ada).find((sent) => idsIn(sent).includes(OGRE)));
    // The daylight goes, and a lamp is lit beside the creature.
    ada.forget();
    expect((await agents.dm.put(base()).send({ globalIllumination: false })).status).toBe(200);
    await heard(() => orders(ada).find((sent) => !idsIn(sent).includes(OGRE)));
    dm.socket.emit('light:add', { mapId, light: { id: randomUUID(), x: 75, y: 175, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true } });
    await heard(() => orders(ada).find((sent) => idsIn(sent).includes(OGRE)));
    expect(orders(watcher).every((sent) => !idsIn(sent).includes(OGRE))).toBe(true);
  });

  it('names no creature under fog in the log, now or in its history', async () => {
    fight();
    getState(campaignId).currentTokenId = OGRE;
    const [dm, ada, watcher] = await everyone();
    const checked = await ask(dm.socket, 'combat.check', { tokenId: OGRE, skill: 'perception' });
    expect(checked.ok).toBe(true);
    dm.socket.emit('dice.roll', { expression: '1d20', characterName: OGRE_NAME, purpose: `${OGRE_NAME} looks about` });
    // By hand, as for a hidden creature: the roll is sent, and is nobody's.
    const byHand = await heard(() => ada.of('dice.rolled')[0]);
    expect(byHand).toMatchObject({ characterName: 'Unknown creature', purpose: 'Unknown creature looks about' });
    expect((await heard(() => dm.of('dice.rolled')[1])).characterName).toBe(OGRE_NAME);
    // A blow that lands on Ada is told, as an unknown creature's.
    await prisma.map.update({ where: { id: mapId }, data: { tileHeights: Prisma.DbNull, tokens: toJson(tokens().map((t) => (t.id === OGRE ? { ...t, position: { x: 5, y: 1 } } : t.id === ADA ? { ...t, position: { x: 4, y: 1 } } : t))) } });
    ada.forget();
    jest.spyOn(d20, 'rollDie').mockReturnValue(15);
    expect(await ask(dm.socket, 'combat.attack', { attackerId: OGRE, targetId: ADA, action: 0 })).toMatchObject({ ok: true });
    const blow = await heard(() => ada.of('dice.rolled')[0]);
    expect(blow).toMatchObject({ characterName: 'Unknown creature', play: { targets: [{ id: ADA }] } });
    expect(ada.raw() + watcher.raw()).not.toContain(OGRE_NAME);
    expect(ada.raw() + watcher.raw()).not.toContain(OGRE);

    for (const who of ['ada', 'watcher']) {
      const history = await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls`);
      expect(history.status).toBe(200);
      expect(history.text).not.toContain(OGRE_NAME);
      expect(history.text).not.toMatch(/withheldFrom|sentAs/);
      expect(history.text.match(/Unknown creature looks about/g)).toHaveLength(1);
    }
    const whole = await agents.dm.get(`/api/campaigns/${campaignId}/dice-rolls`);
    expect(whole.text).toContain(`${OGRE_NAME} looks about`);
    expect(whole.text).not.toMatch(/withheldFrom|sentAs/);
  });

  it('names none in the chat, nor in a question to a player', async () => {
    const [dm, ada] = await everyone();
    const io = getSocketInstance();
    await tellTable(io, campaignId, `${OGRE_NAME} casts Fog Cloud`, false);
    await tellTable(io, campaignId, 'Guard casts Fog Cloud', false);
    await heard(() => ada.of('chat.system')[0]);
    expect(ada.of('chat.system').map((line) => line.content)).toEqual(['Guard casts Fog Cloud']);
    expect(dm.of('chat.system')).toHaveLength(2);
    const history = await agents.ada.get(`/api/campaigns/${campaignId}/messages`);
    expect(history.text).toContain('Guard casts Fog Cloud');
    expect(history.text).not.toContain(OGRE_NAME);
    expect((await agents.dm.get(`/api/campaigns/${campaignId}/messages`)).text).toContain(`${OGRE_NAME} casts Fog Cloud`);

    const answer = askReaction(io, campaignId, { token: { id: ADA, name: 'Ada', controlledBy: adaId }, text: `${OGRE_NAME} hits Ada for 9 damage.`, options: ['Shield'] });
    const prompt = await heard(() => ada.of('combat.prompt')[0]);
    expect(prompt).toMatchObject({ text: 'An unseen creature hits Ada for 9 damage.', options: ['Shield'] });
    ada.socket.emit('combat.react', { promptId: prompt.promptId, choice: null });
    expect(await answer).toBeNull();
    expect(ada.raw()).not.toContain(OGRE_NAME);
  });

  it('closes a check asked of a player when the table goes to another map, and says why', async () => {
    const other = await prisma.map.create({
      data: { campaignId, name: 'Next', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: SIDE, height: SIDE, gridSize: 50, tokens: [], annotations: [], fogEnabled: false },
    });
    const [dm, ada] = await everyone();
    const answered = ask(dm.socket, 'combat.check', { tokenId: ADA, skill: 'perception', ask: true });
    const prompt = await heard(() => ada.of('combat.prompt')[0]);
    expect((await agents.dm.put(`/api/campaigns/${campaignId}/maps/${other.id}/set-current`).send({})).status).toBe(200);
    expect(await answered).toEqual({ ok: false, error: 'The table went to another map before Ada rolled' });
    expect(await heard(() => ada.of('combat.promptClosed')[0])).toEqual({ promptId: prompt.promptId, choice: null, reason: 'moved' });
  });

  it('tells of a spell’s area only the squares a player knows', async () => {
    const [ada, dm] = [await listen('ada'), await listen('dm')];
    fight([area({})]);
    expect(await zonesTo(ada)).toEqual([]);
    expect(await zonesTo(dm)).toHaveLength(1);
    // Across the fog's edge: the squares this side of it, and not where it was aimed.
    fight([area({ center: { x: 5, y: 5 } })]);
    const [part] = await zonesTo(ada);
    expect(part.cells!.sort((a, b) => a.y - b.y)).toEqual([{ x: 4, y: 4 }, { x: 4, y: 5 }, { x: 4, y: 6 }]);
    expect(part.center!.x).toBe(4);
    // An aura goes with its caster.
    fight([area({ shape: 'emanation', center: null, sizeFeet: 15, casterId: OGRE })]);
    expect(await zonesTo(ada)).toEqual([]);
    fight([area({ shape: 'emanation', center: null, sizeFeet: 15, casterId: GUARD })]);
    expect(await zonesTo(ada)).toHaveLength(1);
    // The caster's own player placed it, and is told of all of it.
    fight([area({ casterId: ADA })]);
    expect(await zonesTo(ada)).toEqual([expect.objectContaining({ center: { x: 8, y: 7 } })]);
    // Uncovering it tells of it at once.
    fight([area({})]);
    ada.forget();
    await fog(dm, { op: 'reveal', cells: [cell(8, 7)] });
    expect((ada.of('initiative.state').pop() as { zones: SpellZone[] }).zones).toHaveLength(1);
  });

  it('refuses an attack on a creature under fog as on one that is not there, with nothing of where it is', async () => {
    const ada = await listen('ada');
    const nowhere = await ask(ada.socket, 'combat.attack', { attackerId: ADA, targetId: randomUUID(), action: 0 });
    const hidden = await ask(ada.socket, 'combat.attack', { attackerId: ADA, targetId: OGRE, action: 0 });
    expect(hidden).toEqual(nowhere);
    expect(hidden.ok).toBe(false);
    // The DM's attack goes by the board as it is.
    const dm = await listen('dm');
    jest.spyOn(d20, 'rollDie').mockImplementation((sides) => Math.ceil(sides / 2));
    const far = await ask(dm.socket, 'combat.attack', { attackerId: OGRE, targetId: ADA, action: 0 });
    expect(far.error).toBe('Ada is behind total cover (raised ground)');
  });

  it('what the DM does to a creature under fog reaches no player with its place', async () => {
    fight();
    const [dm, ada] = [await listen('dm'), await listen('ada')];
    jest.spyOn(d20, 'rollDie').mockImplementation((sides) => Math.min(sides, 19));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === GUARD ? { ...t, position: { x: 7, y: 8 } } : t))) } });
    const hit = await ask(dm.socket, 'combat.attack', { attackerId: GUARD, targetId: OGRE, action: 0 });
    expect(hit).toMatchObject({ ok: true, hit: true });
    await settled();
    expect(ada.of('map.changed').length).toBeGreaterThan(0);
    for (const { mapData } of ada.of('map.changed') as Array<{ mapData: unknown }>) expect(idsOf(mapData)).toEqual([ADA]);
    expect(ada.raw()).not.toMatch(/"position":\{"x":[78],"y":8\}/);
  });

  it('offers a player no attack on a creature that leaves from under the fog, and offers one on a creature seen to leave', async () => {
    const bow = { hp: { current: 30, maximum: 30, temporary: 0 }, attacks: [{ name: 'Sword', attackBonus: 5, damage: '1d8+3', damageType: 'slashing', range: 'Melee' }] };
    await prisma.character.update({ where: { id: adaSheet }, data: { data: toJson(bow) } });
    const place = (x: number) => prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === ADA ? { ...t, position: { x: 4, y: 5 } } : t.id === OGRE ? { ...t, position: { x, y: 6 } } : t))) },
    });
    const flee = async () => {
      fight();
      setState(campaignId, { ...getState(campaignId), currentTokenId: OGRE });
      const [dm, ada] = [await listen('dm'), await listen('ada')];
      dm.socket.emit('token.move.end', { tokenId: OGRE, mapId, x: 8, y: 9 });
      await settled();
      return ada;
    };
    await place(5);
    const blind = await flee();
    expect(getState(campaignId).opportunities).toEqual([]);
    expect(blind.raw()).not.toContain('"opportunities":[{');
    await place(4);
    const sawIt = await flee();
    expect(getState(campaignId).opportunities).toHaveLength(1);
    // It is under the fog now, and may still be struck where it was.
    jest.spyOn(d20, 'rollDie').mockImplementation((sides) => Math.ceil(sides / 2));
    expect(await ask(sawIt.socket, 'combat.attack', { attackerId: ADA, targetId: OGRE, action: 0, opportunity: true })).toMatchObject({ ok: true });
  });
});
