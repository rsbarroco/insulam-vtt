/**
 * The figure a character stands as in the tactical view. The character holds
 * it as it holds its token picture: whoever may edit the character sets it,
 * its tokens are copies that follow, and its pictures are checked, opened to
 * the table and counted as uses in the same way.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-character-figure-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { Token } from '../../websocket/shared';

const app = createTestApp();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
const made = { kind: 'made', recipe: { v: 1, parts: { hair: 'long', body: 'tall' }, colours: { hair: '#aa3311' } } } as const;
const address = (id: string) => `/api/assets/tokens/${id}`;
const pictured = (front: string, back?: string) => ({ kind: 'picture', front: address(front), ...(back && { back: address(back) }), scale: 1.2, footX: 0.5, footY: 0.95 }) as const;

type Agent = ReturnType<typeof request.agent>;
let dmId: string, playerId: string, otherId: string, strangerId: string;
let campaignId: string, mapId: string, elsewhereId: string, elsewhereMapId: string, heroId: string;
let dm: Agent, player: Agent, other: Agent, stranger: Agent;
const HERO = randomUUID(), WOLF = randomUUID(), AWAY = randomUUID();

const login = async (email: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
/** A picture uploaded through the route the dialog uses. */
async function upload(who: Agent, fields: Record<string, string> = { scope: 'USER' }): Promise<string> {
  const req = who.post('/api/assets/upload').field('type', 'TOKEN');
  for (const [name, value] of Object.entries(fields)) req.field(name, value);
  const res = await req.attach('file', PNG, { filename: 'figure.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body.asset.id;
}
const put = (who: Agent, body: object, id = heroId) => who.put(`/api/characters/${id}`).send(body);
const figureOf = async (id = heroId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).figure;
const token = async (id: string, map = mapId) =>
  readTokens((await prisma.map.findUniqueOrThrow({ where: { id: map } })).tokens).find((t) => t.id === id) as Token;
const setRole = (role: 'PLAYER' | 'SPECTATOR') =>
  prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { role } });

beforeAll(async () => {
  const users = await Promise.all(['CFig DM', 'CFig Player', 'CFig Other', 'CFig Stranger'].map((displayName) => createTestUser({ displayName })));
  [dmId, playerId, otherId, strangerId] = users.map((u) => u.id);
  campaignId = (await createTestCampaign(dmId, { name: 'Character figures' })).id;
  elsewhereId = (await createTestCampaign(strangerId, { name: 'Character figures elsewhere' })).id;
  heroId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', data: {} } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: strangerId, campaignId: elsewhereId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId: elsewhereId, role: 'PLAYER', characterIds: [] },
    ],
  });
  const base = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {} };
  const map = (campaign: string, tokens: object[]) =>
    prisma.map.create({
      data: {
        campaignId: campaign, name: 'Hall', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [],
        fogEnabled: false, lightingEnabled: false, tokens: toJson(tokens),
      },
    });
  mapId = (await map(campaignId, [
    { ...base, id: HERO, name: 'Hero', imageUrl: 'https://example.com/hero.png', characterId: heroId, controlledBy: playerId, position: { x: 1, y: 1 } },
    { ...base, id: WOLF, name: 'Wolf', controlledBy: playerId, position: { x: 2, y: 1 } },
  ])).id;
  elsewhereMapId = (await map(elsewhereId, [{ ...base, id: AWAY, name: 'Hero', characterId: heroId, position: { x: 1, y: 1 } }])).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  // One after another: an address may have two password checks running at once.
  const agents: Agent[] = [];
  for (const user of users) agents.push(await login(user.email));
  [dm, player, other, stranger] = agents;
});

beforeEach(async () => {
  expect((await put(player, { figure: null })).status).toBe(200);
});

