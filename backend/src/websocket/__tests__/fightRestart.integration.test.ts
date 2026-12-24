/**
 * A fight goes on after the server is restarted: told to stop, or killed.
 *
 * Each "server" here is a full second copy of the backend's modules
 * (jest.resetModules), so nothing passes from one to the next but the
 * database, as between two processes.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import type { CombatantEntry, CombatState } from '../initiativeState';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
const HERO = randomUUID();
const ALLY = randomUUID();
const BANDIT = randomUUID();
const GOBLIN = randomUUID();
const DEVIL = randomUUID();
const SPY = randomUUID();
let dmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroId: string;

interface Answer {
  ok: boolean;
  error?: string;
  summary?: string;
  actions?: Array<{ index: number; name: string; legendary?: { max: number; used: number } }>;
}
interface Prompt {
  promptId: string;
  text: string;
  options: string[];
}

let rolls: number[] = [];

/** One run of the server, with the DM's and the player's pages open. */
async function boot() {
  jest.resetModules();
  // The development client kept across hot reloads (config/database.ts), which a new process has not.
  delete (globalThis as { prisma?: unknown }).prisma;
  const load = <T extends object>(path: string): T => jest.requireActual<T>(path);
  const db = load<typeof import('../../config/database')>('../../config/database');
  const state = load<typeof import('../initiativeState')>('../initiativeState');
  const store = load<typeof import('../fightStore')>('../fightStore');
  const restore = load<typeof import('../fightRestore')>('../fightRestore');
  const { passingTurns } = load<typeof import('../turnHooks')>('../turnHooks');
  const d20 = load<typeof import('../../rules/dnd/d20')>('../../rules/dnd/d20');
  const harness = load<typeof import('../../__tests__/helpers/websocket-test-server')>('../../__tests__/helpers/websocket-test-server');
  jest.spyOn(d20, 'rollDie').mockImplementation((sides: number) => rolls.shift() ?? Math.ceil(sides / 2));
  restore.keepFights();
  const server = await harness.createWsTestServer();
  const join = async (userId: string) => {
    const client = await server.connectClient(await server.loginAs(userId));
    const heard = { errors: [] as string[], prompts: [] as Prompt[], states: [] as CombatState[] };
    client.on('error', (e: { message: string }) => heard.errors.push(e.message));
    client.on('combat.prompt', (e: Prompt) => heard.prompts.push(e));
    client.on('initiative.state', (e: CombatState) => heard.states.push(e));
    await new Promise<void>((resolve) => {
      client.once('authenticated', () => resolve());
      client.emit('authenticate', { campaignId });
    });
    return Object.assign(client, { heard });
  };
  const player = await join(playerId);
  const dm = await join(dmId);
  await wait(60);
  const end = async () => {
    await server.close();
    store.keepFightsIn(null);
    // Nothing of a process that has ended reaches the database.
    await db.prisma.$disconnect();
    for (const method of ['$transaction', '$queryRaw', '$connect'] as const) {
      jest.spyOn(db.prisma, method as never).mockRejectedValue(new Error('This server has ended') as never);
    }
  };
  return {
    dm,
    player,
    join,
    state,
    /** Whether a turn is still passing, its hooks under way. */
    passing: () => passingTurns.has(campaignId),
    get: () => state.getState(campaignId),
    /** SIGTERM: the shutdown's steps (utils/shutdown.ts). */
    stop: async () => {
      await restore.fightsAtShutdown.settle();
      await restore.fightsAtShutdown.save();
      await end();
    },
    /** SIGKILL: nothing more is written than what was on its way. */
    kill: async () => {
      await wait(120);
      await store.fightWritesSettled();
      await wait(60);
      await store.fightWritesSettled();
      await end();
    },
  };
}
type Running = Awaited<ReturnType<typeof boot>>;
let now: Running;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what: () => boolean) => {
  for (let i = 0; i < 100 && !what(); i += 1) await wait(20);
  if (!what()) throw new Error(`Never came: ${what.toString()}`);
};
const ask = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Answer>((resolve) => socket.emit(event, payload, resolve));
const next = async (data?: unknown) => {
  const prompts = () => now.dm.heard.prompts.length + now.player.heard.prompts.length;
  const asked = prompts();
  if (data) now.dm.emit('initiative.next', data);
  else now.dm.emit('initiative.next');
  await wait(350);
  // On a busy machine it takes longer. One that waits on a prompt goes on once the test answers it.
  await until(() => !now.passing() || prompts() > asked);
  // An answer comes after all that was sent before it, so both have heard of the turn.
  await Promise.all([now.dm, now.player].map((client) => ask(client, 'combat.actions', { tokenId: HERO })));
};
const actionIndex = async (socket: ClientSocket, tokenId: string, name: string) => {
  const found = (await ask(socket, 'combat.actions', { tokenId })).actions?.find((action) => action.name === name);
  if (!found) throw new Error(`${name} is not listed`);
  return found.index;
};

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
  type: 'npc',
  ...extra,
});
const block = {
  ac: 12,
  creatureType: 'Medium Humanoid',
  abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
  actions: [{ name: 'Scimitar', description: 'Melee Attack Roll: +3, reach 5 ft. Hit: 4 (1d6 + 1) Slashing damage.' }],
};
const devilBlock = {
  ...block,
  legendaryActions: [{ name: 'Lash', description: 'The devil makes one Scimitar attack.' }],
  notes: 'Legendary Actions: Legendary Action Uses: 2. Immediately after another creature’s turn, the devil can expend a use.',
};
const freshTokens = () => [
  token(HERO, 'Hero', 5, 5, { controlledBy: playerId, characterId: heroId, type: 'player' }),
  token(ALLY, 'Ally', 4, 5, { hp: { current: 40, max: 40, temp: 0 }, statBlock: block, disposition: 'friendly' }),
  token(BANDIT, 'Bandit', 6, 5, { hp: { current: 60, max: 60, temp: 0 }, statBlock: block }),
  token(GOBLIN, 'Goblin', 12, 5, { hp: { current: 50, max: 50, temp: 0 }, statBlock: block }),
  token(DEVIL, 'Devil', 5, 6, { hp: { current: 80, max: 80, temp: 0 }, statBlock: devilBlock }),
  token(SPY, 'Secret Spy', 5, 4, { hp: { current: 20, max: 20, temp: 0 }, statBlock: block, visible: false }),
];
const save = (bonus: number) => ({ bonus });
const baseSheet = () => ({
  hp: { current: 40, maximum: 40, temporary: 0 },
  armorClass: 12,
  savingThrows: { strength: save(0), dexterity: save(1), constitution: save(2), intelligence: save(0), wisdom: save(5), charisma: save(1) },
  proficiencyBonus: 3,
  stats: { strength: { score: 16, modifier: 3 }, dexterity: { score: 16, modifier: 3 }, wisdom: { score: 18, modifier: 4 } },
});
const casterSheet = () => ({
  ...baseSheet(),
  spellcasting: {
    spellAttackBonus: 7,
    spellSaveDC: 15,
    cantrips: [],
    spells: ['Bless', 'Spirit Guardians'].map((name) => ({ name, level: name === 'Bless' ? 1 : 3, prepared: true })),
    slots: { '1': { total: 4, expended: 0 }, '3': { total: 3, expended: 0 } },
  },
});
const rogueSheet = () => ({ ...baseSheet(), class: 'Rogue', level: 5, featuresAndTraits: [{ name: 'Uncanny Dodge', description: '' }] });
const monkSheet = () => ({
  ...baseSheet(),
  class: 'Monk',
  level: 5,
  featuresAndTraits: ['Stunning Strike (Monk 5)', 'Extra Attack'].map((name) => ({ name, description: '' })),
  attacks: [{ name: 'Quarterstaff', attackBonus: 6, damageRoll: '1d8+3', damageType: 'bludgeoning' }],
});

