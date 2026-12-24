/**
 * Spells that leave an area on the map, over the socket: Spirit Guardians
 * (a save at the end of an enemy's turn in it, a spared ally untouched, the
 * Emanation following its caster, gone with the concentration), Moonbeam (a
 * creature that enters makes the save; its caster moves the beam), Web (the
 * save at the start of a turn in the webs) and Spike Growth (damage for each
 * 5 feet moved in it).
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
  actions?: Array<{ index: number; name: string; zone?: { shape: string; castSave: boolean } }>;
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
      { name: 'Moonbeam', level: 2, prepared: true },
      { name: 'Web', level: 2, prepared: true },
      { name: 'Spike Growth', level: 2, prepared: true },
    ],
    slots: { '1': { total: 4, expended: 0 }, '2': { total: 3, expended: 0 }, '3': { total: 3, expended: 0 } },
  },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `spellzone-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (
    await prisma.user.create({ data: { email: `spellzone-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })
  ).id;
  campaignId = (
    await prisma.campaign.create({ data: { name: `Spell zones ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })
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
        name: 'Zones',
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

describe('Spirit Guardians', () => {
  it('is listed as a zone with nothing to roll as it is cast', async () => {
    const listed = await ask(player, 'combat.actions', { tokenId: HERO });
    expect(listed.actions?.find((action) => action.name === 'Spirit Guardians')?.zone).toMatchObject({ shape: 'emanation', castSave: false, spares: true });
  });

  it('makes an enemy that ends its turn in it save, spares the ally chosen, follows its caster and ends with the concentration', async () => {
    fight();
    const answer = await cast('Spirit Guardians', [], { zone: { spared: [ALLY] } });
    expect(answer.ok).toBe(true);
    expect(answer.summary).toBe('Hero casts Spirit Guardians; sparing Ally');
    expect(getState(campaignId).zones).toEqual([
      expect.objectContaining({ spell: 'Spirit Guardians', casterId: HERO, shape: 'emanation', sizeFeet: 15, center: null, save: { ability: 'wis', dc: 15 }, spared: [ALLY], concentration: true }),
    ]);
    expect(getState(campaignId).marks).toEqual([{ kind: 'concentration', attackerId: HERO, targetId: HERO, action: 'Spirit Guardians', turnEndsLeft: 1 }]);

    await next(); // the hero's turn ends: the caster is not in its own Emanation
    expect((await tokenOf(BANDIT)).hp?.current).toBe(60);
    // The bandit ends its turn 10 ft from the hero: 3d8 Radiant, then the Wisdom save (3 + 0 fails).
    rolls = [4, 4, 4, 3];
    await next();
    expect((await tokenOf(BANDIT)).hp?.current).toBe(48);
    expect(await lastLog()).toContain('Bandit ends its turn in Spirit Guardians');
    // The ally ends its turn 5 ft from the hero, spared: nothing.
    rolls = [8, 8, 8, 1];
    await next();
    expect((await tokenOf(ALLY)).hp?.current).toBe(40);

    // Back to the hero, who walks up to the goblin: the Emanation enters its space (3d8, then 2 + 0 fails).
    while (getState(campaignId).currentTokenId !== HERO) await next();
    rolls = [5, 5, 5, 2];
    await move(player, HERO, 9, 5);
    expect((await tokenOf(GOBLIN)).hp?.current).toBe(35);
    expect(await lastLog()).toContain('Spirit Guardians moves with Hero into Goblin');
    // Once a turn: stepping away and back again on the same turn does nothing more.
    await move(player, HERO, 5, 5);
    rolls = [5, 5, 5, 2];
    await move(player, HERO, 9, 5);
    expect((await tokenOf(GOBLIN)).hp?.current).toBe(35);

    const ended = await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect(ended.ok).toBe(true);
    expect(getState(campaignId).zones).toEqual([]);
  });

  it('rolls nothing for a monster already at 0 Hit Points in it', async () => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: (tokens as Array<Record<string, unknown>>).map((t) => (t.id === BANDIT ? { ...t, hp: { current: 0, max: 60, temp: 0 } } : t)) as never },
    });
    fight();
    expect((await cast('Spirit Guardians', [], { zone: { spared: [ALLY] } })).ok).toBe(true);
    await next();
    await next(); // the bandit's turn ends
    expect(await lastLog()).not.toContain('Bandit');
  });

  it('is undone: the zone and the concentration go, and no save falls at the end of a turn', async () => {
    fight();
    expect((await cast('Spirit Guardians', [], { zone: { spared: [ALLY] } })).ok).toBe(true);
    expect(getState(campaignId).zones).toHaveLength(1);
    await next(); // the hero's turn ends
    const undone = await ask(dm, 'combat.undo', {});
    expect(undone.ok).toBe(true);
    expect(getState(campaignId).zones).toEqual([]);
    expect(getState(campaignId).marks).toEqual([]);
    expect(getState(campaignId).currentTokenId).toBe(BANDIT);
    // The bandit ends its turn beside the hero: nothing to save against.
    rolls = [4, 4, 4, 3];
    await next();
    expect((await tokenOf(BANDIT)).hp?.current).toBe(60);
  });

  it('refuses a creature to spare on a spell that spares none', async () => {
    fight();
    expect((await cast('Web', [], { point: { x: 12, y: 5 }, zone: { spared: [ALLY] } })).error).toBe('Web spares no creature');
  });
});

describe('Moonbeam', () => {
  it('makes a creature that enters it save, and its caster moves it as a Magic action', async () => {
    fight();
    const answer = await cast('Moonbeam', [], { point: { x: 12, y: 8 } });
    expect(answer.ok).toBe(true);
    const [zone] = getState(campaignId).zones;
    expect(zone).toMatchObject({ spell: 'Moonbeam', shape: 'cylinder', sizeFeet: 5, center: { x: 12, y: 8 }, save: { ability: 'con', dc: 15 } });

    // The bandit walks into the beam: 2d10 Radiant, then the Constitution save (2 + 1 fails).
    rolls = [5, 5, 2];
    await move(dm, BANDIT, 12, 8);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(50);
    expect(await lastLog()).toContain('Bandit enters Moonbeam');

    // The cast took the hero's action this turn.
    expect((await ask(player, 'combat.zone', { zoneId: zone.id, op: 'move', point: { x: 12, y: 5 } })).error).toBe('Hero has taken its action this turn');
    setState(campaignId, { ...getState(campaignId), turn: { ...fresh } });
    expect((await ask(player, 'combat.zone', { zoneId: zone.id, op: 'move', point: { x: 25, y: 8 } })).error).toBe('Moonbeam moves up to 60 ft');
    // Onto the goblin: it saves (2d10, then 4 + 1 fails).
    rolls = [3, 3, 4];
    const moved = await ask(player, 'combat.zone', { zoneId: zone.id, op: 'move', point: { x: 12, y: 5 } });
    expect(moved).toEqual({ ok: true, summary: 'Moonbeam moves onto Goblin' });
    expect(getState(campaignId).zones[0].center).toEqual({ x: 12, y: 5 });
    expect(getState(campaignId).turn?.action).toBe('Magic');
    expect((await tokenOf(GOBLIN)).hp?.current).toBe(44);

    // A player cannot remove it; the DM can.
    expect((await ask(player, 'combat.zone', { zoneId: zone.id, op: 'remove' })).error).toBe('Only the DM can remove a spell area');
    expect((await ask(dm, 'combat.zone', { zoneId: zone.id, op: 'remove' })).ok).toBe(true);
    expect(getState(campaignId).zones).toEqual([]);
  });
});

describe('Web', () => {
  it('makes a creature that starts its turn in the webs save, or be Restrained until the spell ends', async () => {
    fight();
    const answer = await cast('Web', [], { point: { x: 12, y: 5 } });
    expect(answer.ok).toBe(true);
    expect(await tokenOf(GOBLIN)).toMatchObject({ conditions: [] });
    await next(); // the bandit's turn starts outside the webs
    await next(); // so does the ally's
    rolls = [2]; // the goblin's starts in them: 2 + 1 fails
    await next();
    expect(getState(campaignId).currentTokenId).toBe(GOBLIN);
    expect((await tokenOf(GOBLIN)).conditions).toEqual(['Restrained']);
    expect(await lastLog()).toContain('Goblin starts its turn in Web');
    expect(getState(campaignId).marks).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'condition', targetId: GOBLIN, condition: 'Restrained', ends: 'spell', action: 'Web' })])
    );
    // The caster's concentration ends: the webs go, and the condition with them.
    await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect(getState(campaignId).zones).toEqual([]);
    expect((await tokenOf(GOBLIN)).conditions).toEqual([]);
  });
});

describe('Spike Growth', () => {
  it('deals 2d4 Piercing damage for every 5 feet moved into or within it', async () => {
    fight();
    const answer = await cast('Spike Growth', [], { point: { x: 12, y: 5 } });
    expect(answer.ok).toBe(true);
    expect(getState(campaignId).zones[0]).toMatchObject({ spell: 'Spike Growth', save: null });
    // From 7 to 10: squares 8, 9 and 10 are within 20 ft of the square aimed at: 15 ft, 6d4.
    rolls = [1, 1, 1, 1, 1, 1];
    await move(dm, BANDIT, 10, 5);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(54);
    expect(await lastLog()).toBe('Bandit moves 15 ft in Spike Growth: 6 Piercing damage (6d4)');
    // Within it: one more square, 2d4.
    rolls = [2, 2];
    await move(dm, BANDIT, 11, 5);
    expect((await tokenOf(BANDIT)).hp?.current).toBe(50);
  });
});

describe('The saves a zone calls for', () => {
  /** Answer the next prompt `socket` is shown with `choice`; what was asked comes back. */
  const answerWith = (socket: ClientSocket, choice: string | null) => {
    const asked: Array<{ promptId: string; text: string; options: string[] }> = [];
    socket.once('combat.prompt', (offer: { promptId: string; text: string; options: string[] }) => {
      asked.push(offer);
      socket.emit('combat.react', { promptId: offer.promptId, choice }, () => undefined);
    });
    return asked;
  };
  const settle = async (done: () => Promise<boolean>) => {
    for (let tries = 0; tries < 50 && !(await done()); tries++) await wait(100);
  };
  const putAt = async (id: string, x: number, y: number) => {
    const tokens = freshTokens().map((t) => (t.id === id ? { ...t, position: { x, y } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  };

  it('offers a Fighter that fails Spirit Guardians at the end of its turn Indomitable, and the new roll stands', async () => {
    await putAt(FIGHTER, 5, 6);
    setState(campaignId, {
      active: true,
      round: 1,
      currentTokenId: HERO,
      combatants: [entry(HERO, 'Hero', 20), entry(FIGHTER, 'Fighter', 15), entry(GOBLIN, 'Goblin', 10)],
      turn: { ...fresh },
    });
    expect((await cast('Spirit Guardians', [])).ok).toBe(true);
    await next(); // the hero's turn ends; the fighter's starts beside it
    expect(getState(campaignId).currentTokenId).toBe(FIGHTER);
    // The prompt holds the turn while it waits: a second Next sent meanwhile is refused, and passes nothing.
    const asked: Array<{ promptId: string; text: string; options: string[] }> = [];
    const refused: string[] = [];
    dm.on('error', (error: { message: string }) => refused.push(error.message));
    player.once('combat.prompt', (offer: { promptId: string; text: string; options: string[] }) => {
      asked.push(offer);
      dm.emit('initiative.next');
      setTimeout(() => player.emit('combat.react', { promptId: offer.promptId, choice: 'Indomitable' }, () => undefined), 300);
    });
    // 3d8 Radiant, then the Wisdom save: 3 + 1 fails; Indomitable: 10 + 1 + 9 = 20 saves.
    rolls = [4, 4, 4, 3, 10];
    dm.emit('initiative.next');
    await settle(async () => getState(campaignId).currentTokenId === GOBLIN);
    await wait();
    expect(getState(campaignId).currentTokenId).toBe(GOBLIN);
    expect(refused).toEqual(['The turn is still passing']);
    expect(asked).toEqual([expect.objectContaining({ options: ['Indomitable'], text: 'Fighter fails the wisdom save against Spirit Guardians (4 vs DC 15).' })]);
    const sheet = (await prisma.character.findUniqueOrThrow({ where: { id: fighterCharacterId } })).data as {
      hp: { current: number };
      featureUses?: Record<string, number>;
    };
    // The save stands: not the 12 of a failure.
    expect(sheet.hp.current).toBeGreaterThan(28);
    expect(sheet.featureUses?.Indomitable).toBe(1);
    expect(await lastLog()).toContain('Fighter fails (4), Indomitable: saves (20)');
  });

  it('offers a creature holding a Bardic Inspiration die that fails the Web save at the start of its turn the die', async () => {
    const until = Date.now() + 600_000;
    const tokens = freshTokens().map((t) => (t.id === GOBLIN ? { ...t, metadata: { bardicInspiration: { sides: 8, from: 'Bard', until } } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    fight();
    expect((await cast('Web', [], { point: { x: 12, y: 5 } })).ok).toBe(true);
    await next();
    await next();
    const asked = answerWith(dm, 'Bardic Inspiration');
    // 7 + 1 fails against DC 15; the d8 adds 8: 16 saves.
    rolls = [7, 8];
    dm.emit('initiative.next');
    await settle(async () => (await lastLog()).includes('Goblin starts its turn in Web'));
    expect(asked).toEqual([expect.objectContaining({ options: ['Bardic Inspiration'] })]);
    expect(asked[0].text).toContain('Goblin fails the dexterity save against Web (8 vs DC 15).');
    expect((await tokenOf(GOBLIN)).conditions).toEqual([]);
    expect(((await tokenOf(GOBLIN)) as { metadata?: Record<string, unknown> }).metadata?.bardicInspiration).toBeUndefined();
  });
});
