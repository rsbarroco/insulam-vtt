/**
 * The features a player uses at the table, over the socket: the species'
 * traits, the timed features of combat.cast, the casts without a slot of the
 * invocations, what a hit and a roll of Initiative ask, and Goodberry,
 * against the text of the SRD 5.2.1; and what an undo gives back.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { giveCondition } from '../handlers/combat';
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
      data: { email: `tablefeatures-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `tablefeatures-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Table features ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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
const attack = async (attackerId: string, targetId: string, name: string) =>
  ask(dm, 'combat.attack', { attackerId, targetId, action: await indexOf(name, attackerId, dm) });
const pass = () => new Promise<void>((resolve) => { dm.once('initiative.state', () => setTimeout(resolve, 60)); dm.emit('initiative.next'); });

/** The hero with these fields over its plain sheet. */
const hero = (more: Record<string, unknown>) => prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson({ ...heroSheet(), ...more }) } });
const features = (...names: string[]) => ({ featuresAndTraits: names.map((name) => ({ name, description: '' })) });
/** Answer the next questions, in their order, by the option that starts with each word given; null declines. */
const answering = (...choices: Array<string | null>) => {
  const asked: string[] = [];
  player.on('combat.prompt', (open: { promptId: string; text: string; options: string[] }) => {
    asked.push(open.text);
    const wanted = choices.shift() ?? null;
    player.emit('combat.react', { promptId: open.promptId, choice: wanted === null ? null : (open.options.find((option) => option.startsWith(wanted)) ?? null) }, () => undefined);
  });
  return asked;
};
const undo = () => ask(dm, 'combat.undo', {});
const usesOf = async (name: string) => (await sheetNow()).featureUses?.[name] ?? 0;
const settled = () => new Promise((resolve) => setTimeout(resolve, 80));
/** Waits for what a prompt answered after the hit brings about. */
const comes = async (read: () => Promise<unknown>, wanted: unknown) => {
  let now = await read();
  for (let tries = 0; tries < 100 && now !== wanted; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    now = await read();
  }
  expect(now).toBe(wanted);
};
const until = async (done: () => boolean) => {
  for (let tries = 0; tries < 200 && !done(); tries++) await new Promise((resolve) => setTimeout(resolve, 20));
  if (!done()) throw new Error(`Never came: ${done.toString()}`);
};

describe('the Dragonborn', () => {
  const dragonborn = (level: number) => hero({ species: 'Dragonborn (Red)', level, class: 'Fighter', stats: { ...heroSheet().stats, constitution: { score: 14, modifier: 2 } } });

  it('breathes in place of an attack: half damage on a success, a use spent and given back by the undo', async () => {
    await dragonborn(5);
    fight();
    rolls = [6, 4, 3];
    const breath = await ask(player, 'combat.save', { sourceId: HERO, action: await indexOf('Breath Weapon (Cone)'), targetIds: [OGRE] });
    expect(breath).toMatchObject({ ok: true, dc: 12, ability: 'dex', targets: [{ saved: false, dealt: 10 }] });
    expect(await usesOf('Breath Weapon')).toBe(1);
    expect(getState(campaignId).turn).toMatchObject({ action: 'Attack', attacks: 1 });
    await undo();
    expect(await usesOf('Breath Weapon')).toBe(0);
    expect((await tokenNow(OGRE)).hp!.current).toBe(59);
  });

  it('cannot breathe once the action is another', async () => {
    await dragonborn(5);
    fight({ action: 'Magic' });
    expect((await ask(player, 'combat.save', { sourceId: HERO, action: await indexOf('Breath Weapon (Line)'), targetIds: [OGRE] })).error).toContain('has taken its action');
  });

  it('flies for ten minutes with a Bonus Action, until it is Incapacitated', async () => {
    await dragonborn(5);
    fight();
    expect((await cast('Draconic Flight')).summary).toBe('Hero: Draconic Flight, for 10 minutes');
    expect(getState(campaignId).turn).toMatchObject({ bonusAction: true, action: null });
    expect((await tokenNow(HERO)).metadata.running).toMatchObject([{ spell: 'Draconic Flight', rounds: 100 }]);
    getState(campaignId).turn!.bonusAction = false;
    expect((await cast('Draconic Flight')).error).toContain('already lasts');
    await ask(dm, 'combat.fall', { tokenId: HERO, feet: 200 });
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });
});

