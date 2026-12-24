/**
 * What a drawn wall keeps out where the scene counts in the rules, besides
 * the attacks sceneryCombat.integration.test.ts asks about: an area does not
 * reach past it, is not put down behind it, and a healing touch does not go
 * through it. Beside it, whom a player's token may walk onto, who may not
 * walk at all, and that healing does not raise the dead.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { blankScene } from '../../utils/mapScene';
import { wallToMap, type StampWall } from '../../utils/sceneStamp';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const [HERO, ALLY, NEAR, BEHIND] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const COLS = 16;
const ROWS = 8;
const G = 50;
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let characterId: string;
let mapId: string;
let dm: ClientSocket;
let player: ClientSocket;
let errors: string[];
let back: Array<{ tokenId: string; x: number; y: number }>;

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  targets?: Array<{ tokenId: string }>;
  actions?: Array<{ index: number; name: string }>;
}
const ask = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Answer>((resolve) => socket.emit(event, payload, resolve));
const wait = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

const token = (id: string, name: string, x: number, y: number, extra: object = {}) => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, sightRadius: 0, ...extra,
});
const hp = (current: number, max = 40) => ({ hp: { current, max, temp: 0 } });
const block = { ac: 11, abilities: { str: 10, dex: 8, con: 10, int: 5, wis: 7, cha: 7 }, actions: [] };
const WALL: StampWall = { x1: 8, y1: 0, x2: 8, y2: 8, type: 'wall' };

const sheet = (over: object = {}) => ({
  class: 'Paladin', level: 5, armorClass: 16, proficiencyBonus: 3,
  hp: { current: 30, maximum: 30, temporary: 0 },
  stats: { charisma: { score: 16, modifier: 3 } },
  featureUses: {},
  spellcasting: {
    spellAttackBonus: 6, spellSaveDC: 14, cantrips: [],
    spells: ['Fireball', 'Moonbeam', 'Cure Wounds', 'Healing Word'].map((name) => ({ name, level: name === 'Fireball' ? 3 : name === 'Moonbeam' ? 2 : 1, prepared: true })),
    slots: { '1': { total: 4, expended: 0 }, '2': { total: 4, expended: 0 }, '3': { total: 4, expended: 0 } },
  },
  ...over,
});

/** The hero in column 2, an ogre in column 6 and another in column 9, with this between them. */
async function stage(over: { walls?: StampWall[]; rules?: boolean; tokens?: object[]; sheet?: object } = {}) {
  const { rules: _on, ...scene } = blankScene(COLS, ROWS, 'grass');
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson(over.sheet ?? sheet()) } });
  await prisma.map.update({
    where: { id: mapId },
    data: {
      scene: toJson({ ...scene, ...(over.rules === false ? {} : { rules: true }) }),
      wallSegments: toJson((over.walls ?? [WALL]).map((wall) => wallToMap(wall, { rows: ROWS, gridSize: G }, randomUUID()))),
      tokens: toJson(
        over.tokens ?? [
          token(HERO, 'Hero', 2, 3, { controlledBy: playerId, characterId, type: 'player' }),
          token(NEAR, 'Near Ogre', 6, 3, { ...hp(40), statBlock: block }),
          token(BEHIND, 'Far Ogre', 9, 3, { ...hp(40), statBlock: block }),
        ]
      ),
    },
  });
}
const actionOf = async (name: string) => {
  const found = (await ask(player, 'combat.actions', { tokenId: HERO })).actions?.find((action) => action.name === name);
  if (!found) throw new Error(`${name} is not listed`);
  return found.index;
};
const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const walk = async (x: number, y: number, socket = player) => {
  socket.emit('token.move.end', { tokenId: HERO, mapId, x, y });
  await wait();
  return (await tokenOf(HERO)).position;
};

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `path-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (await prisma.user.create({ data: { email: `path-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Path ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })).id;
  characterId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '', baseLayerUrl: '', width: COLS, height: ROWS, gridSize: G, annotations: [], tokens: [], fogEnabled: false },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  jest.spyOn(d20, 'rollDie').mockImplementation((sides: number) => Math.ceil(sides / 2));
  dm = await server.connectAndAuth(await server.loginAs(dmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  errors = [];
  back = [];
  player.on('error', ({ message }: { message: string }) => errors.push(message));
  player.on('token.moved', (moved: { tokenId: string; x: number; y: number }) => back.push(moved));
});
afterEach(() => {
  jest.restoreAllMocks();
  dm.disconnect();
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

describe('an area of effect', () => {
  const fireball = async (point: { x: number; y: number }) =>
    ask(player, 'combat.save', { sourceId: HERO, targetIds: [NEAR, BEHIND], action: await actionOf('Fireball'), point });

  it.each(['wall', 'door-closed', 'door-locked'] as const)('does not reach the creature a %s hides from its point', async (type) => {
    await stage({ walls: [{ ...WALL, type }] });
    const answer = await fireball({ x: 6, y: 4 });
    expect(answer.targets?.map(({ tokenId }) => tokenId)).toEqual([NEAR]);
    expect(answer.summary).toContain('Far Ogre is out of the area: total cover');
    expect((await tokenOf(BEHIND)).hp?.current).toBe(40);
    expect((await tokenOf(NEAR)).hp!.current).toBeLessThan(40);
  });

  it.each(['door-open', 'window'] as const)('goes through a %s', async (type) => {
    await stage({ walls: [{ ...WALL, type }] });
    expect((await fireball({ x: 6, y: 3 })).targets).toHaveLength(2);
  });

  it('is cast with Careful Spell on a creature the wall already keeps out, and not Heightened against it', async () => {
    const sorcerer = sheet({ class: 'Sorcerer', featuresAndTraits: ['Careful Spell', 'Heightened Spell'].map((name) => ({ name })) });
    await stage({ sheet: sorcerer });
    const action = await actionOf('Fireball');
    const withOption = (option: string) =>
      ask(player, 'combat.save', { sourceId: HERO, targetIds: [NEAR, BEHIND], action, point: { x: 6, y: 4 }, metamagic: { option, targetIds: [BEHIND] } });
    const refused = await withOption('heightened');
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain('Far Ogre is out of the area');
    const careful = await withOption('careful');
    expect(careful.targets?.map(({ tokenId }) => tokenId)).toEqual([NEAR]);
  });

  it('cannot be put down behind the wall', async () => {
    await stage();
    const answer = await fireball({ x: 10, y: 3 });
    expect(answer.ok).toBe(false);
    expect(answer.error).toMatch(/total cover/i);
  });

  it('is as before where the scene does not count in the rules', async () => {
    await stage({ rules: false });
    expect((await fireball({ x: 6, y: 4 })).targets).toHaveLength(2);
  });
});

describe('healing', () => {
  const hurt = (x: number, over: object = {}) => [
    token(HERO, 'Hero', 7, 3, { controlledBy: playerId, characterId, type: 'player' }),
    token(ALLY, 'Ally', x, 3, { ...hp(5), statBlock: block, disposition: 'friendly', ...over }),
  ];
  const cure = async (name: string) => ask(player, 'combat.heal', { casterId: HERO, targetId: ALLY, action: await actionOf(name) });

  it('does not touch or see through a wall, and does where the scene does not count', async () => {
    await stage({ tokens: hurt(8) });
    for (const name of ['Cure Wounds', 'Healing Word']) {
      expect(await cure(name)).toMatchObject({ ok: false, error: expect.stringMatching(/total cover/i) });
    }
    await stage({ tokens: hurt(8), rules: false });
    expect(await cure('Cure Wounds')).toMatchObject({ ok: true });
  });

  it('does not raise the dead, by spell or by Lay on Hands', async () => {
    await stage({ walls: [], tokens: hurt(8, hp(0)) });
    expect(await cure('Cure Wounds')).toMatchObject({ ok: false, error: 'Ally is dead, and healing does not raise the dead' });
    const laid = await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Lay on Hands', targetId: ALLY, amount: 5 });
    expect(laid).toMatchObject({ ok: false, error: 'Ally is dead, and healing does not raise the dead' });
    expect((await tokenOf(ALLY)).hp?.current).toBe(0);
  });
});

describe('a player moving a token', () => {
  const hero = (over: object = {}) => token(HERO, 'Hero', 2, 3, { controlledBy: playerId, characterId, type: 'player', ...over });

  it('does not end on a creature the player is not sent, and learns only that the way is blocked', async () => {
    await stage({ walls: [], tokens: [hero(), token(BEHIND, 'Lurker', 4, 3, { ...hp(10), visible: false })] });
    expect(await walk(4, 3)).toEqual({ x: 2, y: 3 });
    expect(errors).toEqual(['The way is blocked']);
    expect(back.at(-1)).toMatchObject({ tokenId: HERO, x: 2, y: 3 });
    expect(await walk(5, 3)).toEqual({ x: 5, y: 3 });
    // The DM sets a scene up as they please.
    expect(await walk(4, 3, dm)).toEqual({ x: 4, y: 3 });
  });

  it('is answered whether the token was let stand there, so that a refused step costs nothing', async () => {
    await stage({ walls: [], tokens: [hero(), token(BEHIND, 'Lurker', 4, 3, { ...hp(10), visible: false })] });
    const answered = (x: number) => ask(player, 'token.move.end', { tokenId: HERO, mapId, x, y: 3 });
    expect(await answered(4)).toEqual({ ok: false, error: 'The way is blocked' });
    expect(errors).toEqual([]);
    expect(await answered(5)).toEqual({ ok: true });
  });

  it('may end on the body of one, which holds no space', async () => {
    await stage({ walls: [], tokens: [hero(), token(BEHIND, 'Lurker', 4, 3, { ...hp(0), visible: false })] });
    expect(await walk(4, 3)).toEqual({ x: 4, y: 3 });
  });

  it('may end where a creature stood that a spell has taken off the map', async () => {
    const gone = { ...hp(10), visible: false, metadata: { vanished: { x: 4, y: 3, visible: true } } };
    await stage({ walls: [], tokens: [hero(), token(BEHIND, 'Ogre', 4, 3, gone)] });
    expect(await walk(4, 3)).toEqual({ x: 4, y: 3 });
  });

  it.each([
    ['dying', {}, 'Hero is at 0 Hit Points and cannot move'],
    ['dead', { deathSaves: { successes: 0, failures: 3 } }, 'Hero is dead and cannot move'],
  ])('does not walk a %s character, and the DM may', async (_state, saves, message) => {
    await stage({ walls: [], tokens: [hero()], sheet: sheet({ hp: { current: 0, maximum: 30, temporary: 0 }, ...saves }) });
    expect(await walk(4, 3)).toEqual({ x: 2, y: 3 });
    expect(errors).toEqual([message]);
    expect((await tokenOf(HERO)).position).toEqual({ x: 2, y: 3 });
    expect(await walk(4, 3, dm)).toEqual({ x: 4, y: 3 });
  });
});

describe('a spell area that stays', () => {
  it('does nothing to the creature a wall hides from its middle', async () => {
    await stage();
    const entry = (tokenId: string, name: string, initiative: number) =>
      ({ tokenId, mapId, name, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: 'hostile' as const });
    const state = getState(campaignId);
    setState(campaignId, {
      ...state, active: true, round: 1, currentTokenId: BEHIND,
      combatants: [entry(BEHIND, 'Far Ogre', 20), entry(NEAR, 'Near Ogre', 10), entry(HERO, 'Hero', 5)],
      zones: [{
        id: randomUUID(), spell: 'Moonbeam', casterId: HERO, mapId, shape: 'cylinder', sizeFeet: 15, center: { x: 7, y: 3 },
        save: { ability: 'con', dc: 14 }, slotLevel: 2, spared: [], concentration: false,
      }],
    });
    dm.emit('initiative.next');
    await wait(500);
    expect((await tokenOf(BEHIND)).hp?.current).toBe(40);
    dm.emit('initiative.next');
    await wait(500);
    expect((await tokenOf(NEAR)).hp!.current).toBeLessThan(40);
  });
});
