/**
 * What the stat block editor says of an action, over the socket: each of its
 * templates resolves in a fight as its reading (rules/dnd/actionReading.ts)
 * put it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState } from '../initiativeState';
import { readStatBlockActions } from '../../rules/dnd/actionReading';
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
const BEAST = randomUUID();
const NEAR = randomUUID();
const FAR = randomUUID();

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  targets?: Array<{ tokenId: string; saved: boolean; dealt: number }>;
  hit?: boolean;
  dealt?: number;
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
/** The entries the stat block editor's template buttons write, read from its own file. */
const templates = [
  ...fs
    .readFileSync(
      path.resolve(
        __dirname,
        '../../../../frontend/src/components/campaign/npc-stat-blocks/actionTemplates.ts'
      ),
      'utf8'
    )
    .matchAll(/name: '([^']+)',\s*description:\s*'([^']+)'/g),
].map(([, name, description]) => ({ name, description }));

const beastBlock = {
  ac: 13,
  abilities: { str: 16, dex: 14, con: 14, int: 6, wis: 10, cha: 8 },
  actions: templates,
};
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId, type: 'player' }),
  token(BEAST, 'Beast', 2, { hp: { current: 60, max: 60, temp: 0 }, statBlock: beastBlock }),
  token(NEAR, 'Near Ogre', 4, { hp: { current: 59, max: 59, temp: 0 }, statBlock: beastBlock }),
  token(FAR, 'Far Ogre', 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: beastBlock }),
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
        email: `reading-dm-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'DM',
      },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `reading-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Reading ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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

const read = readStatBlockActions({ actions: templates }).actions.map((reading) => reading.summary);

describe('an action written from a template', () => {
  it('reads as a melee attack, and is one', async () => {
    expect(read[0]).toBe('Melee attack +5, reach 5 ft, 2d6 + 3 slashing');
    rolls = [14, 4, 5];
    const answer = await ask(dm, 'combat.attack', { attackerId: BEAST, targetId: HERO, action: 0 });
    // 14 + 5 against Armor Class 16; 4 + 5 + 3.
    expect(answer).toMatchObject({ ok: true, hit: true, dealt: 12 });
    expect(
      (await ask(dm, 'combat.attack', { attackerId: BEAST, targetId: FAR, action: 0 })).ok
    ).toBe(false);
  });

  it('reads as a ranged attack, and is one', async () => {
    expect(read[1]).toBe('Ranged attack +5, range 30/120 ft, 2d4 + 3 piercing');
    rolls = [14, 2, 3];
    const answer = await ask(dm, 'combat.attack', { attackerId: BEAST, targetId: FAR, action: 1 });
    expect(answer).toMatchObject({ ok: true, hit: true, dealt: 8 });
  });

  it('reads as a save with an area, listed with it, and takes in the creatures it reaches', async () => {
    expect(read[2]).toBe(
      'DC 13 Dexterity save, everyone in a 15 ft cone, 6d6 fire, half on a success; Recharge 5-6'
    );
    const listed = (await ask(dm, 'combat.actions', { tokenId: BEAST })) as unknown as {
      actions: Array<{ save: unknown; recharge?: unknown }>;
    };
    expect(listed.actions[2]).toMatchObject({
      save: {
        ability: 'dex',
        dc: 13,
        halfOnSuccess: true,
        damage: '6d6 fire',
        area: { shape: 'cone', sizeFeet: 15 },
      },
      recharge: { min: 5, ready: true },
    });

    // Beyond the cone's length nobody is caught.
    const far = await ask(dm, 'combat.save', { sourceId: BEAST, targetIds: [FAR], action: 2 });
    expect(far.error).toContain('beyond what Fire Breath (Recharge 5–6) can reach (15 ft)');

    rolls = [3, 3, 3, 3, 3, 3, 1, 20];
    const answer = await ask(dm, 'combat.save', {
      sourceId: BEAST,
      targetIds: [HERO, NEAR],
      action: 2,
    });
    expect(answer.targets).toEqual([
      expect.objectContaining({ tokenId: HERO, saved: false, dealt: 18 }),
      expect.objectContaining({ tokenId: NEAR, saved: true, dealt: 9 }),
    ]);
  });
});