describe('the Goliath', () => {
  const goliath = (boon: string, more: Record<string, unknown> = {}) => hero({ species: `Goliath`, level: 5, ...features(`Giant Ancestry: ${boon} (Goliath)`), ...more });

  it('Fire’s Burn adds 1d10 Fire to a hit, asked after it', async () => {
    await goliath('Fire’s Burn');
    fight();
    const asked = answering("Fire's Burn");
    rolls = [15, 5, 7];
    const hit = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect(hit).toMatchObject({ ok: true, hit: true, dealt: 15 });
    expect(asked[0]).toContain('1d10 fire damage more');
    expect(await usesOf('Giant Ancestry')).toBe(1);
  });

  it('Frost’s Chill deals 1d6 Cold and lowers the Speed', async () => {
    await goliath('Frost’s Chill');
    fight();
    answering("Frost's Chill");
    rolls = [15, 5, 6];
    const hit = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect(hit.dealt).toBe(14);
    expect(hit.summary).toContain("Ogre's Speed is 10 ft lower");
    expect(getState(campaignId).marks).toMatchObject([{ kind: 'slow', action: "Frost's Chill", targetId: OGRE }]);
  });

  it('Hill’s Tumble knocks a Large or smaller target Prone, and no use is spent when declined', async () => {
    await goliath('Hill’s Tumble');
    fight();
    answering(null, "Hill's Tumble");
    const swing = async () => ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    rolls = [15, 5];
    await swing();
    expect(await usesOf('Giant Ancestry')).toBe(0);
    getState(campaignId).turn!.attacks = 0;
    rolls = [15, 5];
    expect((await swing()).summary).toContain("Hill's Tumble: Ogre is Prone");
    expect((await tokenNow(OGRE)).conditions).toContain('Prone');
    expect(await usesOf('Giant Ancestry')).toBe(1);
  });

  it('Stone’s Endurance takes 1d12 + Constitution off the damage with the Reaction', async () => {
    await goliath('Stone’s Endurance', { stats: { ...heroSheet().stats, constitution: { score: 16, modifier: 3 } } });
    fight();
    getState(campaignId).currentTokenId = OGRE;
    answering("Stone's Endurance");
    rolls = [15, 8, 8, 4];
    const hit = await attack(OGRE, HERO, 'Greatclub');
    expect(hit.dealt).toBe(13);
    expect((await sheetNow()).hp.current).toBe(17);
    expect(getState(campaignId).reactionsSpent).toContain(HERO);
    expect(await usesOf('Giant Ancestry')).toBe(1);
  });

  it('Storm’s Thunder answers damage from within 60 feet with 1d8 Thunder', async () => {
    await goliath('Storm’s Thunder');
    fight();
    getState(campaignId).currentTokenId = OGRE;
    answering("Storm's Thunder");
    rolls = [15, 1, 1, 7];
    await attack(OGRE, HERO, 'Greatclub');
    await comes(async () => (await tokenNow(OGRE)).hp!.current, 52);
    expect(getState(campaignId).reactionsSpent).toContain(HERO);
  });

  it('Cloud’s Jaunt teleports 30 feet to a free square, and an undo brings it back', async () => {
    await goliath('Cloud’s Jaunt');
    expect((await cast("Cloud's Jaunt", { point: { x: 2, y: 1 } })).error).toContain('unoccupied space');
    expect((await cast("Cloud's Jaunt", { point: { x: 9, y: 1 } })).error).toContain('beyond the 30 ft');
    // Where a creature hidden from the player stands is refused in the same words as any taken square.
    expect((await cast("Cloud's Jaunt", { point: { x: 1, y: 2 } })).error).toContain('unoccupied space');
    expect((await cast("Cloud's Jaunt", { point: { x: 5, y: 5 } })).ok).toBe(true);
    expect((await tokenNow(HERO)).position).toMatchObject({ x: 5, y: 5 });
    await undo();
    expect((await tokenNow(HERO)).position).toMatchObject({ x: 1, y: 1 });
    expect(await usesOf('Giant Ancestry')).toBe(0);
  });

  it('Large Form fills four squares until it ends, where there is room', async () => {
    await goliath('Fire’s Burn');
    await change(HERO, { position: { x: 5, y: 5 } });
    expect((await cast('Large Form')).ok).toBe(true);
    expect((await tokenNow(HERO)).size).toEqual({ width: 2, height: 2 });
    const [form] = (await tokenNow(HERO)).metadata.running!;
    await ask(player, 'combat.cast', { casterId: HERO, end: form.id });
    expect((await tokenNow(HERO)).size).toEqual({ width: 1, height: 1 });
    await undo();
    expect((await tokenNow(HERO)).size).toEqual({ width: 2, height: 2 });
    await undo();
    expect((await tokenNow(HERO)).size).toEqual({ width: 1, height: 1 });
    expect(await usesOf('Large Form')).toBe(0);
  });
});

