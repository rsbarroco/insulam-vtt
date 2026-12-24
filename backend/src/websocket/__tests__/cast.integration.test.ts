/**
 * combat.cast, over the socket: spells kept on creatures, Hit Points and
 * conditions restored, life and death, Dispel Magic, teleports, summoning and
 * Polymorph, against the text of the SRD 5.2.1; how long they last, in a fight
 * and outside one; and what an undo gives back.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { Prisma } from '@prisma/client';
import { toJson } from '../../utils/prisma-json';
import { blankScene, type SceneProp } from '../../utils/mapScene';
import { wallToMap } from '../../utils/sceneStamp';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { RateLimiter } from '../shared';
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
      data: { email: `cast-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `cast-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Cast ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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
  // These tests ask faster than a person plays, over the ceilings that socketCeilings.integration.test.ts covers.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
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
      entry(ALLY, 'Ally', 12),
      entry(OGRE, 'Ogre', 9),
      entry(FAR, 'Far Ogre', 5),
    ],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0, ...turn },
  });

const caster = (spells: Array<[string, number]>, slots: Record<string, number>, more: Record<string, unknown> = {}) =>
  prisma.character.update({
    where: { id: heroCharacterId },
    data: {
      data: toJson({
        ...heroSheet(),
        level: 17,
        ...more,
        spellcasting: {
          spellAttackBonus: 6,
          spellSaveDC: 14,
          cantrips: spells.filter(([, level]) => level === 0).map(([name]) => name),
          spells: spells.filter(([, level]) => level > 0).map(([name, level]) => ({ name, level, prepared: true })),
          slots: Object.fromEntries(Object.entries(slots).map(([level, total]) => [level, { total, expended: 0 }])),
        },
      }),
    },
  });
type Sheet = { hp: { current: number; maximum: number; temporary: number }; deathSaves?: { successes: number; failures: number }; spellcasting: { slots: Record<string, { expended: number }> } };
const sheetNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroCharacterId } })).data as unknown as Sheet;
interface Seen {
  id: string;
  name: string;
  position: { x: number; y: number };
  conditions: string[];
  hp?: { current: number; max: number; temp: number };
  controlledBy: string | null;
  metadata: { running?: Array<{ id: string; spell: string; rounds: number | null; until: number | null }>; spellEffects?: Array<{ spell: string; detail?: string; amount?: number }>; wildShape?: string; summonedBy?: unknown };
}
const tokensNow = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Seen[];
const tokenNow = async (id: string) => (await tokensNow()).find((t) => t.id === id)!;
const change = async (id: string, changes: Record<string, unknown>) =>
  prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === id ? { ...t, ...changes } : t))) } });
const indexOf = async (name: string, tokenId: string = HERO, socket = player) =>
  (await ask(socket, 'combat.actions', { tokenId })).actions!.find((action) => action.name === name)!.index;
const cast = async (name: string, more: Record<string, unknown> = {}, socket = player) =>
  ask(socket, 'combat.cast', { casterId: HERO, action: await indexOf(name), ...more });
const attack = async (attackerId: string, targetId: string, name: string) =>
  ask(dm, 'combat.attack', { attackerId, targetId, action: await indexOf(name, attackerId, dm) });
const pass = () => new Promise<void>((resolve) => { dm.once('initiative.state', () => setTimeout(resolve, 60)); dm.emit('initiative.next'); });

describe('spells whose text is the table’s', () => {
  it('Detect Magic spends its slot, keeps its concentration and time, and shows the text', async () => {
    await caster([['Detect Magic', 1]], { '1': 2 });
    const told = new Promise<{ content: string }>((resolve) => dm.once('chat.system', resolve));
    expect((await cast('Detect Magic')).summary).toBe('Hero casts Detect Magic (level 1): for 10 minutes');
    expect((await told).content).toContain('you sense the presence of magical effects');
    expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(1);
    expect((await tokenNow(HERO)).metadata.running).toMatchObject([{ spell: 'Detect Magic', rounds: 100 }]);
  });

  it('is a Ritual without a slot, but not during the caster’s fight', async () => {
    await caster([['Detect Magic', 1]], { '1': 2 });
    expect((await cast('Detect Magic', { ritual: true })).summary).toContain('as a Ritual');
    expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(0);
    fight();
    expect((await cast('Detect Magic', { ritual: true })).error).toContain('more than a turn');
  });

  it('ends when its time is up outside a fight, and at the caster’s word', async () => {
    await caster([['Detect Magic', 1], ['Mage Hand', 0]], { '1': 2 });
    await cast('Detect Magic');
    const running = (await tokenNow(HERO)).metadata.running!;
    await change(HERO, { metadata: { running: [{ ...running[0], until: Date.now() - 1 }] } });
    await cast('Mage Hand');
    expect((await tokenNow(HERO)).metadata.running?.map((entry) => entry.spell)).toEqual(['Mage Hand']);
    const [hand] = (await tokenNow(HERO)).metadata.running!;
    expect((await ask(player, 'combat.cast', { casterId: HERO, end: hand.id })).summary).toBe('Hero ends Mage Hand');
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });

  it('a hidden caster’s spell is told to the DM alone', async () => {
    await caster([['Mage Hand', 0]], {});
    await change(HERO, { visible: false });
    let heard = 0;
    player.on('chat.system', () => heard++);
    const told = new Promise((resolve) => dm.once('chat.system', resolve));
    await cast('Mage Hand', {}, dm);
    await told;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(heard).toBe(0);
  });
});

describe('spells kept on creatures', () => {
  it('Invisibility gives the condition and ends when the creature attacks', async () => {
    await caster([['Invisibility', 2]], { '2': 1, '3': 1 });
    fight();
    // A level 3 slot takes one more creature.
    await change(ALLY, { position: { x: 1, y: 0 } });
    expect((await cast('Invisibility', { targetIds: [HERO, ALLY], slotLevel: 3 })).ok).toBe(true);
    expect((await tokenNow(HERO)).conditions).toEqual(['Invisible']);
    rolls = [2];
    const swing = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect(swing.reasons?.join()).toContain('Advantage');
    expect((await tokenNow(HERO)).conditions).toEqual([]);
    expect((await tokenNow(ALLY)).conditions).toEqual(['Invisible']);
  });

  it('losing concentration ends it on everyone, and an undo gives it back', async () => {
    await caster([['Stoneskin', 4]], { '4': 1 });
    fight();
    await cast('Stoneskin', { targetIds: [HERO] });
    rolls = [15, 8, 8, 1];
    const hit = await attack(OGRE, HERO, 'Greatclub');
    // 2d8 + 4 = 20, halved; the Constitution save (1 + 2 vs DC 10) fails.
    expect(hit.dealt).toBe(10);
    expect((await tokenNow(HERO)).metadata.spellEffects).toBeUndefined();
    expect(getState(campaignId).marks.some((mark) => mark.kind === 'concentration')).toBe(false);
    await ask(dm, 'combat.undo', undefined);
    expect((await tokenNow(HERO)).metadata.spellEffects?.map((entry) => entry.spell)).toEqual(['Stoneskin']);
  });

  it('Mirror Image: a d6 for each duplicate, a 3 or higher destroys one', async () => {
    await caster([['Mirror Image', 2]], { '2': 1 });
    fight();
    await cast('Mirror Image');
    rolls = [15, 8, 8, 1, 2, 3];
    const first = await attack(OGRE, HERO, 'Greatclub');
    expect(first).toMatchObject({ hit: false, dealt: 0 });
    expect(first.summary).toContain('2 left');
    rolls = [15, 8, 8, 1, 2];
    expect((await attack(OGRE, HERO, 'Greatclub')).dealt).toBe(20);
    expect((await sheetNow()).hp.current).toBe(10);
  });

  it('Sanctuary: the attacker saves or chooses another target, and it ends once the warded one attacks', async () => {
    await caster([['Sanctuary', 1]], { '1': 1 });
    fight();
    await cast('Sanctuary', { targetIds: [HERO] });
    expect(getState(campaignId).turn?.bonusAction).toBe(true);
    rolls = [5];
    expect((await attack(OGRE, HERO, 'Greatclub')).error).toContain('Sanctuary');
    // The same attacker is not asked again this turn; another is.
    expect((await attack(OGRE, HERO, 'Greatclub')).error).toContain('this turn');
    rolls = [20, 15, 1, 1];
    expect((await attack(FAR, HERO, 'Javelin')).ok).toBe(true);
    rolls = [2];
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect((await tokenNow(HERO)).metadata.spellEffects).toBeUndefined();
  });

  it('Fire Shield burns who hits in melee, by the shield chosen', async () => {
    await caster([['Fire Shield', 4]], { '4': 1 });
    fight();
    expect((await cast('Fire Shield')).error).toContain('choose');
    await cast('Fire Shield', { choice: 'Chill shield' });
    rolls = [15, 1, 1, 5, 4];
    expect((await attack(OGRE, HERO, 'Greatclub')).summary).toContain('Ogre takes 9 cold damage');
    expect((await tokenNow(OGRE)).hp?.current).toBe(50);
  });

  it('Death Ward leaves 1 Hit Point, once', async () => {
    await caster([['Death Ward', 4]], { '4': 1 }, { hp: { current: 5, maximum: 30, temporary: 0 } });
    await cast('Death Ward', { targetIds: [HERO] });
    fight();
    rolls = [15, 8, 8];
    expect((await attack(OGRE, HERO, 'Greatclub')).summary).toContain('Death Ward');
    expect((await sheetNow()).hp.current).toBe(1);
    rolls = [15, 8, 8];
    await attack(OGRE, HERO, 'Greatclub');
    expect((await sheetNow()).hp.current).toBe(0);
  });

  it('counts its rounds at the start of the caster’s turns', async () => {
    await caster([['Shillelagh', 0]], {});
    fight();
    await cast('Shillelagh', { choice: 'Force' });
    const [spell] = (await tokenNow(HERO)).metadata.running!;
    await change(HERO, { metadata: { ...(await tokenNow(HERO)).metadata, running: [{ ...spell, rounds: 1 }] } });
    for (let turn = 0; turn < 4; turn++) await pass();
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
    expect((await tokenNow(HERO)).metadata.spellEffects).toBeUndefined();
  });
});

describe('Hit Points, conditions, life and death', () => {
  it('Heal restores 70, 10 more a slot level, and ends its conditions', async () => {
    await caster([['Heal', 6]], { '7': 1 });
    await change(OGRE, { hp: { current: 1, max: 100, temp: 0 }, conditions: ['Blinded', 'Prone'] });
    expect((await cast('Heal', { targetIds: [OGRE], slotLevel: 7 })).summary).toContain('regains 80 Hit Points and is no longer Blinded');
    expect(await tokenNow(OGRE)).toMatchObject({ hp: { current: 81 }, conditions: ['Prone'] });
  });

  it('Revivify wants a dead creature within reach', async () => {
    await caster([['Revivify', 3]], { '3': 1 });
    expect((await cast('Revivify', { targetIds: [OGRE] })).error).toBe('Ogre is not at 0 Hit Points');
    await change(OGRE, { hp: { current: 0, max: 59, temp: 0 } });
    expect((await cast('Revivify', { targetIds: [OGRE] })).ok).toBe(true);
    expect((await tokenNow(OGRE)).hp?.current).toBe(1);
  });

  it('Power Word Kill kills at 100 Hit Points or fewer, and deals 12d12 above', async () => {
    await caster([['Power Word Kill', 9]], { '9': 2 });
    await cast('Power Word Kill', { targetIds: [OGRE] });
    expect((await tokenNow(OGRE)).hp?.current).toBe(0);
    await change(FAR, { hp: { current: 101, max: 101, temp: 0 } });
    rolls = Array(12).fill(5);
    await cast('Power Word Kill', { targetIds: [FAR] });
    expect((await tokenNow(FAR)).hp?.current).toBe(41);
  });

  it('Power Word Stun: a Constitution save at the end of each turn ends it', async () => {
    await caster([['Power Word Stun', 8]], { '8': 1 });
    fight();
    await cast('Power Word Stun', { targetIds: [ALLY] });
    expect((await tokenNow(ALLY)).conditions).toEqual(['Stunned']);
    await pass();
    rolls = [20];
    await pass();
    expect((await tokenNow(ALLY)).conditions).toEqual([]);
  });

  it('Dispel Magic ends level 3 and lower, and checks against 10 + the level above that', async () => {
    await caster([['Stoneskin', 4], ['Dispel Magic', 3], ['Longstrider', 1]], { '1': 1, '3': 2, '4': 1 });
    await cast('Longstrider', { targetIds: [HERO] });
    await cast('Stoneskin', { targetIds: [HERO] });
    // DC 14, with a +4 spellcasting modifier.
    rolls = [9];
    expect((await cast('Dispel Magic', { targetIds: [HERO] })).summary).toContain('Longstrider ends on Hero; Stoneskin holds (9 + 4 vs DC 14)');
    rolls = [10];
    expect((await cast('Dispel Magic', { targetIds: [HERO] })).summary).toContain('Stoneskin ends on Hero');
    expect((await tokenNow(HERO)).metadata.spellEffects).toBeUndefined();
  });
});

/** The whole map under the DM's fog, or none of it. */
const underFog = (fogEnabled: boolean) =>
  prisma.map.update({ where: { id: mapId }, data: { fogEnabled, fogData: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed: Array(100).fill(false) }) } });

