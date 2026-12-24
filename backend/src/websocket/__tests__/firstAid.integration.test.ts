/**
 * First aid, over the socket: the Help action on a creature at 0 Hit Points,
 * a DC 10 Wisdom (Medicine) check that makes it Stable.
 *
 * The fixtures are those of help.integration.test.ts, with a dying friend
 * beside the hero.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import {
  createWsTestServer,
  waitForEvent,
  WsTestServer,
} from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroCharacterId: string;
let friendCharacterId: string;
let dm: ClientSocket;
let player: ClientSocket;

const HERO = randomUUID();
const OGRE = randomUUID();
const FAR = randomUUID();
const LURKER = randomUUID();
const ALLY = randomUUID();

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  targets?: Array<{ tokenId: string; saved: boolean; total: number | null; dealt: number }>;
  hit?: boolean;
  critical?: boolean;
  dealt?: number;
  distanceFeet?: number;
  total?: number;
  success?: boolean | null;
  hidden?: boolean;
  reasons?: string[];
  actions?: Array<{
    index: number;
    name: string;
    cost: string;
    attack: { kind: string; bonus: number; damage: string } | null;
  }>;
}
const ask = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Answer>((resolve) => socket.emit(event, payload, resolve));

const token = (id: string, name: string, x: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  imageUrl: '',
  position: { x, y: 1 },
  size: { width: 1, height: 1 },
  layer: 'token',
  visible: true,
  controlledBy: null,
  rotation: 0,
  conditions: [],
  metadata: {},
  ...extra,
});
const ogreBlock = {
  ac: 11,
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  actions: [
    {
      name: 'Greatclub',
      description: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4) Bludgeoning damage.',
    },
    {
      name: 'Javelin',
      description: 'Ranged Attack Roll: +6, range 30/120 ft. Hit: 11 (2d6 + 4) Piercing damage.',
    },
    { name: 'Roar', description: 'The ogre roars.' },
    {
      name: 'Stomp',
      description:
        'Dexterity Saving Throw: DC 13, each creature within 10 feet. Failure: 9 (2d8) Thunder damage. Success: Half damage.',
    },
  ],
};
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId, type: 'player' }),
  token(ALLY, 'Friend', 1, {
    position: { x: 1, y: 0 },
    type: 'player',
    characterId: friendCharacterId,
  }),
  token(OGRE, 'Ogre', 2, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(FAR, 'Far Ogre', 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(LURKER, 'Lurker', 1, {
    position: { x: 1, y: 2 },
    visible: false,
    hp: { current: 10, max: 10, temp: 0 },
    statBlock: ogreBlock,
  }),
];
const heroSheet = () => ({
  hp: { current: 30, maximum: 30, temporary: 0 },
  armorClass: 16,
  savingThrows: {
    strength: { bonus: 2 },
    dexterity: { bonus: 4 },
    constitution: { bonus: 2 },
    intelligence: { bonus: 0 },
    wisdom: { bonus: 1 },
    charisma: { bonus: 0 },
  },
  attacks: [{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing' }],
  proficiencyBonus: 2,
  stats: { strength: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 } },
  skills: {
    stealth: { proficient: true, expertise: false, bonus: 6 },
    perception: { proficient: true, expertise: false, bonus: 4 },
  },
  spellcasting: {
    spellAttackBonus: 6,
    spellSaveDC: 14,
    cantrips: ['Fire Bolt'],
    spells: [{ name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false }],
    slots: { '3': { total: 2, expended: 0 }, '4': { total: 1, expended: 0 } },
  },
});

const friendAt = (deathSaves: { successes: number; failures: number }, current = 0) =>
  prisma.character.update({
    where: { id: friendCharacterId },
    data: {
      data: toJson({
        ...heroSheet(),
        hp: { current, maximum: 30, temporary: 0 },
        deathSaves,
      }),
    },
  });
const saves = async () =>
  (
    (await prisma.character.findUniqueOrThrow({ where: { id: friendCharacterId } })).data as {
      deathSaves: unknown;
    }
  ).deathSaves;

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (
    await prisma.user.create({
      data: { email: `aid-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `aid-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `First aid ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
    })
  ).id;
  heroCharacterId = (
    await prisma.character.create({
      data: {
        userId: playerId,
        campaignId,
        name: 'Hero',
        gameSystem: 'DND_5E',
        data: toJson(heroSheet()),
      },
    })
  ).id;
  friendCharacterId = (
    await prisma.character.create({
      data: { userId: dmId, campaignId, name: 'Friend', gameSystem: 'DND_5E', data: {} },
    })
  ).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroCharacterId] },
    ],
  });
  mapId = (
    await prisma.map.create({
      data: {
        campaignId,
        name: 'Attack',
        imageUrl: '/api/assets/maps/x',
        baseLayerUrl: '/api/assets/maps/x',
        width: 10,
        height: 10,
        gridSize: 50,
        annotations: [],
        fogEnabled: false,
        tokens: toJson(freshTokens()),
      },
    })
  ).id;
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { currentMapId: mapId, status: 'ACTIVE' },
  });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()) } });
  await prisma.character.update({
    where: { id: heroCharacterId },
    data: { data: toJson(heroSheet()) },
  });
  await friendAt({ successes: 1, failures: 2 });
  // The dice come up as the test says: the d20 first, then each damage die.
  rolls = [];
  jest
    .spyOn(d20, 'rollDie')
    .mockImplementation((sides: number) => rolls.shift() ?? Math.ceil(sides / 2));
  dm = await server.connectAndAuth(await server.loginAs(dmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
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

const entry = (tokenId: string, name: string, initiative: number): CombatantEntry => ({
  tokenId,
  mapId,
  name,
  imageUrl: '',
  initiative,
  hp: null,
  type: 'npc',
  disposition: null,
});
const fight = (turn: Record<string, unknown> = {}) =>
  setState(campaignId, {
    active: true,
    round: 1,
    currentTokenId: HERO,
    combatants: [
      entry(HERO, 'Hero', 18),
      entry(ALLY, 'Friend', 12),
      entry(OGRE, 'Ogre', 9),
      entry(FAR, 'Far Ogre', 5),
    ],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0, ...turn },
  });
const firstAid = (targetId: string, socket = player, extra: Record<string, unknown> = {}) =>
  ask(socket, 'combat.check', { tokenId: HERO, firstAid: targetId, ...extra });

describe('first aid', () => {
  it('makes a dying creature Stable on a Medicine check of 10, and spends the action', async () => {
    fight();
    rolls = [9]; // 9 + 1 Wisdom
    const told = waitForEvent<{ characterId: string; hp: object }>(player, 'character.hp.updated');
    const answer = await firstAid(ALLY);
    expect(answer).toMatchObject({ ok: true, total: 10, success: true });
    expect(answer.summary).toMatch(/^First aid for Friend: .*Friend is Stable$/);
    expect(await told).toMatchObject({ characterId: friendCharacterId, hp: { down: 'stable' } });
    expect(await saves()).toEqual({ successes: 3, failures: 0 });
    expect(getState(campaignId).turn?.action).toBe('Help');

    expect((await ask(dm, 'combat.undo', {})).ok).toBe(true);
    expect(await saves()).toEqual({ successes: 1, failures: 2 });
    expect(getState(campaignId).turn?.action).toBeNull();
  });

  it('spends the action and changes nothing else when the check fails', async () => {
    fight();
    rolls = [8];
    expect(await firstAid(ALLY)).toMatchObject({ ok: true, total: 9, success: false });
    expect(await saves()).toEqual({ successes: 1, failures: 2 });
    expect(getState(campaignId).turn?.action).toBe('Help');
    expect((await firstAid(ALLY)).error).toBe('Hero has taken its action this turn');
  });

  it('is made outside a fight too', async () => {
    rolls = [15];
    expect(await firstAid(ALLY)).toMatchObject({ ok: true, success: true });
    expect(await saves()).toEqual({ successes: 3, failures: 0 });
  });

  it('refuses the dead, the Stable, the standing, the far and the unseen, spending nothing', async () => {
    fight();
    await friendAt({ successes: 0, failures: 3 });
    expect((await firstAid(ALLY)).error).toBe(
      'Friend is dead, and first aid does not raise the dead'
    );
    await friendAt({ successes: 3, failures: 0 });
    expect((await firstAid(ALLY)).error).toBe('Friend is Stable already');
    await friendAt({ successes: 0, failures: 0 }, 4);
    expect((await firstAid(ALLY)).error).toBe('Friend is not at 0 Hit Points');
    expect((await firstAid(OGRE)).error).toBe('Ogre is not at 0 Hit Points');
    expect((await firstAid(LURKER)).error).toBe('That creature is not on the map');
    expect((await firstAid(HERO)).error).toBe('That creature is not on the map');

    await friendAt({ successes: 0, failures: 0 });
    const away = freshTokens().map((t) => (t.id === ALLY ? { ...t, position: { x: 6, y: 1 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(away) } });
    expect((await firstAid(ALLY)).error).toBe('Friend is more than 5 feet from Hero');
    expect(getState(campaignId).turn?.action).toBeNull();
  });

  it('is for the helper’s own turn; the DM may overrule, and give it with a creature', async () => {
    fight();
    setState(campaignId, { ...getState(campaignId), currentTokenId: OGRE });
    expect((await firstAid(ALLY)).error).toBe(
      'First aid is the Help action, on the helper’s own turn'
    );
    rolls = [20];
    // The ogre stands at 5 feet, diagonally; Wisdom 7 is -2.
    expect(await ask(dm, 'combat.check', { tokenId: OGRE, firstAid: ALLY })).toMatchObject({
      ok: true,
      total: 18,
      success: true,
    });
  });

  it('takes no other DC, and no Bonus Action', async () => {
    fight();
    expect((await firstAid(ALLY, player, { dc: 5 })).ok).toBe(false);
    expect((await firstAid(ALLY, player, { bonusAction: true })).ok).toBe(false);
    expect((await firstAid(ALLY, player, { skill: 'medicine' })).ok).toBe(false);
  });
});