it('an Orc’s Adrenaline Rush is the Dash as a Bonus Action, with Temporary Hit Points', async () => {
  await hero({ species: 'Orc', level: 5, proficiencyBonus: 3 });
  fight();
  const rush = await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Adrenaline Rush' });
  expect(rush).toMatchObject({ ok: true, left: 2 });
  expect(getState(campaignId).turn).toMatchObject({ dashes: 1, bonusAction: true });
  expect((await sheetNow()).hp.temporary).toBe(3);
  await undo();
  expect((await sheetNow()).hp.temporary).toBe(0);
  expect(await usesOf('Adrenaline Rush')).toBe(0);
});

describe('class features', () => {
  it('Superior Defense: 3 Focus Points at the start of the turn, Resistance to all but Force', async () => {
    await hero({ level: 18, class: 'Monk', ...features('Superior Defense') });
    fight({ movementSpent: 10 });
    expect((await cast('Superior Defense')).error).toContain('start of the turn');
    fight();
    expect((await cast('Superior Defense')).ok).toBe(true);
    expect(await usesOf('Focus Points')).toBe(3);
    expect(getState(campaignId).turn).toMatchObject({ bonusAction: false, action: null });
    rolls = [15, 8, 8];
    expect((await attack(OGRE, HERO, 'Greatclub')).dealt).toBe(10);
  });

  it('Holy Nimbus burns an enemy that starts its turn in the aura', async () => {
    await hero({ level: 20, proficiencyBonus: 6, class: 'Paladin', stats: { ...heroSheet().stats, charisma: { score: 20, modifier: 5 } }, ...features('Aura of Protection', 'Holy Nimbus') });
    await change(OGRE, { disposition: 'hostile' });
    fight();
    getState(campaignId).combatants = [entry(HERO, 'Hero', 18), entry(OGRE, 'Ogre', 9)];
    expect((await cast('Holy Nimbus')).ok).toBe(true);
    await pass();
    await comes(async () => (await tokenNow(OGRE)).hp!.current, 48);
  });

  it('Dragon Wings come back for 3 Sorcery Points once their use is spent', async () => {
    await hero({ level: 14, class: 'Sorcerer', ...features('Dragon Wings'), featureUses: { 'Dragon Wings': 1 } });
    expect((await cast('Dragon Wings')).error).toContain('its use is spent');
    expect((await cast('Dragon Wings', { choice: 'Spend 3 Sorcery Points' })).ok).toBe(true);
    expect(await usesOf('Sorcery Points')).toBe(3);
  });

  it('Quivering Palm: vibrations nobody else is told of, ended by a save against 10d12', async () => {
    await hero({ level: 17, proficiencyBonus: 6, class: 'Monk', ...features('Quivering Palm') });
    fight();
    const told: string[] = [];
    player.on('chat.system', (line: { content: string }) => told.push(line.content));
    answering('Quivering Palm');
    rolls = [18];
    const hit = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Unarmed Strike') });
    expect(hit.summary).not.toContain('Quivering');
    expect(told).toEqual([]);
    expect(await usesOf('Focus Points')).toBe(4);
    expect((await tokenNow(HERO)).metadata.vibrations?.targetId).toBe(OGRE);
    await change(OGRE, { hp: { current: 200, max: 200, temp: 0 } });
    const end = await indexOf('Quivering Palm: end the vibrations');
    expect((await ask(player, 'combat.save', { sourceId: HERO, action: end, targetIds: [FAR] })).error).toContain('carries the vibrations');
    getState(campaignId).turn!.attacks = 0;
    rolls = [...Array(10).fill(6), 2];
    expect(await ask(player, 'combat.save', { sourceId: HERO, action: end, targetIds: [OGRE] })).toMatchObject({ ok: true, targets: [{ saved: false, dealt: 60 }] });
    expect((await tokenNow(HERO)).metadata.vibrations).toBeUndefined();
  });

  it('Divine Intervention brings a Cleric spell, cast without a slot', async () => {
    await hero({ level: 10, class: 'Cleric', ...features('Divine Intervention') });
    expect((await cast('Divine Intervention', { choice: 'Wish' })).ok).toBe(false);
    expect((await cast('Divine Intervention', { choice: 'Greater Restoration' })).ok).toBe(true);
    expect(await usesOf('Divine Intervention')).toBe(0);
    await change(ALLY, { conditions: ['Charmed'], position: { x: 2, y: 2 } });
    expect((await cast('Greater Restoration (Divine Intervention)', { targetIds: [ALLY], choice: 'Charmed' })).ok).toBe(true);
    expect((await tokenNow(ALLY)).conditions).toEqual([]);
    expect(await usesOf('Divine Intervention')).toBe(1);
    expect((await ask(player, 'combat.actions', { tokenId: HERO })).actions!.some((action) => action.name.includes('Divine Intervention'))).toBe(false);
  });

  it('Archdruid turns uses of Wild Shape into one slot', async () => {
    await hero({ level: 20, class: 'Druid', ...features('Archdruid'), spellcasting: { ...heroSheet().spellcasting, slots: { '4': { total: 3, expended: 1 } } } });
    expect((await cast('Nature Magician', { choice: '2 uses: a level 4 slot' })).ok).toBe(true);
    expect((await sheetNow()).spellcasting.slots['4'].expended).toBe(0);
    expect(await usesOf('Wild Shape')).toBe(2);
  });

  it('Gift of the Protectors keeps a named creature at 1 Hit Point, once', async () => {
    await hero({ level: 9, class: 'Warlock', stats: { ...heroSheet().stats, charisma: { score: 18, modifier: 4 } }, ...features('Gift of the Protectors') });
    await change(ALLY, { position: { x: 2, y: 2 }, hp: { current: 10, max: 40, temp: 0 } });
    expect((await cast('Gift of the Protectors', { targetIds: [HERO, ALLY] })).ok).toBe(true);
    rolls = [15, 8, 8];
    expect((await attack(OGRE, ALLY, 'Greatclub')).summary).toContain('Ally endures (Gift of the Protectors)');
    expect((await tokenNow(ALLY)).hp!.current).toBe(1);
    expect(await usesOf('Gift of the Protectors')).toBe(1);
    rolls = [15, 8, 8];
    await attack(OGRE, ALLY, 'Greatclub');
    expect((await tokenNow(ALLY)).hp!.current).toBe(0);
  });

  it('Blink Steps follows the Attack or the Magic action, once', async () => {
    await hero({ level: 19, ...features('Boon of Dimensional Travel') });
    fight();
    expect((await cast('Blink Steps', { point: { x: 5, y: 5 } })).error).toContain('follows');
    getState(campaignId).turn!.action = 'Attack';
    expect((await cast('Blink Steps', { point: { x: 5, y: 5 } })).ok).toBe(true);
    expect((await cast('Blink Steps', { point: { x: 5, y: 6 } })).error).toContain('has used Blink Steps');
  });
});