const setSheet = (sheet: unknown) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet) } });
const sheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number }; featureUses?: Record<string, number> };
const hpOf = async (id: string) =>
  ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; hp?: { current: number } }>).find((t) => t.id === id)?.hp?.current;
const setHp = async (id: string, current: number) => {
  const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({
    where: { id: mapId },
    data: { tokens: toJson((tokens as Array<{ id: string; hp?: object }>).map((t) => (t.id === id ? { ...t, hp: { ...t.hp, current } } : t))) },
  });
};
const row = () => prisma.campaignFight.findUnique({ where: { campaignId } });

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
const fight = (over: Partial<CombatState> = {}) =>
  now.state.setState(campaignId, {
    active: true,
    round: 1,
    currentTokenId: HERO,
    combatants: [entry(HERO, 'Hero', 20), entry(BANDIT, 'Bandit', 15), entry(ALLY, 'Ally', 12), entry(GOBLIN, 'Goblin', 10)],
    turn: { movementSpent: 0, dashes: 0, action: null, bonusAction: false, attacks: 0 },
    ...over,
  });
const systemLines = async () => (await prisma.message.findMany({ where: { campaignId, type: 'SYSTEM' } })).map((m) => m.content).join('\n');

beforeAll(async () => {
  const user = (who: string) => prisma.user.create({ data: { email: `restart-${who}-${runId}@test.cozyvtt.local`, passwordHash: 'x', displayName: who } });
  dmId = (await user('dm')).id;
  playerId = (await user('player')).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Restart ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } })).id;
  heroId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'DND_5E', data: toJson(casterSheet()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: dmId, campaignId, role: 'DM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] },
    ],
  });
  mapId = (
    await prisma.map.create({
      data: {
        campaignId,
        name: 'Restart',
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
});

beforeEach(async () => {
  await prisma.campaignFight.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(freshTokens()) } });
  await setSheet(casterSheet());
  rolls = [];
  now = await boot();
});
afterEach(async () => {
  await now.kill();
});

