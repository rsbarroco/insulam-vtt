/**
 * Conditions from spells, over the socket: Hold Person paralyzes until a
 * repeated save or the caster's concentration ends it, Sleep incapacitates and
 * then knocks out, damage gives Hideous Laughter's target another save, a
 * creature immune to Charmed is not charmed, and Hold Person's count of
 * creatures follows the slot.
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
let dm: ClientSocket;
let player: ClientSocket;

const HERO = randomUUID();
const BANDIT = randomUUID();
const GUARD = randomUUID();
const OGRE = randomUUID();

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  actions?: Array<{ index: number; name: string }>;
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
const banditBlock = (extra: Record<string, unknown> = {}) => ({
  ac: 12,
  creatureType: 'Medium Humanoid',
  abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
  actions: [{ name: 'Scimitar', description: 'Melee Attack Roll: +3, reach 5 ft. Hit: 4 (1d6 + 1) Slashing damage.' }],
  ...extra,
});
const ogreBlock = {
  ac: 11,
  creatureType: 'Large Giant',
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  actions: [{ name: 'Greatclub', description: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4) Bludgeoning damage.' }],
};
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId, type: 'player' }),
  token(BANDIT, 'Bandit', 2, { hp: { current: 60, max: 60, temp: 0 }, statBlock: banditBlock() }),
  token(GUARD, 'Guard', 4, {
    hp: { current: 60, max: 60, temp: 0 },
    statBlock: banditBlock({ conditionImmunities: 'Charmed, Frightened' }),
  }),
  token(OGRE, 'Ogre', 2, { position: { x: 2, y: 2 }, hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
];
const heroSheet = () => ({
  hp: { current: 30, maximum: 30, temporary: 0 },
  armorClass: 16,
  savingThrows: {
    strength: { bonus: 0 },
    dexterity: { bonus: 2 },
    constitution: { bonus: 2 },
    intelligence: { bonus: 5 },
    wisdom: { bonus: 1 },
    charisma: { bonus: 0 },
  },
  proficiencyBonus: 2,
  stats: { intelligence: { score: 18, modifier: 4 } },
  spellcasting: {
    spellAttackBonus: 6,
    spellSaveDC: 14,
    cantrips: [],
    spells: [
      { name: 'Hold Person', level: 2, prepared: true },
      { name: 'Sleep', level: 1, prepared: true },
      { name: 'Hideous Laughter', level: 1, prepared: true },
      { name: 'Charm Person', level: 1, prepared: true },
      { name: 'Blindness/Deafness', level: 2, prepared: true },
    ],
    slots: { '1': { total: 4, expended: 0 }, '2': { total: 3, expended: 0 }, '3': { total: 2, expended: 0 } },
  },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (
    await prisma.user.create({
      data: { email: `spellcond-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' },
    })
  ).id;
  playerId = (
    await prisma.user.create({
      data: { email: `spellcond-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' },
    })
  ).id;
  campaignId = (
    await prisma.campaign.create({
      data: { name: `Spell conditions ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' },
    })
  ).id;
  heroCharacterId = (
    await prisma.character.create({
      data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(heroSheet()) },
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
        name: 'Spells',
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
    combatants: [entry(HERO, 'Hero', 20), entry(BANDIT, 'Bandit', 15), entry(OGRE, 'Ogre', 10), entry(GUARD, 'Guard', 5)],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 },
  });
const conditionsOf = async (id: string) =>
  ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; conditions?: string[] }>).find(
    (t) => t.id === id
  )?.conditions ?? [];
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
  await new Promise((resolve) => setTimeout(resolve, 300));
};
/** Pass the turn until it is `tokenId`'s, then end that turn too. */
const endTurnOf = async (tokenId: string) => {
  while (getState(campaignId).currentTokenId !== tokenId) await next();
  await next();
};

