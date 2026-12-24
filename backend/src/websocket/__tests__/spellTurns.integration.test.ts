/**
 * Spells on the turns after their cast, over the socket: Haste's additional
 * action, the action that frees a creature, Healing Light, Gust of Wind,
 * Chromatic Orb's leaps, Command's walks, Blink, Banishment's way back and
 * the areas a creature walks into outside a fight (SRD 5.2.1).
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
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
      data: { email: `spellturns-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `spellturns-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Spell turns ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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
type Sheet = { hp: { current: number; maximum: number; temporary: number }; deathSaves?: { successes: number; failures: number }; featureUses?: Record<string, number>; spellcasting: { slots: Record<string, { expended: number }> } };
const sheetNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroCharacterId } })).data as unknown as Sheet;
interface Seen {
  id: string;
  name: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  conditions: string[];
  hp?: { current: number; max: number; temp: number };
  controlledBy: string | null;
  metadata: { running?: Array<{ id: string; spell: string; rounds: number | null; extended?: boolean }>; vibrations?: { targetId: string }; goodberries?: { count: number }; spellEffects?: Array<{ spell: string; detail?: string; amount?: number }>; wildShape?: string; summonedBy?: unknown };
}
const tokensNow = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Seen[];
const tokenNow = async (id: string) => (await tokensNow()).find((t) => t.id === id)!;
const change = async (id: string, changes: Record<string, unknown>) =>
  prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === id ? { ...t, ...changes } : t))) } });
const indexOf = async (name: string, tokenId: string = HERO, socket = player) =>
  (await ask(socket, 'combat.actions', { tokenId })).actions!.find((action) => action.name === name)!.index;
const cast = async (name: string, more: Record<string, unknown> = {}, socket = player) =>
  ask(socket, 'combat.cast', { casterId: HERO, action: await indexOf(name), ...more });
/** The hero with these fields over its plain sheet. */
const hero = (more: Record<string, unknown>) => prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson({ ...heroSheet(), ...more }) } });
const settled = () => new Promise((resolve) => setTimeout(resolve, 80));

const pass = async () => {
  dm.emit('initiative.next');
  await settled();
  await settled();
  await settled();
};
const act = async (event: string, name: string, more: Record<string, unknown>, tokenId = HERO, socket = player) =>
  ask(socket, event, { action: await indexOf(name, tokenId, socket), ...more });

describe('Haste’s additional action', () => {
  const hasted = () => {
    fight({ action: 'Attack', attacks: 1 });
    const combat = getState(campaignId);
    combat.marks = [{ kind: 'spell', action: 'Haste', attackerId: ALLY, targetId: HERO, turnEndsLeft: 9 }];
    setState(campaignId, combat);
  };

  it('is one more attack, once a turn', async () => {
    await hero({ class: 'Fighter', level: 3 });
    hasted();
    const swing = () => act('combat.attack', 'Longsword', { attackerId: HERO, targetId: OGRE });
    expect((await swing()).error).toContain('has made its attack');
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Haste' })).error).toContain('one attack only');
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Haste', as: 'Attack' })).ok).toBe(true);
    expect((await swing()).ok).toBe(true);
    expect(getState(campaignId).turn!.hasted).toBe('used');
    expect((await swing()).error).toContain('has made its attack');
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Haste', as: 'Dash' })).error).toContain('has used');
  });

  it('is a Dash, and an undo gives it back; nobody else has it', async () => {
    hasted();
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Haste', as: 'Dash' })).ok).toBe(true);
    expect(getState(campaignId).turn).toMatchObject({ dashes: 1, hasted: 'used' });
    await ask(dm, 'combat.undo', {});
    expect(getState(campaignId).turn!.hasted).toBeUndefined();
    const combat = getState(campaignId);
    combat.marks = [];
    setState(campaignId, combat);
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Haste', as: 'Dash' })).error).toContain('not under Haste');
  });
});

