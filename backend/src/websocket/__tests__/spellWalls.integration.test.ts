/**
 * Walls and the movement spells change, over the socket: Wall of Fire (the
 * creatures in its squares save as it appears; entering it the first time on
 * a turn, or ending a turn in it or within 10 feet of its burning side, burns
 * with no save), Blade Barrier (a save on entering, Difficult Terrain), Wall
 * of Force (squares nobody moves through, kept with the zone), the Difficult
 * Terrain and halved Speed the zones carry for the reach, and a Speed of 0
 * from Haste's lethargy keeping a creature from standing up.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroCharacterId: string;
let fighterCharacterId: string;
let dm: ClientSocket;
let player: ClientSocket;

const HERO = randomUUID();
const ALLY = randomUUID();
const BANDIT = randomUUID();
const GOBLIN = randomUUID();
const FIGHTER = randomUUID();

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  actions?: Array<{ index: number; name: string; zone?: { shape: string; castSave: boolean; wall?: Record<string, unknown> } }>;
  targets?: Array<{ tokenId: string }>;
}
const ask = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Answer>((resolve) => socket.emit(event, payload, resolve));
const wait = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

const token = (id: string, name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  imageUrl: '',
  position: { x, y },
  size: { width: 1, height: 1 },
  layer: 'token',
  visible: true,
  controlledBy: null,
  rotation: 0,
  conditions: [],
  metadata: {},
  ...extra,
});
const block = {
  ac: 12,
  creatureType: 'Medium Humanoid',
  abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
  actions: [{ name: 'Scimitar', description: 'Melee Attack Roll: +3, reach 5 ft. Hit: 4 (1d6 + 1) Slashing damage.' }],
};
const freshTokens = () => [
  token(HERO, 'Hero', 5, 5, { controlledBy: playerId, characterId: heroCharacterId, type: 'player' }),
  token(ALLY, 'Ally', 6, 5, { hp: { current: 40, max: 40, temp: 0 }, statBlock: block, disposition: 'friendly' }),
  token(BANDIT, 'Bandit', 7, 5, { hp: { current: 60, max: 60, temp: 0 }, statBlock: block }),
  token(GOBLIN, 'Goblin', 12, 5, { hp: { current: 50, max: 50, temp: 0 }, statBlock: block }),
  token(FIGHTER, 'Fighter', 25, 25, { controlledBy: playerId, characterId: fighterCharacterId, type: 'player' }),
];
const fighterSheet = () => ({
  class: 'Fighter',
  level: 9,
  hp: { current: 40, maximum: 40, temporary: 0 },
  armorClass: 18,
  savingThrows: {
    strength: { bonus: 7 },
    dexterity: { bonus: 1 },
    constitution: { bonus: 6 },
    intelligence: { bonus: 0 },
    wisdom: { bonus: 1 },
    charisma: { bonus: 0 },
  },
  proficiencyBonus: 4,
});
const heroSheet = () => ({
  hp: { current: 40, maximum: 40, temporary: 0 },
  armorClass: 16,
  savingThrows: {
    strength: { bonus: 0 },
    dexterity: { bonus: 1 },
    constitution: { bonus: 2 },
    intelligence: { bonus: 0 },
    wisdom: { bonus: 5 },
    charisma: { bonus: 1 },
  },
  proficiencyBonus: 3,
  stats: { wisdom: { score: 18, modifier: 4 } },
  spellcasting: {
    spellAttackBonus: 7,
    spellSaveDC: 15,
    cantrips: [],
    spells: [
      { name: 'Spirit Guardians', level: 3, prepared: true },
      { name: 'Web', level: 2, prepared: true },
      { name: 'Spike Growth', level: 2, prepared: true },
      { name: 'Wall of Fire', level: 4, prepared: true },
      { name: 'Wall of Force', level: 5, prepared: true },
      { name: 'Blade Barrier', level: 6, prepared: true },
    ],
    slots: {
      '1': { total: 4, expended: 0 },
      '2': { total: 3, expended: 0 },
      '3': { total: 3, expended: 0 },
      '4': { total: 3, expended: 0 },
      '5': { total: 2, expended: 0 },
      '6': { total: 1, expended: 0 },
    },
  },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `spellwall-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (
    await prisma.user.create({ data: { email: `spellwall-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })
  ).id;
  campaignId = (
    await prisma.campaign.create({ data: { name: `Spell walls ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })
  ).id;
  heroCharacterId = (
    await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(heroSheet()) } })
  ).id;
  fighterCharacterId = (
    await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Fighter', gameSystem: 'DND_5E', data: toJson(fighterSheet()) } })
  ).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroCharacterId, fighterCharacterId] },
    ],
  });
  mapId = (
    await prisma.map.create({
      data: {
        campaignId,
        name: 'Walls',
        imageUrl: '/api/assets/maps/x',
        baseLayerUrl: '/api/assets/maps/x',
        width: 30,
        height: 30,
        gridSize: 50,
        annotations: [],
        fogEnabled: false,
        tokens: toJson(freshTokens()),
      },
    })
  ).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()) } });
  await prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson(heroSheet()) } });
  await prisma.character.update({ where: { id: fighterCharacterId }, data: { data: toJson(fighterSheet()) } });
  rolls = [];
  jest.spyOn(d20, 'rollDie').mockImplementation((sides: number) => rolls.shift() ?? Math.ceil(sides / 2));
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
const fresh = { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 };
const fight = () =>
  setState(campaignId, {
    active: true,
    round: 1,
    currentTokenId: HERO,
    combatants: [entry(HERO, 'Hero', 20), entry(BANDIT, 'Bandit', 15), entry(ALLY, 'Ally', 12), entry(GOBLIN, 'Goblin', 10)],
    turn: { ...fresh },
  });
const tokenOf = async (id: string) =>
  ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; conditions?: string[]; hp?: { current: number } }>).find(
    (t) => t.id === id
  )!;
const spellIndex = async (name: string) => {
  const listed = await ask(player, 'combat.actions', { tokenId: HERO });
  const found = listed.actions?.find((action) => action.name === name);
  if (!found) throw new Error(`${name} is not listed`);
  return found.index;
};
const cast = async (name: string, targetIds: string[], extra: Record<string, unknown> = {}) =>
  ask(player, 'combat.save', { sourceId: HERO, targetIds, action: await spellIndex(name), ...extra });
const next = async () => {
  dm.emit('initiative.next');
  await wait();
};
const move = async (socket: ClientSocket, tokenId: string, x: number, y: number) => {
  socket.emit('token.move.end', { tokenId, mapId, x, y });
  await wait(500);
};
const lastLog = async () => (await prisma.diceRoll.findFirst({ where: { campaignId }, orderBy: { rolledAt: 'desc' } }))?.purpose ?? '';

describe('Wall of Fire', () => {
  it('is listed as a wall with a burning side', async () => {
    const listed = await ask(player, 'combat.actions', { tokenId: HERO });
    expect(listed.actions?.find((action) => action.name === 'Wall of Fire')?.zone).toMatchObject({
      shape: 'wall',
      castSave: true,
      wall: { lineFeet: 60, ringFeet: 20, hotSide: true },
    });
  });

  it('burns the creatures in it as it appears, then on entering it and on ending a turn in it or beside its burning side', async () => {
    fight();
    // A line from (10, 3) to (10, 8), burning to the east; the bandit stands in it.
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(freshTokens().map((t) => (t.id === BANDIT ? { ...t, position: { x: 10, y: 5 } } : t))) },
    });
    // 5d8 Fire, then the bandit's Dexterity save (2 + 1 fails).
    rolls = [5, 5, 5, 5, 5, 2];
    const answer = await cast('Wall of Fire', [], { point: { x: 10, y: 3 }, zone: { wall: { to: { x: 10, y: 8 }, side: 'east' } } });
    expect(answer.error).toBeUndefined();
    expect(answer.targets?.map((t) => t.tokenId)).toEqual([BANDIT]);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(35);
    const [zone] = getState(campaignId).zones;
    expect(zone).toMatchObject({ spell: 'Wall of Fire', shape: 'wall', center: { x: 10, y: 3 }, concentration: true });
    expect(zone.cells).toEqual([3, 4, 5, 6, 7, 8].map((y) => ({ x: 10, y })));
    expect(zone.hot).toContainEqual({ x: 12, y: 5 });
    expect(zone.hot).not.toContainEqual({ x: 9, y: 5 });

    await next(); // the hero ends its turn far to the west: nothing
    // The bandit's turn: it steps out to the cool side, and back in: 5d8 Fire, no save.
    await move(dm, BANDIT, 9, 5);
    rolls = [1, 1, 1, 1, 1];
    await move(dm, BANDIT, 10, 6);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(30);
    expect(await lastLog()).toContain('Bandit enters Wall of Fire: 5 Fire damage (5d8)');
    // Only the first time on a turn.
    await move(dm, BANDIT, 9, 6);
    rolls = [8, 8, 8, 8, 8];
    await move(dm, BANDIT, 10, 6);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(30);
    // It ends its turn in the wall.
    rolls = [2, 2, 2, 2, 2];
    await next();
    expect((await tokenOf(BANDIT)).hp?.current).toBe(20);
    expect(await lastLog()).toContain('Bandit ends its turn in Wall of Fire');

    // The ally ends its turn within 10 feet of the cool side: nothing.
    await move(dm, ALLY, 9, 4);
    rolls = [8, 8, 8, 8, 8];
    await next();
    expect((await tokenOf(ALLY)).hp?.current).toBe(40);
    // The goblin ends its turn 10 feet east, on the burning side.
    rolls = [3, 3, 3, 3, 3];
    await next();
    expect((await tokenOf(GOBLIN)).hp?.current).toBe(35);
    expect(await lastLog()).toContain('Goblin ends its turn beside Wall of Fire');

    // A wall stays where it was made, and goes with the concentration.
    expect((await ask(dm, 'combat.zone', { zoneId: zone.id, op: 'move', point: { x: 3, y: 3 } })).error).toBe('Wall of Fire stays where it was made');
    expect((await ask(player, 'combat.concentrate', { tokenId: HERO, end: true })).ok).toBe(true);
    expect(getState(campaignId).zones).toEqual([]);
  });

  it('rings a square, and refuses a wall placed against its text', async () => {
    fight();
    expect((await cast('Wall of Fire', [], { point: { x: 10, y: 3 } })).error).toBe('Say where Wall of Fire goes: a line to a square, or a ring');
    expect((await cast('Wall of Fire', [], { point: { x: 10, y: 3 }, zone: { wall: { to: { x: 10, y: 20 }, side: 'east' } } })).error).toBe(
      'The wall is 90 ft long; it can be up to 60 ft'
    );
    expect((await cast('Wall of Fire', [], { point: { x: 10, y: 3 }, zone: { wall: { to: { x: 10, y: 8 }, side: 'north' } } })).error).toBe(
      'A wall from that square to that one has no north side'
    );
    // Both ends within range: Blade Barrier's is 90 ft.
    expect((await cast('Blade Barrier', [], { point: { x: 20, y: 5 }, zone: { wall: { to: { x: 25, y: 5 } } } })).error).toBe(
      'That square is 100 ft away, beyond the range of Blade Barrier (90 ft)'
    );
    expect((await cast('Web', [], { point: { x: 12, y: 5 }, zone: { wall: { to: { x: 12, y: 8 } } } })).error).toBe('Web makes no wall');
    // A ring of radius 10 ft round the goblin's square, burning inside: the goblin is not in the ring itself.
    const answer = await cast('Wall of Fire', [], { point: { x: 12, y: 5 }, zone: { wall: { radiusFeet: 10, side: 'inside' } } });
    expect(answer.ok).toBe(true);
    const [zone] = getState(campaignId).zones;
    expect(zone.cells).toHaveLength(16);
    expect(zone.hot).toContainEqual({ x: 12, y: 5 });
  });
});

describe('Blade Barrier', () => {
  it('makes a creature that enters it save, and is Difficult Terrain', async () => {
    fight();
    const answer = await cast('Blade Barrier', [], { point: { x: 12, y: 2 }, zone: { wall: { to: { x: 12, y: 4 } } } });
    expect(answer.ok).toBe(true);
    const [zone] = getState(campaignId).zones;
    expect(zone).toMatchObject({ spell: 'Blade Barrier', shape: 'wall', difficult: 1, save: { ability: 'dex', dc: 15 } });
    expect(zone.blocks).toBeUndefined();
    // The goblin walks up into it: 6d10 Force, then the Dexterity save (2 + 1 fails).
    rolls = [2, 2, 2, 2, 2, 2, 2];
    await move(dm, GOBLIN, 12, 4);
    expect((await tokenOf(GOBLIN)).hp?.current).toBe(38);
    expect(await lastLog()).toContain('Goblin enters Blade Barrier');
  });
});

describe('Wall of Force', () => {
  it('keeps squares nobody moves through while it lasts, with no save', async () => {
    fight();
    expect((await cast('Wall of Force', [], { point: { x: 14, y: 2 }, zone: { wall: { to: { x: 14, y: 8 }, side: 'east' } } })).error).toBe('That wall has no side to choose');
    const answer = await cast('Wall of Force', [], { point: { x: 14, y: 2 }, zone: { wall: { to: { x: 14, y: 8 } } } });
    expect(answer.ok).toBe(true);
    const [zone] = getState(campaignId).zones;
    expect(zone).toMatchObject({ spell: 'Wall of Force', shape: 'wall', blocks: true, save: null });
    expect(zone.cells).toHaveLength(7);
  });
});

describe('movement in the zones', () => {
  it('carries the Difficult Terrain of Spike Growth and Web, and Spirit Guardians’ halved Speed, for the reach', async () => {
    fight();
    expect((await cast('Spike Growth', [], { point: { x: 20, y: 20 } })).error).toBeUndefined();
    const zoneOf = (spell: string) => getState(campaignId).zones.find((zone) => zone.spell === spell);
    expect(zoneOf('Spike Growth')).toMatchObject({ difficult: 1 });
    setState(campaignId, { ...getState(campaignId), turn: { ...fresh } });
    expect((await cast('Web', [], { point: { x: 12, y: 10 } })).error).toBeUndefined();
    expect(zoneOf('Web')).toMatchObject({ difficult: 1 });
    setState(campaignId, { ...getState(campaignId), turn: { ...fresh } });
    expect((await cast('Spirit Guardians', [], {})).error).toBeUndefined();
    expect(zoneOf('Spirit Guardians')).toMatchObject({ halvesSpeed: true });
    expect(zoneOf('Spirit Guardians')?.difficult).toBeUndefined();
  });

  it('keeps a creature with a Speed of 0 from Haste’s lethargy from standing up', async () => {
    fight();
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(freshTokens().map((t) => (t.id === BANDIT ? { ...t, conditions: ['Prone', 'Incapacitated'] } : t))) },
    });
    setState(campaignId, {
      ...getState(campaignId),
      marks: [{ kind: 'condition', attackerId: BANDIT, targetId: BANDIT, condition: 'Incapacitated', ends: 'end', action: 'Haste', turnEndsLeft: 1 }],
    });
    expect((await ask(dm, 'combat.stand', { tokenId: BANDIT })).error).toBe('Bandit cannot stand up while its Speed is 0');
    setState(campaignId, { ...getState(campaignId), marks: [] });
    expect((await ask(dm, 'combat.stand', { tokenId: BANDIT })).ok).toBe(true);
  });
});
