/**
 * Adventures over REST and sockets: what the DM runs, what the players are
 * sent, files out and in, and the ready characters.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState } from '../../websocket/initiativeState';
import { readTokens } from '../../utils/prisma-json';
import { sampleAdventure } from '../../adventures/sample';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(60000);

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;
interface SceneView { id: string; name: string; mapId: string; map: { id: string; name: string } | null; objectives: Array<{ id: string; text: string; secret: boolean; done: boolean }>; monsters: Array<{ name: string; visible: boolean }>; entry: Array<{ x: number; y: number }> }
interface View { id: string; name: string; currentSceneId: string | null; textShown: boolean; scenes: SceneView[]; party: Array<{ characterId: string; travels: boolean }>; characters: Array<{ index: number; name: string; taken: boolean }> }

let server: WsTestServer;
let campaignId: string;
const users: Record<'dm' | 'ann' | 'ben' | 'watcher' | 'stranger', string> = {} as never;
const as: Record<keyof typeof users, Agent> = {} as never;
const madeCampaigns: string[] = [];

const url = (path = '', campaign = campaignId) => `/api/campaigns/${campaign}/adventures${path}`;

async function newCampaign(gameSystem: 'DND_5E' | null = 'DND_5E'): Promise<string> {
  const { id } = await createTestCampaign(users.dm, { name: `Adventures ${randomUUID().slice(0, 8)}` });
  madeCampaigns.push(id);
  await prisma.campaign.update({ where: { id }, data: { gameSystem } });
  await prisma.campaignMembership.createMany({
    data: [
      { userId: users.dm, campaignId: id, role: 'DM', characterIds: [] },
      { userId: users.ann, campaignId: id, role: 'PLAYER', characterIds: [] },
      { userId: users.ben, campaignId: id, role: 'PLAYER', characterIds: [] },
      { userId: users.watcher, campaignId: id, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  return id;
}

async function addSample(): Promise<View> {
  const res = await as.dm.post(url('/sample')).send({});
  expect([res.status, res.body.message]).toEqual([201, undefined]);
  return res.body.adventure;
}

const go = (adventure: View, scene: number, body: object = {}) => as.dm.post(url(`/${adventure.id}/scenes/${adventure.scenes[scene].id}/go`)).send(body);
const take = (who: Agent, adventure: View, index: number) => who.post(url(`/${adventure.id}/characters/${index}/take`)).send({});
const mapOf = (id: string) => prisma.map.findUniqueOrThrow({ where: { id } });
const tokensOn = async (mapId: string) => readTokens((await mapOf(mapId)).tokens);

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  for (const name of ['dm', 'ann', 'ben', 'watcher', 'stranger'] as const) {
    const user = await createTestUser({ email: `adv-${name}-${stamp}@test.cozyvtt.local`, displayName: name });
    users[name] = user.id;
    as[name] = request.agent(app);
    expect((await as[name].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
  server = await createWsTestServer();
});

beforeEach(async () => {
  campaignId = await newCampaign();
});

afterEach(() => {
  jest.restoreAllMocks();
  clearState(campaignId);
});

afterAll(async () => {
  await server.close();
  await prisma.campaign.updateMany({ where: { id: { in: madeCampaigns } }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId: { in: madeCampaigns } } });
  await cleanupCampaigns(madeCampaigns);
  await cleanupUsers(Object.values(users));
  await prisma.$disconnect();
});

describe('going from scene to scene', () => {
  it('brings the party to the entry squares, and finds a scene as it was left', async () => {
    const adventure = await addSample();
    expect((await take(as.ann, adventure, 0)).status).toBe(201);
    expect((await take(as.ben, adventure, 1)).status).toBe(201);

    expect((await go(adventure, 0)).status).toBe(200);
    const [first, second] = adventure.scenes;
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).currentMapId).toBe(first.mapId);
    let party = (await tokensOn(first.mapId)).filter((t) => t.characterId);
    expect(party.map((t) => [t.name, t.position, t.controlledBy])).toEqual([
      ['Hedda Stonewake', first.entry[0], users.ann],
      ['Pip Underwick', first.entry[1], users.ben],
    ]);
    expect(party[0].figure?.kind).toBe('made');
    expect(party[0].metadata).toMatchObject({ tactical: { speed: 30 } });

    // Something happens in the first scene: a zombie falls, Hedda walks off, the map gets a new token.
    const tokens = await tokensOn(first.mapId);
    const zombie = tokens.find((t) => t.name === 'Zombie 1')!;
    zombie.hp!.current = 0;
    tokens.find((t) => t.name === 'Hedda Stonewake')!.position = { x: 9, y: 9 };
    await prisma.map.update({ where: { id: first.mapId }, data: { tokens: tokens as never } });

    expect((await go(adventure, 1)).status).toBe(200);
    expect((await tokensOn(first.mapId)).some((t) => t.characterId)).toBe(false);
    party = (await tokensOn(second.mapId)).filter((t) => t.characterId);
    expect(party.map((t) => t.position)).toEqual(second.entry.slice(0, 2));

    expect((await go(adventure, 0)).status).toBe(200);
    const back = await tokensOn(first.mapId);
    expect(back.find((t) => t.name === 'Zombie 1')!.hp!.current).toBe(0);
    expect(back.find((t) => t.name === 'Hedda Stonewake')!.position).toEqual({ x: 9, y: 9 });
    expect(back.filter((t) => t.characterId)).toHaveLength(2);
    // Hidden monsters are still hidden after all of it.
    expect(back.find((t) => t.name === 'Ghoul')!.visible).toBe(false);
  });

  it('asks before leaving a fight, and ends it only on a yes', async () => {
    const adventure = await addSample();
    await take(as.ann, adventure, 0);
    await go(adventure, 0);
    const started = await as.dm.post(url(`/${adventure.id}/scenes/${adventure.scenes[0].id}/fight`)).send({});
    // Four zombies, the hidden ghoul and Hedda; the reeve and the villagers stay out of it.
    expect(started.body).toEqual({ added: 6 });
    expect(getState(campaignId).combatants.map((c) => c.name).sort()).toEqual(['Ghoul', 'Hedda Stonewake', 'Zombie 1', 'Zombie 2', 'Zombie 3', 'Zombie 4']);

    const refused = await go(adventure, 1);
    expect([refused.status, refused.body.code]).toEqual([409, 'FIGHT_RUNNING']);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).currentMapId).toBe(adventure.scenes[0].mapId);
    // The scene the table is in is not left by asking for it again.
    expect((await go(adventure, 0)).status).toBe(200);
    expect(getState(campaignId).combatants).toHaveLength(6);

    expect((await go(adventure, 1, { endFight: true })).status).toBe(200);
    expect(getState(campaignId).combatants).toEqual([]);
  });

  it('does not start a fight in a scene the table is not in, nor add the dead twice', async () => {
    const adventure = await addSample();
    const fight = (scene: number) => as.dm.post(url(`/${adventure.id}/scenes/${adventure.scenes[scene].id}/fight`)).send({});
    expect((await fight(0)).status).toBe(400);
    await go(adventure, 0);
    const tokens = await tokensOn(adventure.scenes[0].mapId);
    tokens.find((t) => t.name === 'Zombie 2')!.hp!.current = 0;
    await prisma.map.update({ where: { id: adventure.scenes[0].mapId }, data: { tokens: tokens as never } });
    expect((await fight(0)).body).toEqual({ added: 4 });
    expect((await fight(0)).body).toEqual({ added: 0 });
  });

  it('brings along who the DM says, and those who arrive later on a second press', async () => {
    const adventure = await addSample();
    const hedda = (await take(as.ann, adventure, 0)).body.character.id as string;
    const ione = (await take(as.dm, adventure, 2)).body.character.id as string;
    const seen = (await as.dm.get(url())).body.adventures[0] as View;
    // A player's character travels, the DM's own does not, until the DM says so.
    expect(seen.party.map((p) => [p.characterId, p.travels])).toEqual([[hedda, true], [ione, false]]);
    await as.dm.put(url(`/${adventure.id}`)).send({ party: { [hedda]: false, [ione]: true } });
    await go(adventure, 0);
    const names = async () => (await tokensOn(adventure.scenes[0].mapId)).filter((t) => t.characterId).map((t) => t.name);
    expect(await names()).toEqual(['Ione Vale']);
    await take(as.ben, adventure, 1);
    await go(adventure, 0);
    expect(await names()).toEqual(['Ione Vale', 'Pip Underwick']);
  });

  it('refuses a scene whose map was deleted, and says which way out there is', async () => {
    const adventure = await addSample();
    await prisma.map.delete({ where: { id: adventure.scenes[2].mapId } });
    const res = await go(adventure, 2);
    expect([res.status, res.body.message]).toEqual([400, 'The map of this scene was deleted. Choose another in the scene’s editor.']);
    expect(((await as.dm.get(url())).body.adventures[0] as View).scenes[2].map).toBeNull();
  });
});

describe('what the players are sent', () => {
  /** Words that stand only in what the players must not have, scene by scene. */
  const file = sampleAdventure();
  const hidden = [
    ...file.scenes.map((s) => s.notes.slice(0, 40)),
    ...file.scenes.map((s) => s.name),
    ...file.scenes.flatMap((s) => s.objectives.filter((o) => o.secret).map((o) => o.text)),
    ...file.scenes.flatMap((s) => s.challenges.flatMap((c) => [c.name, c.note])),
    // A name also worn by a creature in plain sight says nothing.
    ...file.maps.flatMap((m) => m.tokens.filter((t) => !t.visible).map((t) => t.name)).filter((name) => !file.maps[0].tokens.some((t) => t.visible && t.name === name)),
    ...file.maps.slice(1).map((m) => m.name),
    'The Drowned Abbot',
    'Sella',
  ];
  const leaks = (raw: string) => hidden.filter((words) => raw.includes(JSON.stringify(words).slice(1, -1)));

  it('never carries notes, secret objectives, coming scenes or hidden monsters, in any packet or answer', async () => {
    const packets: string[] = [];
    const listen = async (who: 'ann' | 'watcher'): Promise<ClientSocket> => {
      const socket = await server.connectAndAuth(await server.loginAs(users[who]), campaignId);
      socket.onAny((event: string, ...args: unknown[]) => packets.push(JSON.stringify([event, ...args])));
      return socket;
    };
    const dm = await server.connectAndAuth(await server.loginAs(users.dm), campaignId);
    const sockets = [await listen('ann'), await listen('watcher')];
    const heard: string[] = [];
    dm.onAny((event: string) => heard.push(event));

    const adventure = await addSample();
    await take(as.ann, adventure, 0);
    const shown = waitForEvent<{ table: { text: string | null } }>(sockets[0], 'adventure.table');
    await go(adventure, 0, { showText: true });
    expect((await shown).table.text).toBe(file.scenes[0].readAloud);
    await as.dm.post(url(`/${adventure.id}/scenes/${adventure.scenes[0].id}/fight`)).send({});
    const [open, , secret] = adventure.scenes[0].objectives;
    const tick = (objective: { id: string }) =>
      as.dm.put(url(`/${adventure.id}/scenes/${adventure.scenes[0].id}`)).send({
        objectives: adventure.scenes[0].objectives.map((o) => ({ ...o, done: o.id === objective.id })),
      });
    await tick(open);
    await tick(secret);
    await as.dm.put(url(`/${adventure.id}`)).send({ order: adventure.scenes.map((s) => s.id).reverse() });

    for (const who of [as.ann, as.watcher]) {
      const table = await who.get(url('/table'));
      expect(table.status).toBe(200);
      expect(Object.keys(table.body.table).sort()).toEqual(['characters', 'objectives', 'text']);
      expect(table.body.table.objectives).toEqual(adventure.scenes[0].objectives.filter((o) => !o.secret).map(({ id, text }) => ({ id, text, done: false })));
      expect(table.body.table.characters.map((c: { name: string }) => c.name)).toEqual(['Pip Underwick', 'Ione Vale', 'Quill Ashmere']);
      const answers = [table, await who.get(`/api/campaigns/${campaignId}/maps`), await who.get(`/api/campaigns/${campaignId}`), await who.get(`/api/campaigns/${campaignId}/maps/${adventure.scenes[0].mapId}`)];
      for (const answer of answers) expect(leaks(answer.text)).toEqual([]);
      for (const refused of [await who.get(url()), await who.get(url(`/${adventure.id}/export`)), await who.get(`/api/campaigns/${campaignId}/maps/${adventure.scenes[1].mapId}`)]) {
        expect([403, 404]).toContain(refused.status);
        expect(leaks(refused.text)).toEqual([]);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(packets.length).toBeGreaterThan(3);
    for (const packet of packets) expect([packet.slice(0, 60), leaks(packet)]).toEqual([packet.slice(0, 60), []]);
    // The DM's pages hear of every change; a player's never even that something changed.
    expect(heard).toContain('adventure.changed');
    expect(packets.some((p) => p.startsWith('["adventure.changed"'))).toBe(false);
    [dm, ...sockets].forEach((s) => s.disconnect());
  });

  it('takes the text off the screens again, and never shows it before a scene is played', async () => {
    const adventure = await addSample();
    expect((await as.dm.put(url(`/${adventure.id}`)).send({ textShown: true })).status).toBe(400);
    await go(adventure, 0, { showText: true });
    await as.dm.put(url(`/${adventure.id}`)).send({ textShown: false });
    expect((await as.ann.get(url('/table'))).body.table.text).toBeNull();
    // The next scene's text is not shown unless it is asked for.
    await go(adventure, 0, { showText: true });
    await go(adventure, 1);
    expect((await as.ann.get(url('/table'))).body.table.text).toBeNull();
  });

  it.each(['ann', 'watcher', 'stranger'] as const)('lets %s change nothing', async (who) => {
    const adventure = await addSample();
    const scene = `/${adventure.id}/scenes/${adventure.scenes[0].id}`;
    const answers = await Promise.all([
      as[who].post(url()).send({ name: 'Mine' }),
      as[who].post(url('/sample')).send({}),
      as[who].post(url('/import')).attach('file', Buffer.from('{}'), 'a.json'),
      as[who].put(url(`/${adventure.id}`)).send({ textShown: true }),
      as[who].delete(url(`/${adventure.id}`)),
      as[who].post(url(`/${adventure.id}/scenes`)).send({}),
      as[who].put(url(scene)).send({ notes: 'x' }),
      as[who].delete(url(scene)),
      as[who].post(url(`${scene}/go`)).send({}),
      as[who].post(url(`${scene}/fight`)).send({}),
    ]);
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([403]));
    expect(((await as.dm.get(url())).body.adventures as View[]).map((a) => a.scenes.length)).toEqual([4]);
  });
});