describe('casts without a slot', () => {
  const warlock = (...names: string[]) => hero({ level: 9, class: 'Warlock', ...features(...names) });

  it('Ascendant Step levitates the Warlock alone, any number of times', async () => {
    await warlock('Ascendant Step');
    const name = 'Levitate (Ascendant Step)';
    expect((await cast(name, { targetIds: [OGRE] })).ok).toBe(false);
    expect((await cast(name)).error).toBeUndefined();
    expect((await tokenNow(HERO)).metadata.spellEffects).toMatchObject([{ spell: 'Levitate' }]);
    expect((await cast(name)).ok).toBe(true);
    expect((await sheetNow()).featureUses).toBeUndefined();
  });

  it('One with Shadows asks for Dim Light or Darkness', async () => {
    await warlock('One with Shadows');
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true } });
    expect((await cast('Invisibility (One with Shadows)')).error).toContain('Dim Light or Darkness');
    await prisma.map.update({ where: { id: mapId }, data: { globalIllumination: false } });
    expect((await cast('Invisibility (One with Shadows)')).ok).toBe(true);
    expect((await tokenNow(HERO)).conditions).toContain('Invisible');
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
  });
});

describe('rolling Initiative', () => {
  const rollFor = () => {
    dm.emit('initiative.roll', { tokenId: HERO, mapId });
  };

  it('Uncanny Metabolism is asked, and gives back Focus Points and Hit Points', async () => {
    await hero({ level: 5, hp: { current: 10, maximum: 30, temporary: 0 }, class: 'Monk', ...features('Uncanny Metabolism'), featureUses: { 'Focus Points': 4 } });
    fight();
    const asked = answering('Uncanny');
    rolls = [10, 6];
    rollFor();
    await settled();
    await settled();
    expect(asked).toHaveLength(1);
    expect(await usesOf('Focus Points')).toBe(0);
    expect(await usesOf('Uncanny Metabolism')).toBe(1);
    expect((await sheetNow()).hp.current).toBeGreaterThanOrEqual(16);
  });

  it('Perfect Focus gives points up to 4 when it is declined', async () => {
    await hero({ level: 15, class: 'Monk', ...features('Uncanny Metabolism', 'Perfect Focus'), featureUses: { 'Focus Points': 14 } });
    fight();
    answering(null);
    rollFor();
    await settled();
    await settled();
    expect(await usesOf('Focus Points')).toBe(11);
  });
});

