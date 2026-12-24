/**
 * A Long Rest for stat-block creatures over the socket: `combat.rest` with
 * `kind: 'long'` and a `tokenId`, or `allTokens: true` for every token with
 * no character sheet on the map. Hit Points come back, the uses a day kept
 * in `metadata.dailyUses` are cleared, Recharge and Legendary marks go, and
 * `combat.undo` puts it all back. The DM only.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { findMonster } from '../../rules/dnd/monsters';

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
const MAGE = randomUUID();
const OGRE = randomUUID();
const PROTECTIVE = 'Protective Magic (3/Day)';

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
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
const freshTokens = () => [
  token(HERO, 'Hero', 1, { controlledBy: playerId, characterId: heroCharacterId, type: 'player', hp: { current: 5, max: 20, temp: 0 } }),
  token(MAGE, 'Mage', 2, {
    type: 'npc',
    hp: { current: 30, max: 81, temp: 4 },
    statBlock: findMonster('Mage')!.statBlock,
    metadata: { dailyUses: { [PROTECTIVE]: 2, Fireball: 1 }, note: 'kept' },
  }),
  token(OGRE, 'Ogre', 3, { type: 'npc', hp: { current: 10, max: 68, temp: 0 }, statBlock: findMonster('Ogre')!.statBlock }),
];

beforeAll(async () => {
  dmId = (await prisma.user.create({ data: { email: `tlr-dm-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'DM' } })).id;
  playerId = (
    await prisma.user.create({ data: { email: `tlr-player-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: 'Player' } })
  ).id;
  campaignId = (
    await prisma.campaign.create({ data: { name: `Token Long Rest ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })
  ).id;
  heroCharacterId = (
    await prisma.character.create({
      data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson({ hp: { current: 5, maximum: 20, temporary: 0 } }) },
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
        name: 'Camp',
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
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  server = await createWsTestServer();
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()) } });
  dm = await server.connectAndAuth(await server.loginAs(dmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});
afterEach(() => {
  dm.disconnect();
  player.disconnect();
});

afterAll(async () => {
  await server.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, playerId] } } });
  await prisma.$disconnect();
});

type Stored = { id: string; hp: { current: number; max: number; temp: number }; metadata?: Record<string, unknown> };
const stored = async (id: string) => {
  const map = await prisma.map.findUnique({ where: { id: mapId } });
  return (map!.tokens as unknown as Stored[]).find((t) => t.id === id)!;
};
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

describe('combat.rest for tokens', () => {
  it('gives one stat-block token a Long Rest: Hit Points, uses a day and its Recharge marks', async () => {
    setState(campaignId, {
      active: true,
      round: 1,
      currentTokenId: HERO,
      combatants: [entry(HERO, 'Hero', 18), entry(MAGE, 'Mage', 12), entry(OGRE, 'Ogre', 8)],
      marks: [
        { kind: 'recharge', attackerId: MAGE, targetId: MAGE, action: 'Lightning', turnEndsLeft: 1 },
        { kind: 'recharge', attackerId: OGRE, targetId: OGRE, action: 'Smash', turnEndsLeft: 1 },
      ],
    });
    const rest = await ask(dm, 'combat.rest', { kind: 'long', tokenId: MAGE });
    expect(rest).toEqual({ ok: true, summary: `Mage finishes a Long Rest: 51 Hit Points, its uses of Fireball, ${PROTECTIVE}` });
    const mage = await stored(MAGE);
    expect(mage.hp).toEqual({ current: 81, max: 81, temp: 0 });
    expect(mage.metadata).toEqual({ note: 'kept' });
    expect(getState(campaignId).marks.map((mark) => mark.attackerId)).toEqual([OGRE]);
    expect((await stored(OGRE)).hp.current).toBe(10);
  });

  it('rests every token with no character sheet on the map, and combat.undo puts it back', async () => {
    const rest = await ask(dm, 'combat.rest', { kind: 'long', allTokens: true });
    expect(rest.ok).toBe(true);
    expect(rest.summary).toBe(
      `The creatures on the map finish a Long Rest: Mage (51 Hit Points, its uses of Fireball, ${PROTECTIVE}); Ogre (58 Hit Points)`
    );
    expect((await stored(OGRE)).hp.current).toBe(68);
    expect((await stored(HERO)).hp.current).toBe(5);
    const undone = await ask(dm, 'combat.undo', {});
    expect(undone.ok).toBe(true);
    const mage = await stored(MAGE);
    expect(mage.hp).toEqual({ current: 30, max: 81, temp: 4 });
    expect(mage.metadata).toEqual({ dailyUses: { [PROTECTIVE]: 2, Fireball: 1 }, note: 'kept' });
    expect((await stored(OGRE)).hp.current).toBe(10);
  });

  it('leaves the dead out when every creature rests, and rests one the DM names', async () => {
    const tokens = freshTokens().map((t) => (t.id === OGRE ? { ...t, hp: { current: 0, max: 68, temp: 0 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    expect((await ask(dm, 'combat.rest', { kind: 'long', allTokens: true })).summary).not.toContain('Ogre');
    expect((await stored(OGRE)).hp.current).toBe(0);
    expect((await ask(dm, 'combat.rest', { kind: 'long', tokenId: OGRE })).ok).toBe(true);
    expect((await stored(OGRE)).hp.current).toBe(68);
  });

  it('is the DM’s, and refuses a token with a character sheet', async () => {
    expect((await ask(player, 'combat.rest', { kind: 'long', tokenId: MAGE })).error).toBe('A Long Rest is the DM’s to give');
    expect((await ask(dm, 'combat.rest', { kind: 'long', tokenId: HERO })).error).toBe('Hero has a character sheet: give its character the Long Rest');
    expect((await ask(dm, 'combat.rest', { kind: 'short', tokenId: MAGE })).error).toBe('A token without a character takes only a Long Rest');
    expect((await ask(dm, 'combat.rest', { kind: 'long', tokenId: MAGE, characterId: heroCharacterId })).error).toBe(
      'A rest names one character, one token, or all the creatures on the map'
    );
    expect((await stored(MAGE)).hp.current).toBe(30);
  });
});