afterAll(async () => {
  // For the disconnect after the file (jest.afterEnv.ts).
  (globalThis as { prisma?: unknown }).prisma = prisma;
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [dmId, playerId] } } });
});

describe.each(['stop', 'kill'] as const)('after a %s', (how) => {
  const restart = async () => {
    await now[how]();
    now = await boot();
  };

  it('keeps the turn, a buff and the concentration that holds it, which a later hit still ends', async () => {
    fight();
    const cast = await ask(now.player, 'combat.heal', { casterId: HERO, targetIds: [HERO, ALLY], action: await actionIndex(now.player, HERO, 'Bless') });
    expect(cast).toMatchObject({ ok: true });
    now.player.emit('turn.update', { movementSpent: 15 });
    await wait(80);
    const before = structuredClone(now.get());
    await restart();
    expect(now.get()).toEqual(before);
    expect(now.get()).toMatchObject({ currentTokenId: HERO, turn: { movementSpent: 15, action: 'Magic', slotCasts: [HERO] } });
    expect(await ask(now.player, 'combat.heal', { casterId: HERO, targetIds: [HERO], action: await actionIndex(now.player, HERO, 'Bless') })).toMatchObject({ ok: false, error: expect.stringContaining('only one a turn') });
    // Bless still counts, in the concentration save after a hit.
    await next();
    rolls = [15, 4, 2, 1];
    const hit = await ask(now.dm, 'combat.attack', { attackerId: BANDIT, targetId: HERO, action: 0 });
    expect(hit.summary).toMatch(/Hero loses concentration on Bless \(.*Bless \+2\)/);
    expect(now.get().marks).toEqual([]);
  });

  it('keeps a zone, and who has saved against it this turn', async () => {
    fight();
    const cast = await ask(now.player, 'combat.save', {
      sourceId: HERO,
      targetIds: [],
      action: await actionIndex(now.player, HERO, 'Spirit Guardians'),
      zone: { spared: [ALLY] },
    });
    expect(cast.ok).toBe(true);
    // The goblin walks in and saves (3d8, then 2 + 0 fails).
    rolls = [4, 4, 4, 2];
    now.dm.emit('token.move.end', { tokenId: GOBLIN, mapId, x: 7, y: 5 });
    await wait(500);
    expect(await hpOf(GOBLIN)).toBe(38);
    await restart();
    expect(now.get().zones).toEqual([expect.objectContaining({ spell: 'Spirit Guardians', spared: [ALLY] })]);
    // Out and in again on the same turn: no second save.
    for (const x of [14, 7]) {
      now.dm.emit('token.move.end', { tokenId: GOBLIN, mapId, x, y: 5 });
      await wait(500);
    }
    expect(await hpOf(GOBLIN)).toBe(38);
    // The bandit's own turn ends in it.
    await next();
    rolls = [4, 4, 4, 3];
    await next();
    expect(await hpOf(BANDIT)).toBe(48);
  });

  it('keeps the Legendary Action uses spent, back at the creature’s own turn', async () => {
    fight({ combatants: [entry(HERO, 'Hero', 20), entry(BANDIT, 'Bandit', 15), entry(DEVIL, 'Devil', 10)] });
    const lash = async () => ask(now.dm, 'combat.attack', { attackerId: DEVIL, targetId: HERO, action: 0, legendary: 1 });
    expect((await lash()).summary).toContain('Legendary Action: Lash');
    await restart();
    expect((await lash()).ok).toBe(true);
    expect((await lash()).error).toBe('Devil has no Legendary Action uses left this round');
    await next();
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: DEVIL, marks: [] });
  });

  it('shows a player nothing the DM keeps hidden', async () => {
    fight({
      combatants: [entry(HERO, 'Hero', 20), entry(SPY, 'Secret Spy', 15)],
      skipped: [SPY],
    });
    await restart();
    now.player.emit('initiative.request_state');
    now.dm.emit('initiative.request_state');
    await wait(200);
    now.state.setState(campaignId, now.get());
    await next();
    const heard = JSON.stringify(now.player.heard);
    expect(heard).not.toContain('Secret Spy');
    expect(heard).not.toContain(SPY);
    expect(heard).not.toContain('skipped');
    expect(JSON.stringify(now.dm.heard)).toContain('Secret Spy');
  });
});

