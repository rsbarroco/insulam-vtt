/**
 * One spell slot a turn: "On a turn, you can expend only one spell slot to
 * cast a spell." (SRD 5.2.1), for each creature on each turn, over every way
 * a spell is cast.
 *
 * The fixtures are those of reactionSpells.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { RateLimiter } from '../shared';
import { advanceTurn, clearState, getState, setState, type CombatantEntry, type SentCombatState } from '../initiativeState';
import * as d20 from '../../rules/dnd/d20';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroCharacterId: string;
let mageCharacterId: string;
let dm: ClientSocket;
let player: ClientSocket;

const HERO = randomUUID();
const OGRE = randomUUID();
const FAR = randomUUID();
const MAGE = randomUUID();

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
  token(OGRE, 'Ogre', 2, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(FAR, 'Far Ogre', 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  // A hostile caster with a sheet, the DM's to answer for.
  token(MAGE, 'Mage', 3, { position: { x: 3, y: 3 }, characterId: mageCharacterId, type: 'npc', disposition: 'hostile' }),
];
const heroSheet = (prepared: string[] = []) => ({
  featuresAndTraits: [],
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
    spells: [
      { name: 'Fireball', level: 3, prepared: true },
      { name: 'Cure Wounds', level: 1, prepared: true },
      ...prepared.map((name) => ({ name, level: 1, prepared: true })),
    ],
    slots: { '1': { total: 2, expended: 0 }, '3': { total: 1, expended: 0 } },
  },
});
const mageSheet = (slots = 1) => ({
  hp: { current: 20, maximum: 20, temporary: 0 },
  armorClass: 12,
  savingThrows: { dexterity: { bonus: 2 }, constitution: { bonus: 1 } },
  spellcasting: {
    spellAttackBonus: 7,
    spellSaveDC: 15,
    cantrips: [],
    spells: [{ name: 'Counterspell', level: 3, prepared: true }],
    slots: { '3': { total: slots, expended: 0 } },
  },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (
    await prisma.user.create({
      data: { email: `oneslot-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: {
        email: `oneslot-player-${runId}@test.cozyvtt.local`,
        passwordHash: 'x',
        displayName: 'Player',
      },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `One Slot ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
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
  mageCharacterId = (
    await prisma.character.create({
      data: { userId: dmId, campaignId, name: 'Mage', gameSystem: 'DND_5E', data: toJson(mageSheet()) },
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
        tokens: toJson([]),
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
  await prisma.character.update({ where: { id: mageCharacterId }, data: { data: toJson(mageSheet(0)) } });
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
const fight = (currentTokenId = OGRE) =>
  setState(campaignId, {
    active: true,
    round: 1,
    currentTokenId,
    combatants: [entry(HERO, 'Hero', 18), entry(OGRE, 'Ogre', 9), entry(FAR, 'Far Ogre', 5), entry(MAGE, 'Mage', 3)],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 },
  });
const actionIndex = async (tokenId: string, name: string) => {
  const listed = (await ask(dm, 'combat.actions', { tokenId })) as unknown as { actions: Array<{ index: number; name: string }> };
  return listed.actions.find((action) => action.name === name)!.index;
};
interface Offer {
  promptId: string;
  text: string;
  options: string[];
}
/** Answer every prompt the socket is sent with `choose`, and keep what was offered. */
const answering = (socket: ClientSocket, choose: (offer: Offer) => string | null): Offer[] => {
  const offers: Offer[] = [];
  socket.on('combat.prompt', (offer: Offer) => {
    offers.push(offer);
    socket.emit('combat.react', { promptId: offer.promptId, choice: choose(offer) }, () => undefined);
  });
  return offers;
};
const slotsOf = async (characterId: string) => {
  const character = await prisma.character.findUnique({ where: { id: characterId } });
  const slots = (character!.data as { spellcasting: { slots: Record<string, { expended: number }> } }).spellcasting.slots;
  return Object.fromEntries(Object.entries(slots).map(([level, slot]) => [level, slot.expended]));
};