describe('Hold Person', () => {
  it('paralyzes a Humanoid that fails, and a repeated save at the end of its turn frees it', async () => {
    fight();
    rolls = [2];
    const answer = await cast('Hold Person', [BANDIT]);
    expect(answer.ok).toBe(true);
    expect(answer.summary).toContain('Bandit has the Paralyzed condition');
    expect(await conditionsOf(BANDIT)).toEqual(['Paralyzed']);
    expect(getState(campaignId).marks).toEqual(
      expect.arrayContaining([
        { kind: 'concentration', attackerId: HERO, targetId: HERO, action: 'Hold Person', turnEndsLeft: 1 },
        {
          kind: 'condition',
          attackerId: BANDIT,
          targetId: BANDIT,
          condition: 'Paralyzed',
          ends: 'save',
          save: { ability: 'wis', dc: 14 },
          turnEndsLeft: 1,
          action: 'Hold Person',
          spell: { casterId: HERO, mapId, concentration: true },
        },
      ])
    );

    rolls = [3];
    await endTurnOf(BANDIT); // 3 + 0 fails
    expect(await conditionsOf(BANDIT)).toEqual(['Paralyzed']);
    rolls = [17];
    await endTurnOf(BANDIT); // 17 succeeds
    expect(await conditionsOf(BANDIT)).toEqual([]);
    expect(getState(campaignId).marks.filter((mark) => mark.kind === 'condition')).toEqual([]);
  });

  it('is undone whole, after the turn has passed: the condition and its mark both go, the turn stays', async () => {
    fight();
    rolls = [2];
    expect((await cast('Hold Person', [BANDIT])).ok).toBe(true);
    expect(await conditionsOf(BANDIT)).toEqual(['Paralyzed']);
    await next(); // the bandit's turn starts
    const undone = await ask(dm, 'combat.undo', {});
    expect(undone.ok).toBe(true);
    expect(await conditionsOf(BANDIT)).toEqual([]);
    expect(getState(campaignId).marks).toEqual([]);
    // The turn order is not undone: it is still the bandit's turn, in round 1.
    expect(getState(campaignId)).toMatchObject({ currentTokenId: BANDIT, round: 1 });
    // Nothing is left to end later: the bandit's turn passes with no save.
    rolls = [1];
    await endTurnOf(BANDIT);
    expect(await conditionsOf(BANDIT)).toEqual([]);
  });

  it('ends when the caster loses concentration, and when it ends it', async () => {
    fight();
    rolls = [2];
    await cast('Hold Person', [BANDIT]);
    expect(await conditionsOf(BANDIT)).toEqual(['Paralyzed']);
    // The ogre hits the hero (15, then 2d8 + 4), and the hero's Constitution save fails (3 + 2 vs DC 10).
    rolls = [15, 2, 2, 3];
    const hit = await ask(dm, 'combat.attack', { attackerId: OGRE, targetId: HERO, action: 0 });
    expect(hit.summary).toContain('Hero loses concentration on Hold Person (5 vs DC 10)');
    expect(hit.summary).toContain('Bandit is no longer Paralyzed (Hold Person ends)');
    expect(await conditionsOf(BANDIT)).toEqual([]);
    expect(getState(campaignId).marks).toEqual([]);

    // On another of the Hero's turns: one spell slot a turn.
    setState(campaignId, { ...getState(campaignId), turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 } });
    rolls = [2];
    await cast('Hold Person', [BANDIT]);
    const ended = await ask(player, 'combat.concentrate', { tokenId: HERO, end: true });
    expect(ended.summary).toBe('Hero ends concentration on Hold Person; Bandit is no longer Paralyzed (Hold Person ends)');
    expect(await conditionsOf(BANDIT)).toEqual([]);
  });

  it('chooses one more creature for each slot level above 2, and a Humanoid only', async () => {
    fight();
    expect((await cast('Hold Person', [BANDIT, GUARD])).error).toBe('Hold Person chooses 1 creature at most');
    expect((await cast('Hold Person', [OGRE])).error).toBe('Ogre is not a Humanoid, which Hold Person targets');
    rolls = [2, 2];
    const upcast = await cast('Hold Person', [BANDIT, GUARD], { slotLevel: 3 });
    expect(upcast.ok).toBe(true);
    expect(await conditionsOf(BANDIT)).toEqual(['Paralyzed']);
    expect(await conditionsOf(GUARD)).toEqual(['Paralyzed']);
  });
});

