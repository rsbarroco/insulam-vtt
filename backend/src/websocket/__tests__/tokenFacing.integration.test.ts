/**
 * A drop says the squares it walked, and the token is left facing the way its
 * last step went: stored, and told to everyone who is told of the move, but
 * not of an obscured token to those who are sent only its shape.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string, playerId: string, campaignId: string, dmCookie: string, playerCookie: string;

interface Moved { x: number; y: number; facing?: number; path?: unknown }

const goblin = (fields: object = {}) => ({
  id: randomUUID(), name: 'Goblin', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 },
  layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...fields,
});

async function newMap(token: unknown, fields: object = {}): Promise<string> {
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Facing', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50,
      tokens: toJson([token]), annotations: [], fogEnabled: false, lightingEnabled: false, ...fields,
    },
  });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  return map.id;
}
const storedToken = async (mapId: string) =>
  readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens)[0];

/** The DM drops the token, and what each of the two is then told. */
async function drop(mapId: string, data: object): Promise<{ dm: Moved; player: Moved }> {
  const dm = await server.connectAndAuth(dmCookie, campaignId);
  const player = await server.connectAndAuth(playerCookie, campaignId);
  const told = Promise.all([waitForEvent<Moved>(dm, 'token.moved'), waitForEvent<Moved>(player, 'token.moved')]);
  dm.emit('token.move.end', { mapId, ...data });
  const [toDm, toPlayer] = await told;
  dm.disconnect();
  player.disconnect();
  return { dm: toDm, player: toPlayer };
}

beforeAll(async () => {
  const [dm, player] = await Promise.all(['dm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `facing-${name}-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: name } })));
  [dmId, playerId] = [dm.id, player.id];
  campaignId = (await prisma.campaign.create({ data: { name: `Facing ${runId}`, ownerId: dmId, vibeSettings: {}, status: 'ACTIVE' } })).id;
  await prisma.campaignMembership.createMany({
    data: [{ userId: dmId, campaignId, role: 'DM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }],
  });
  server = await createWsTestServer();
  dmCookie = await server.loginAs(dmId);
  playerCookie = await server.loginAs(playerId);
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, playerId] } } });
  await prisma.$disconnect();
});

it('passes on the squares walked and keeps the facing they end with', async () => {
  const token = goblin({ facing: 2 });
  const mapId = await newMap(token);
  const path = [{ x: 1, y: 2 }, { x: 2, y: 3 }, { x: 2, y: 4 }];
  const told = await drop(mapId, { tokenId: token.id, x: 2, y: 4, path });
  expect(told.dm).toMatchObject({ x: 2, y: 4, facing: 0, path });
  expect(told.player).toMatchObject({ x: 2, y: 4, facing: 0, path });
  expect(await storedToken(mapId)).toMatchObject({ position: { x: 2, y: 4 }, facing: 0 });
});

it('takes a drop with no path, or one that is no walk, as a straight one', async () => {
  const token = goblin();
  const mapId = await newMap(token);
  const told = await drop(mapId, { tokenId: token.id, x: 5, y: 1, path: [{ x: 9, y: 9, note: 'x' }] });
  expect(told.player).toMatchObject({ x: 5, y: 1, facing: 1 });
  expect(told.player).not.toHaveProperty('path');
  expect((await storedToken(mapId)).facing).toBe(1);
});

it('does not tell a player which way an obscured token faces', async () => {
  const token = goblin({ obscured: true });
  const mapId = await newMap(token);
  const told = await drop(mapId, { tokenId: token.id, x: 1, y: 4 });
  expect(told.dm.facing).toBe(0);
  expect(told.player).not.toHaveProperty('facing');
});

it('keeps the squares walked from a player on a lit map, where some may be out of sight', async () => {
  const token = goblin({ controlledBy: playerId });
  const mapId = await newMap(token, { lightingEnabled: true, globalIllumination: true });
  const told = await drop(mapId, { tokenId: token.id, x: 2, y: 1, path: [{ x: 2, y: 1 }] });
  expect(told.dm.path).toEqual([{ x: 2, y: 1 }]);
  expect(told.player).toMatchObject({ x: 2, y: 1, facing: 1 });
  expect(told.player).not.toHaveProperty('path');
});