describe('a question waiting as the server stops', () => {
  const swing = (options?: { rolls?: number[] }) => {
    rolls = options?.rolls ?? [15, 4];
    return ask(now.dm, 'combat.attack', { attackerId: BANDIT, targetId: HERO, action: 0 });
  };

  it('is declined on a stop: the roll goes on without it, nobody pays, and the table is told', async () => {
    await setSheet(rogueSheet());
    fight({ currentTokenId: BANDIT });
    const answer = swing();
    await until(() => now.player.heard.prompts.length === 1);
    await now.stop();
    expect((await answer).ok).toBe(true);
    expect(await systemLines()).toContain('counts as declined');
    expect((await sheet()).hp.current).toBe(35);
    now = await boot();
    expect(now.get()).toMatchObject({ currentTokenId: BANDIT, reactionsSpent: [], turn: { action: 'Attack' } });
    expect(now.dm.heard.errors).toEqual([]);
    expect(now.player.heard.prompts).toEqual([]);
  });

  it('takes no new action while it stops', async () => {
    await setSheet(rogueSheet());
    fight({ currentTokenId: BANDIT });
    const answer = swing();
    await until(() => now.player.heard.prompts.length === 1);
    const stopped = now.stop();
    // Sent before the sockets close, heard after the server was told to stop.
    const second = ask(now.dm, 'combat.attack', { attackerId: BANDIT, targetId: ALLY, action: 0 });
    expect((await second).error).toBe('The server is restarting. Try again in a moment.');
    await answer;
    await stopped;
    now = await boot();
  });

  it('before the roll stands, a kill leaves the action undone and unspent, and says so', async () => {
    await setSheet(rogueSheet());
    fight({ currentTokenId: BANDIT });
    void swing();
    await until(() => now.player.heard.prompts.length === 1);
    await now.kill();
    now = await boot();
    expect((await sheet()).hp.current).toBe(40);
    expect(now.get()).toMatchObject({ currentTokenId: BANDIT, reactionsSpent: [], turn: { action: null } });
    expect(await systemLines()).toBe('The server restarted while a choice was waiting for an answer: the action it was about was not carried out and is not spent: take it again.');
    expect(now.dm.heard.errors.join()).toContain('Hero was being asked:');
    expect(now.player.heard.errors).toEqual([]);
    // Taken again, answered this time.
    const answer = swing();
    await until(() => now.player.heard.prompts.length === 1);
    expect((await ask(now.player, 'combat.react', { promptId: now.player.heard.prompts[0].promptId, choice: 'Uncanny Dodge' })).ok).toBe(true);
    expect((await answer).ok).toBe(true);
    expect((await sheet()).hp.current).toBe(38);
    expect(now.get().reactionsSpent).toEqual([HERO]);
    // Told once.
    const again = await now.join(dmId);
    await wait(60);
    expect(again.heard.errors).toEqual([]);
  });

  it('after the damage is in, a kill leaves the hit standing with its attack spent', async () => {
    await setSheet(monkSheet());
    fight();
    rolls = [15, 4];
    void ask(now.player, 'combat.attack', { attackerId: HERO, targetId: BANDIT, action: await actionIndex(now.player, HERO, 'Quarterstaff') });
    await until(() => now.player.heard.prompts.length === 1);
    expect(now.player.heard.prompts[0].options).toEqual(['Stunning Strike']);
    await now.kill();
    now = await boot();
    expect(await hpOf(BANDIT)).toBe(53);
    expect(now.get()).toMatchObject({ currentTokenId: HERO, turn: { action: 'Attack', attacks: 1 } });
    expect((await sheet()).featureUses).toBeUndefined();
    expect(await systemLines()).toContain('the roll before it stands without it');
  });

  it('gives a page that comes back the questions still open', async () => {
    await setSheet(rogueSheet());
    fight({ currentTokenId: BANDIT });
    const answer = swing();
    await until(() => now.player.heard.prompts.length === 1);
    const back = await now.join(playerId);
    await until(() => back.heard.prompts.length === 1);
    expect(back.heard.prompts[0]).toMatchObject({ promptId: now.player.heard.prompts[0].promptId, options: ['Uncanny Dodge'] });
    await ask(back, 'combat.react', { promptId: back.heard.prompts[0].promptId, choice: null });
    expect((await answer).ok).toBe(true);
  });
});