const REFUSED = /already cast a spell with a spell slot this turn/;
/** The hero with these spells prepared, by level, and slots to spare. */
const caster = (spells: Record<string, number>, extra: Record<string, unknown> = {}) => {
  const sheet = heroSheet();
  return {
    ...sheet,
    spellcasting: {
      ...sheet.spellcasting,
      cantrips: ['Fire Bolt', 'Guidance'],
      spells: [...sheet.spellcasting.spells, ...Object.entries(spells).map(([name, level]) => ({ name, level, prepared: true }))],
      slots: { '1': { total: 4, expended: 0 }, '2': { total: 3, expended: 0 }, '3': { total: 3, expended: 0 } },
    },
    ...extra,
  };
};
const setSheet = (data: unknown) => prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson(data) } });
const cure = async (by: ClientSocket = player) => ask(by, 'combat.heal', { casterId: HERO, targetId: HERO, action: await actionIndex(HERO, 'Cure Wounds') });
const pass = (to: string) => {
  const state = getState(campaignId);
  while (state.currentTokenId !== to) advanceTurn(state);
  setState(campaignId, state);
};
const NONE = { '1': 0, '2': 0, '3': 0 };

describe('a second spell with a slot on the same turn', () => {
  const SPELLS = { 'Guiding Bolt': 1, 'Misty Step': 2, Bless: 1, 'Magic Missile': 1, 'Spirit Guardians': 3, 'Healing Word': 1 };

  it.each([
    ['combat.attack', 'Guiding Bolt', { targetId: OGRE }, 'attackerId'],
    ['combat.save', 'Fireball', { targetIds: [OGRE] }, 'sourceId'],
    ['combat.save (darts)', 'Magic Missile', { targetIds: [OGRE] }, 'sourceId'],
    ['combat.save (an area that stays)', 'Spirit Guardians', { targetIds: [] }, 'sourceId'],
    ['combat.heal', 'Healing Word', { targetId: HERO }, 'casterId'],
    ['combat.heal (on several)', 'Bless', { targetIds: [HERO] }, 'casterId'],
    ['combat.cast', 'Misty Step', { point: { x: 1, y: 4 } }, 'casterId'],
  ])('%s is refused before anything is spent, and cast on the next turn', async (name, spell, aimed, who) => {
    const event = name.split(' ')[0];
    await setSheet(caster(SPELLS));
    fight(HERO);
    expect(await cure()).toMatchObject({ ok: true });
    const before = getState(campaignId).turn;
    const cast = { ...aimed, [who]: HERO, action: await actionIndex(HERO, spell) };
    expect(await ask(player, event, cast)).toMatchObject({ ok: false, error: expect.stringMatching(REFUSED) });
    expect(await slotsOf(heroCharacterId)).toEqual({ ...NONE, '1': 1 });
    expect(getState(campaignId).turn).toEqual(before);
    pass(OGRE);
    pass(HERO);
    expect(await ask(player, event, cast)).toMatchObject({ ok: true });
    // And it is that cast that counts now.
    expect(await cure()).toMatchObject({ ok: false, error: expect.stringMatching(REFUSED) });
  });

  it('leaves cantrips and other actions alone, and is said by the menu', async () => {
    await setSheet(caster({}));
    fight(HERO);
    expect(await ask(player, 'combat.actions', { tokenId: HERO })).not.toHaveProperty('slotCast');
    await cure();
    expect(await ask(player, 'combat.actions', { tokenId: HERO })).toMatchObject({ slotCast: true });
    expect(await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await actionIndex(HERO, 'Fire Bolt') })).toMatchObject({ ok: true });
    expect(await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await actionIndex(HERO, 'Longsword') })).toMatchObject({ ok: true });
  });

  it('is the DM’s to allow, and an undo gives the turn’s slot back', async () => {
    await setSheet(caster({}));
    fight(HERO);
    await cure();
    expect(await cure(dm)).toMatchObject({ ok: true });
    expect(await ask(dm, 'combat.undo', {})).toMatchObject({ ok: true });
    expect(await cure()).toMatchObject({ ok: false });
    expect(await ask(dm, 'combat.undo', {})).toMatchObject({ ok: true });
    expect(await cure()).toMatchObject({ ok: true });
    expect(await slotsOf(heroCharacterId)).toEqual({ ...NONE, '1': 1 });
  });

  it('is not counted outside a fight', async () => {
    await setSheet(caster({}));
    expect(await cure()).toMatchObject({ ok: true });
    expect(await cure()).toMatchObject({ ok: true });
  });

  it('lets only one of two casts sent together through', async () => {
    await setSheet(caster({}));
    fight(HERO);
    const answers = await Promise.all([cure(), cure()]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(await slotsOf(heroCharacterId)).toEqual({ ...NONE, '1': 1 });
  });

  it('is not told to anyone who caused it: a hidden caster stays hidden', async () => {
    await setSheet(caster({}));
    fight(HERO);
    const states: SentCombatState[] = [];
    player.on('initiative.state', (state: SentCombatState) => states.push(state));
    await cure();
    await ask(player, 'combat.actions', { tokenId: HERO });
    expect(getState(campaignId).turn?.slotCasts).toEqual([HERO]);
    expect(states.length).toBeGreaterThan(0);
    expect(JSON.stringify(states)).not.toContain('slotCasts');
  });
});

