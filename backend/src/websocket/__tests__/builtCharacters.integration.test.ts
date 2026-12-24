/**
 * A character from the guided builder fights with what it was built with.
 *
 * A Fighter, a Rogue, a Wizard, a Cleric and a Warlock are built over REST
 * (POST …/rules/dnd/build) with their starting equipment and spells, saved
 * through POST /api/characters, put on the map, and their actions read with
 * `combat.actions`. Every bonus and damage below is worked out by hand from
 * the scores, the Proficiency Bonus and the weapon or spell.
 *
 * Then the spells features grant: a High Elf Wizard with the Acolyte's Magic
 * Initiate (Cleric), a Life Cleric with Thaumaturge, a Circle of the Land
 * Druid and a level 11 Warlock with Mystic Arcanum. A spell cast once a Long
 * Rest without a slot is cast at an Ogre: no slot is spent, and a second
 * cast is refused.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD, prisma as testPrisma } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import * as d20 from '../../rules/dnd/d20';
import type { CharacterChoices } from '../../rules/dnd/buildCharacter';
import { completed } from '../../rules/dnd/__tests__/helpers/levelling';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let player: ClientSocket;
const tokenOf: Record<string, string> = {};

interface ActionRow {
  name: string;
  cost: string;
  attack: { kind: string; bonus: number; damage: string } | null;
  save: { ability: string; dc: number; damage: string } | null;
  heal?: { dice: string };
  darts?: { count: number; damage: string };
  spell: { level: number; slotLevels: number[]; noSlot?: true } | null;
  perLongRest?: { max: number; left: number };
}

const base = {
  species: 'Dwarf',
  level: 1,
  improvements: [],
};

const CHARACTERS = {
  Fighter: {
    ...base,
    name: 'Brann',
    background: 'Soldier',
    classes: ['Fighter'],
    // Strength 17 (+3), Dexterity 13 (+1).
    abilityScores: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
    backgroundIncreases: { str: 2, con: 1 },
    originFeat: 'Savage Attacker',
    skills: ['perception', 'survival'],
    featureChoices: { fightingStyleFighter: ['Archery'] },
    equipment: { class: 'A', background: 'A' },
    masteries: ['Greatsword', 'Javelin', 'Shortbow'],
  },
  Rogue: {
    ...base,
    name: 'Vex',
    background: 'Criminal',
    classes: ['Rogue'],
    // Dexterity 17 (+3).
    abilityScores: { str: 10, dex: 15, con: 14, int: 12, wis: 13, cha: 8 },
    backgroundIncreases: { dex: 2, con: 1 },
    originFeat: 'Alert',
    skills: ['acrobatics', 'deception', 'insight', 'perception'],
    equipment: { class: 'A', background: 'A' },
    masteries: ['Dagger', 'Shortbow'],
  },
  Wizard: {
    ...base,
    name: 'Ilse',
    background: 'Sage',
    classes: ['Wizard'],
    // Intelligence 17 (+3), Dexterity 14 (+2), Strength 8 (-1).
    abilityScores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    backgroundIncreases: { int: 2, con: 1 },
    originFeat: 'Magic Initiate',
    skills: ['investigation', 'medicine'],
    equipment: { class: 'A', background: 'A' },
    spells: [
      {
        class: 'Wizard',
        cantrips: ['Fire Bolt', 'Ray of Frost', 'Mage Hand'],
        spellbook: ['Magic Missile', 'Shield', 'Thunderwave', 'Sleep', 'Detect Magic', 'Feather Fall'],
        prepared: ['Magic Missile', 'Shield', 'Thunderwave', 'Sleep'],
      },
    ],
  },
  Cleric: {
    ...base,
    name: 'Odo',
    level: 3,
    background: 'Acolyte',
    classes: ['Cleric'],
    // Wisdom 17 (+3), Strength 14 (+2), Dexterity 13 (+1).
    abilityScores: { str: 14, dex: 13, con: 12, int: 8, wis: 15, cha: 10 },
    backgroundIncreases: { wis: 2, cha: 1 },
    originFeat: 'Magic Initiate',
    skills: ['history', 'medicine'],
    equipment: { class: 'A', background: 'B' },
    spells: [
      {
        class: 'Cleric',
        cantrips: ['Sacred Flame', 'Guidance', 'Thaumaturgy'],
        prepared: ['Guiding Bolt', 'Healing Word', 'Shield of Faith', 'Command', 'Sanctuary', 'Hold Person'],
      },
    ],
  },
  Warlock: {
    ...base,
    name: 'Mor',
    background: 'Acolyte',
    classes: ['Warlock'],
    // Charisma 17 (+3), Dexterity 14 (+2), Strength 10 (0).
    abilityScores: { str: 10, dex: 14, con: 13, int: 12, wis: 8, cha: 15 },
    backgroundIncreases: { cha: 2, int: 1 },
    originFeat: 'Magic Initiate',
    skills: ['arcana', 'deception'],
    equipment: { class: 'A', background: 'B' },
    spells: [{ class: 'Warlock', cantrips: ['Eldritch Blast', 'Prestidigitation'], prepared: ['Hellish Rebuke', 'Charm Person'] }],
  },
  ElfWizard: {
    ...base,
    name: 'Aelar',
    species: 'Elf',
    level: 3,
    background: 'Acolyte',
    classes: ['Wizard'],
    // Intelligence 17 (+3), Wisdom 15 (+2).
    abilityScores: { str: 8, dex: 14, con: 13, int: 15, wis: 14, cha: 10 },
    backgroundIncreases: { int: 2, wis: 1 },
    originFeat: 'Magic Initiate',
    skills: ['arcana', 'history'],
    featureChoices: { elvenLineage: ['High Elf'] },
    speciesSpellAbility: 'int',
    magicInitiate: [{ list: 'Cleric', ability: 'wis', cantrips: ['Sacred Flame', 'Guidance'], spell: 'Guiding Bolt' }],
    equipment: { class: 'A', background: 'A' },
    spells: [
      {
        class: 'Wizard',
        cantrips: ['Fire Bolt', 'Ray of Frost', 'Mage Hand'],
        spellbook: ['Magic Missile', 'Shield', 'Thunderwave', 'Sleep', 'Burning Hands', 'Feather Fall', 'Mage Armor', 'Grease', 'Scorching Ray', 'Shatter'],
        prepared: ['Magic Missile', 'Shield', 'Thunderwave', 'Burning Hands', 'Scorching Ray', 'Shatter'],
      },
    ],
  },
  LifeCleric: {
    ...base,
    name: 'Sera',
    level: 3,
    background: 'Soldier',
    classes: ['Cleric'],
    // Wisdom 17 (+3).
    abilityScores: { str: 14, dex: 13, con: 12, int: 8, wis: 17, cha: 10 },
    backgroundIncreases: { str: 2, con: 1 },
    originFeat: 'Savage Attacker',
    skills: ['history', 'medicine'],
    featureChoices: { divineOrder: ['Thaumaturge'] },
    equipment: { class: 'A', background: 'A' },
    spells: [
      {
        class: 'Cleric',
        cantrips: ['Sacred Flame', 'Guidance', 'Thaumaturgy', 'Light'],
        prepared: ['Guiding Bolt', 'Healing Word', 'Shield of Faith', 'Command', 'Sanctuary', 'Hold Person'],
      },
    ],
  },
  LandDruid: {
    ...base,
    name: 'Fen',
    level: 3,
    background: 'Sage',
    classes: ['Druid'],
    // Wisdom 17 (+3).
    abilityScores: { str: 10, dex: 14, con: 13, int: 12, wis: 15, cha: 8 },
    backgroundIncreases: { wis: 2, con: 1 },
    originFeat: 'Magic Initiate',
    skills: ['nature', 'perception'],
    featureChoices: { landType: ['Arid'] },
    equipment: { class: 'A', background: 'A' },
    spells: [
      {
        class: 'Druid',
        cantrips: ['Produce Flame', 'Guidance'],
        prepared: ['Cure Wounds', 'Healing Word', 'Entangle', 'Thunderwave', 'Moonbeam', 'Barkskin'],
      },
    ],
  },
  Warlock11: {
    ...base,
    name: 'Vol',
    level: 11,
    background: 'Acolyte',
    classes: ['Warlock'],
    // Charisma 19 (+4) with the level 4 improvement; Proficiency Bonus 4.
    abilityScores: { str: 10, dex: 14, con: 13, int: 12, wis: 8, cha: 15 },
    backgroundIncreases: { cha: 2, int: 1 },
    originFeat: 'Magic Initiate',
    skills: ['arcana', 'deception'],
    improvements: [
      // The campaign's house rule adds 2 points beside each feat.
      { level: 4, feat: 'Ability Score Improvement', featPoints: { cha: 2 }, abilityPoints: { dex: 2 } },
      { level: 8, feat: 'Ability Score Improvement', featPoints: { con: 2 }, abilityPoints: { dex: 2 } },
    ],
    equipment: { class: 'A', background: 'B' },
    spells: [
      {
        class: 'Warlock',
        cantrips: ['Eldritch Blast', 'Chill Touch', 'Mage Hand', 'Minor Illusion'],
        prepared: ['Hex', 'Hellish Rebuke', 'Charm Person', 'Hold Person', 'Misty Step', 'Counterspell', 'Fly', 'Banishment', 'Dimension Door', 'Hold Monster', 'Dream'],
        mysticArcanum: ['Circle of Death'],
      },
    ],
  },
} as const;
const OGRE = randomUUID();

type Hero = keyof typeof CHARACTERS;
const sheets: Partial<Record<Hero, Record<string, unknown>>> = {};

beforeAll(async () => {
  const dm = await createTestUser({ email: `built-dm-${runId}@test.cozyvtt.local`, displayName: 'DM' });
  const user = await createTestUser({ email: `built-player-${runId}@test.cozyvtt.local`, displayName: 'Player' });
  dmId = dm.id;
  playerId = user.id;
  campaignId = (await prisma.campaign.create({ data: { name: `Built ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });

  // Built and saved as the builder does it, over REST; what is not named above is answered with the first options.
  const rest = request.agent(createTestApp());
  expect((await rest.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  const tokens = [];
  let x = 0;
  for (const [hero, choices] of Object.entries(CHARACTERS) as Array<[Hero, (typeof CHARACTERS)[Hero]]>) {
    const built = await rest.post(`/api/campaigns/${campaignId}/rules/dnd/build`).send(completed(choices as unknown as CharacterChoices));
    expect([hero, built.status, built.body.errors]).toEqual([hero, 200, undefined]);
    const saved = await rest.post('/api/characters').send({ name: choices.name, gameSystem: 'DND_5E', campaignId, data: built.body.sheet });
    expect([hero, saved.status, saved.body.message]).toEqual([hero, 201, saved.body.message]);
    sheets[hero] = saved.body.character.data;
    const id = randomUUID();
    tokenOf[hero] = id;
    tokens.push({
      id,
      name: choices.name,
      imageUrl: '',
      position: { x: x++, y: 1 },
      size: { width: 1, height: 1 },
      layer: 'token',
      visible: true,
      controlledBy: playerId,
      characterId: saved.body.character.id,
      type: 'player',
      rotation: 0,
      conditions: [],
      metadata: {},
    });
  }
  tokens.push({
    id: OGRE,
    name: 'Ogre',
    imageUrl: '',
    position: { x: 4, y: 3 },
    size: { width: 1, height: 1 },
    layer: 'token',
    visible: true,
    controlledBy: null,
    type: 'npc',
    rotation: 0,
    conditions: [],
    metadata: {},
    hp: { current: 200, max: 200, temp: 0 },
    statBlock: { ac: 5, abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, actions: [] },
  });
  mapId = (
    await prisma.map.create({
      data: {
        campaignId,
        name: 'Built',
        imageUrl: '/api/assets/maps/x',
        baseLayerUrl: '/api/assets/maps/x',
        width: 10,
        height: 10,
        gridSize: 50,
        annotations: [],
        fogEnabled: false,
        tokens: toJson(tokens),
      },
    })
  ).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

afterAll(async () => {
  player?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, playerId] } } });
  await prisma.$disconnect();
  await testPrisma.$disconnect();
});

const actionsOf = (hero: Hero) =>
  new Promise<ActionRow[]>((resolve, reject) =>
    player.emit('combat.actions', { tokenId: tokenOf[hero] }, (answer: { ok: boolean; error?: string; actions?: ActionRow[] }) =>
      answer.ok ? resolve(answer.actions!) : reject(new Error(answer.error))
    )
  );
const attacks = (actions: ActionRow[]) =>
  actions.filter((action) => action.attack && !/^Unarmed Strike/.test(action.name)).map((action) => [action.name, action.attack!.kind, action.attack!.bonus, action.attack!.damage]);
const named = (actions: ActionRow[], name: string) => actions.find((action) => action.name === name);
const indexOf = (actions: ActionRow[], name: string) => actions.findIndex((action) => action.name === name);
const ask = (event: string, payload: unknown) =>
  new Promise<{ ok: boolean; error?: string; hit?: boolean; summary?: string }>((resolve) => player.emit(event, payload, resolve));
const sheetNow = async (hero: Hero) =>
  ((await prisma.character.findFirst({ where: { campaignId, name: CHARACTERS[hero].name } }))?.data ?? {}) as {
    featureUses?: Record<string, number>;
    spellcasting: { slots: Record<string, { total: number; expended: number }> };
  };

describe('a built character’s actions in combat', () => {
  it('a Fighter swings and shoots its starting weapons, Archery left to the roll', async () => {
    const actions = await actionsOf('Fighter');
    // Proficiency Bonus 2: Strength +3 for the melee and thrown weapons, Dexterity +1 for the Shortbow.
    expect(attacks(actions)).toEqual([
      ['Greatsword', 'melee', 5, '2d6+3 slashing'],
      ['Flail', 'melee', 5, '1d8+3 bludgeoning'],
      ['Javelin', 'melee', 5, '1d6+3 piercing'],
      ['Spear', 'melee', 5, '1d6+3 piercing'],
      ['Shortbow', 'ranged', 3, '1d6+1 piercing'],
    ]);
    // The Unarmed Strike is the server's own, once.
    expect(actions.filter((action) => action.name === 'Unarmed Strike')).toHaveLength(1);
    // Chain Mail, worn.
    expect(sheets.Fighter!.armorClass).toBe(16);
    expect((sheets.Fighter!.attacks as Array<{ name: string; useMastery?: boolean }>).filter((attack) => attack.useMastery).map((attack) => attack.name)).toEqual([
      'Greatsword', 'Javelin', 'Shortbow',
    ]);
  });

  it('a Rogue uses Dexterity with its Finesse and ranged weapons', async () => {
    expect(attacks(await actionsOf('Rogue'))).toEqual([
      ['Dagger', 'melee', 5, '1d4+3 piercing'],
      ['Shortsword', 'melee', 5, '1d6+3 piercing'],
      ['Shortbow', 'ranged', 5, '1d6+3 piercing'],
    ]);
    // Leather Armor 11 + Dexterity 3.
    expect(sheets.Rogue!.armorClass).toBe(14);
  });

  it('a Wizard casts its cantrips and prepared spells, not the rest of its book', async () => {
    const actions = await actionsOf('Wizard');
    // Intelligence +3 and Proficiency Bonus 2: +5 to hit, save DC 13.
    expect(attacks(actions)).toEqual([
      ['Dagger', 'melee', 4, '1d4+2 piercing'],
      ['Quarterstaff', 'melee', 1, '1d6-1 bludgeoning'],
      ['Fire Bolt', 'ranged', 5, '1d10 fire'],
      ['Ray of Frost', 'ranged', 5, '1d8 cold'],
    ]);
    expect(named(actions, 'Thunderwave')?.save).toMatchObject({ ability: 'con', dc: 13, damage: '2d8 thunder' });
    expect(named(actions, 'Magic Missile')?.darts).toMatchObject({ count: 3, damage: '1d4+1 force' });
    expect(named(actions, 'Shield')?.cost).toBe('reaction');
    expect(named(actions, 'Mage Hand')).toBeDefined();
    expect(named(actions, 'Sleep')).toBeDefined();
    expect(named(actions, 'Detect Magic')).toBeUndefined();
    expect(named(actions, 'Feather Fall')).toBeUndefined();
  });

  it('a Cleric has its domain spells prepared beside the ones it chose', async () => {
    const actions = await actionsOf('Cleric');
    // Wisdom +3, Proficiency Bonus 2; the Mace with Strength +2.
    expect(attacks(actions)).toEqual([
      ['Mace', 'melee', 4, '1d6+2 bludgeoning'],
      ['Guiding Bolt', 'ranged', 5, '4d6 radiant'],
    ]);
    expect(named(actions, 'Sacred Flame')?.save).toMatchObject({ ability: 'dex', dc: 13, damage: '1d8 radiant' });
    expect(named(actions, 'Healing Word')).toMatchObject({ cost: 'bonusAction', heal: { dice: '2d4+3' } });
    // Life Domain Spells at Cleric level 3.
    expect(named(actions, 'Cure Wounds')?.heal).toMatchObject({ dice: '2d8+3' });
    expect(named(actions, 'Bless')).toBeDefined();
    expect(named(actions, 'Aid')).toBeDefined();
    // Chain Shirt 13 + Dexterity 1 + Shield 2.
    expect(sheets.Cleric!.armorClass).toBe(16);
  });

  it('a Warlock casts by Pact Magic and carries its weapons', async () => {
    const actions = await actionsOf('Warlock');
    expect(attacks(actions)).toEqual([
      ['Sickle', 'melee', 2, '1d4 slashing'],
      ['Dagger', 'melee', 4, '1d4+2 piercing'],
      ['Eldritch Blast', 'ranged', 5, '1d10 force'],
    ]);
    expect(named(actions, 'Hellish Rebuke')).toMatchObject({ cost: 'reaction', save: { ability: 'dex', dc: 13, damage: '2d10 fire' } });
    expect(named(actions, 'Charm Person')?.save).toMatchObject({ ability: 'wis', dc: 13 });
    expect((sheets.Warlock!.spellcasting as { slots: Record<string, { total: number }> }).slots['1'].total).toBe(1);
  });

  it('a High Elf Wizard casts its Magic Initiate spells with Wisdom, and Guiding Bolt once without a slot', async () => {
    const actions = await actionsOf('ElfWizard');
    // Its own: Intelligence +3 and Proficiency Bonus 2, +5 to hit. Magic Initiate's: Wisdom +2, DC 12 and +4.
    expect(named(actions, 'Fire Bolt')?.attack).toMatchObject({ bonus: 5, damage: '1d10 fire' });
    expect(named(actions, 'Sacred Flame')?.save).toMatchObject({ ability: 'dex', dc: 12, damage: '1d8 radiant' });
    expect(named(actions, 'Guidance')).toBeDefined();
    // The High Elf's Prestidigitation, and Detect Magic at level 3, once without a slot.
    expect(named(actions, 'Prestidigitation')).toBeDefined();
    expect(named(actions, 'Detect Magic (Elven Lineage)')).toMatchObject({ spell: { level: 1, slotLevels: [], noSlot: true }, perLongRest: { max: 1, left: 1 } });
    expect(named(actions, 'Guiding Bolt')?.attack).toMatchObject({ bonus: 4, damage: '4d6 radiant' });
    expect(named(actions, 'Guiding Bolt')?.spell?.slotLevels).toEqual([1, 2]);
    const free = named(actions, 'Guiding Bolt (Magic Initiate)');
    expect(free).toMatchObject({ attack: { bonus: 4 }, spell: { level: 1, slotLevels: [], noSlot: true }, perLongRest: { max: 1, left: 1 } });

    const rolls = [15, 2, 2, 2, 2];
    jest.spyOn(d20, 'rollDie').mockImplementation((sides: number) => rolls.shift() ?? Math.ceil(sides / 2));
    try {
      const cast = await ask('combat.attack', { attackerId: tokenOf.ElfWizard, targetId: OGRE, action: indexOf(actions, 'Guiding Bolt (Magic Initiate)') });
      expect([cast.ok, cast.error, cast.hit]).toEqual([true, undefined, true]);
      const after = await sheetNow('ElfWizard');
      expect(after.featureUses?.['Guiding Bolt (Magic Initiate)']).toBe(1);
      expect([after.spellcasting.slots['1'].expended, after.spellcasting.slots['2'].expended]).toEqual([0, 0]);
      expect(named(await actionsOf('ElfWizard'), 'Guiding Bolt (Magic Initiate)')?.perLongRest).toEqual({ max: 1, left: 0 });
      const again = await ask('combat.attack', { attackerId: tokenOf.ElfWizard, targetId: OGRE, action: indexOf(actions, 'Guiding Bolt (Magic Initiate)') });
      expect(again).toMatchObject({ ok: false, error: 'No use of Guiding Bolt (Magic Initiate) left until a Long Rest' });
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('a Life Cleric with Thaumaturge knows four cantrips', async () => {
    const actions = await actionsOf('LifeCleric');
    for (const cantrip of ['Sacred Flame', 'Guidance', 'Thaumaturgy', 'Light']) expect(named(actions, cantrip)).toBeDefined();
    // Wisdom +3 and Proficiency Bonus 2: DC 13.
    expect(named(actions, 'Sacred Flame')?.save).toMatchObject({ dc: 13 });
    expect(named(actions, 'Cure Wounds')?.heal).toMatchObject({ dice: '2d8+3' });
  });

  it('a Circle of the Land Druid has its land’s spells prepared', async () => {
    const actions = await actionsOf('LandDruid');
    // Arid at Druid level 3: Blur, Burning Hands and Fire Bolt, with Wisdom +3: +5 to hit, DC 13.
    expect(named(actions, 'Fire Bolt')?.attack).toMatchObject({ kind: 'ranged', bonus: 5, damage: '1d10 fire' });
    expect(named(actions, 'Burning Hands')?.save).toMatchObject({ ability: 'dex', dc: 13, damage: '3d6 fire' });
    expect(named(actions, 'Blur')).toBeDefined();
    expect(named(actions, 'Fireball')).toBeUndefined();
  });

  it('a level 11 Warlock casts its Mystic Arcanum once without a slot, and never with one', async () => {
    const actions = await actionsOf('Warlock11');
    // Charisma +4 and Proficiency Bonus 4: +8 to hit, DC 16.
    expect(named(actions, 'Eldritch Blast')?.attack).toMatchObject({ bonus: 8 });
    expect(named(actions, 'Circle of Death')).toBeUndefined();
    expect(named(actions, 'Circle of Death (Mystic Arcanum)')).toMatchObject({
      save: { ability: 'con', dc: 16, damage: '8d8 necrotic' },
      spell: { level: 6, slotLevels: [], noSlot: true },
      perLongRest: { max: 1, left: 1 },
    });
    const before = (await sheetNow('Warlock11')).spellcasting.slots['5'];
    const rolls = [1, 1, 1, 1, 1, 1, 1, 1, 2];
    jest.spyOn(d20, 'rollDie').mockImplementation((sides: number) => rolls.shift() ?? Math.ceil(sides / 2));
    try {
      const index = indexOf(actions, 'Circle of Death (Mystic Arcanum)');
      const cast = await ask('combat.save', { sourceId: tokenOf.Warlock11, targetIds: [OGRE], action: index });
      expect([cast.ok, cast.error]).toEqual([true, undefined]);
      const after = await sheetNow('Warlock11');
      expect(after.featureUses?.['Circle of Death (Mystic Arcanum)']).toBe(1);
      expect(after.spellcasting.slots['5']).toEqual(before);
      const again = await ask('combat.save', { sourceId: tokenOf.Warlock11, targetIds: [OGRE], action: index });
      expect(again).toMatchObject({ ok: false, error: 'No use of Circle of Death (Mystic Arcanum) left until a Long Rest' });
      const slotted = await ask('combat.save', { sourceId: tokenOf.Warlock11, targetIds: [OGRE], action: index, slotLevel: 5 });
      expect(slotted).toMatchObject({ ok: false, error: 'Circle of Death (Mystic Arcanum) is cast without a spell slot, at level 6' });
    } finally {
      jest.restoreAllMocks();
    }
  });
});