describe('a kept fight', () => {
  it('that cannot be read is dropped, with a word to the table, and a new one starts', async () => {
    await now.kill();
    await prisma.campaignFight.create({ data: { campaignId, version: 1, state: { combat: { round: 'three' } } } });
    now = await boot();
    expect(now.get().combatants).toEqual([]);
    expect(now.dm.heard.errors.join()).toContain('could not read the fight');
    expect(await systemLines()).toContain('could not read the fight');
    expect(await row()).toBeNull();
    fight();
    await wait(100);
    expect(await row()).toMatchObject({ version: 1 });
  });

  it('goes with the fight, and with the campaign', async () => {
    fight();
    await wait(100);
    expect(await row()).not.toBeNull();
    now.dm.emit('initiative.end');
    await wait(200);
    expect(await row()).toBeNull();

    const other = await prisma.campaign.create({ data: { name: `Restart other ${runId}`, ownerId: dmId, vibeSettings: {}, gameSystem: 'DND_5E' } });
    now.state.setState(other.id, { active: true, round: 1, currentTokenId: HERO, combatants: [entry(HERO, 'Hero', 1)] });
    await wait(100);
    expect(await prisma.campaignFight.count({ where: { campaignId: other.id } })).toBe(1);
    await prisma.campaign.delete({ where: { id: other.id } });
    now.state.setState(other.id, { active: true, round: 2, currentTokenId: HERO, combatants: [entry(HERO, 'Hero', 1)] });
    await wait(100);
    expect(await prisma.campaignFight.count({ where: { campaignId: other.id } })).toBe(0);
  });

  it('leaves out a combatant whose token is gone, and follows one moved to another map', async () => {
    fight({ currentTokenId: BANDIT });
    await now.stop();
    const tokens = freshTokens();
    const cellar = await prisma.map.create({
      data: { campaignId, name: 'Cellar', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson(tokens.filter((t) => t.id === GOBLIN)) },
    });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.filter((t) => t.id !== GOBLIN && t.id !== BANDIT)) } });
    now = await boot();
    expect(now.get().combatants.map((c) => [c.name, c.mapId])).toEqual([['Hero', mapId], ['Ally', mapId], ['Goblin', cellar.id]]);
    expect(now.get().currentTokenId).toBe(ALLY);
    await prisma.map.delete({ where: { id: cellar.id } });
  });
});