describe('teleports', () => {
  afterEach(() => prisma.map.update({ where: { id: mapId }, data: { scene: Prisma.DbNull } }));

  it('Misty Step goes to a free square within 30 feet, and an undo brings it back', async () => {
    await caster([['Misty Step', 2]], { '2': 3 });
    fight();
    expect((await cast('Misty Step', { point: { x: 9, y: 9 } })).error).toContain('30 ft');
    // The square of the ogre, of the unseen lurker: one answer for both.
    const seen = await cast('Misty Step', { point: { x: 2, y: 1 } });
    const unseen = await cast('Misty Step', { point: { x: 1, y: 2 } });
    expect(unseen.error).toBe(seen.error);
    expect((await sheetNow()).spellcasting.slots['2'].expended).toBe(0);
    expect((await cast('Misty Step', { point: { x: 5, y: 4 } })).ok).toBe(true);
    expect((await tokenNow(HERO)).position).toEqual({ x: 5, y: 4 });
    expect(getState(campaignId).turn).toMatchObject({ bonusAction: true, action: null });
    await ask(dm, 'combat.undo', undefined);
    expect((await tokenNow(HERO)).position).toEqual({ x: 1, y: 1 });
  });

  it('a space behind a house, or under fog, is not one the caster sees', async () => {
    await caster([['Misty Step', 2]], { '2': 3 });
    const house: SceneProp = { id: 'house', kind: 'houseSmall', x: 3, y: 3, turn: 0, blocks: true };
    const scene = { ...blankScene(10, 10, 'grass'), props: [house] };
    const before = { x: 6, y: 6 };
    await prisma.map.update({ where: { id: mapId }, data: { scene: toJson(scene) } });
    const behind = await cast('Misty Step', { point: before });
    await prisma.map.update({ where: { id: mapId }, data: { scene: toJson({ ...scene, rules: undefined }) } });
    const plain = await cast('Misty Step', { point: before });
    expect([behind.error, plain.ok]).toEqual(['Misty Step: choose an unoccupied space Hero can see', true]);
  });

  it('a creature behind a wall is out of reach where the scenery counts in the rules', async () => {
    await caster([['Power Word Kill', 9]], { '9': 2 });
    const wall = wallToMap({ x1: 5, y1: 0, x2: 5, y2: 10, type: 'wall' }, { rows: 10, gridSize: 50 }, randomUUID());
    const scene = blankScene(10, 10, 'grass');
    await prisma.map.update({ where: { id: mapId }, data: { scene: toJson(scene), wallSegments: toJson([wall]) } });
    try {
      const behind = await cast('Power Word Kill', { targetIds: [FAR] });
      expect(behind.error).toContain('total cover');
      expect((await sheetNow()).spellcasting.slots['9'].expended).toBe(0);
      await prisma.map.update({ where: { id: mapId }, data: { scene: toJson({ ...scene, rules: undefined }) } });
      expect((await cast('Power Word Kill', { targetIds: [FAR] })).ok).toBe(true);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { scene: Prisma.DbNull, wallSegments: toJson([]) } });
    }
  });

  it('a creature under fog cannot be chosen by a player, in the words for one that is not there', async () => {
    await caster([['Power Word Kill', 9]], { '9': 2 });
    await underFog(true);
    try {
      const fogged = await cast('Power Word Kill', { targetIds: [OGRE] });
      const missing = await cast('Power Word Kill', { targetIds: [randomUUID()] });
      expect(fogged.error).toBe('That creature is not on the map');
      expect(missing.error).toBe(fogged.error);
      expect((await sheetNow()).spellcasting.slots['9'].expended).toBe(0);
    } finally {
      await underFog(false);
    }
  });

  it('Dimension Door takes a creature along, and fails with 4d6 Force damage on an occupied space', async () => {
    await caster([['Dimension Door', 4]], { '4': 2 });
    await change(ALLY, { position: { x: 0, y: 1 } });
    await cast('Dimension Door', { point: { x: 6, y: 6 }, targetIds: [ALLY] });
    expect((await tokenNow(HERO)).position).toEqual({ x: 6, y: 6 });
    const { x, y } = (await tokenNow(ALLY)).position;
    expect(Math.max(Math.abs(x - 6), Math.abs(y - 6))).toBe(1);
    rolls = [2, 2, 2, 2];
    expect((await cast('Dimension Door', { point: { x: 8, y: 1 } })).summary).toContain('Dimension Door fails; Hero takes 8 force damage');
    expect((await tokenNow(HERO)).position).toEqual({ x: 6, y: 6 });
  });
});