describe('Sleep', () => {
  it('incapacitates, then a second failure knocks the creature out, and damage wakes it', async () => {
    fight();
    rolls = [2];
    const answer = await cast('Sleep', [BANDIT]);
    expect(answer.summary).toContain('Bandit has the Incapacitated condition');
    expect(await conditionsOf(BANDIT)).toEqual(['Incapacitated']);

    rolls = [4];
    await endTurnOf(BANDIT);
    expect(await conditionsOf(BANDIT)).toEqual(['Unconscious']);
    expect(getState(campaignId).marks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'condition', targetId: BANDIT, condition: 'Unconscious', ends: 'spell', action: 'Sleep' }),
      ])
    );

    // The ogre hits the sleeping bandit; the damage ends the spell on it.
    rolls = [15];
    const hit = await ask(dm, 'combat.attack', { attackerId: OGRE, targetId: BANDIT, action: 0 });
    expect(hit.summary).toContain('Bandit is no longer Unconscious (Sleep ends)');
    expect(await conditionsOf(BANDIT)).toEqual([]);
  });
});

describe('Hideous Laughter', () => {
  it('leaves the creature Prone and Incapacitated, saved against once a turn and again on damage, with Advantage', async () => {
    fight();
    rolls = [2];
    await cast('Hideous Laughter', [BANDIT]);
    expect(await conditionsOf(BANDIT)).toEqual(['Prone', 'Incapacitated']);

    // One save at the end of its turn, for both conditions: a failure keeps them.
    rolls = [3, 19];
    await endTurnOf(BANDIT);
    expect(await conditionsOf(BANDIT)).toEqual(['Prone', 'Incapacitated']);
    expect(rolls).toEqual([19]);

    // The ogre hits it (Advantage against a Prone creature): it saves again, 18 with Advantage, and the spell ends.
    rolls = [15, 15, 2, 2, 18, 3];
    const hit = await ask(dm, 'combat.attack', { attackerId: OGRE, targetId: BANDIT, action: 0 });
    expect(hit.summary).toContain('Bandit saves again against Hideous Laughter on taking damage (Wisdom 18 vs DC 14, with Advantage): success');
    expect(hit.summary).toContain('Bandit is no longer Prone (Hideous Laughter ends)');
    expect(await conditionsOf(BANDIT)).toEqual([]);
  });
});

describe('Charm Person', () => {
  it('does not charm a creature immune to the Charmed condition', async () => {
    fight();
    rolls = [2];
    const answer = await cast('Charm Person', [GUARD]);
    expect(answer.ok).toBe(true);
    expect(answer.summary).toContain('Guard is immune to the Charmed condition (Condition Immunities)');
    expect(await conditionsOf(GUARD)).toEqual([]);
  });

  it('charms one that fails, until it takes damage', async () => {
    fight();
    rolls = [2];
    await cast('Charm Person', [BANDIT]);
    expect(await conditionsOf(BANDIT)).toEqual(['Charmed']);
    rolls = [15];
    const hit = await ask(dm, 'combat.attack', { attackerId: OGRE, targetId: BANDIT, action: 0 });
    expect(hit.summary).toContain('Bandit is no longer Charmed (Charm Person ends)');
    expect(await conditionsOf(BANDIT)).toEqual([]);
  });
});

describe('Blindness/Deafness', () => {
  it('asks for the condition as it is cast', async () => {
    fight();
    expect((await cast('Blindness/Deafness', [BANDIT])).error).toBe(
      'Blindness/Deafness: choose the Blinded or Deafened condition'
    );
    expect((await cast('Hold Person', [BANDIT], { condition: 'Blinded' })).error).toBe('Hold Person gives no condition to choose');
    rolls = [2];
    await cast('Blindness/Deafness', [BANDIT], { condition: 'Deafened' });
    expect(await conditionsOf(BANDIT)).toEqual(['Deafened']);
  });
});
