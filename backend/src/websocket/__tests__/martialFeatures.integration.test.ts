/**
 * What the martial classes' features and the boons add to a turn, over the
 * socket: moves without Opportunity Attacks, Tactical Master, Improved Brutal
 * Strike, Smite of Protection, Empowered Strikes, Fleet Step, Improved Blessed
 * Strikes, the Boons of Fate and of Spell Recall (SRD 5.2.1).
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
      data: { email: `martialfeatures-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `martialfeatures-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Martial features ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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
const usesOf = async (name: string) => (await sheetNow()).featureUses?.[name] ?? 0;
const settled = () => new Promise((resolve) => setTimeout(resolve, 80));

const swing = async (name: string, more: Record<string, unknown> = {}) => ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf(name), ...more });

describe('moves of half the Speed', () => {
  it('Tactical Shift: Second Wind with the Bonus Action, and the feet provoke nothing', async () => {
    await hero({ class: 'Fighter', level: 5, speed: 30, ...features('Second Wind', 'Tactical Shift') });
    await change(OGRE, { disposition: 'hostile' });
    fight();
    const wind = await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Second Wind' });
    expect(wind.summary).toContain('Tactical Shift: Hero can move 15 ft more without provoking Opportunity Attacks');
    expect(getState(campaignId).turn).toMatchObject({ halfMoves: 1, slip: 15 });
    player.emit('token.move.end', { tokenId: HERO, mapId, x: 1, y: 4 });
    await settled();
    await settled();
    expect(getState(campaignId).opportunities).toEqual([]);
    expect(getState(campaignId).turn!.slip).toBe(0);
  });

  it('Instinctive Pounce with the Rage, Withdraw with Sneak Attack', async () => {
    await hero({ class: 'Barbarian', level: 7, ...features('Rage', 'Instinctive Pounce') });
    fight();
    expect((await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Rage' })).summary).toContain('Instinctive Pounce');
    expect(getState(campaignId).turn!.slip).toBeUndefined();
    expect(getState(campaignId).turn!.halfMoves).toBe(1);
  });
});

describe('a move of half a Speed of 0', () => {
  const critical = async (conditions: string[], steadyAim: boolean) => {
    await hero({ class: 'Fighter', level: 3, speed: 30, ...features('Remarkable Athlete') });
    await change(HERO, { conditions });
    fight();
    const combat = getState(campaignId);
    setState(campaignId, { ...combat, turn: { ...combat.turn!, ...(steadyAim ? { steadyAim: 'ready' as const } : {}) } });
    rolls = [20, 20];
    return (await swing('Longsword')).summary;
  };

  it('is none: Remarkable Athlete says nothing after Steady Aim, or while Grappled', async () => {
    expect(await critical([], false)).toContain('Remarkable Athlete: Hero can move 15 ft more');
    for (const [conditions, steadyAim] of [[[], true], [['Grappled'], false]] as const) {
      expect(await critical([...conditions], steadyAim)).not.toContain('Remarkable Athlete');
      expect(getState(campaignId).turn!.halfMoves).toBeUndefined();
    }
  });
});

it('Tactical Master: Sap in place of the weapon’s mastery, for a Fighter that has the feature', async () => {
  await hero({ class: 'Fighter', level: 9, ...features('Weapon Mastery') });
  fight();
  expect((await swing('Longsword', { mastery: 'Slow' })).error).toContain('cannot change the mastery');
  await hero({ class: 'Fighter', level: 9, attacks: [{ ...heroSheet().attacks[0], useMastery: true }], ...features('Weapon Mastery', 'Tactical Master') });
  rolls = [15, 5];
  expect((await swing('Longsword', { mastery: 'Slow' })).ok).toBe(true);
  expect(getState(campaignId).marks).toMatchObject([{ kind: 'slow', targetId: OGRE }]);
});

describe('Improved Brutal Strike', () => {
  const barbarian = (level: number) => hero({ class: 'Barbarian', level, ...features('Brutal Strike', 'Improved Brutal Strike', 'Reckless Attack') });

  it('two effects need level 17; Staggering gives Disadvantage on the next save, Sundering +5 to another’s attack', async () => {
    await barbarian(13);
    fight();
    expect((await swing('Longsword', { reckless: true, brutal: ['staggering', 'sundering'] })).error).toContain('level 17');
    await barbarian(17);
    rolls = [15, 5, 4, 4];
    const hit = await swing('Longsword', { reckless: true, brutal: ['staggering', 'sundering'] });
    expect(hit.summary).toContain('Staggering Blow');
    expect(hit.summary).toContain('Sundering Blow');
    expect(getState(campaignId).marks.filter((mark) => mark.kind === 'feature').map((mark) => mark.action)).toEqual(['Staggering Blow', 'Sundering Blow']);
    await change(ALLY, { statBlock: { ...(await tokenNow(OGRE) as unknown as { statBlock: object }).statBlock }, position: { x: 3, y: 1 } });
    getState(campaignId).currentTokenId = ALLY;
    rolls = [6, 5, 5];
    expect((await attack(ALLY, OGRE, 'Greatclub')).summary).toContain('Sundering Blow +5');
    expect(getState(campaignId).marks.some((mark) => mark.action === 'Sundering Blow')).toBe(false);
  });
});

it('Smite of Protection gives Half Cover in the aura after a Divine Smite', async () => {
  await hero({
    class: 'Paladin', level: 15, proficiencyBonus: 5, ...features('Divine Smite', 'Aura of Protection', 'Smite of Protection'),
    spellcasting: { ...heroSheet().spellcasting, spells: [{ name: 'Divine Smite', level: 1, prepared: true }], slots: { '1': { total: 4, expended: 0 } } },
  });
  fight();
  answering('Divine Smite');
  rolls = [15, 5, 4, 4];
  expect((await swing('Longsword')).summary).toContain('Divine Smite');
  getState(campaignId).currentTokenId = OGRE;
  rolls = [11];
  expect((await attack(OGRE, HERO, 'Greatclub')).summary).toContain('half cover: Smite of Protection');
});

it('Empowered Strikes lists the Unarmed Strike with Force damage', async () => {
  await hero({ class: 'Monk', level: 6, ...features('Empowered Strikes') });
  fight();
  rolls = [15];
  expect((await swing('Unarmed Strike (Force)')).summary).toContain('force damage');
});

it('Fleet Step takes Step of the Wind after another Bonus Action, once', async () => {
  await hero({ class: 'Monk', level: 11, ...features("Monk's Focus", 'Fleet Step') });
  fight({ bonusAction: true });
  const step = () => ask(player, 'combat.feature', { tokenId: HERO, feature: 'Step of the Wind', as: 'Dash' });
  expect((await step()).ok).toBe(true);
  expect((await step()).error).toContain('has used its Bonus Action');
});

it('Improved Blessed Strikes: a Cleric cantrip that deals damage gives Temporary Hit Points', async () => {
  await caster([['Sacred Flame', 0]], {}, { class: 'Cleric', level: 14, stats: { ...heroSheet().stats, wisdom: { score: 18, modifier: 4 } }, ...features('Blessed Strikes: Potent Spellcasting', 'Improved Blessed Strikes') });
  fight();
  answering('Ally');
  await change(ALLY, { hp: { current: 5, max: 10, temp: 0 } });
  const flame = await ask(player, 'combat.save', { sourceId: HERO, action: await indexOf('Sacred Flame'), targetIds: [OGRE] });
  if ((flame.targets as Array<{ dealt: number }>)[0].dealt > 0) expect((await tokenNow(ALLY)).hp!.temp).toBe(8);
  else throw new Error('the save was made');
});

describe('boons', () => {
  it('Fate adds 2d4 to a miss of its holder, once', async () => {
    await hero({ level: 19, ...features('Boon of Fate') });
    fight();
    answering('Boon of Fate', 'Boon of Fate');
    rolls = [3, 4, 4, 5];
    const first = await swing('Longsword');
    expect(first.summary).toContain("Hero's Boon of Fate");
    expect(await usesOf('Improve Fate')).toBe(1);
    getState(campaignId).turn!.attacks = 0;
    rolls = [2];
    expect((await swing('Longsword')).summary).not.toContain('Fate');
  });

  it('Spell Recall keeps the slot when the d4 comes up its level', async () => {
    await caster([['Detect Magic', 1]], { '1': 2 }, { level: 19, ...features('Boon of Spell Recall') });
    rolls = [1];
    await cast('Detect Magic');
    expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(0);
    rolls = [2];
    await cast('Detect Magic');
    expect((await sheetNow()).spellcasting.slots['1'].expended).toBe(1);
  });
});