describe('Banishment', () => {
  it('takes the token from the players and brings it back where it was, or beside', async () => {
    await caster([['Banishment', 4]], { '4': 2 }, {});
    fight();
    rolls = [1];
    expect((await act('combat.save', 'Banishment', { sourceId: HERO, targetIds: [OGRE] })).ok).toBe(true);
    expect(await tokenNow(OGRE)).toMatchObject({ visible: false, conditions: ['Incapacitated'], metadata: { vanished: { x: 2, y: 1, visible: true } } });
    await change(ALLY, { position: { x: 2, y: 1 } });
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    await settled();
    const back = await tokenNow(OGRE);
    expect(back).toMatchObject({ visible: true, conditions: [] });
    expect(back.metadata).not.toHaveProperty('vanished');
    expect(back.position).not.toMatchObject({ x: 2, y: 1 });
    expect(Math.max(Math.abs(back.position.x - 2), Math.abs(back.position.y - 1))).toBe(1);
  });

  it('keeps a creature of another plane away after its minute, its hidden token holding no space until the DM shows it', async () => {
    await caster([['Banishment', 4]], { '4': 2 }, {});
    await change(OGRE, { statBlock: { ...ogreBlock, creatureType: 'Large Fiend' } });
    fight();
    rolls = [1];
    expect((await act('combat.save', 'Banishment', { sourceId: HERO, targetIds: [OGRE] })).ok).toBe(true);
    // Its last round: it is over as the caster's next turn starts.
    const running = (await tokenNow(HERO)).metadata!.running as Array<Record<string, unknown>>;
    await change(HERO, { metadata: { running: running.map((entry) => ({ ...entry, rounds: 1 })) } });
    for (let turns = 0; turns < 8 && (await tokenNow(OGRE)).metadata?.spellEffects !== undefined && ((await tokenNow(OGRE)).metadata!.spellEffects as unknown[]).length > 0; turns++) await pass();
    expect(await tokenNow(OGRE)).toMatchObject({ visible: false, metadata: { vanished: { gone: true } } });

    const at = (await tokenNow(OGRE)).position;
    const walk = () => new Promise<Answer>((resolve) => player.emit('token.move.end', { tokenId: HERO, mapId, x: at.x, y: at.y }, resolve));
    expect(await walk()).toMatchObject({ ok: true });
    // Any other hidden creature still blocks the way.
    await change(HERO, { position: { x: at.x - 1, y: at.y } });
    await change(OGRE, { metadata: {} });
    expect(await walk()).toMatchObject({ ok: false, error: 'The way is blocked' });
  });

  it('is undone whole', async () => {
    await caster([['Banishment', 4]], { '4': 2 }, {});
    fight();
    rolls = [1];
    await act('combat.save', 'Banishment', { sourceId: HERO, targetIds: [OGRE] });
    await ask(dm, 'combat.undo', {});
    const back = await tokenNow(OGRE);
    expect(back).toMatchObject({ visible: true, position: { x: 2, y: 1 }, conditions: [] });
    expect(back.metadata).not.toHaveProperty('vanished');
  });
});

it('Maze: the creature finds the way out with a DC 20 Investigation check', async () => {
  await caster([['Maze', 8]], { '8': 1 }, {});
  fight();
  expect((await cast('Maze', { targetIds: [OGRE] })).ok).toBe(true);
  expect(await tokenNow(OGRE)).toMatchObject({ visible: false });
  getState(campaignId).currentTokenId = OGRE;
  rolls = [5];
  expect((await act('combat.cast', 'Maze: find the way out', { casterId: OGRE }, OGRE, dm)).summary).toContain('vs DC 20, failure');
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === OGRE ? { ...t, statBlock: { ...ogreBlock, skills: { Investigation: 5 } } } : t))) } });
  getState(campaignId).turn!.action = null;
  rolls = [16];
  expect((await act('combat.cast', 'Maze: find the way out', { casterId: OGRE }, OGRE, dm)).summary).toContain('success');
  expect(await tokenNow(OGRE)).toMatchObject({ visible: true, position: { x: 2, y: 1 } });
});

it('Irresistible Dance: an action repeats the save and ends it', async () => {
  await caster([['Irresistible Dance', 6]], { '6': 1 }, {});
  fight();
  rolls = [1];
  await act('combat.save', 'Irresistible Dance', { sourceId: HERO, targetIds: [OGRE] });
  expect((await tokenNow(OGRE)).conditions).toEqual(['Charmed']);
  getState(campaignId).currentTokenId = OGRE;
  rolls = [20];
  const free = await act('combat.cast', 'Irresistible Dance: collect itself', { casterId: OGRE }, OGRE, dm);
  expect(free.summary).toContain('success');
  expect((await tokenNow(OGRE)).conditions).toEqual([]);
});

it('Blink: a 4 or more takes it away until its next turn', async () => {
  await caster([['Blink', 3]], { '3': 1 }, {});
  fight();
  expect((await cast('Blink')).ok).toBe(true);
  rolls = [5];
  await pass();
  expect(await tokenNow(HERO)).toMatchObject({ visible: false });
  await pass();
  await pass();
  await pass();
  expect(getState(campaignId).currentTokenId).toBe(HERO);
  expect(await tokenNow(HERO)).toMatchObject({ visible: true, position: { x: 1, y: 1 } });
  rolls = [3];
  await pass();
  expect(await tokenNow(HERO)).toMatchObject({ visible: true });
});