describe('Goodberry', () => {
  it('puts ten berries in the caster’s hand, to eat with a Bonus Action or hand over', async () => {
    await caster([['Goodberry', 1]], { '1': 1 });
    await cast('Goodberry');
    expect((await tokenNow(HERO)).metadata.goodberries?.count).toBe(10);
    await change(ALLY, { position: { x: 2, y: 2 }, hp: { current: 0, max: 10, temp: 0 } });
    fight();
    expect((await cast('Goodberry (10 left)', { targetIds: [ALLY], choice: 'Eat one' })).summary).toContain('Ally eats a berry and regains 1 Hit Point (9 left)');
    expect((await tokenNow(ALLY)).hp!.current).toBe(1);
    getState(campaignId).turn!.bonusAction = false;
    expect((await cast('Goodberry (9 left)', { targetIds: [ALLY], choice: 'Hand over 5' })).ok).toBe(true);
    expect((await tokenNow(ALLY)).metadata.goodberries?.count).toBe(5);
    expect((await tokenNow(HERO)).metadata.goodberries?.count).toBe(4);
  });
});

it('a cast sends the board who cast and on whom, less what a player is not sent', async () => {
  await caster([['Longstrider', 1]], { '1': 3 });
  const next = (socket: ClientSocket) => new Promise<{ play?: { by?: string; targets: Array<{ id: string; outcome: string }> } }>((resolve) => socket.once('chat.system', resolve));
  const seen = next(player);
  await cast('Longstrider', { targetIds: [HERO] });
  expect((await seen).play).toMatchObject({ by: HERO, move: 'cast', targets: [{ id: HERO, outcome: 'touched' }] });
});

