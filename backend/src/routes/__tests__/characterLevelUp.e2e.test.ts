/**
 * Gaining a level over the API: who may, what a refusal says, that the server
 * rolls and saves, and what happens in a running fight.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, prisma, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { clearState, setState } from '../../websocket/initiativeState';
import { toJson } from '../../utils/prisma-json';
import * as d20 from '../../rules/dnd/d20';
import { firstLevel, gainLevel } from '../../rules/dnd/__tests__/helpers/levelling';

const app = createTestApp();
const { sheet } = firstLevel(['Fighter', 'Wizard']);
const answers = gainLevel(sheet, undefined, { given: { hitPoints: ['roll'] } }).answers;
const users: string[] = [];
let campaignId: string;
let characterId: string;
let ownerId: string;
const agents: Record<string, ReturnType<typeof request.agent>> = {};

async function signIn(label: string) {
  const user = await createTestUser({ email: `levelup-${label}-${Date.now()}@test.cozyvtt.local` });
  users.push(user.id);
  agents[label] = request.agent(app);
  expect((await agents[label].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return user.id;
}

beforeAll(async () => {
  const dmId = await signIn('dm');
  ownerId = await signIn('owner');
  const campaign = await createTestCampaign(dmId, { name: `Level Up ${Date.now()}`, gameSystem: 'DND_5E' });
  campaignId = campaign.id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: await signIn('player'), campaignId, role: 'PLAYER', characterIds: [] },
      { userId: await signIn('spectator'), campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  await signIn('stranger');
});

beforeEach(async () => {
  await prisma.character.deleteMany({ where: { userId: ownerId } });
  characterId = (await prisma.character.create({ data: { name: 'Test', userId: ownerId, campaignId, gameSystem: 'DND_5E', data: toJson(sheet) } })).id;
});

afterEach(() => {
  jest.restoreAllMocks();
  clearState(campaignId);
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

const preview = (who: string, given: object = answers) => agents[who].post(`/api/characters/${characterId}/level-up/preview`).send({ answers: given });
const stored = () => prisma.character.findUniqueOrThrow({ where: { id: characterId } });
const save = async (who: string, more: object = {}) =>
  agents[who].post(`/api/characters/${characterId}/level-up`).send({ answers, updatedAt: (await stored()).updatedAt, ...more });
const levelOf = async () => ((await stored()).data as { level: number }).level;

it.each([['owner', 200], ['dm', 200], ['player', 403], ['spectator', 403], ['stranger', 404]])('answers the %s with %i', async (who, status) => {
  expect((await preview(who)).status).toBe(status);
  expect((await save(who)).status).toBe(status);
  expect(await levelOf()).toBe(status === 200 ? 2 : 1);
});

it('says what a level asks and changes, and stores nothing', async () => {
  const asked = await preview('owner', {});
  expect(asked.body).toMatchObject({ level: 2, ready: false, inFight: false });
  expect(asked.body.open).toContain('Hit Points');
  expect(asked.body.sheet).toBeUndefined();
  const ready = await preview('owner');
  expect(ready.body.ready).toBe(true);
  expect(ready.body.changes).toContainEqual({ kind: 'number', label: 'Level', from: '1', to: '2' });
  expect(await levelOf()).toBe(1);
});

it('rolls the Hit Die itself and saves the level', async () => {
  const before = (sheet.hp as { maximum: number }).maximum;
  const roll = jest.spyOn(d20, 'rollDie').mockReturnValue(9);
  const res = await save('owner');
  expect(res.status).toBe(200);
  expect(roll).toHaveBeenCalledTimes(1);
  expect(roll).toHaveBeenCalledWith(10);
  expect(res.body.rolled).toEqual({ die: 10, result: 9 });
  expect(res.body.character.data).toMatchObject({ level: 2, hp: { maximum: before + 9 + 1 } });
  // The record of the build is stored with it, and the next level reads it.
  expect(((await stored()).data as { build: { path: string[][] } }).build.path).toEqual([['Fighter', 'Fighter'], ['Wizard', 'Wizard']]);
});

it('refuses a level with something open or an older version, without rolling', async () => {
  const roll = jest.spyOn(d20, 'rollDie');
  const open = await save('owner', { answers: {} });
  expect(open.status).toBe(400);
  expect(open.body.errors).toContain('Still to choose: Hit Points');
  const old = await save('owner', { updatedAt: '2020-01-01T00:00:00.000Z' });
  expect(old).toMatchObject({ status: 409, body: { code: 'CHARACTER_CHANGED' } });
  expect(roll).not.toHaveBeenCalled();
  expect(await levelOf()).toBe(1);
});

it('refuses a character of another system and a sheet it cannot read', async () => {
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson({ ...sheet, class: 'Blood Hunter' }) } });
  expect(await preview('owner')).toMatchObject({ status: 422, body: { code: 'CANNOT_LEVEL' } });
  await prisma.character.update({ where: { id: characterId }, data: { gameSystem: 'PATHFINDER_2E' } });
  expect((await preview('owner')).status).toBe(400);
});

it('waits for the end of a running fight, unless the DM says otherwise', async () => {
  const token = { id: 'lu-token', characterId, name: 'Test', x: 0, y: 0 };
  const map = await prisma.map.create({
    data: { campaignId, name: 'Fight', imageUrl: '/x', baseLayerUrl: '/x', width: 8, height: 8, gridSize: 50, annotations: [], tokens: toJson([token]) },
  });
  const combatant = { tokenId: token.id, mapId: map.id, name: 'Test', imageUrl: '', initiative: 10, hp: null, type: 'player' as const, disposition: null };
  setState(campaignId, { active: true, round: 1, currentTokenId: token.id, combatants: [combatant] });

  expect((await preview('owner')).body).toMatchObject({ inFight: true, mayDuringFight: false });
  for (const more of [{}, { duringFight: true }]) expect(await save('owner', more)).toMatchObject({ status: 409, body: { code: 'IN_FIGHT' } });
  expect((await preview('dm')).body).toMatchObject({ inFight: true, mayDuringFight: true });
  expect((await save('dm')).status).toBe(409);
  expect(await levelOf()).toBe(1);
  expect((await save('dm', { duringFight: true })).status).toBe(200);
  expect(await levelOf()).toBe(2);
});