describe('summoning and shapes', () => {
  it('Summon Dragon: the caster’s, right after it in the order, gone with its concentration and with an undo', async () => {
    await caster([['Summon Dragon', 5]], { '5': 1 });
    fight();
    const cast1 = await cast('Summon Dragon', { point: { x: 4, y: 5 }, choice: 'Fire' });
    expect(cast1.summary).toContain('Draconic Spirit appears for 1 hour');
    const dragon = (await tokensNow()).find((t) => t.name === 'Draconic Spirit')!;
    expect(dragon).toMatchObject({ controlledBy: playerId, position: { x: 4, y: 5 }, hp: { current: 50 } });
    expect(getState(campaignId).combatants.map((c) => c.name)).toEqual(['Hero', 'Draconic Spirit', 'Ally', 'Ogre', 'Far Ogre']);
    const actions = (await ask(player, 'combat.actions', { tokenId: dragon.id })).actions!;
    expect(actions.find((action) => action.name === 'Rend')?.attack).toMatchObject({ bonus: 6, damage: '1d6+9 piercing' });
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect((await tokensNow()).some((t) => t.name === 'Draconic Spirit')).toBe(false);
    expect(getState(campaignId).combatants).toHaveLength(4);
  });

  it('Animate Dead: two more for each slot level above 3, undone together', async () => {
    await caster([['Animate Dead', 3]], { '4': 1 });
    await cast('Animate Dead', { point: { x: 1, y: 3 }, choice: 'Zombie', slotLevel: 4 });
    expect((await tokensNow()).filter((t) => t.name.startsWith('Zombie'))).toHaveLength(3);
    await ask(dm, 'combat.undo', undefined);
    expect((await tokensNow()).filter((t) => t.name.startsWith('Zombie'))).toHaveLength(0);
  });

  it('Find Familiar: one at a time, and it disappears at 0 Hit Points', async () => {
    await caster([['Find Familiar', 1]], { '1': 2 });
    await cast('Find Familiar', { point: { x: 2, y: 2 }, choice: 'Owl' });
    await cast('Find Familiar', { point: { x: 2, y: 2 }, choice: 'Cat' });
    const familiars = (await tokensNow()).filter((t) => t.name.endsWith('(familiar)'));
    expect(familiars.map((t) => t.name)).toEqual(['Cat (familiar)']);
    fight();
    rolls = [19, 8, 8];
    expect((await attack(OGRE, familiars[0].id, 'Greatclub')).summary).toContain('disappears');
    expect((await tokensNow()).some((t) => t.name.endsWith('(familiar)'))).toBe(false);
  });

  it('Polymorph: a Wisdom save, a Beast its rating allows, and over with its Temporary Hit Points', async () => {
    await caster([['Polymorph', 4]], { '4': 2 });
    await change(OGRE, { disposition: 'hostile', statBlock: { ...ogreBlock, challengeRating: '2' } });
    fight();
    expect((await cast('Polymorph', { targetIds: [OGRE], choice: 'Mammoth' })).error).toContain('above the target');
    rolls = [2];
    expect((await cast('Polymorph', { targetIds: [OGRE], choice: 'Rat' })).summary).toContain('becomes a Rat (1 Temporary Hit Points)');
    expect(await tokenNow(OGRE)).toMatchObject({ metadata: { wildShape: 'Rat' }, hp: { current: 59, temp: 1 } });
    rolls = [19, 4];
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect(await tokenNow(OGRE)).toMatchObject({ hp: { current: 53, temp: 0 } });
    expect((await tokenNow(OGRE)).metadata.wildShape).toBeUndefined();
  });
});

describe('who may cast, and at whom', () => {
  it('refuses a creature the player does not see, one out of range, and another’s token', async () => {
    await caster([['Stoneskin', 4]], { '4': 1 });
    expect((await cast('Stoneskin', { targetIds: [LURKER] })).error).toBe('That creature is not on the map');
    expect((await cast('Stoneskin', { targetIds: [FAR] })).error).toContain('beyond the touch');
    expect((await ask(player, 'combat.cast', { casterId: OGRE, action: 0 })).error).toContain('your own token');
    expect((await sheetNow()).spellcasting.slots['4'].expended).toBe(0);
  });
});