describe('Metamagic', () => {
  const sorcerer = (spells: Array<[string, number]>, options: string[], more: Record<string, unknown> = {}) =>
    caster(spells, { '1': 3, '2': 3, '3': 3 }, { class: 'Sorcerer', level: 5, ...features(...options), ...more });

  it('Extended Spell doubles the time and steadies the Concentration', async () => {
    await sorcerer([['Invisibility', 2], ['Misty Step', 2]], ['Extended Spell']);
    const cast1 = await cast('Invisibility', { targetIds: [HERO], metamagic: { option: 'extended' } });
    expect(cast1.summary).toContain('Extended Spell: for 2 hours');
    expect((await tokenNow(HERO)).metadata.running).toMatchObject([{ spell: 'Invisibility', rounds: 1200, extended: true }]);
    expect(await usesOf('Sorcery Points')).toBe(1);
    fight();
    rolls = [18, 18, 3, 3, 1, 18];
    expect((await attack(OGRE, HERO, 'Greatclub')).summary).toContain('Extended Spell');
    expect((await cast('Misty Step', { point: { x: 5, y: 5 }, metamagic: { option: 'extended' } })).error).toContain('1 minute or longer');
  });

  it('Twinned Spell adds a creature to a spell that a higher slot aims at one more', async () => {
    await sorcerer([['Invisibility', 2], ['Mage Armor', 1]], ['Twinned Spell']);
    await change(ALLY, { position: { x: 2, y: 2 } });
    expect((await cast('Invisibility', { targetIds: [HERO, ALLY] })).error).toContain('1 creature at most');
    expect((await cast('Invisibility', { targetIds: [HERO, ALLY], metamagic: { option: 'twinned' } })).ok).toBe(true);
    expect((await tokenNow(ALLY)).conditions).toContain('Invisible');
    expect((await sheetNow()).spellcasting.slots).toMatchObject({ '2': { expended: 1 }, '3': { expended: 0 } });
    expect((await ask(player, 'combat.heal', { casterId: HERO, action: await indexOf('Mage Armor'), targetIds: [HERO], metamagic: { option: 'twinned' } })).error).toContain('one more creature');
  });

  it('two options need Sorcery Incarnate, and Arcane Apotheosis pays for one a turn', async () => {
    await sorcerer([['Invisibility', 2]], ['Twinned Spell', 'Quickened Spell', 'Sorcery Incarnate', 'Arcane Apotheosis'], { level: 20 });
    await change(ALLY, { position: { x: 2, y: 2 } });
    fight();
    const both = { targetIds: [HERO, ALLY], metamagic: { option: 'twinned', also: { option: 'quickened' } } };
    expect((await cast('Invisibility', both)).error).toContain('Innate Sorcery is active');
    const state = getState(campaignId);
    state.marks = [{ kind: 'innate', attackerId: HERO, targetId: HERO, turnEndsLeft: 10 }] as typeof state.marks;
    expect((await cast('Invisibility', both)).ok).toBe(true);
    expect(getState(campaignId).turn).toMatchObject({ bonusAction: true, action: null });
    expect(await usesOf('Sorcery Points')).toBe(1);
  });
});

it('Alert: the Initiative rolled is swapped with a willing ally’s', async () => {
  await hero({ level: 1, ...features('Alert') });
  fight();
  const asked = answering('Ally');
  rolls = [20];
  dm.emit('initiative.roll', { tokenId: HERO, mapId });
  await settled();
  await settled();
  expect(asked[0]).toContain('swap it with the Initiative of a willing ally');
  const order = getState(campaignId).combatants;
  expect(order.find((combatant) => combatant.tokenId === HERO)!.initiative).toBe(12);
  expect(asked[0]).toContain(`rolls Initiative: ${order.find((combatant) => combatant.tokenId === ALLY)!.initiative}.`);
});

it('Alert waits for an ally that has not rolled, and offers its number once it has', async () => {
  await hero({ level: 1, ...features('Alert') });
  fight();
  const state = getState(campaignId);
  setState(campaignId, { ...state, active: false, combatants: state.combatants.map((combatant) => ({ ...combatant, initiative: null })) });
  const asked = answering('Ally (3)');
  rolls = [20];
  dm.emit('initiative.roll', { tokenId: HERO, mapId });
  await settled();
  await settled();
  expect(asked).toEqual([]);
  dm.emit('initiative.set', { tokenId: ALLY, mapId, value: 3 });
  await settled();
  await settled();
  expect(asked).toHaveLength(1);
  const order = getState(campaignId).combatants;
  expect(order.find((combatant) => combatant.tokenId === HERO)!.initiative).toBe(3);
  expect(asked[0]).toContain(`rolls Initiative: ${order.find((combatant) => combatant.tokenId === ALLY)!.initiative}.`);
});