describe('preparing one', () => {
  it('builds scenes on the campaign’s maps or on copies, reorders and deletes them', async () => {
    const map = await prisma.map.create({
      data: {
        campaignId, name: 'Cellar', imageUrl: '', baseLayerUrl: '', width: 8, height: 6, annotations: [],
        tokens: [
          { id: 'rat', name: 'Rat', imageUrl: '', position: { x: 4, y: 4 }, size: { width: 1, height: 1 }, layer: 'token', visible: false, rotation: 0, conditions: [], metadata: {}, type: 'npc', disposition: 'hostile' },
          { id: 'pc', name: 'Hero', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, type: 'player', controlledBy: users.ann },
        ],
      },
    });
    const { adventure } = (await as.dm.post(url()).send({ name: ' The cellar ' })).body as { adventure: View };
    expect(adventure.name).toBe('The cellar');
    const scenes = `/${adventure.id}/scenes`;
    const one = await as.dm.post(url(scenes)).send({ name: 'Down', mapId: map.id, entry: [{ x: 0, y: 0 }], objectives: [{ text: 'Find the rat', secret: false, done: false }] });
    expect(one.status).toBe(201);
    const two = await as.dm.post(url(scenes)).send({ name: 'Down again', mapId: map.id, copyMap: true });
    const copy = (two.body.adventure as View).scenes[1];
    expect(copy.mapId).not.toBe(map.id);
    expect(copy.map!.name).toBe('Cellar (copy)');
    // The copy has the monsters, not the players.
    expect(copy.monsters).toEqual([expect.objectContaining({ name: 'Rat', visible: false })]);
    expect((await tokensOn(copy.mapId)).map((t) => t.name)).toEqual(['Rat']);
    expect((await tokensOn(copy.mapId))[0].id).not.toBe('rat');

    const ids = (two.body.adventure as View).scenes.map((s) => s.id);
    expect(((await as.dm.put(url(`/${adventure.id}`)).send({ order: [ids[1], ids[0]] })).body.adventure as View).scenes.map((s) => s.id)).toEqual([ids[1], ids[0]]);
    expect((await as.dm.put(url(`/${adventure.id}`)).send({ order: [ids[0]] })).status).toBe(409);
    expect((await as.dm.put(url(`/${adventure.id}`)).send({ order: [ids[0], ids[0]] })).status).toBe(409);
    expect(((await as.dm.delete(url(`${scenes}/${ids[1]}`))).body.adventure as View).scenes.map((s) => s.id)).toEqual([ids[0]]);
    expect((await as.dm.delete(url(`/${adventure.id}`))).status).toBe(200);
    expect(await prisma.map.count({ where: { campaignId } })).toBe(2);
  });

  it('refuses what a scene cannot be', async () => {
    const adventure = await addSample();
    const scene = url(`/${adventure.id}/scenes/${adventure.scenes[0].id}`);
    const bad = [
      { entry: [{ x: 26, y: 0 }] },
      { mapId: randomUUID() },
      { challenges: [{ name: 'Both', kind: 'check', skill: 'arcana', ability: 'int', dc: 10 }] },
      { challenges: [{ name: 'Save', kind: 'save', skill: 'arcana', dc: 10 }] },
      { challenges: [{ name: 'Hard', kind: 'save', ability: 'dex', dc: 99 }] },
      { readAloud: 'x'.repeat(5001) },
      { left: { token: { x: 1, y: 1 } } },
    ];
    for (const body of bad) expect([JSON.stringify(body).slice(0, 60), (await as.dm.put(scene).send(body)).status >= 400]).toEqual([JSON.stringify(body).slice(0, 60), true]);
    // Another campaign's map answers as one that is not there.
    const other = await newCampaign();
    const theirs = await prisma.map.create({ data: { campaignId: other, name: 'Theirs', imageUrl: '', baseLayerUrl: '', width: 4, height: 4, tokens: [], annotations: [] } });
    expect((await as.dm.put(scene).send({ mapId: theirs.id })).status).toBe(404);
    expect((await as.dm.get(url('', other))).body.adventures).toEqual([]);
    expect((await as.dm.put(url(`/${adventure.id}`, other)).send({ name: 'Mine now' })).status).toBe(404);
  });
});

