/**
 * Spells that change numbers while they last, over the socket: Bless and
 * Bane on attack rolls and saves, Shield of Faith, Haste and Mage Armor on
 * Armor Class, Guidance on a check, Aid on Hit Points. A spell under
 * concentration ends with it.
 *
 * The fixtures are those of concentration.integration.test.ts, with a
 * robed mage beside the hero.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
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
const ALLY = randomUUID();
const MAGE = randomUUID();

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  hit?: boolean;
  actions?: Array<{ index: number; name: string; buff?: { maxTargets: number; perSlotLevel: number; rangeFeet: number } }>;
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
    { name: 'Greatclub', description: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4) Bludgeoning damage.' },
    {
      name: 'Stomp',
      description: 'Dexterity Saving Throw: DC 13, each creature within 10 feet. Failure: 9 (2d8) Thunder damage. Success: Half damage.',
    },
  ],
};
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId, type: 'player' }),
  token(OGRE, 'Ogre', 2, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(ALLY, 'Ally', 3, { type: 'player', hp: { current: 10, max: 10, temp: 0 }, statBlock: ogreBlock }),
  token(MAGE, 'Mage', 1, {
    position: { x: 1, y: 2 },
    type: 'player',
    hp: { current: 9, max: 9, temp: 0 },
    statBlock: { ...ogreBlock, ac: 10, abilities: { ...ogreBlock.abilities, dex: 14 } },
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
  stats: { strength: { score: 16, modifier: 3 }, wisdom: { score: 16, modifier: 3 } },
  skills: { stealth: { proficient: true, expertise: false, bonus: 6 } },
  spellcasting: {
    spellAttackBonus: 5,
    spellSaveDC: 13,
    cantrips: ['Guidance'],
    spells: ['Bless', 'Bane', 'Shield of Faith', 'Mage Armor', 'Aid', 'Haste'].map((name) => ({ name, level: 1, prepared: true })),
    slots: { '1': { total: 4, expended: 0 }, '2': { total: 3, expended: 0 }, '3': { total: 2, expended: 0 } },
  },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `buffs-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (
    await prisma.user.create({ data: { email: `buffs-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })
  ).id;
  campaignId = (
    await prisma.campaign.create({ data: { name: `Spell buffs ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })
  ).id;
  heroCharacterId = (
    await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(heroSheet()) } })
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
        name: 'Buffs',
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
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()) } });
  await prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson(heroSheet()) } });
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
const fight = () =>
  setState(campaignId, {
    active: true,
    round: 1,
    currentTokenId: HERO,
    combatants: [entry(HERO, 'Hero', 18), entry(ALLY, 'Ally', 12), entry(MAGE, 'Mage', 10), entry(OGRE, 'Ogre', 9)],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 },
  });

const indexOf = async (name: string) => {
  const listed = await ask(player, 'combat.actions', { tokenId: HERO });
  const found = listed.actions?.find((action) => action.name === name);
  if (!found) throw new Error(`no action ${name}`);
  return found.index;
};
const cast = async (name: string, targetIds: string[], extra: Record<string, unknown> = {}) =>
  ask(player, 'combat.heal', { casterId: HERO, action: await indexOf(name), targetIds, ...extra });
const ogreAttacks = (targetId: string) => ask(dm, 'combat.attack', { attackerId: OGRE, targetId, action: 0 });
const spellMarks = () => getState(campaignId).marks.filter((mark) => mark.kind === 'spell');
const tokensNow = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const heroHp = async () =>
  ((await prisma.character.findUniqueOrThrow({ where: { id: heroCharacterId } })).data as { hp: { current: number; maximum: number } }).hp;

describe('Bless', () => {
  it('adds 1d4 to an attack roll and a save, and ends with the concentration', async () => {
    fight();
    const listed = await ask(player, 'combat.actions', { tokenId: HERO });
    expect(listed.actions?.find((action) => action.name === 'Bless')?.buff).toEqual({ maxTargets: 3, perSlotLevel: 1, rangeFeet: 30 });
    const blessed = await cast('Bless', [HERO, ALLY]);
    expect(blessed.summary).toBe('Hero casts Bless (level 1): Hero, Ally: under Bless while Hero concentrates');
    expect(spellMarks().map((mark) => mark.targetId).sort()).toEqual([HERO, ALLY].sort());
    expect(getState(campaignId).turn?.action).toBe('Magic');

    // The d4 first, then the d20 and the damage: 4 + 5 + 3 = 12 against AC 11.
    rolls = [3, 4, 4];
    const attack = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });
    expect(attack.hit).toBe(true);
    expect(attack.summary).toContain('Bless +3');

    // The Stomp: the d4, the damage, then the d20: 8 + 4 + 2 = 14 against DC 13.
    rolls = [2, 4, 4, 8];
    const stomp = await ask(dm, 'combat.save', { sourceId: OGRE, targetIds: [HERO], action: 1 });
    expect(stomp.summary).toContain('Hero saves (14, Bless +2)');

    // The Ogre hits for 8; the concentration save gets its d4 too, and still fails: 2 + 2 + 1 = 5 against DC 10.
    rolls = [15, 2, 2, 1, 2];
    const hit = await ogreAttacks(HERO);
    expect(hit.summary).toContain('Hero loses concentration on Bless (5 vs DC 10, Bless +1)');
    expect(hit.summary).toContain('Bless ends on Hero, Ally');
    expect(spellMarks()).toEqual([]);
  });

  it('is undone: the marks go, and a later attack gets no d4', async () => {
    fight();
    expect((await cast('Bless', [HERO, ALLY])).ok).toBe(true);
    expect(spellMarks()).toHaveLength(2);
    expect((await ask(dm, 'combat.undo', {})).ok).toBe(true);
    expect(spellMarks()).toEqual([]);
    expect(getState(campaignId).marks).toEqual([]);
    expect(getState(campaignId).turn?.action).toBeNull();
    // The d20 and the damage only: 4 + 5 = 9 against AC 11 misses.
    rolls = [4, 4];
    const attack = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });
    expect(attack.hit).toBe(false);
    expect(attack.summary).not.toContain('Bless');
  });

  it('chooses no more creatures than its slot allows', async () => {
    fight();
    expect((await cast('Bless', [HERO, ALLY, MAGE, OGRE])).error).toBe('Bless chooses 3 creatures at most at this level');
    expect((await cast('Bless', [HERO, ALLY, MAGE, OGRE], { slotLevel: 2 })).ok).toBe(true);
  });

  it('is kept on the tokens outside a fight, and goes into one that starts', async () => {
    expect((await cast('Bless', [HERO])).ok).toBe(true);
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const hero = (map.tokens as unknown as Array<{ id: string; metadata: { spellEffects?: Array<{ spell: string }>; running?: Array<{ spell: string }> } }>).find((t) => t.id === HERO)!;
    expect(hero.metadata.spellEffects?.map((entry) => entry.spell)).toEqual(['Bless']);
    expect(hero.metadata.running?.map((entry) => entry.spell)).toEqual(['Bless']);
  });
});

describe('Bane', () => {
  it('takes 1d4 off the attack roll of a creature that failed its Charisma save', async () => {
    fight();
    // The Ogre's Charisma save: 5 - 2 = 3 against DC 13.
    rolls = [5];
    const bane = await ask(player, 'combat.save', { sourceId: HERO, targetIds: [OGRE], action: await indexOf('Bane') });
    expect(bane.summary).toContain('Ogre fails');
    expect(bane.summary).toContain('Ogre: under Bane while Bane lasts');
    // 12 + 6 = 18 would hit AC 16; Bane's 4 makes it 14.
    rolls = [4, 12];
    const attack = await ogreAttacks(HERO);
    expect(attack.hit).toBe(false);
    expect(attack.summary).toContain('Bane -4');
  });

  it('is gone from the saves against a new concentration spell, which ends it as it is cast', async () => {
    fight();
    rolls = [5];
    expect((await ask(player, 'combat.save', { sourceId: HERO, targetIds: [OGRE], action: await indexOf('Bane') })).summary).toContain('Ogre fails');
    // On another of the Hero's turns: one spell slot a turn.
    setState(campaignId, { ...getState(campaignId), turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 } });
    // Casting Bane again ends the first the moment it starts: 15 - 2 = 13 meets DC 13, with no d4 off.
    rolls = [15];
    const again = await ask(player, 'combat.save', { sourceId: HERO, targetIds: [OGRE], action: await indexOf('Bane') });
    expect(again.summary).toContain('Ogre saves');
    expect(again.summary).not.toContain('Bane -');
  });
});

describe('Shield of Faith', () => {
  it('turns a hit into a miss with +2 AC', async () => {
    fight();
    expect((await cast('Shield of Faith', [HERO])).ok).toBe(true);
    expect(getState(campaignId).turn?.bonusAction).toBe(true);
    // 11 + 6 = 17 hits AC 16, not 18.
    rolls = [11];
    const attack = await ogreAttacks(HERO);
    expect(attack.hit).toBe(false);
    expect(attack.summary).toContain('(AC 18): miss');
    expect(attack.summary).toContain('Shield of Faith: +2 AC');
  });
});

describe('Haste', () => {
  it('adds 2 to AC, and ends with the concentration in lethargy', async () => {
    fight();
    expect((await cast('Haste', [ALLY])).ok).toBe(true);
    // 6 + 6 = 12 hits AC 11, not 13.
    rolls = [6];
    const attack = await ogreAttacks(ALLY);
    expect(attack.hit).toBe(false);
    expect(attack.summary).toContain('Haste: +2 AC');

    const ended = await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect(ended.summary).toContain('Haste ends on Ally');
    expect(ended.summary).toContain('Ally is Incapacitated until the end of its next turn');
    expect(spellMarks()).toEqual([]);
    expect(getState(campaignId).marks).toContainEqual(
      expect.objectContaining({ kind: 'condition', condition: 'Incapacitated', targetId: ALLY, ends: 'end' })
    );
    expect((await tokensNow()).find((t) => t.id === ALLY)?.conditions).toContain('Incapacitated');
  });
});

describe('Mage Armor', () => {
  it('makes an unarmored creature’s AC 13 + its Dexterity modifier, kept on its token', async () => {
    const armored = await cast('Mage Armor', [MAGE]);
    expect(armored.summary).toBe('Hero casts Mage Armor (level 1): Mage: under Mage Armor until a Long Rest');
    expect((await tokensNow()).find((t) => t.id === MAGE)?.metadata?.spellEffects).toEqual([{ spell: 'Mage Armor', casterId: HERO }]);
    // 8 + 6 = 14 hits AC 10, not 15.
    rolls = [8];
    const attack = await ogreAttacks(MAGE);
    expect(attack.hit).toBe(false);
    expect(attack.summary).toContain('Mage Armor: AC 15');
  });
});

describe('Aid', () => {
  it('raises the Hit Point maximum and current Hit Points, once, until a Long Rest', async () => {
    const aided = await cast('Aid', [HERO, ALLY]);
    expect(aided.summary).toContain("Hero's Hit Point maximum and current Hit Points rise by 5");
    expect(await heroHp()).toMatchObject({ current: 35, maximum: 35 });
    expect((await tokensNow()).find((t) => t.id === ALLY)?.hp).toEqual({ current: 15, max: 15, temp: 0 });
    // Cast again a level higher: only the difference is added.
    expect((await cast('Aid', [HERO], { slotLevel: 3 })).summary).toContain('rise by 5');
    expect(await heroHp()).toMatchObject({ current: 40, maximum: 40 });

    const rested = await ask(dm, 'combat.rest', { allTokens: true, kind: 'long' });
    expect(rested.summary).toContain('Aid ended');
    expect((await tokensNow()).find((t) => t.id === ALLY)?.hp).toEqual({ current: 10, max: 10, temp: 0 });
    await ask(dm, 'combat.rest', { characterId: heroCharacterId, kind: 'long' });
    expect(await heroHp()).toMatchObject({ current: 30, maximum: 30 });
  });
});

describe('Guidance', () => {
  it('adds 1d4 to a check with the skill chosen', async () => {
    fight();
    expect((await cast('Guidance', [HERO], { skill: 'stealth' })).ok).toBe(true);
    // The d4, then the d20: 10 + 6 + 3 = 19.
    rolls = [3, 10];
    const check = (await ask(player, 'combat.check', { tokenId: HERO, skill: 'stealth' })) as Answer & { total?: number };
    expect(check.total).toBe(19);
    expect(check.summary).toContain('Guidance +3');
  });
});