describe('Alert, when the DM starts the fight before every ally has rolled', () => {
  const start = async (ogre: number) => {
    await hero({ level: 1, ...features('Alert') });
    fight();
    const state = getState(campaignId);
    setState(campaignId, { ...state, active: false, combatants: state.combatants.map((combatant) => ({ ...combatant, initiative: combatant.tokenId === OGRE ? ogre : null })) });
    dm.emit('initiative.roll', { tokenId: HERO, mapId });
    await until(() => getState(campaignId).combatants.some((combatant) => combatant.tokenId === HERO && combatant.initiative !== null));
    await settled();
    dm.emit('initiative.start');
    await until(() => getState(campaignId).active);
  };
  const number = (tokenId: string) => getState(campaignId).combatants.find((combatant) => combatant.tokenId === tokenId)!.initiative;

  it('goes on waiting, and offers the ally’s number once it has rolled', async () => {
    await start(40);
    expect(getState(campaignId).currentTokenId).toBe(OGRE);
    const asked = answering('Ally (33)');
    dm.emit('initiative.set', { tokenId: ALLY, mapId, value: 33 });
    await until(() => number(HERO) === 33);
    expect(asked).toHaveLength(1);
    expect(getState(campaignId).currentTokenId).toBe(OGRE);
  });

  it('gives the ally the turn when the holder’s own had only started', async () => {
    await start(-10);
    expect(getState(campaignId).currentTokenId).toBe(HERO);
    answering('Ally (33)');
    dm.emit('initiative.set', { tokenId: ALLY, mapId, value: 33 });
    await until(() => number(HERO) === 33);
    expect(getState(campaignId)).toMatchObject({ currentTokenId: ALLY, round: 1 });
    expect(getState(campaignId).combatants[0].tokenId).toBe(HERO);
  });

  it('closes once the holder has had a turn', async () => {
    await start(-10);
    const asked = answering('Ally (33)');
    dm.emit('initiative.next');
    await until(() => getState(campaignId).currentTokenId === OGRE);
    dm.emit('initiative.set', { tokenId: ALLY, mapId, value: 33 });
    await until(() => number(ALLY) === 33);
    await settled();
    await settled();
    expect(asked).toEqual([]);
  });
});

it('Words of Creation: Power Word Kill on two creatures within 10 feet of each other', async () => {
  await caster([['Power Word Kill', 9]], { '9': 2 }, { class: 'Bard', level: 20 });
  expect((await cast('Power Word Kill', { targetIds: [OGRE, FAR] })).error).toContain('more than 10 feet');
  expect((await cast('Power Word Kill', { targetIds: [OGRE, ALLY] })).ok).toBe(true);
  expect((await tokenNow(OGRE)).hp!.current).toBe(0);
  expect((await tokenNow(ALLY)).hp!.current).toBe(0);
});

it('Powerful Build gives Advantage on the check that ends a grapple', async () => {
  await hero({ species: 'Goliath', skills: { ...heroSheet().skills, athletics: { proficient: true, bonus: 5 } } });
  await change(HERO, { conditions: ['Grappled'] });
  expect((await ask(player, 'combat.check', { tokenId: HERO, skill: 'athletics', dc: 12 })).reasons).toContain('Advantage: Powerful Build');
});

it('a Rage ends once the Barbarian is Incapacitated', async () => {
  await hero({ class: 'Barbarian', level: 3, ...features('Rage') });
  fight();
  await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Rage' });
  expect(getState(campaignId).marks.some((mark) => mark.kind === 'rage')).toBe(true);
  await giveCondition(server.io, campaignId, mapId, HERO, 'Stunned');
  expect(getState(campaignId).marks.some((mark) => mark.kind === 'rage')).toBe(false);
});

it('Ritual Adept casts an unprepared Ritual of the spellbook without a slot, outside a fight', async () => {
  await hero({ level: 3, class: 'Wizard', ...features('Ritual Adept'), spellcasting: { ...heroSheet().spellcasting, spells: [{ name: 'Detect Magic', level: 1, prepared: false }], slots: { '1': { total: 4, expended: 0 } } } });
  expect((await cast('Detect Magic (Ritual Adept)')).summary).toContain('casts Detect Magic as a Ritual');
  expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(0);
});

it('Natural Recovery casts one Circle spell without a slot until a Long Rest', async () => {
  await hero({ level: 6, class: 'Druid', ...features('Circle of the Land Spells (Arid)', 'Natural Recovery') });
  const listed = async () => (await ask(player, 'combat.actions', { tokenId: HERO })).actions!.filter((action) => action.name.includes('(Natural Recovery)')).map((action) => action.name);
  expect(await listed()).toContain('Blur (Natural Recovery)');
  const blur = async () => ask(player, 'combat.heal', { casterId: HERO, targetIds: [HERO], action: await indexOf('Blur (Natural Recovery)') });
  const slots = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroCharacterId } })).data as { spellcasting: { slots: unknown } }).spellcasting.slots;
  const before = await slots();
  expect(await blur()).toMatchObject({ ok: true });
  expect(await slots()).toEqual(before);
  expect(await usesOf('Circle spell (Natural Recovery)')).toBe(1);
  expect((await blur()).ok).toBe(false);
});