afterAll(async () => {
  const campaigns = [campaignId, elsewhereId];
  const users = [dmId, playerId, otherId, strangerId];
  await prisma.campaign.updateMany({ where: { id: { in: campaigns } }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.character.deleteMany({ where: { userId: { in: users } } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: users } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

describe("who may set a character's figure", () => {
  it('lets its owner, whose tokens then stand as it in every campaign they play in', async () => {
    const res = await put(player, { figure: made });
    expect(res.status).toBe(200);
    expect(res.body.character.figure).toEqual(made);
    expect(await figureOf()).toEqual(made);
    expect((await token(HERO)).figure).toEqual(made);
    // The figure alone changed: the round picture stays.
    expect((await token(HERO)).imageUrl).toBe('https://example.com/hero.png');
    expect((await token(AWAY, elsewhereMapId)).figure).toEqual(made);
    expect((await token(WOLF)).figure).toBeUndefined();

    expect((await put(player, { figure: null })).status).toBe(200);
    expect((await token(HERO)).figure).toBeNull();
  });

  it('lets the DM of its campaign, who repaints only their own tables', async () => {
    expect((await put(dm, { figure: made })).status).toBe(200);
    expect((await token(HERO)).figure).toEqual(made);
    expect((await token(AWAY, elsewhereMapId)).figure).toBeNull();
  });

  it('refuses another player, a stranger, and an owner made a spectator', async () => {
    expect((await put(other, { figure: made })).status).toBe(403);
    expect((await put(stranger, { figure: made })).status).toBe(404);
    await setRole('SPECTATOR');
    const asSpectator = await put(player, { figure: made });
    await setRole('PLAYER');
    expect(asSpectator.status).toBe(403);
    expect(await figureOf()).toBeNull();
    expect((await token(HERO)).figure).toBeNull();
  });

  it('refuses a figure that is not one', async () => {
    expect((await put(player, { figure: { ...pictured(randomUUID()), scale: 40 } })).status).toBe(400);
    expect((await put(player, { figure: { kind: 'made', recipe: { v: 1, parts: {}, colours: { skin: 'red' } } } })).status).toBe(400);
    expect(await figureOf()).toBeNull();
  });
});

describe('its tokens', () => {
  const place = (body: object) =>
    dm.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Hero', position: { x: 4, y: 4 }, characterId: heroId, ...body });

  it('start with it, unless the request says otherwise', async () => {
    await put(player, { figure: made });
    expect((await place({})).body.token.figure).toEqual(made);
    expect((await place({ figure: null })).body.token.figure).toBeNull();
  });

  it('keep what the DM gave one of them until the character changes it, and through a save that does not', async () => {
    await put(player, { figure: made });
    const beast = { ...made, recipe: { ...made.recipe, parts: { body: 'wolf' } } };
    expect((await dm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${HERO}`).send({ figure: beast })).status).toBe(200);
    // The same figure with its keys in another order is no change.
    const same = { recipe: { colours: made.recipe.colours, parts: { body: 'tall', hair: 'long' }, v: 1 }, kind: 'made' };
    expect((await put(player, { figure: same, name: 'Hero' })).status).toBe(200);
    expect((await token(HERO)).figure).toEqual(beast);
    await put(player, { figure: { ...made, recipe: { ...made.recipe, parts: {} } } });
    expect((await token(HERO)).figure).toMatchObject({ recipe: { parts: {} } });
  });
});

describe('its pictures', () => {
  it("are the player's own uploads, to their campaign or themselves, and the table sees them once used", async () => {
    const front = await upload(player);
    const back = await upload(player);
    await upload(player, { scope: 'CAMPAIGN', campaignId });
    expect((await other.get(address(back))).status).toBe(404);
    // A bare id is stored as its full address.
    expect((await put(player, { figure: { ...pictured(front, back), front } })).status).toBe(200);
    expect(await figureOf()).toEqual(pictured(front, back));
    // Read through the character itself, not only through a token.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: [] } });
    for (const id of [front, back]) {
      expect((await other.get(address(id))).status).toBe(200);
      expect((await dm.get(address(id))).status).toBe(200);
    }
    const tokens = [{ id: HERO, name: 'Hero', imageUrl: '', characterId: heroId, controlledBy: playerId, position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true }];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  });

  it("cannot be someone else's private picture, nor an address elsewhere, on any write", async () => {
    const secret = await upload(other);
    const own = await upload(player);
    for (const figure of [pictured(secret), pictured(own, secret), { ...pictured(own), front: '/api/campaigns' }]) {
      expect((await put(player, { figure })).status).toBe(403);
      expect((await player.post('/api/characters').send({ name: 'New', data: {}, figure })).status).toBe(403);
    }
    expect((await player.get(address(secret))).status).toBe(404);
    expect(await figureOf()).toBeNull();
  });

  it('may stay when the DM saves a character whose player alone may use them', async () => {
    const front = await upload(player);
    await put(player, { figure: pictured(front) });
    expect((await put(dm, { figure: { ...pictured(front), scale: 2 } })).status).toBe(200);
    expect(await figureOf()).toMatchObject({ scale: 2 });
  });

  it('count as uses: deleting one asks first and names the character', async () => {
    const [front, back] = [await upload(player), await upload(player)];
    await put(player, { figure: pictured(front, back) });
    const res = await player.delete(`/api/assets/${back}`);
    expect(res.status).toBe(409);
    expect((res.body.usage as Array<{ kind: string; name: string }>)).toContainEqual(expect.objectContaining({ kind: 'character', name: 'Hero' }));
  });

  it('may not be put in the campaign library by a spectator', async () => {
    await setRole('SPECTATOR');
    const res = await player.post('/api/assets/upload').field('type', 'TOKEN').field('scope', 'CAMPAIGN').field('campaignId', campaignId)
      .attach('file', PNG, { filename: 'figure.png', contentType: 'image/png' });
    await setRole('PLAYER');
    expect(res.status).toBe(403);
  });
});

it('goes with a character made with one, and with a copy', async () => {
  const front = await upload(player);
  const created = await player.post('/api/characters').send({ name: 'Twin', data: {}, figure: pictured(front) });
  expect(created.status).toBe(201);
  expect(created.body.character.figure).toEqual(pictured(front));
  const copy = await player.post(`/api/characters/${created.body.character.id}/copy`);
  expect(copy.body.character.figure).toEqual(pictured(front));
});
