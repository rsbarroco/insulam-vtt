/**
 * A token's figure and facing: who may set them, whose pictures they may
 * name, who is sent them, and where they go with the token (templates, the
 * creature library, an exported campaign, another map).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-figures-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';
import type { Token } from '../../websocket/shared';

const app = createTestApp();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
const made = { kind: 'made', recipe: { v: 1, parts: { hair: 'long' }, colours: { hair: '#aa3311' } } } as const;
const address = (id: string) => `/api/assets/tokens/${id}`;
const statBlock = { ac: 10, hpMax: 4, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, challengeRating: '0' };
const pictured = (front: string, back?: string) => ({ kind: 'picture', front: address(front), ...(back && { back: address(back) }), scale: 1, footX: 0.5, footY: 0.95 }) as const;

let dmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, heroId: string;
let dm: ReturnType<typeof request.agent>, player: ReturnType<typeof request.agent>, other: ReturnType<typeof request.agent>;
const campaigns: string[] = [];
const HERO = randomUUID(), WOLF = randomUUID(), MASKED = randomUUID();

async function asset(uploadedById: string): Promise<string> {
  const filename = `${randomUUID()}.png`;
  const filePath = path.join(UPLOAD_DIR, filename);
  fs.writeFileSync(filePath, PNG);
  return (await prisma.asset.create({
    data: { type: 'TOKEN', scope: 'USER', uploadedById, filename, originalName: filename, mimeType: 'image/png', fileSize: PNG.length, filePath, name: filename },
  })).id;
}
const login = async (email: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const maps = () => `/api/campaigns/${campaignId}/maps/${mapId}`;
const put = (who: typeof dm, tokenId: string, body: object) => who.put(`${maps()}/tokens/${tokenId}`).send(body);
const stored = async (tokenId: string) =>
  readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === tokenId) as Token;

beforeAll(async () => {
  const [d, p, o] = await Promise.all(['Figure DM', 'Figure Player', 'Figure Other'].map((displayName) => createTestUser({ displayName })));
  [dmId, playerId, otherId] = [d.id, p.id, o.id];
  campaignId = (await createTestCampaign(dmId, { name: 'Figures' })).id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  heroId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', data: {} } })).id;
  const base = {
    imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {},
  };
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Hall', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [],
      fogEnabled: false, lightingEnabled: false,
      tokens: toJson([
        { ...base, id: HERO, name: 'Hero', characterId: heroId, controlledBy: playerId, position: { x: 1, y: 1 } },
        { ...base, id: WOLF, name: 'Wolf', controlledBy: playerId, position: { x: 2, y: 1 } },
        { ...base, id: MASKED, name: 'Spy', controlledBy: null, obscured: true, figure: made, facing: 1, position: { x: 3, y: 1 } },
      ]),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  dm = await login(d.email);
  player = await login(p.email);
  other = await login(o.email);
});

afterAll(async () => {
  await prisma.campaign.updateMany({ where: { id: { in: campaigns } }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.tokenTemplate.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.character.deleteMany({ where: { id: heroId } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: [dmId, playerId, otherId] } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers([dmId, playerId, otherId]);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

describe('who may set a figure', () => {
  it("lets a player set and clear their own character's, and the DM any", async () => {
    const res = await put(player, HERO, { figure: made });
    expect(res.status).toBe(200);
    expect(res.body.token.figure).toEqual(made);
    expect((await stored(HERO)).figure).toEqual(made);
    expect((await put(player, HERO, { figure: null })).status).toBe(200);
    expect((await stored(HERO)).figure).toBeNull();
    expect((await put(dm, WOLF, { figure: made })).status).toBe(200);
  });

  it('refuses a player for a creature lent to them, whose picture is the DM\'s as well', async () => {
    expect((await put(player, WOLF, { figure: null })).status).toBe(403);
    expect((await put(player, WOLF, { imageUrl: '' })).status).toBe(403);
    expect((await stored(WOLF)).figure).toEqual(made);
  });

  it("refuses another player, and an owner made a spectator", async () => {
    expect((await put(other, HERO, { figure: made })).status).toBe(403);
    const where = { userId_campaignId: { userId: playerId, campaignId } };
    await prisma.campaignMembership.update({ where, data: { role: 'SPECTATOR' } });
    expect((await put(player, HERO, { figure: made })).status).toBe(403);
    await prisma.campaignMembership.update({ where, data: { role: 'PLAYER' } });
  });

  it('lets a player turn a token they control, as they may rotate it', async () => {
    expect((await put(player, WOLF, { facing: 3 })).status).toBe(200);
    expect((await stored(WOLF)).facing).toBe(3);
    expect((await put(other, WOLF, { facing: 1 })).status).toBe(403);
    expect((await put(player, WOLF, { facing: 9 })).status).toBe(400);
  });

  it('refuses a figure that is not one, and changes nothing', async () => {
    const res = await put(player, HERO, { figure: { kind: 'made', recipe: { v: 1, parts: {}, colours: { skin: 'red' } } } });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/figure/);
    expect((await stored(HERO)).figure).toBeNull();
  });
});

describe('the pictures a figure names', () => {
  it("must be ones the caller may use, front and back, on every route that stores one", async () => {
    const secret = await asset(otherId);
    const own = await asset(dmId);
      const template = (await dm.post(`/api/campaigns/${campaignId}/token-templates`).send({ name: 'Bare' })).body.id;
    const creature = (await dm.post(`/api/campaigns/${campaignId}/creatures`).send({ name: 'Bare', statBlock })).body.id;
    const writes: Array<(figure: object) => request.Test> = [
      (figure) => put(dm, WOLF, { figure }),
      (figure) => dm.post(`${maps()}/tokens`).send({ name: 'Imp', position: { x: 5, y: 5 }, figure }),
      (figure) => dm.post(`/api/campaigns/${campaignId}/token-templates`).send({ name: 'Imp', figure }),
      (figure) => dm.post(`/api/campaigns/${campaignId}/token-templates/from-token`).send({ name: 'Imp', figure }),
      (figure) => dm.put(`/api/campaigns/${campaignId}/token-templates/${template}`).send({ figure }),
      (figure) => dm.post(`/api/campaigns/${campaignId}/creatures`).send({ name: 'Imp', statBlock, figure }),
      (figure) => dm.put(`/api/campaigns/${campaignId}/creatures/${creature}`).send({ figure }),
    ];
    for (const write of writes) {
      expect((await write(pictured(secret))).status).toBe(403);
      expect((await write(pictured(own, secret))).status).toBe(403);
      expect((await write({ ...pictured(own), front: 'https://example.com/x.png' })).status).toBe(403);
      expect((await write({ ...pictured(own), front: '/api/campaigns' })).status).toBe(403);
      expect((await dm.get(address(secret))).status).toBe(404);
      expect((await write(pictured(own))).status).toBeLessThan(300);
    }
  });

  it("are the player's to use when they uploaded them, and then the table's to see", async () => {
    const [front, back] = [await asset(playerId), await asset(playerId)];
    expect((await other.get(address(back))).status).toBe(404);
    // A bare id is stored as its full address.
    expect((await put(player, HERO, { figure: { ...pictured(front, back), front } })).status).toBe(200);
    expect((await stored(HERO)).figure).toEqual(pictured(front, back));
    expect((await other.get(address(front))).status).toBe(200);
    expect((await other.get(address(back))).status).toBe(200);
  });

  it("are not opened to a player by being stored on a map they are not shown", async () => {
    const hidden = await asset(dmId);
    await prisma.map.create({
      data: {
        campaignId, name: 'Prepared', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, gridSize: 50, annotations: [],
        tokens: toJson([{ id: randomUUID(), name: 'Boss', imageUrl: address(hidden), position: { x: 0, y: 0 }, size: { width: 1, height: 1 } }]),
      },
    });
    expect((await put(player, HERO, { figure: pictured(hidden) })).status).toBe(403);
    expect((await player.get(address(hidden))).status).toBe(404);
  });

  it('count as uses: deleting one asks first and names the token and the template', async () => {
    const back = await asset(dmId);
    const front = await asset(dmId);
    expect((await put(dm, WOLF, { figure: pictured(front, back) })).status).toBe(200);
    expect((await dm.post(`/api/campaigns/${campaignId}/token-templates`).send({ name: 'Shadow', figure: pictured(front, back) })).status).toBe(201);
    const res = await dm.delete(`/api/assets/${back}`);
    expect(res.status).toBe(409);
    expect((res.body.usage as Array<{ kind: string }>).map((u) => u.kind).sort()).toEqual(['token', 'tokenTemplate']);
  });
});

it('a player is sent figures and facings, but none of an obscured token', async () => {
  const res = await player.get(maps());
  const tokens = (res.body.map ?? res.body).tokens as Token[];
  expect(tokens.find((t) => t.id === WOLF)).toMatchObject({ facing: 3, figure: { kind: 'picture' } });
  const masked = tokens.find((t) => t.id === MASKED)!;
  expect(masked).not.toHaveProperty('figure');
  expect(masked).not.toHaveProperty('facing');
});

it('goes with a template copied to another campaign, a creature duplicated, and a token moved to another map', async () => {
  const target = (await createTestCampaign(dmId, { name: 'Figures too' })).id;
  campaigns.push(target);
  await prisma.campaignMembership.create({ data: { userId: dmId, campaignId: target, role: 'DM', characterIds: [] } });
  const template = (await dm.post(`/api/campaigns/${campaignId}/token-templates`).send({ name: 'Guard', figure: made })).body;
  const copy = await dm.post(`/api/campaigns/${campaignId}/token-templates/${template.id}/copy-to/${target}`);
  expect(copy.body.figure).toEqual(made);
  const cleared = await dm.put(`/api/campaigns/${campaignId}/token-templates/${template.id}`).send({ figure: null });
  expect(cleared.body.figure).toBeNull();

  const creature = (await dm.post(`/api/campaigns/${campaignId}/creatures`).send({ name: 'Guard', statBlock, figure: made })).body;
  expect((await dm.post(`/api/campaigns/${campaignId}/creatures/${creature.id}/duplicate`)).body.figure).toEqual(made);

  const placed = (await dm.post(`${maps()}/tokens`).send({ name: 'Mover', position: { x: 7, y: 7 }, figure: made, facing: 2 })).body.token;
  expect(placed).toMatchObject({ figure: made, facing: 2 });
  const next = (await prisma.map.create({
    data: { campaignId, name: 'Next', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, gridSize: 50, annotations: [], tokens: [] },
  })).id;
  const moved = await dm.post(`${maps()}/tokens/move`).send({ tokenIds: [placed.id], targetMapId: next });
  expect(moved.body.moved[0]).toMatchObject({ figure: made, facing: 2 });
});

it('comes back from an exported campaign, its pictures under their new addresses', async () => {
  const source = (await createTestCampaign(dmId, { name: 'Figures out' })).id;
  campaigns.push(source);
  await prisma.campaignMembership.create({ data: { userId: dmId, campaignId: source, role: 'DM', characterIds: [] } });
  const [front, back] = [await asset(dmId), await asset(dmId)];
  const figure = pictured(front, back);
  const token = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, type: 'npc' };
  await prisma.map.create({
    data: {
      campaignId: source, name: 'Out', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, gridSize: 50, annotations: [],
      tokens: toJson([
        { ...token, id: randomUUID(), name: 'A', position: { x: 0, y: 0 }, figure, facing: 1 },
        { ...token, id: randomUUID(), name: 'B', position: { x: 1, y: 0 }, figure: made },
        { ...token, id: randomUUID(), name: 'C', position: { x: 2, y: 0 }, figure: pictured(randomUUID()), facing: 7 },
      ]),
    },
  });
  await prisma.tokenTemplate.create({ data: { name: 'T', campaignId: source, figure } });
  await prisma.creatureTemplate.create({ data: { name: 'K', campaignId: source, statBlock, figure: made } });

  const file = path.join(UPLOAD_DIR, 'figures.cozyvtt');
  await (await prepareCampaignExport(source, { userId: dmId, isAdmin: false })).writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, dmId);
  campaigns.push(result.campaignId);

  const [map] = await prisma.map.findMany({ where: { campaignId: result.campaignId } });
  const [a, b, c] = readTokens(map.tokens);
  expect(a).toMatchObject({ facing: 1, figure: { kind: 'picture', scale: 1, footX: 0.5, footY: 0.95 } });
  const named = a.figure as { front: string; back: string };
  for (const [now, before] of [[named.front, front], [named.back, back]]) {
    expect(now).toMatch(/^\/api\/assets\/tokens\/[0-9a-f-]{36}$/);
    expect(now).not.toBe(address(before));
    expect((await dm.get(now)).status).toBe(200);
  }
  expect(b.figure).toEqual(made);
  // A picture the archive does not hold leaves the round marker.
  expect(c.figure).toBeNull();
  expect(c.facing).toBeUndefined();
  expect((await prisma.tokenTemplate.findFirstOrThrow({ where: { campaignId: result.campaignId } })).figure).toEqual(a.figure);
  expect((await prisma.creatureTemplate.findFirstOrThrow({ where: { campaignId: result.campaignId } })).figure).toEqual(made);
});
