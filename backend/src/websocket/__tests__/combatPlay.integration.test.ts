/**
 * The `play` of a combat roll, over the socket: what the board shows of it.
 *
 * Every member gets the line of the log. Its play names the tokens in it, so a
 * player is sent only as much of it as they see: on a dark map not who struck
 * them, and of a hidden creature nothing at all.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState } from '../initiativeState';
import type { CombatPlay } from '../combatPlay';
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

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
}
const ask = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Answer>((resolve) => socket.emit(event, payload, resolve));


const token = (id: string, name: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...extra,
});
const ogreBlock = {
  ac: 11,
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  actions: [
    { name: 'Greatclub', description: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4) Bludgeoning damage.' },
    { name: 'Javelin', description: 'Ranged Attack Roll: +6, range 30/120 ft. Hit: 11 (2d6 + 4) Piercing damage.' },
    { name: 'Roar', description: 'The ogre roars.' },
    { name: 'Stomp', description: 'Dexterity Saving Throw: DC 13, each creature within 10 feet. Failure: 9 (2d8) Thunder damage. Success: Half damage.' },
  ],
};
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId }),
  token(OGRE, 'Ogre', 2, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(FAR, 'Far Ogre', 8, { hp: { current: 59, max: 59, temp: 0 }, statBlock: ogreBlock }),
  token(LURKER, 'Lurker', 1, { position: { x: 1, y: 2 }, visible: false, hp: { current: 10, max: 10, temp: 0 }, statBlock: ogreBlock }),
];
const heroSheet = () => ({
  hp: { current: 30, maximum: 30, temporary: 0 },
  armorClass: 16,
  savingThrows: { strength: { bonus: 2 }, dexterity: { bonus: 4 }, constitution: { bonus: 2 }, intelligence: { bonus: 0 }, wisdom: { bonus: 1 }, charisma: { bonus: 0 } },
  attacks: [{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing' }],
  proficiencyBonus: 2,
  stats: { strength: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 } },
  skills: { stealth: { proficient: true, expertise: false, bonus: 6 }, perception: { proficient: true, expertise: false, bonus: 4 } },
  spellcasting: { spellAttackBonus: 6, spellSaveDC: 14, cantrips: ['Fire Bolt'], spells: [{ name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false }], slots: { '3': { total: 2, expended: 0 }, '4': { total: 1, expended: 0 } } },
});

let rolls: number[] = [];

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `play-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (await prisma.user.create({ data: { email: `play-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Plays ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })).id;
  heroCharacterId = (await prisma.character.create({
    data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(heroSheet()) },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroCharacterId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Plays', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', globalIllumination: false, width: 10, height: 10,
      gridSize: 50, annotations: [], fogEnabled: false, tokens: toJson(freshTokens()),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()), lightingEnabled: false, fogEnabled: false } });
  await prisma.character.update({ where: { id: heroCharacterId }, data: { data: toJson(heroSheet()) } });
  // The dice come up as the test says: the d20 first, then each damage die.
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

interface Logged {
  purpose: string;
  play?: CombatPlay;
}
const logged = (socket: ClientSocket) => waitForEvent<Logged>(socket, 'dice.rolled');
const dark = () => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true } });

describe('the play of a combat roll', () => {
  it('says who struck whom, how, and what came of it', async () => {
    rolls = [12, 6];
    const [toDm, toPlayer] = [logged(dm), logged(player)];
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });
    const play = { mapId, by: HERO, move: 'melee', types: ['slashing'], targets: [{ id: OGRE, outcome: 'hit', amount: 9 }] };
    expect((await toDm).play).toEqual(play);
    expect((await toPlayer).play).toEqual(play);
  });

  it('marks a critical hit, and a miss without an amount', async () => {
    rolls = [20, 6, 5];
    const crit = logged(player);
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });
    expect((await crit).play?.targets).toEqual([{ id: OGRE, outcome: 'crit', amount: 14 }]);

    rolls = [2];
    const miss = logged(player);
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 1 });
    expect((await miss).play).toMatchObject({ move: 'bolt', types: ['fire'], targets: [{ id: OGRE, outcome: 'miss' }] });
  });

  it('gives an area with what each creature in it took', async () => {
    // 8d6 of 3 are 24; the ogres' saves are 2 (failed) and 20 (made).
    rolls = [3, 3, 3, 3, 3, 3, 3, 3, 2, 20];
    const shown = logged(player);
    const answer = await ask(player, 'combat.save', { sourceId: HERO, targetIds: [OGRE, FAR], action: 2, slotLevel: 3, point: { x: 5, y: 1 } });
    expect(answer.ok).toBe(true);
    expect((await shown).play).toEqual({
      mapId, by: HERO, move: 'cast', types: ['fire'],
      area: { shape: 'sphere', sizeFeet: 20, at: { x: 5, y: 1 } },
      targets: [{ id: OGRE, outcome: 'failed', amount: 24 }, { id: FAR, outcome: 'saved', amount: 12 }],
    });
  });

  it('shows a player struck out of the dark only the blow', async () => {
    await dark();
    rolls = [15, 4, 4];
    const [toDm, toPlayer] = [logged(dm), logged(player)];
    await ask(dm, 'combat.attack', { attackerId: FAR, targetId: HERO, action: 1 });
    expect((await toDm).play?.by).toBe(FAR);
    const told = await toPlayer;
    expect(told.play).toEqual({ mapId, types: ['piercing'], targets: [{ id: HERO, outcome: 'hit', amount: 12 }] });
    expect(JSON.stringify(told)).not.toContain(FAR);
    // Nor is it named in the words.
    expect(told).toMatchObject({ characterName: 'Unknown creature' });
  });

  it('sends a player nothing of a fight they see nothing of, neither play nor log', async () => {
    await dark();
    rolls = [15, 4, 4];
    const toDm = logged(dm);
    const nothing = expectNoEvent(player, 'dice.rolled', 500);
    const answer = await ask(dm, 'combat.attack', { attackerId: OGRE, targetId: FAR, action: 1 });
    expect((await toDm).purpose).toBe(answer.summary);
    await nothing;
  });

  it('names no creature the fog of war covers', async () => {
    // The left half of the map is revealed; the far ogre stands in the other.
    const revealed = Array.from({ length: 100 }, (_, i) => i % 10 < 5);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed }) } });
    // Beyond the javelin's normal range: two d20s.
    rolls = [15, 15, 4, 4];
    const [toDm, toPlayer] = [logged(dm), logged(player)];
    await ask(dm, 'combat.attack', { attackerId: FAR, targetId: HERO, action: 1 });
    expect((await toDm).play?.by).toBe(FAR);
    const { play } = await toPlayer;
    expect(play).toEqual({ mapId, types: ['piercing'], targets: [{ id: HERO, outcome: 'hit', amount: 12 }] });
  });

  it('goes with a roll kept for the DM to the DM alone', async () => {
    rolls = [15, 4, 4];
    const toDm = logged(dm);
    const nothing = expectNoEvent(player, 'dice.rolled', 500);
    await ask(dm, 'combat.attack', { attackerId: LURKER, targetId: HERO, action: 0 });
    expect((await toDm).play?.by).toBe(LURKER);
    await nothing;
  });

  it('shows a fall as damage nobody dealt', async () => {
    rolls = [4, 5];
    const shown = logged(player);
    await ask(player, 'combat.fall', { tokenId: HERO, feet: 20 });
    expect((await shown).play).toEqual({ mapId, types: ['bludgeoning'], targets: [{ id: HERO, outcome: 'hit', amount: 9 }] });
  });

  it('marks the map an undo sends, so that the points given back are not shown as healing', async () => {
    rolls = [12, 6];
    const changed = waitForEvent<{ undone?: boolean }>(player, 'map.changed');
    await ask(player, 'combat.attack', { attackerId: HERO, targetId: OGRE, action: 0 });
    expect(await changed).not.toHaveProperty('undone');
    const undone = waitForEvent<{ undone?: boolean }>(player, 'map.changed');
    expect((await ask(dm, 'combat.undo', {})).ok).toBe(true);
    expect((await undone).undone).toBe(true);
  });
});
