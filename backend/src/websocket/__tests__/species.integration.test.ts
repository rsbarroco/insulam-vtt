/**
 * Species traits in combat, over the socket: a Halfling's Luck rerolls a 1,
 * a Dwarf resists Poison, an Orc's Relentless Endurance keeps it at 1 Hit
 * Point once until a Long Rest.
 *
 * The fixtures are those of combatAttack.integration.test.ts, with an ally
 * of the hero beside the ogre.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroCharacterId: string;
let dm: ClientSocket;
let player: ClientSocket;

const HERO = randomUUID();
const OGRE = randomUUID();
const FAR = randomUUID();
const LURKER = randomUUID();
const ALLY = randomUUID();
const VIPER = randomUUID();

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
    { name: 'Croon', description: 'Wisdom Saving Throw: DC 13, one creature within 30 feet. Failure: The target has the Charmed condition.' },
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
  token(VIPER, 'Viper', 2, {
    position: { x: 2, y: 2 },
    hp: { current: 10, max: 10, temp: 0 },
    statBlock: {
      ac: 12,
      actions: [
        {
          name: 'Bite',
          description: 'Melee Attack Roll: +5, reach 5 ft. Hit: 8 (2d6 + 1) Poison damage.',
        },
      ],
    },
  }),
  token(ALLY, 'Ally', 3, {
    type: 'player',
    hp: { current: 10, max: 10, temp: 0 },
    statBlock: ogreBlock,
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

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (
    await prisma.user.create({
      data: {
        email: `species-dm-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'DM',
      },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `species-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Species ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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

const as = (race: string, hp = 30) =>
  prisma.character.update({
    where: { id: heroCharacterId },
    data: {
      data: toJson({
        ...heroSheet(),
        race,
        class: 'Fighter',
        level: 1,
        hp: { current: hp, maximum: 30, temporary: 0 },
      }),
    },
  });
const heroSheetNow = async () =>
  (await prisma.character.findUniqueOrThrow({ where: { id: heroCharacterId } })).data as {
    hp: { current: number };
    featureUses?: Record<string, number>;
  };
const hit = (attackerId: string) =>
  ask(dm, 'combat.attack', { attackerId, targetId: HERO, action: 0 });

describe('species traits', () => {
  it("a Halfling's Luck rolls a 1 on the d20 again", async () => {
    await as('Halfling');
    rolls = [1, 15, 4];
    const lucky = await ask(player, 'combat.attack', {
      attackerId: HERO,
      targetId: OGRE,
      action: 0,
    });
    expect(lucky).toMatchObject({ ok: true, hit: true, dealt: 7 });
  });

  it('a Dwarf takes half Poison damage', async () => {
    await as('Dwarf');
    rolls = [15, 3, 4];
    expect((await hit(VIPER)).dealt).toBe(4);
  });

  it("an Orc's Relentless Endurance keeps it at 1, once until a Long Rest", async () => {
    await as('Orc', 5);
    rolls = [15, 4, 5];
    const first = await hit(OGRE);
    expect(first.summary).toContain('Hero endures (Relentless Endurance): 1 Hit Point');
    expect(await heroSheetNow()).toMatchObject({
      hp: { current: 1 },
      featureUses: { 'Relentless Endurance': 1 },
    });

    rolls = [15, 4, 5];
    expect((await hit(OGRE)).summary).not.toContain('endures');
    expect((await heroSheetNow()).hp.current).toBe(0);
  });
});

describe('Advantage on saves', () => {
  const croon = async () => {
    const listed = (await ask(dm, 'combat.actions', { tokenId: OGRE })).actions!;
    return ask(dm, 'combat.save', { sourceId: OGRE, targetIds: [HERO], action: listed.find((action) => action.name === 'Croon')!.index });
  };

  it('Fey Ancestry: two d20s against being Charmed, the higher kept', async () => {
    await as('Elf (Drow)');
    rolls = [2, 17];
    const answer = await croon();
    expect(answer.targets![0].saved).toBe(true);
    expect(answer.summary).toContain('Fey Ancestry');
  });

  it('Gnomish Cunning: the same on any Wisdom save', async () => {
    await as('Gnome (Rock Gnome)');
    rolls = [2, 17];
    expect((await croon()).targets![0].saved).toBe(true);
  });

  it('and not for a Dwarf, whose Advantage is against poison', async () => {
    await as('Dwarf');
    rolls = [2, 17];
    expect((await croon()).targets![0].saved).toBe(false);
  });
});