describe('spells cast as a Reaction, or right after a hit', () => {
  const club = async () => {
    rolls = [12, 5, 5];
    return ask(dm, 'combat.attack', { attackerId: OGRE, targetId: HERO, action: await actionIndex(OGRE, 'Greatclub') });
  };

  it('Shield is offered on another creature’s turn, and not on one it has cast with a slot', async () => {
    await setSheet(caster({ Shield: 1 }));
    const offers = answering(player, () => null);
    fight(HERO);
    await cure();
    await club();
    expect(offers).toHaveLength(0);
    pass(OGRE);
    await club();
    expect(offers[0].options[0]).toBe('Shield (level 1 slot)');
  });

  it('one Reaction spell leaves no slot for another on that turn', async () => {
    await setSheet(caster({ Shield: 1, 'Hellish Rebuke': 1 }));
    const offers = answering(player, (offer) => offer.options[0]);
    fight(OGRE);
    await club();
    expect(offers).toHaveLength(1);
    // Its reaction back all the same (the DM's to give): the slot is what is missing.
    setState(campaignId, { ...getState(campaignId), reactionsSpent: [], marks: [] });
    await club();
    expect(offers).toHaveLength(1);
    pass(FAR);
    setState(campaignId, { ...getState(campaignId), reactionsSpent: [], marks: [] });
    await club();
    expect(offers.length).toBeGreaterThan(1);
  });

  it('Divine Smite is not offered after a spell with a slot, but Paladin’s Smite, which takes none, is', async () => {
    const paladin = caster(
      { 'Divine Smite': 1, 'Searing Smite': 1 },
      { class: 'Paladin', level: 5, featuresAndTraits: [{ name: "Paladin's Smite", description: '' }] }
    );
    await setSheet(paladin);
    const offers = answering(player, () => null);
    fight(HERO);
    const swing = async () => {
      rolls = [15, 4];
      return ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: await actionIndex(HERO, 'Longsword') });
    };
    await swing();
    expect(offers[0].options).toEqual(expect.arrayContaining(['Divine Smite (level 1)', 'Searing Smite (level 1)']));
    offers.length = 0;
    pass(OGRE);
    pass(HERO);
    await cure(dm);
    await swing();
    expect(offers.flatMap((offer) => offer.options)).toEqual([expect.stringMatching(/no slot|Paladin/)]);
  });

  it('a spell that is countered expends no slot, and does not count', async () => {
    await setSheet(caster({ 'Healing Word': 1 }));
    await prisma.character.update({ where: { id: mageCharacterId }, data: { data: toJson(mageSheet()) } });
    fight(HERO);
    const offers = answering(dm, (offer) => offer.options[0]);
    rolls = [1];
    expect(await cure()).toMatchObject({ ok: true, countered: true });
    expect(offers).toHaveLength(1);
    expect(getState(campaignId).turn?.slotCasts ?? []).not.toContain(HERO);
    expect(getState(campaignId).turn?.slotCasts).toEqual([MAGE]);
    expect(await ask(player, 'combat.heal', { casterId: HERO, targetId: HERO, action: await actionIndex(HERO, 'Healing Word') })).toMatchObject({ ok: true });
  });
});

describe('slots spent on something that casts no spell', () => {
  const druid = () => {
    const sheet = caster({}, { class: 'Druid', level: 5, featureUses: { 'Wild Shape': 2 } });
    return { ...sheet, featuresAndTraits: ['Wild Shape', 'Wild Resurgence', 'Wild Companion'].map((name) => ({ name, description: '' })) };
  };

  it('Wild Resurgence does not count; Wild Companion casts Find Familiar with its slot, and does', async () => {
    await setSheet(druid());
    fight(HERO);
    expect(await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Wild Resurgence', slotLevel: 1 })).toMatchObject({ ok: true });
    expect(getState(campaignId).turn?.slotCasts ?? []).toEqual([]);
    expect(await ask(player, 'combat.feature', { tokenId: HERO, feature: 'Wild Companion', slotLevel: 1 })).toMatchObject({ ok: true });
    expect(await cure()).toMatchObject({ ok: false, error: expect.stringMatching(REFUSED) });
    pass(OGRE);
    pass(HERO);
    expect(await cure()).toMatchObject({ ok: true });
    expect(await ask(dm, 'combat.feature', { tokenId: HERO, feature: 'Wild Companion', slotLevel: 1 })).toMatchObject({ ok: true });
  });
});