describe('a kill while the turn passes', () => {
  /** The server killed with a turn half passed: what is kept, with how far it was. */
  const killedPassing = async (over: Partial<CombatState>, passing: Record<string, unknown>) => {
    fight(over);
    await now.stop();
    const kept = (await row())!;
    await prisma.campaignFight.update({ where: { campaignId }, data: { state: toJson({ ...(kept.state as object), passing }) } });
    now = await boot();
    await wait(300);
  };

  it('has the rest of the turn’s start once the DM is back', async () => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson((tokens as Array<{ id: string }>).map((t) => (t.id === ALLY ? { ...t, conditions: ['Stunned'] } : t))) },
    });
    await killedPassing({ currentTokenId: BANDIT }, { phase: 'start', tokenId: BANDIT, round: 1, done: 0, ended: [{ tokenId: ALLY, condition: 'Stunned' }] });
    const after = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; conditions: string[] }>;
    expect(after.find((t) => t.id === ALLY)?.conditions).toEqual([]);
    expect(now.get()).toMatchObject({ currentTokenId: BANDIT, round: 1 });
    await wait(60);
    expect((await row())?.state).not.toHaveProperty('passing');
  });

  it('ends the turn from where it was on the next Next, and nothing twice', async () => {
    const zone = {
      id: randomUUID(), spell: 'Spirit Guardians', casterId: HERO, mapId, shape: 'emanation' as const, sizeFeet: 15, center: null,
      save: { ability: 'wis', dc: 15 }, slotLevel: 3, spared: [], concentration: false,
    };
    // Every hook of the end had run, the zone's save among them.
    await killedPassing({ currentTokenId: BANDIT, zones: [zone] }, { phase: 'end', tokenId: BANDIT, round: 1, done: 99, ended: [] });
    expect(now.get().currentTokenId).toBe(BANDIT);
    await next();
    expect(now.get().currentTokenId).toBe(ALLY);
    expect(await hpOf(BANDIT)).toBe(60);
    // The ally's own turn ends in it as any does.
    rolls = [4, 4, 4, 3];
    await next();
    expect(await hpOf(ALLY)).toBe(28);
  });
});