describe('Chromatic Orb', () => {
  it('leaps on two d8s alike, to a creature within 30 feet it has not struck', async () => {
    await caster([['Chromatic Orb', 1]], { '1': 2 }, {});
    await change(FAR, { position: { x: 9, y: 9 } });
    fight();
    rolls = [15, 4, 4, 2];
    const orb = await act('combat.attack', 'Chromatic Orb', { attackerId: HERO, targetId: OGRE, choice: 'Fire' });
    expect(orb.summary).toContain('can leap');
    const leap = (targetId: string) => act('combat.attack', 'Chromatic Orb: leap', { attackerId: HERO, targetId });
    expect((await leap(OGRE)).error).toContain('targeted once');
    expect((await leap(FAR)).error).toContain('more than 30 feet');
    rolls = [15, 15, 3, 3, 3];
    const next = await leap(ALLY);
    expect(next.summary).toContain('fire damage');
    // Cast with a level 1 slot it leaps once.
    expect((await tokenNow(HERO)).metadata.running ?? []).toEqual([]);
    expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(1);
  });
});

describe('Command', () => {
  const command = async (choice: string) => {
    await caster([['Command', 1]], { '1': 2 }, {});
    fight();
    rolls = [1];
    expect((await act('combat.save', 'Command', { sourceId: HERO, targetIds: [FAR], choice })).ok).toBe(true);
    const combat = getState(campaignId);
    combat.currentTokenId = OGRE;
    setState(campaignId, combat);
    await pass();
    expect(getState(campaignId).currentTokenId).toBe(FAR);
  };

  it('Approach walks it toward the caster, round whoever is in the way', async () => {
    await change(OGRE, { position: { x: 5, y: 5 } });
    await command('Approach');
    // 30 feet from (8, 1): six squares, one of them past the Ally at (3, 1).
    const at = (await tokenNow(FAR)).position;
    expect(Math.max(Math.abs(at.x - 1), Math.abs(at.y - 1))).toBe(1);
    expect(getState(campaignId).turn).toMatchObject({ movementSpent: 30, action: 'Command', bonusAction: true });
    await ask(dm, 'combat.undo', {});
    expect((await tokenNow(FAR)).position).toMatchObject({ x: 8, y: 1 });
  });

  it('Flee takes it as far as its Speed and the Dash go, and no wall is crossed', async () => {
    await change(FAR, { position: { x: 4, y: 1 } });
    await change(ALLY, { position: { x: 9, y: 9 } });
    await command('Flee');
    const at = (await tokenNow(FAR)).position;
    expect(at.x === 9 || at.y === 9).toBe(true);
    expect(getState(campaignId).turn).toMatchObject({ action: 'Dash', dashes: 1 });
  });
});

it('Gust of Wind pushes a creature that ends its turn in the Line, and turns with a Bonus Action', async () => {
  await caster([['Gust of Wind', 2]], { '2': 1 }, {});
  await change(ALLY, { position: { x: 9, y: 9 } });
  fight();
  rolls = [20];
  expect((await act('combat.save', 'Gust of Wind', { sourceId: HERO, targetIds: [OGRE] })).ok).toBe(true);
  const combat = getState(campaignId);
  combat.currentTokenId = OGRE;
  setState(campaignId, combat);
  rolls = [1];
  await pass();
  expect((await tokenNow(OGRE)).position).toMatchObject({ x: 5, y: 1 });
  getState(campaignId).currentTokenId = HERO;
  expect((await cast('Gust of Wind: turn the wind', { point: { x: 1, y: 8 } })).ok).toBe(true);
  expect(getState(campaignId).turn!.bonusAction).toBe(true);
  getState(campaignId).currentTokenId = OGRE;
  await pass();
  expect((await tokenNow(OGRE)).position).toMatchObject({ x: 5, y: 1 });
});

it('Conjure Celestial: the Healing Light, once a turn for each creature', async () => {
  await caster([['Conjure Celestial', 7]], { '7': 1 }, {});
  await change(ALLY, { hp: { current: 1, max: 80, temp: 0 } });
  fight();
  expect((await cast('Conjure Celestial')).error).toBeUndefined();
  rolls = [10, 10, 10, 10];
  const light = await cast('Conjure Celestial: Healing Light', { targetIds: [ALLY] });
  expect(light.summary).toContain('Healing Light: Ally regains');
  expect((await tokenNow(ALLY)).hp!.current).toBeGreaterThanOrEqual(41);
  expect((await cast('Conjure Celestial: Healing Light', { targetIds: [ALLY] })).error).toContain('this turn');
  expect((await cast('Conjure Celestial: Healing Light', { targetIds: [LURKER] })).error).toBe('That creature is not on the map');
});

it('outside a fight, a creature that walks into an area makes its save there', async () => {
  await caster([['Spike Growth', 2]], { '2': 1 }, {});
  expect((await act('combat.save', 'Spike Growth', { sourceId: HERO, targetIds: [], point: { x: 6, y: 6 } })).ok).toBe(true);
  await settled();
  dm.emit('token.move.end', { tokenId: FAR, mapId, x: 8, y: 4 });
  await settled();
  await settled();
  expect((await tokenNow(FAR)).hp!.current).toBeLessThan(59);
});
