/**
 * What the spells made with combat.attack and combat.save do besides their
 * damage, against the text of the SRD 5.2.1: the riders of a hit, the effects
 * and pushes of a failed save, the saves repeated, and what a running spell
 * lets its caster do on later turns.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { Prisma } from '@prisma/client';
import { toJson } from '../../utils/prisma-json';
import { blankScene } from '../../utils/mapScene';
import { wallToMap } from '../../utils/sceneStamp';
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
      data: { email: `after-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `after-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `After ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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

const spellAttack = async (name: string, targetId: string, more: Record<string, unknown> = {}) =>
  ask(player, 'combat.attack', { attackerId: HERO, targetId, action: await indexOf(name), ...more });
const spellSave = async (name: string, targetIds: string[], more: Record<string, unknown> = {}) =>
  ask(player, 'combat.save', { sourceId: HERO, targetIds, action: await indexOf(name), ...more });
const riders = () => getState(campaignId).marks.filter((mark) => mark.kind === 'rider').map((mark) => mark.action);

describe('what a spell’s hit leaves', () => {
  it('Guiding Bolt: Advantage on the next attack roll against the target, once', async () => {
    await caster([['Guiding Bolt', 1]], { '1': 2 });
    fight();
    rolls = [15];
    expect((await spellAttack('Guiding Bolt', OGRE)).summary).toContain('the next attack roll against Ogre');
    const next = await attack(ALLY, OGRE, 'Greatclub');
    expect(next.reasons).toContain('Advantage: Guiding Bolt (Ogre)');
    expect((await attack(ALLY, OGRE, 'Greatclub')).reasons ?? []).not.toContain('Advantage: Guiding Bolt (Ogre)');
  });

  it('Chill Touch: no Hit Points regained until the end of the caster’s next turn', async () => {
    await caster([['Chill Touch', 0], ['Cure Wounds', 1]], { '1': 3 });
    fight();
    rolls = [15, 5, 5, 5, 5];
    await spellAttack('Chill Touch', OGRE);
    const hurt = (await tokenNow(OGRE)).hp!.current;
    expect(hurt).toBe(39);
    await ask(player, 'combat.heal', { casterId: HERO, targetId: OGRE, action: await indexOf('Cure Wounds') });
    expect((await tokenNow(OGRE)).hp!.current).toBe(hurt);
    for (let turn = 0; turn < 5; turn++) await pass();
    expect(riders()).toEqual([]);
    await ask(player, 'combat.heal', { casterId: HERO, targetId: OGRE, action: await indexOf('Cure Wounds') });
    expect((await tokenNow(OGRE)).hp!.current).toBeGreaterThan(hurt);
  });

  it('Acid Arrow: half on a miss, and on a hit 2d4 more at the end of the target’s next turn', async () => {
    await caster([['Acid Arrow', 2]], { '2': 1, '3': 1 });
    fight();
    rolls = [2, 4, 4, 4, 4];
    expect(await spellAttack('Acid Arrow', FAR)).toMatchObject({ hit: false, dealt: 8 });
    // On another of the Hero's turns: one spell slot a turn.
    setState(campaignId, { ...getState(campaignId), turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 } });
    rolls = [15, 1, 1, 1, 1, 1];
    expect((await spellAttack('Acid Arrow', FAR, { slotLevel: 3 })).summary).toContain('3d4 Acid damage at the end of its next turn');
    const before = (await tokenNow(FAR)).hp!.current;
    await pass();
    await pass();
    await pass();
    expect((await tokenNow(FAR)).hp!.current).toBe(before);
    rolls = [4, 4, 4];
    await pass();
    expect((await tokenNow(FAR)).hp!.current).toBe(before - 12);
  });

  it('Ice Knife bursts on a miss too, on every creature within 5 feet', async () => {
    await caster([['Ice Knife', 1]], { '1': 1 });
    fight();
    rolls = [2, 6, 6, 1, 1, 1, 1];
    const cast1 = await spellAttack('Ice Knife', OGRE);
    expect(cast1.hit).toBe(false);
    expect(cast1.summary).toContain('explodes for 12 Cold damage');
    expect((await tokenNow(OGRE)).hp!.current).toBe(47);
    expect((await tokenNow(ALLY)).hp!.current).toBe(0);
    // The hidden creature beside the ogre is neither named nor hurt for the player: the DM's to settle.
    expect(cast1.summary).not.toContain('Lurker');
  });

  it('Ice Knife does not burst through a wall where the scenery counts in the rules', async () => {
    await caster([['Ice Knife', 1]], { '1': 1 });
    fight();
    const wall = wallToMap({ x1: 3, y1: 0, x2: 3, y2: 10, type: 'wall' }, { rows: 10, gridSize: 50 }, randomUUID());
    await prisma.map.update({ where: { id: mapId }, data: { scene: toJson(blankScene(10, 10, 'grass')), wallSegments: toJson([wall]) } });
    try {
      rolls = [2, 6, 6, 1, 1, 1, 1];
      expect((await spellAttack('Ice Knife', OGRE)).summary).toContain('explodes for 12 Cold damage');
      expect((await tokenNow(OGRE)).hp!.current).toBe(47);
      expect((await tokenNow(ALLY)).hp!.current).toBe(10);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { scene: Prisma.DbNull, wallSegments: toJson([]) } });
    }
  });

  it('Chromatic Orb asks for its damage type, and Vampiric Touch heals half of what it deals', async () => {
    await caster([['Chromatic Orb', 1], ['Vampiric Touch', 3]], { '1': 1, '3': 1 });
    expect((await spellAttack('Chromatic Orb', OGRE)).error).toContain('choose damage type');
    rolls = [15, 8, 7, 6];
    expect((await spellAttack('Chromatic Orb', OGRE, { choice: 'Cold' })).summary).toContain('21 cold');
    await prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson({ ...(await sheetNow()), hp: { current: 10, maximum: 30, temporary: 0 } }) } });
    rolls = [15, 5, 5, 5];
    expect((await spellAttack('Vampiric Touch', OGRE)).summary).toContain('Hero regains 7 Hit Points');
    expect((await sheetNow()).hp.current).toBe(17);
  });
});

describe('what a failed save leaves', () => {
  it('Banishment: out of reach while the spell lasts, back when its concentration ends', async () => {
    await caster([['Banishment', 4]], { '4': 1 });
    fight();
    rolls = [2];
    expect((await spellSave('Banishment', [OGRE])).summary).toContain('Ogre: under Banishment for 1 minute');
    expect((await tokenNow(OGRE)).conditions).toEqual(['Incapacitated']);
    expect((await attack(ALLY, OGRE, 'Greatclub')).error).toBe('Ogre is in a harmless demiplane (Banishment)');
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect((await tokenNow(OGRE)).conditions).toEqual([]);
    expect((await attack(ALLY, OGRE, 'Greatclub')).ok).toBe(true);
  });

  it('Command: one creature, one more a slot level, and Grovel leaves it Prone as its turn starts', async () => {
    await caster([['Command', 1]], { '1': 1, '2': 1 });
    fight();
    expect((await spellSave('Command', [OGRE, FAR], { choice: 'Grovel' })).error).toContain('chooses 1 creature at most');
    expect((await spellSave('Command', [OGRE], { choice: 'Dance' })).error).toContain('cannot be cast with Dance');
    rolls = [2, 2];
    expect((await spellSave('Command', [OGRE, FAR], { choice: 'Grovel', slotLevel: 2 })).summary).toContain('Ogre follows the command on its next turn: Grovel');
    await pass();
    expect((await tokenNow(OGRE)).conditions).toEqual([]);
    await pass();
    expect((await tokenNow(OGRE)).conditions).toEqual(['Prone']);
  });

  it('Thunderwave pushes a creature that fails 10 feet, and Vicious Mockery spoils its next attack', async () => {
    await caster([['Thunderwave', 1], ['Vicious Mockery', 0]], { '1': 1 });
    await change(ALLY, { position: { x: 3, y: 5 } });
    fight();
    rolls = [4, 4, 2];
    expect((await spellSave('Thunderwave', [OGRE])).summary).toContain('Ogre is pushed 10 ft');
    expect((await tokenNow(OGRE)).position).toEqual({ x: 4, y: 1 });
    rolls = [1, 1, 1, 1, 2];
    await spellSave('Vicious Mockery', [OGRE]);
    expect((await attack(OGRE, HERO, 'Javelin')).reasons).toContain('Disadvantage: Vicious Mockery');
    expect(riders()).toEqual([]);
  });

  it('a push stops at the first square another creature is in', async () => {
    await caster([['Thunderwave', 1]], { '1': 1 });
    fight();
    rolls = [4, 4, 2];
    expect((await spellSave('Thunderwave', [OGRE])).summary).toContain('Ogre has nowhere to be pushed');
  });

  it('Phantasmal Killer: Disadvantage on attacks, and at the end of each turn the save again or the damage', async () => {
    await caster([['Phantasmal Killer', 4]], { '4': 1 });
    fight();
    rolls = [1, 1, 1, 1, 2];
    await spellSave('Phantasmal Killer', [OGRE]);
    expect((await tokenNow(OGRE)).hp!.current).toBe(55);
    expect((await attack(OGRE, HERO, 'Javelin')).reasons).toContain('Disadvantage: Phantasmal Killer');
    await pass();
    await pass();
    rolls = [2, 5, 5, 5, 5];
    await pass();
    expect((await tokenNow(OGRE)).hp!.current).toBe(35);
    for (let turn = 0; turn < 3; turn++) await pass();
    rolls = [20];
    await pass();
    expect((await tokenNow(OGRE)).metadata.spellEffects).toBeUndefined();
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });

  it('Bestow Curse: the curse chosen, and 1d8 Necrotic for the caster’s hits', async () => {
    await caster([['Bestow Curse', 3]], { '3': 2 });
    rolls = [2];
    await spellSave('Bestow Curse', [OGRE], { choice: '1d8 more Necrotic damage from you' });
    rolls = [15, 1, 8];
    const hit = await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await indexOf('Longsword') });
    expect(hit).toMatchObject({ dealt: 12, summary: expect.stringContaining('Bestow Curse') });
  });

  it('Harm lowers the Hit Point maximum, and Finger of Death says who rises', async () => {
    await caster([['Harm', 6], ['Finger of Death', 7]], { '6': 1, '7': 1 });
    await change(FAR, { statBlock: { ...ogreBlock, creatureType: 'Humanoid' }, hp: { current: 5, max: 59, temp: 0 } });
    rolls = [...Array(14).fill(2), 2];
    await spellSave('Harm', [OGRE]);
    expect((await tokenNow(OGRE)).hp).toMatchObject({ current: 31, max: 31 });
    await change(OGRE, { position: { x: 5, y: 8 } });
    rolls = [...Array(7).fill(2), 2];
    expect((await spellSave('Finger of Death', [FAR])).summary).toContain('Far Ogre rises as a Zombie');
  });

  it('Prismatic Spray: a ray for each creature', async () => {
    await caster([['Prismatic Spray', 7]], { '7': 1 });
    // The damage, the saves, then each creature's d8: Blue for the first, Violet for the second.
    rolls = [...Array(12).fill(3), 2, 2, 5, 7];
    const cast1 = await spellSave('Prismatic Spray', [OGRE, FAR]);
    expect(cast1.summary).toContain('Blue: 36 damage');
    expect(cast1.summary).toContain('Violet: 0 damage');
    expect((await tokenNow(OGRE)).hp!.current).toBe(23);
    expect(await tokenNow(FAR)).toMatchObject({ hp: { current: 59 }, conditions: ['Blinded'] });
  });
});

describe('Divine Word', () => {
  it('kills at 20 Hit Points or fewer, and gives the conditions its table says to the rest', async () => {
    await caster([['Divine Word', 7]], { '7': 1 });
    await change(OGRE, { hp: { current: 20, max: 59, temp: 0 } });
    await change(FAR, { position: { x: 6, y: 1 }, hp: { current: 35, max: 59, temp: 0 } });
    fight();
    rolls = [2, 2, 2];
    const said = (await spellSave('Divine Word', [OGRE, FAR])).summary;
    expect(said).toContain('Ogre dies');
    expect(said).toContain('Far Ogre is Blinded, Deafened for 10 minutes');
    expect((await tokenNow(OGRE)).hp!.current).toBe(0);
    expect((await tokenNow(FAR)).conditions).toEqual(['Blinded', 'Deafened']);
  });
});

describe('spells made with a weapon', () => {
  const club = { attacks: [{ name: 'Quarterstaff', attackBonus: 5, damageRoll: '1d6+3', damageType: 'bludgeoning', weapon: 'Quarterstaff' }] };
  const swing = async (name = 'Longsword', target = OGRE, more = {}) => ask(player, 'combat.attack', { attackerId: HERO, targetId: target, action: await indexOf(name), ...more });
  const answer = (choice: string) =>
    new Promise<string[]>((resolve) =>
      player.once('combat.prompt', (offer: { promptId: string; options: string[] }) => {
        player.emit('combat.react', { promptId: offer.promptId, choice }, () => undefined);
        resolve(offer.options);
      })
    );

  it('Searing Smite: asked after the hit, 1d6 more a slot level, then burning until a save', async () => {
    await caster([['Searing Smite', 1], ['Shining Smite', 2]], { '1': 1, '2': 1 });
    fight();
    expect((await ask(player, 'combat.actions', { tokenId: HERO })).actions!.some((action) => action.name.includes('Smite'))).toBe(false);
    rolls = [15, 1, 6, 6];
    const offered = answer('Searing Smite (level 2)');
    const hit = await swing();
    expect(await offered).toEqual(['Searing Smite (level 1)', 'Searing Smite (level 2)', 'Shining Smite (level 2)']);
    expect(hit.dealt).toBe(16);
    expect(getState(campaignId).turn!.bonusAction).toBe(true);
    expect((await sheetNow()).spellcasting.slots['2'].expended).toBe(1);
    const before = (await tokenNow(OGRE)).hp!.current;
    await pass();
    rolls = [5, 5, 2];
    await pass();
    expect((await tokenNow(OGRE)).hp!.current).toBe(before - 10);
    for (let turn = 0; turn < 3; turn++) await pass();
    rolls = [5, 5, 20];
    await pass();
    expect((await tokenNow(OGRE)).metadata.spellEffects).toBeUndefined();
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });

  it('Searing Smite again on the same creature takes the place of the first', async () => {
    await caster([['Searing Smite', 1]], { '1': 2 });
    for (let time = 0; time < 2; time++) {
      fight();
      rolls = [15, 1, 1];
      void answer('Searing Smite (level 1)');
      await swing();
    }
    expect((await tokenNow(OGRE)).metadata.spellEffects).toHaveLength(1);
    expect((await tokenNow(HERO)).metadata.running).toHaveLength(1);
  });

  it('Ensnaring Strike: a Strength save, Restrained while it lasts, and nothing kept on a success', async () => {
    await caster([['Ensnaring Strike', 1]], { '1': 2 });
    fight();
    rolls = [15, 1, 2];
    void answer('Ensnaring Strike (level 1)');
    expect((await swing()).summary).toContain('Ensnaring Strike: Ogre fails');
    expect(await tokenNow(OGRE)).toMatchObject({ conditions: ['Restrained'] });
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect(await tokenNow(OGRE)).toMatchObject({ conditions: [] });
    fight();
    rolls = [15, 1, 20];
    void answer('Ensnaring Strike (level 1)');
    expect((await swing()).summary).toContain('Ogre saves');
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
    expect(getState(campaignId).marks.some((mark) => mark.kind === 'concentration')).toBe(false);
  });

  it('Shining Smite: 2d6 Radiant, then Advantage for everyone against the target', async () => {
    await caster([['Shining Smite', 2]], { '2': 1 });
    fight();
    rolls = [15, 1, 3, 3];
    void answer('Shining Smite (level 2)');
    expect((await swing()).dealt).toBe(10);
    expect((await attack(ALLY, OGRE, 'Greatclub')).reasons).toContain('Advantage: Shining Smite (Ogre)');
  });

  it('Magic Weapon: +1 with the first weapon used and no other, +2 from a level 3 slot', async () => {
    await caster([['Magic Weapon', 2]], { '3': 1 }, { attacks: [{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing' }, { name: 'Mace', attackBonus: 5, damageRoll: '1d6+3', damageType: 'bludgeoning' }] });
    await cast('Magic Weapon', { targetIds: [HERO], slotLevel: 3 });
    rolls = [2, 4];
    expect((await swing()).summary).toContain('Magic Weapon is on Longsword');
    const listed = (await ask(player, 'combat.actions', { tokenId: HERO })).actions!;
    expect(listed.find((action) => action.name === 'Longsword')!.attack).toMatchObject({ bonus: 7, damage: '1d8+5 slashing' });
    expect(listed.find((action) => action.name === 'Mace')!.attack).toMatchObject({ bonus: 5 });
  });

  it('Shillelagh and True Strike: the spellcasting ability, and the cantrips’ dice', async () => {
    // Spell attack +6 with a Proficiency Bonus of 2: a modifier of +4, over a Strength of +3.
    await caster([['Shillelagh', 0], ['True Strike', 0]], {}, { ...club, level: 5 });
    const before = (await ask(player, 'combat.actions', { tokenId: HERO })).actions!;
    expect(before.find((action) => action.name === 'True Strike (Quarterstaff)')!.attack).toMatchObject({ bonus: 6, damage: '1d6+4 bludgeoning + 1d6 radiant' });
    await cast('Shillelagh', { choice: 'Force' });
    const after = (await ask(player, 'combat.actions', { tokenId: HERO })).actions!;
    expect(after.find((action) => action.name === 'Quarterstaff')!.attack).toMatchObject({ bonus: 6, damage: '1d10+4 force' });
    fight();
    rolls = [15, 1, 1];
    expect((await swing('True Strike (Quarterstaff)', OGRE, { choice: 'Radiant' })).summary).toContain('radiant');
    expect(getState(campaignId).turn).toMatchObject({ action: 'Magic', attacks: 0 });
  });

  it('Conjure Minor Elementals: 2d8 on hits within 15 feet, with a die a slot level, and not beyond', async () => {
    await caster([['Conjure Minor Elementals', 4], ['Fire Bolt', 0]], { '5': 1 });
    await cast('Conjure Minor Elementals', { choice: 'Cold', slotLevel: 5 });
    rolls = [15, 1, 2, 2, 2];
    expect((await swing()).dealt).toBe(10);
    rolls = [15, 1, 1, 1, 1];
    expect((await swing('Fire Bolt', FAR)).summary).not.toContain('Conjure Minor Elementals');
  });
});

describe('spells three saves settle', () => {
  it('Flesh to Stone: Petrified on the third failure', async () => {
    await caster([['Flesh to Stone', 6]], { '6': 1 });
    fight();
    rolls = [2];
    await spellSave('Flesh to Stone', [OGRE]);
    expect((await tokenNow(OGRE)).conditions).toEqual(['Restrained']);
    for (let round = 0; round < 3; round++) {
      await pass();
      await pass();
      rolls = [2];
      await pass();
      await pass();
    }
    expect((await tokenNow(OGRE)).conditions).toEqual(['Petrified']);
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect((await tokenNow(OGRE)).conditions).toEqual([]);
  });

  it('Contagion: over on the third success', async () => {
    await caster([['Contagion', 5]], { '5': 1 });
    fight();
    rolls = [...Array(11).fill(1), 2];
    await spellSave('Contagion', [OGRE], { choice: 'Wisdom' });
    expect((await tokenNow(OGRE)).conditions).toEqual(['Poisoned']);
    for (let round = 0; round < 3; round++) {
      await pass();
      await pass();
      rolls = [19];
      await pass();
      await pass();
    }
    expect(await tokenNow(OGRE)).toMatchObject({ conditions: [] });
  });

  it('does nothing to a creature immune to the condition it works by', async () => {
    await caster([['Contagion', 5]], { '5': 1 });
    await change(OGRE, { statBlock: { ...ogreBlock, conditionImmunities: 'Poisoned' } });
    fight();
    rolls = [...Array(11).fill(1), 2];
    expect((await spellSave('Contagion', [OGRE], { choice: 'Wisdom' })).summary).toContain('immune to the Poisoned condition');
    expect((await tokenNow(OGRE)).conditions).toEqual([]);
  });
});

describe('areas outside a fight', () => {
  it('Prismatic Wall is drawn as a ring, with no save and its slot spent', async () => {
    await caster([['Prismatic Wall', 9]], { '9': 1 });
    fight();
    const listed = (await ask(player, 'combat.actions', { tokenId: HERO })).actions!.find((action) => action.name === 'Prismatic Wall')! as unknown as Record<string, unknown>;
    expect(listed.save ?? null).toBeNull();
    expect(listed.cast ?? null).toBeNull();
    const placed = await ask(player, 'combat.save', { sourceId: HERO, targetIds: [], action: listed.index, slotLevel: 9, point: { x: 6, y: 6 }, zone: { wall: { radiusFeet: 15 } } });
    expect(placed).toMatchObject({ ok: true });
    expect(getState(campaignId).zones).toMatchObject([{ spell: 'Prismatic Wall', shape: 'wall', save: null }]);
    expect(getState(campaignId).zones![0].cells!.length).toBeGreaterThan(8);
  });

  it('stay with the spell, join a fight that starts, and are kept when it ends', async () => {
    await caster([['Fog Cloud', 1]], { '1': 1 });
    const placed = await ask(player, 'combat.save', { sourceId: HERO, targetIds: [], action: await indexOf('Fog Cloud'), slotLevel: 1, point: { x: 6, y: 6 } });
    expect(placed.summary).toBe('Hero casts Fog Cloud');
    const zoneNow = async () => ((await tokenNow(HERO)).metadata.running as Array<{ zone?: { spell: string } }>)[0]?.zone;
    expect(await zoneNow()).toMatchObject({ spell: 'Fog Cloud', center: { x: 6, y: 6 } });
    // The one the start sends: an order set here by hand may be sent on its own before.
    const state = new Promise<{ zones: unknown[] }>((resolve) => dm.on('initiative.state', (sent: { active: boolean; zones: unknown[] }) => sent.active && sent.zones.length > 0 && resolve(sent)));
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [entry(HERO, 'Hero', 18), entry(OGRE, 'Ogre', 9)] });
    dm.emit('initiative.start');
    expect((await state).zones).toHaveLength(1);
    expect(await zoneNow()).toBeUndefined();
    const ended = new Promise((resolve) => dm.once('initiative.state', resolve));
    dm.emit('initiative.end');
    await ended;
    expect(await zoneNow()).toMatchObject({ spell: 'Fog Cloud' });
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });
});

describe('spells shared out among creatures', () => {
  it('Scorching Ray: three rays and one a slot level, one slot and one action for them all', async () => {
    await caster([['Scorching Ray', 2]], { '3': 1 });
    fight();
    expect((await spellAttack('Scorching Ray', OGRE, { ray: true })).error).toContain('no ray of Scorching Ray left');
    expect((await spellAttack('Scorching Ray', OGRE, { slotLevel: 3 })).ok).toBe(true);
    for (const target of [FAR, OGRE, FAR]) expect((await spellAttack('Scorching Ray', target, { ray: true })).ok).toBe(true);
    expect((await spellAttack('Scorching Ray', OGRE, { ray: true })).error).toContain('left');
    expect((await sheetNow()).spellcasting.slots['3'].expended).toBe(1);
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });

  it('Chain Lightning: three creatures more within 30 feet of the first', async () => {
    await caster([['Chain Lightning', 6]], { '6': 1 });
    fight();
    await change(FAR, { position: { x: 9, y: 1 } });
    expect((await spellSave('Chain Lightning', [OGRE, FAR])).error).toBe('Far Ogre is more than 30 ft from Ogre');
    await change(FAR, { position: { x: 8, y: 1 } });
    expect((await spellSave('Chain Lightning', [OGRE, FAR])).targets).toHaveLength(2);
  });

  it('Magic Missile: the darts divided', async () => {
    await caster([['Magic Missile', 1]], { '1': 1 });
    fight();
    expect((await spellSave('Magic Missile', [OGRE, FAR], { darts: [2, 1] })).targets).toHaveLength(2);
  });
});

describe('a running spell on later turns', () => {
  it('Spiritual Weapon: the attack again as a Bonus Action, with no slot', async () => {
    await caster([['Spiritual Weapon', 2]], { '3': 1 });
    fight();
    rolls = [15, 4, 4];
    expect((await spellAttack('Spiritual Weapon', OGRE, { slotLevel: 3 })).dealt).toBe(12);
    expect((await sheetNow()).spellcasting.slots['3'].expended).toBe(1);
    rolls = [15, 4, 4];
    setState(campaignId, { ...getState(campaignId), turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 } });
    expect((await spellAttack('Spiritual Weapon: attack again', OGRE)).dealt).toBe(12);
    expect(getState(campaignId).turn).toMatchObject({ bonusAction: true, action: null });
    expect((await sheetNow()).spellcasting.slots['3'].expended).toBe(1);
    expect((await tokenNow(HERO)).metadata.running).toHaveLength(1);
    // Gone with the spell.
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect((await ask(player, 'combat.actions', { tokenId: HERO })).actions!.some((action) => action.name.includes('again'))).toBe(false);
  });

  it('Dragon’s Breath: the creature it is on breathes, with the caster’s DC and the type chosen', async () => {
    await caster([['Dragon’s Breath', 2]], { '2': 1 });
    await change(ALLY, { position: { x: 1, y: 2 } });
    fight();
    await cast('Dragon’s Breath', { targetIds: [ALLY], choice: 'Cold' });
    rolls = [6, 6, 6, 2];
    const breath = await ask(dm, 'combat.save', { sourceId: ALLY, targetIds: [OGRE], action: await indexOf('Dragon’s Breath: breathe', ALLY, dm) });
    expect(breath.summary).toContain('18 cold');
    expect(breath.summary).toContain('DC 14');
  });

  it('Delayed Blast Fireball: the bead grows, and exploding it ends the spell and takes no action', async () => {
    await caster([['Delayed Blast Fireball', 7]], { '7': 1 });
    fight();
    await cast('Delayed Blast Fireball');
    for (let turn = 0; turn < 4; turn++) await pass();
    expect((await tokenNow(HERO)).metadata.running).toMatchObject([{ rounds: 9 }]);
    rolls = [...Array(13).fill(2), 2];
    expect((await spellSave('Delayed Blast Fireball: explode', [FAR])).summary).toContain('26 fire');
    expect(getState(campaignId).turn!.action).toBeNull();
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
  });

  it('is undone with the action: the effect, its conditions and the spell kept', async () => {
    await caster([['Banishment', 4]], { '4': 1 });
    fight();
    rolls = [2];
    await spellSave('Banishment', [OGRE]);
    expect((await ask(dm, 'combat.undo', undefined)).ok).toBe(true);
    expect(await tokenNow(OGRE)).toMatchObject({ conditions: [] });
    expect((await tokenNow(OGRE)).metadata.spellEffects).toBeUndefined();
    expect((await tokenNow(HERO)).metadata.running).toBeUndefined();
    expect((await sheetNow()).spellcasting.slots['4'].expended).toBe(0);
  });
});