describe('the turn of a dead monster', () => {
  it('is passed over, what it had made last ends as it would have, and the DM can go back to it', async () => {
    fight({
      marks: [
        { kind: 'slow', attackerId: BANDIT, targetId: HERO, turnEndsLeft: 1 },
        { kind: 'vex', attackerId: BANDIT, targetId: HERO, turnEndsLeft: 1 },
        { kind: 'vex', attackerId: BANDIT, targetId: ALLY, turnEndsLeft: 2 },
      ],
    });
    await setHp(BANDIT, 0);
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: ALLY, round: 1, skipped: [BANDIT] });
    expect(now.get().marks).toEqual([{ kind: 'vex', attackerId: BANDIT, targetId: ALLY, turnEndsLeft: 1 }]);
    expect(now.dm.heard.states.at(-1)?.skipped).toEqual([BANDIT]);
    expect(now.player.heard.states.at(-1)?.skipped).toBeUndefined();

    // Back to it in the middle of the ally's turn, also over a restart; then the ally's turn goes on as it was.
    now.state.setState(campaignId, { ...now.get(), turn: { ...now.get().turn!, action: 'Attack', attacks: 1 } });
    now.player.emit('initiative.next', { backTo: BANDIT });
    await wait(100);
    expect(now.player.heard.errors).toEqual(['Only the DM can advance the turn']);
    await next({ backTo: BANDIT });
    expect(now.get()).toMatchObject({ currentTokenId: BANDIT, turn: { action: null } });
    await now.kill();
    now = await boot();
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: ALLY, round: 1, turn: { action: 'Attack', attacks: 1 } });
    await next({ backTo: BANDIT });
    await until(() => now.dm.heard.errors.length > 0);
    expect(now.dm.heard.errors).toEqual(['That creature was not just skipped']);
  });

  it('is not passed over for a character at 0 Hit Points, who rolls death saves', async () => {
    await setSheet({ ...casterSheet(), hp: { current: 0, maximum: 40, temporary: 0 } });
    fight({ currentTokenId: GOBLIN });
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: HERO, round: 2 });
  });

  it('is passed over for a dead character too, whom the DM can go back to', async () => {
    await setSheet({ ...casterSheet(), hp: { current: 0, maximum: 40, temporary: 0 }, deathSaves: { successes: 1, failures: 3 } });
    fight({ currentTokenId: GOBLIN });
    await next();
    expect(now.get().currentTokenId).not.toBe(HERO);
    expect(now.get()).toMatchObject({ round: 2, skipped: [HERO] });
    await next({ backTo: HERO });
    expect(now.get().currentTokenId).toBe(HERO);
  });

  it('counts rounds over the end of the order, and gives a living legendary creature its uses back', async () => {
    fight({
      currentTokenId: ALLY,
      combatants: [entry(BANDIT, 'Bandit', 25), entry(DEVIL, 'Devil', 20), entry(ALLY, 'Ally', 12), entry(GOBLIN, 'Goblin', 10)],
      marks: [{ kind: 'legendary', attackerId: DEVIL, targetId: DEVIL, turnEndsLeft: 1, amount: 2 }],
    });
    await setHp(GOBLIN, 0);
    await setHp(BANDIT, 0);
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: DEVIL, round: 2, marks: [], skipped: [GOBLIN, BANDIT] });
    // The goblin's was the last turn of the round before.
    await next({ backTo: GOBLIN });
    expect(now.get()).toMatchObject({ currentTokenId: GOBLIN, round: 1 });
    await next();
    expect(now.get()).toMatchObject({ currentTokenId: DEVIL, round: 2 });
  });

  it('is had with nobody left alive in the order, and the first living creature starts a fight', async () => {
    const both = [entry(BANDIT, 'Bandit', 15), entry(GOBLIN, 'Goblin', 10)];
    fight({ currentTokenId: BANDIT, combatants: both });
    await setHp(BANDIT, 0);
    await setHp(GOBLIN, 0);
    await next();
    expect(now.get().currentTokenId).toBe(GOBLIN);
    await setHp(GOBLIN, 5);
    fight({ active: false, round: 0, currentTokenId: null, turn: null, combatants: both });
    now.dm.emit('initiative.start');
    await wait(200);
    expect(now.get().currentTokenId).toBe(GOBLIN);
  });
});
