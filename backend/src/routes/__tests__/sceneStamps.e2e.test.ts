/**
 * The scene stamps a campaign keeps: saved, listed and deleted by the DM,
 * unknown to the players, checked, limited in number, and in the campaign's
 * archive.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-scene-stamps-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { STAMP_LIMITS } from '../../utils/sceneStamp';

jest.setTimeout(60_000);

const app = createTestApp();
let dmId: string;
let playerId: string;
let campaignId: string;
let dm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;

const stamp = {
  cols: 2, rows: 1, ground: [1, 2], heights: [0, 4],
  props: [{ id: 'l', kind: 'lamp', x: 0, y: 0, turn: 0, light: true, cover: 'half' }],
  walls: [{ x1: 1, y1: 0, x2: 1, y2: 1, type: 'door-closed' }],
};
const url = () => `/api/campaigns/${campaignId}/scene-stamps`;

beforeAll(async () => {
  const tag = randomUUID().slice(0, 8);
  const users = [];
  for (const who of ['dm', 'player']) users.push(await createTestUser({ email: `stamps-${who}-${tag}@test.cozyvtt.local`, displayName: who }));
  [dmId, playerId] = users.map(({ id }) => id);
  campaignId = (await createTestCampaign(dmId, { name: `Stamps ${tag}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  [dm, player] = await Promise.all(users.map(async (user) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
    return agent;
  }));
});

afterEach(() => prisma.sceneStamp.deleteMany({ where: { campaignId } }));

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: dmId } });
  await cleanupUsers([dmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('keeps a stamp by its name until the DM deletes it', async () => {
  const saved = (await dm.post(url()).send({ name: '  Lamp post ', stamp }).expect(201)).body.stamp;
  expect(saved).toEqual({ id: expect.any(String), name: 'Lamp post', stamp });
  expect((await dm.get(url()).expect(200)).body).toEqual({ stamps: [saved] });

  await dm.delete(`${url()}/${saved.id}`).expect(200);
  await dm.delete(`${url()}/${saved.id}`).expect(404);
  expect((await dm.get(url())).body).toEqual({ stamps: [] });
});

it('is closed to a player, who could learn of places from them', async () => {
  const { id } = (await dm.post(url()).send({ name: 'Secret vault', stamp }).expect(201)).body.stamp;
  await player.get(url()).expect(403);
  await player.post(url()).send({ name: 'x', stamp }).expect(403);
  await player.delete(`${url()}/${id}`).expect(403);
  expect(await prisma.sceneStamp.count({ where: { campaignId } })).toBe(1);
});

it('does not delete a stamp of another campaign', async () => {
  const other = (await createTestCampaign(dmId, { name: 'Other' })).id;
  const { id } = await prisma.sceneStamp.create({ data: { campaignId: other, name: 'Theirs', data: stamp } });
  await dm.delete(`${url()}/${id}`).expect(404);
  expect(await prisma.sceneStamp.count({ where: { id } })).toBe(1);
});

it.each([
  [{ stamp }],
  [{ name: '   ', stamp }],
  [{ name: 'x'.repeat(STAMP_LIMITS.maxNameLength + 1), stamp }],
  [{ name: 'x' }],
  [{ name: 'x', stamp: { ...stamp, cols: 3 } }],
])('refuses %j', async (body) => {
  expect((await dm.post(url()).send(body)).status).toBe(400);
});

it('keeps so many and no more', async () => {
  await prisma.sceneStamp.createMany({
    data: Array.from({ length: STAMP_LIMITS.perCampaign }, (_, i) => ({ campaignId, name: `S${i}`, data: stamp })),
  });
  const res = await dm.post(url()).send({ name: 'One more', stamp });
  expect(res.status).toBe(400);
  expect(res.body.message).toMatch(/50 stamps/);
});

it('goes into the campaign archive with its maps, and comes back out of it', async () => {
  await dm.post(url()).send({ name: 'First', stamp }).expect(201);
  await dm.post(url()).send({ name: 'Second', stamp: { ...stamp, props: [] } }).expect(201);
  const made = (await dm.post(`/api/campaigns/${campaignId}/maps`).send({ name: 'Tavern', readyScene: 'tavernInside' }).expect(201)).body.map;
  // One wall is of something else than the map's.
  made.wallSegments[0].material = 'brick';
  await prisma.map.update({ where: { id: made.id }, data: { wallSegments: made.wallSegments } });

  const exported = await dm.get(`/api/campaigns/${campaignId}/export`).buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  });
  expect(exported.status).toBe(200);
  const file = path.join(SCRATCH, 'stamps.cozyvtt');
  fs.writeFileSync(file, exported.body as Buffer);
  const imported = await dm.post('/api/campaigns/import').attach('file', file);
  expect(imported.status).toBe(201);

  const copy = await prisma.campaign.findFirstOrThrow({
    where: { ownerId: dmId, id: { not: campaignId }, maps: { some: { name: 'Tavern' } } },
    include: { maps: true, sceneStamps: { orderBy: { createdAt: 'asc' } } },
  });
  expect(copy.sceneStamps.map(({ name, data }) => [name, data])).toEqual([['First', stamp], ['Second', { ...stamp, props: [] }]]);
  const place = ({ x1, y1, x2, y2, type, material }: Record<string, unknown>) => [x1, y1, x2, y2, type, material];
  expect(made.scene.wallMaterial).toBe('plaster');
  expect(copy.maps[0].scene).toEqual(made.scene);
  expect((copy.maps[0].wallSegments as Record<string, unknown>[]).map(place)).toEqual(made.wallSegments.map(place));
});