describe('files', () => {
  const send = (body: string | Buffer, campaign = campaignId) => as.dm.post(url('/import', campaign)).attach('file', Buffer.from(body), 'a.json');

  it('come out of one campaign and into another with everything prepared, and nothing that happened', async () => {
    const adventure = await addSample();
    await take(as.ann, adventure, 0);
    await go(adventure, 0, { showText: true });
    const tokens = await tokensOn(adventure.scenes[0].mapId);
    Object.assign(tokens.find((t) => t.name === 'Zombie 1')!, { hp: { current: 2, max: 15, temp: 0 }, conditions: ['Prone'] });
    // A creature of the DM's own travels with its stat block.
    const ghoul = tokens.find((t) => t.name === 'Ghoul')!;
    ghoul.statBlock = { ...ghoul.statBlock, hpMax: 40, ac: 15 };
    // And a scene keeps its look, and whether its scenery counts in the rules.
    const look = { rules: true, wallMaterial: 'brick', backdrop: 'sea' };
    const scene = { ...((await mapOf(adventure.scenes[0].mapId)).scene as object), ...look };
    const chapel = await mapOf(adventure.scenes[2].mapId);
    const [first, ...others] = chapel.wallSegments as object[];
    await prisma.map.update({ where: { id: chapel.id }, data: { wallSegments: [{ ...first, material: 'rock' }, ...others] as never } });
    await prisma.map.update({ where: { id: adventure.scenes[0].mapId }, data: { tokens: tokens as never, scene: scene as never } });

    const out = await as.dm.get(url(`/${adventure.id}/export`));
    expect(out.status).toBe(200);
    expect(out.headers['content-disposition']).toContain('The-Quiet-Bell.adventure.json');
    for (const id of Object.values(users)) expect(out.text).not.toContain(id);
    expect(out.text).not.toContain('takenAs');
    expect(out.body.maps[0].tokens.map((t: { name: string }) => t.name)).not.toContain('Hedda Stonewake');

    const other = await newCampaign();
    const back = await send(out.text, other);
    expect([back.status, back.body.message]).toEqual([201, undefined]);
    const copy = back.body.adventure as View;
    expect((await mapOf(copy.scenes[0].mapId)).scene).toMatchObject(look);
    expect(copy.scenes.map((s) => s.name)).toEqual(adventure.scenes.map((s) => s.name));
    expect(copy.characters.every((c) => !c.taken)).toBe(true);
    for (const [i, scene] of copy.scenes.entries()) {
      const [was, is] = await Promise.all([mapOf(adventure.scenes[i].mapId), mapOf(scene.mapId)]);
      expect(is.campaignId).toBe(other);
      for (const key of ['name', 'width', 'height', 'fogEnabled', 'lightingEnabled', 'globalIllumination', 'explorationEnabled', 'scene', 'tileHeights', 'fogData'] as const) {
        expect([key, is[key]]).toEqual([key, was[key]]);
      }
      const plain = (value: unknown) => (value as Array<Record<string, unknown>>).map(({ id: _id, ...rest }) => rest);
      expect(plain(is.wallSegments)).toEqual(plain(was.wallSegments));
      expect(plain(is.lights)).toEqual(plain(was.lights));
    }
    const arrived = await tokensOn(copy.scenes[0].mapId);
    expect(arrived.find((t) => t.name === 'Zombie 1')).toMatchObject({ hp: { current: 15, max: 15, temp: 0 }, conditions: [] });
    expect(arrived.find((t) => t.name === 'Ghoul')!.statBlock).toMatchObject({ hpMax: 40, ac: 15 });
    expect(arrived.some((t) => t.characterId || t.controlledBy)).toBe(false);
  });

  it('link a creature to the campaign’s library by its name', async () => {
    const template = await prisma.creatureTemplate.create({ data: { name: 'Zombie', source: 'custom', gameSystem: 'DND_5E', campaignId, createdById: users.dm, size: { width: 1, height: 1 }, statBlock: {} } as never });
    const adventure = await addSample();
    const zombie = (await tokensOn(adventure.scenes[0].mapId)).find((t) => t.name === 'Zombie 1')!;
    const srd = await prisma.creatureTemplate.findFirst({ where: { name: 'Zombie', source: 'srd' } });
    expect(zombie.creatureTemplateId).toBe(srd?.id ?? template.id);
  });

  type File = ReturnType<typeof sampleAdventure> & Record<string, unknown>;
  const broken: Array<[string, (file: File) => unknown, RegExp]> = [
    ['another format', (f) => ({ ...f, format: 'zip' }), /not an adventure file/],
    ['a later version', (f) => ({ ...f, version: 2 }), /version this server cannot read/],
    ['a field nobody knows', (f) => ({ ...f, owner: 'me' }), /nrecognized/],
    ['a token bound to a player', (f) => { Object.assign(f.maps[0].tokens[0], { controlledBy: 'someone' }); return f; }, /nrecognized/],
    ['a picture from elsewhere', (f) => { Object.assign(f.maps[0].tokens[0], { figure: { kind: 'picture', front: 'https://example.com/x.png', scale: 1, footX: 0.5, footY: 1 } }); return f; }, /not a picture/],
    ['an unknown creature', (f) => { f.maps[0].tokens[0].creature = 'Moon Badger'; return f; }, /“Moon Badger”, which is not in the reference document/],
    ['a token off its map', (f) => { f.maps[0].tokens[0].x = 200; return f; }, /stands outside the map/],
    ['a scene on a missing map', (f) => { f.scenes[0].map = 9; return f; }, /a map the file does not have/],
    ['an entry square off the map', (f) => { f.scenes[0].entry[0].x = 400; return f; }, /entry square outside its map/],
    ['too few squares of ground', (f) => { f.maps[0].scene!.ground.pop(); return f; }, /ground must have one number/],
    ['too few heights', (f) => { f.maps[0].heights!.pop(); return f; }, /heights must have one number/],
    ['an unknown piece of scenery', (f) => { f.maps[0].scene!.props = [{ id: 'a', kind: 'dragonstatue', x: 0, y: 0, turn: 0 }]; return f; }, /of a kind this version does not have/],
    ['a fog square off the map', (f) => { f.maps[2].revealed = [9999]; return f; }, /uncovers a square/],
    ['a wall far away', (f) => { f.maps[2].walls[0].x1 = 5_000_000; return f; }, /pixels of the map's corner/],
    ['a light brighter far away', (f) => { Object.assign(f.maps[0].lights[0], { brightRadius: 20, dimRadius: 4 }); return f; }, /brighter further away/],
    ['a character the rules refuse', (f) => { f.characters[0].single.abilityScores.str = 30; return f; }, /Hedda Stonewake/],
    ['a character with a choice left', (f) => { f.characters[0].single.masteries = []; return f; }, /still has to choose/],
    ['no scenes', (f) => ({ ...f, scenes: [] }), /needs a scene/],
  ];
  it.each(broken)('refuse %s', async (_what, spoil, message) => {
    const res = await send(JSON.stringify(spoil(structuredClone(sampleAdventure()) as File)));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    // Nothing of it stays behind.
    expect(await prisma.map.count({ where: { campaignId } })).toBe(0);
    expect(await prisma.adventure.count({ where: { campaignId } })).toBe(0);
  });

  it('refuse what is no JSON, too deep, too full or too large', async () => {
    expect((await send('not json')).body.message).toMatch(/not readable data/);
    expect((await send(`${'['.repeat(40)}${']'.repeat(40)}`)).body.message).toMatch(/far more than an adventure/);
    expect((await send(`[${'0,'.repeat(700_000)}0]`)).body.message).toMatch(/far more than an adventure/);
    expect((await send(Buffer.alloc(4 * 1024 * 1024 + 1, 32))).status).toBe(413);
    expect((await as.dm.post(url('/import')).send({})).status).toBe(400);
  });
});

describe('ready characters', () => {
  it('are built under the campaign’s rules, and each is taken once', async () => {
    const adventure = await addSample();
    const [one, two] = await Promise.all([take(as.ann, adventure, 3), take(as.ben, adventure, 3)]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);
    const taken = await prisma.character.findFirstOrThrow({ where: { campaignId } });
    expect(taken.name).toBe('Quill Ashmere');
    // This campaign keeps the default rules, so he is built in two classes.
    expect((taken.data as { class: string }).class).toMatch(/Wizard.*Sorcerer/);
    expect(taken.figure).toMatchObject({ kind: 'made' });
    const member = await prisma.campaignMembership.findFirstOrThrow({ where: { campaignId, userId: taken.userId } });
    expect(member.characterIds).toEqual([taken.id]);
    expect((await take(as.watcher, adventure, 0)).status).toBe(403);
    expect((await take(as.stranger, adventure, 0)).status).toBe(403);
    expect((await take(as.ann, adventure, 8)).status).toBe(404);

    // Deleted, he is offered again; at a table that plays as written, he is a Wizard alone.
    await prisma.character.delete({ where: { id: taken.id } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { characterRules: { gestalt: false, abilityScoreCap22: false, featAndAbilityScores: false, freeBackgroundAbilityScores: false, freeOriginFeat: false } } });
    expect((await take(as.ben, adventure, 3)).status).toBe(201);
    expect(((await prisma.character.findFirstOrThrow({ where: { campaignId } })).data as { class: string }).class).toBe('Wizard');
  });

  it('are only for D&D 5e, as the sample is', async () => {
    campaignId = await newCampaign(null);
    expect((await as.dm.post(url('/sample')).send({})).status).toBe(400);
  });

  it('are no longer offered once the DM says so', async () => {
    const adventure = await addSample();
    await as.dm.put(url(`/${adventure.id}`)).send({ characters: [] });
    expect((await as.ann.get(url('/table'))).body.table.characters).toEqual([]);
  });
});

describe('a roll the DM calls for', () => {
  const ask = (socket: ClientSocket, data: object) => new Promise<Record<string, unknown>>((resolve) => socket.emit('combat.check', data, resolve));

  it('is asked of the token’s player, and rolled when they agree', async () => {
    const adventure = await addSample();
    await take(as.ann, adventure, 0);
    await go(adventure, 0);
    const hedda = (await tokensOn(adventure.scenes[0].mapId)).find((t) => t.characterId)!;
    const dm = await server.connectAndAuth(await server.loginAs(users.dm), campaignId);
    const ann = await server.connectAndAuth(await server.loginAs(users.ann), campaignId);
    jest.spyOn(d20, 'rollDie').mockReturnValue(12);

    let text = '';
    const answer = (choice: string | null) => ann.once('combat.prompt', (o: { promptId: string; text: string }) => { text = o.text; ann.emit('combat.react', { promptId: o.promptId, choice }, () => undefined); });
    answer('Roll');
    const save = await ask(dm, { tokenId: hedda.id, save: 'str', dc: 12, ask: true });
    expect(text).toBe('The DM asks Hedda Stonewake for a Strength saving throw.');
    // Strength 17 and proficient: 12 + 3 + 2.
    expect(save).toMatchObject({ ok: true, total: 17, success: true, summary: 'Hedda Stonewake Strength save: 17 vs DC 12: success' });

    answer(null);
    expect(await ask(dm, { tokenId: hedda.id, skill: 'perception', dc: 12, ask: true })).toEqual({ ok: false, error: 'Hedda Stonewake did not roll' });
    // Only the DM calls for a roll; a creature's save the DM makes at once.
    expect(await ask(ann, { tokenId: hedda.id, save: 'str', dc: 12, ask: true })).toMatchObject({ ok: false });
    const zombie = (await tokensOn(adventure.scenes[0].mapId)).find((t) => t.name === 'Zombie 1')!;
    expect(await ask(dm, { tokenId: zombie.id, save: 'wis', dc: 13 })).toMatchObject({ ok: true, total: 12, success: false });
    expect(await ask(dm, { tokenId: zombie.id, save: 'wis' })).toMatchObject({ ok: false, error: 'A saving throw needs a DC' });
    dm.disconnect();
    ann.disconnect();
  });

  it('can be answered with Heroic Inspiration when it fails', async () => {
    const adventure = await addSample();
    const id = (await take(as.ann, adventure, 0)).body.character.id as string;
    const character = await prisma.character.findUniqueOrThrow({ where: { id } });
    await prisma.character.update({ where: { id }, data: { data: { ...(character.data as object), inspiration: true } } });
    await go(adventure, 0);
    const hedda = (await tokensOn(adventure.scenes[0].mapId)).find((t) => t.characterId)!;
    const ann = await server.connectAndAuth(await server.loginAs(users.ann), campaignId);
    jest.spyOn(d20, 'rollDie').mockReturnValueOnce(2).mockReturnValueOnce(15);
    ann.once('combat.prompt', (o: { promptId: string; options: string[] }) => ann.emit('combat.react', { promptId: o.promptId, choice: o.options[0] }, () => undefined));
    const save = await ask(ann, { tokenId: hedda.id, save: 'dex', dc: 13 });
    expect(save).toMatchObject({ ok: true, success: true, summary: expect.stringContaining('Heroic Inspiration') });
    ann.disconnect();
  });
});

it('keeps a fight under way through a look at the same scene, and a stale order out', async () => {
  const adventure = await addSample();
  setState(campaignId, { ...getState(campaignId), combatants: [{ tokenId: 'x', mapId: 'm', name: 'X', imageUrl: '', initiative: null, hp: null, type: 'npc', disposition: null }] } as never);
  expect((await go(adventure, 0)).body.code).toBe('FIGHT_RUNNING');
});
