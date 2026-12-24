// ============================================
// Adventures: what the DM prepares, and the scene the table is in
//
// A scene is a prepared map of the campaign with what the DM needs there. Its
// monsters are the tokens on that map, and a hidden one is a hidden token, so
// nothing about them is stored twice. Going to a scene makes its map current
// and brings the party's tokens along; the map keeps everything else, which is
// why a scene the table comes back to is as it was left.
//
// Players are only ever sent `tableView`: the text being read aloud, the open
// objectives, and the characters they can take. Whether a scene exists that
// they have not reached is not theirs to know.
// ============================================

import { randomUUID } from 'crypto';
import { Prisma, type Adventure, type Map as MapRecord } from '@prisma/client';
import { prisma } from '../config/database';
import { jsonOrNull, readJsonArray, readJsonObject, readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked } from '../utils/mapTokens';
import { readTileHeights } from '../utils/tileHeights';
import { readCharacterRules } from '../utils/characterRules';
import { keenSightFeet } from '../rules/dnd/senses';
import { darkvisionFeet, sheetSpeed } from '../rules/dnd/species';
import { devilsSightFeet } from '../rules/dnd/warlock';
import { readFigure } from './figures';
import { broadcastMapData, type Token } from '../websocket/shared';
import { campaignSockets, getSocketInstance } from '../websocket/utils';
import { clearState, getState, setState, sortCombatants, type CombatantEntry } from '../websocket/initiativeState';
import { ensureFight } from '../websocket/fightStore';
import { resendInitiative } from '../websocket/handlers/initiative';
import { isPartyToken, parseAdventureText, readAdventureFile, writeAdventureFile, type ReadAdventure } from '../adventures/adventureFile';
import { placeParty } from '../adventures/partyPlacement';
import { MAP_LIMITS, tooManyTokensMessage } from '../validators/maps';
import { ADVENTURE_LIMITS, type AdventureFile, type ReadyCharacter, type Scene, type SceneEdit } from '../validators/adventures';
import logger from '../utils/logger';

type Tx = Prisma.TransactionClient;

/** What a request is refused with. */
export class AdventureRefusal extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    message: string,
    readonly code?: string
  ) {
    super(message);
  }
}
const notFound = (what: string) => new AdventureRefusal(404, 'Not Found', `${what} not found`);
const invalid = (message: string) => new AdventureRefusal(400, 'Validation Error', message);

export const scenesOf = (adventure: Pick<Adventure, 'scenes'>): Scene[] => readJsonArray(adventure.scenes) as Scene[];
export const readyOf = (adventure: Pick<Adventure, 'characters'>): ReadyCharacter[] => readJsonArray(adventure.characters) as unknown as ReadyCharacter[];
const partyMarks = (adventure: Pick<Adventure, 'party'>) => (readJsonObject(adventure.party) ?? {}) as Record<string, boolean>;

// ── What each side sees ─────────────────────────────────────────────────────

/** A ready character as the players see it. */
export interface OfferedCharacter {
  adventureId: string;
  index: number;
  name: string;
  about: string;
  species: string;
  background: string;
  classes: string[];
  level: number;
  figure: ReadyCharacter['figure'];
}

export interface TableView {
  /** The text the DM is reading aloud, or null. */
  text: string | null;
  objectives: Array<{ id: string; text: string; done: boolean }>;
  characters: OfferedCharacter[];
}

/** The characters of the campaign the ready ones were made into, for the ones still there. */
async function takenIn(campaignId: string, adventures: Array<Pick<Adventure, 'characters'>>): Promise<Set<string>> {
  const ids = adventures.flatMap((adventure) => readyOf(adventure).flatMap((c) => (c.takenAs ? [c.takenAs] : [])));
  if (ids.length === 0) return new Set();
  const there = await prisma.character.findMany({ where: { id: { in: ids }, campaignId }, select: { id: true } });
  return new Set(there.map((c) => c.id));
}

/** Everything a player is told of the campaign's adventures. Nothing else of them ever leaves for a player. */
export async function tableView(campaignId: string): Promise<TableView> {
  const [adventures, campaign] = await Promise.all([
    prisma.adventure.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } }),
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true, characterRules: true } }),
  ]);
  const playing = adventures.find((adventure) => adventure.currentSceneId !== null);
  const scene = playing && scenesOf(playing).find((s) => s.id === playing.currentSceneId);
  const taken = await takenIn(campaignId, adventures);
  const gestalt = readCharacterRules(campaign?.characterRules).gestalt;
  return {
    text: scene && playing.textShown && scene.readAloud.trim() ? scene.readAloud : null,
    objectives: (scene?.objectives ?? []).filter((o) => !o.secret).map(({ id, text, done }) => ({ id, text, done })),
    characters:
      campaign?.gameSystem === 'DND_5E'
        ? adventures.flatMap((adventure) =>
            readyOf(adventure).flatMap((ready, index) => {
              if (ready.takenAs && taken.has(ready.takenAs)) return [];
              const built = gestalt ? ready.gestalt : ready.single;
              return [
                {
                  adventureId: adventure.id,
                  index,
                  name: built.name,
                  about: ready.about,
                  species: built.species,
                  background: built.background,
                  classes: built.classes,
                  level: built.level,
                  figure: ready.figure ?? null,
                },
              ];
            })
          )
        : [],
  };
}

export interface PartyMember {
  characterId: string;
  name: string;
  ownerName: string;
  /** Whether it travels with the party. */
  travels: boolean;
}

/** The campaign's characters and whether each travels: a player's does and the DM's does not, unless the DM says otherwise. */
async function partyOf(db: Tx | typeof prisma, campaignId: string, adventure: Pick<Adventure, 'party'>) {
  const [characters, members] = await Promise.all([
    db.character.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' }, include: { user: { select: { displayName: true } } } }),
    db.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } }),
  ]);
  const roles = new Map(members.map((m) => [m.userId, m.role]));
  const marks = partyMarks(adventure);
  return characters.map((character) => ({
    character,
    role: roles.get(character.userId) ?? null,
    travels: marks[character.id] ?? roles.get(character.userId) === 'PLAYER',
  }));
}

/** A scene as the DM's panel lists it: its own fields, and what stands on its map. */
async function dmScenes(campaignId: string, scenes: Scene[]) {
  const maps = await prisma.map.findMany({
    where: { campaignId, id: { in: scenes.map((s) => s.mapId) } },
    select: { id: true, name: true, width: true, height: true, tokens: true },
  });
  return scenes.map(({ left: _left, ...scene }) => {
    const map = maps.find((m) => m.id === scene.mapId);
    return {
      ...scene,
      /** Null when the map was deleted. */
      map: map ? { id: map.id, name: map.name, width: map.width, height: map.height } : null,
      monsters: map
        ? readTokens(map.tokens)
            .filter((t) => !isPartyToken(t) && t.type !== 'object')
            .map((t) => ({ tokenId: t.id, name: t.name, visible: t.visible, disposition: t.disposition ?? null, down: t.hp ? t.hp.current <= 0 : false }))
        : [],
    };
  });
}

/** An adventure with everything the DM sees of it. */
export async function dmView(campaignId: string, adventure: Adventure) {
  const party = await partyOf(prisma, campaignId, adventure);
  const taken = await takenIn(campaignId, [adventure]);
  return {
    id: adventure.id,
    name: adventure.name,
    description: adventure.description,
    currentSceneId: adventure.currentSceneId,
    textShown: adventure.textShown,
    scenes: await dmScenes(campaignId, scenesOf(adventure)),
    party: party.map(({ character, travels }): PartyMember => ({
      characterId: character.id,
      name: character.name,
      ownerName: character.user.displayName,
      travels,
    })),
    characters: readyOf(adventure).map((ready, index) => ({ index, name: ready.single.name, about: ready.about, taken: Boolean(ready.takenAs && taken.has(ready.takenAs)) })),
  };
}

export async function listAdventures(campaignId: string) {
  const adventures = await prisma.adventure.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
  return Promise.all(adventures.map((adventure) => dmView(campaignId, adventure)));
}

// ── Changing one ────────────────────────────────────────────────────────────

/**
 * Tell the open pages after a change: the DM's that something of the
 * adventures changed, and everyone what the table is shown, when that did.
 * Players hear of nothing else, not even that the DM is editing.
 */
async function tell(campaignId: string, before: TableView): Promise<void> {
  try {
    const after = await tableView(campaignId);
    const shown = JSON.stringify(after) !== JSON.stringify(before);
    for (const socket of await campaignSockets(getSocketInstance(), campaignId)) {
      if ((socket as unknown as { role?: string }).role === 'DM') socket.emit('adventure.changed', { campaignId });
      if (shown) socket.emit('adventure.table', { campaignId, table: after });
    }
  } catch (error) {
    logger.warn('Pages not told of a change to an adventure; the change stands', { err: error, campaignId });
  }
}

export async function telling<T>(campaignId: string, change: () => Promise<T>): Promise<T> {
  const before = await tableView(campaignId);
  const done = await change();
  await tell(campaignId, before);
  return done;
}

/** Read an adventure for a change, its row held for the rest of the transaction. */
async function holdAdventure(tx: Tx, campaignId: string, id: string): Promise<Adventure> {
  await tx.$queryRaw`SELECT id FROM "Adventure" WHERE id = ${id} FOR UPDATE`;
  const adventure = await tx.adventure.findFirst({ where: { id, campaignId } });
  if (!adventure) throw notFound('Adventure');
  return adventure;
}

/** Room for another adventure, counted while the campaign's row is held. */
async function roomForAdventure(tx: Tx, campaignId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
  if ((await tx.adventure.count({ where: { campaignId } })) >= ADVENTURE_LIMITS.perCampaign) {
    throw invalid(`A campaign can have ${ADVENTURE_LIMITS.perCampaign} adventures. Delete one first.`);
  }
}

export async function createAdventure(campaignId: string, data: { name: string; description: string }): Promise<Adventure> {
  return telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      await roomForAdventure(tx, campaignId);
      return tx.adventure.create({ data: { campaignId, ...data } });
    })
  );
}

export interface AdventureEdit {
  name?: string;
  description?: string;
  order?: string[];
  party?: Record<string, boolean | null>;
  textShown?: boolean;
  characters?: unknown[];
}

export async function editAdventure(campaignId: string, id: string, edit: AdventureEdit): Promise<Adventure> {
  return telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      const adventure = await holdAdventure(tx, campaignId, id);
      const data: Prisma.AdventureUpdateInput = {};
      if (edit.name !== undefined) data.name = edit.name;
      if (edit.description !== undefined) data.description = edit.description;
      if (edit.order) {
        const scenes = scenesOf(adventure);
        const ordered = edit.order.map((sceneId) => scenes.find((s) => s.id === sceneId));
        // A list made before a scene was added or deleted would lose or repeat one.
        if (ordered.length !== scenes.length || ordered.some((s) => !s) || new Set(edit.order).size !== scenes.length) {
          throw new AdventureRefusal(409, 'Conflict', 'The scenes have changed meanwhile. Try again.');
        }
        data.scenes = toJson(ordered);
      }
      if (edit.party) {
        const marks = partyMarks(adventure);
        for (const [characterId, travels] of Object.entries(edit.party)) {
          if (travels === null) delete marks[characterId];
          else marks[characterId] = travels;
        }
        // Only the campaign's own characters are kept, so the list cannot grow past them.
        const own = await tx.character.findMany({ where: { campaignId, id: { in: Object.keys(marks) } }, select: { id: true } });
        data.party = toJson(Object.fromEntries(own.map((c) => [c.id, marks[c.id]])));
      }
      if (edit.textShown !== undefined) {
        if (edit.textShown && !adventure.currentSceneId) throw invalid('Go to a scene first; its text is what the players are shown.');
        data.textShown = edit.textShown;
      }
      if (edit.characters) data.characters = [];
      return tx.adventure.update({ where: { id }, data });
    })
  );
}

export async function deleteAdventure(campaignId: string, id: string): Promise<void> {
  await telling(campaignId, async () => {
    const { count } = await prisma.adventure.deleteMany({ where: { id, campaignId } });
    if (count === 0) throw notFound('Adventure');
  });
}

/** A copy of a map with its monsters, without the players' tokens. */
async function copyMap(tx: Tx, map: MapRecord): Promise<MapRecord> {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = map;
  const suffix = ' (copy)';
  return tx.map.create({
    data: {
      ...rest,
      name: `${map.name.slice(0, MAP_LIMITS.maxNameLength - suffix.length)}${suffix}`,
      tokens: toJson(readTokens(map.tokens).filter((t) => !isPartyToken(t)).map((t) => ({ ...t, id: randomUUID() }))),
      annotations: map.annotations ?? [],
      wallSegments: jsonOrNull(map.wallSegments),
      fogData: jsonOrNull(map.fogData),
      lights: jsonOrNull(map.lights),
      tileHeights: map.tileHeights === null ? Prisma.DbNull : toJson(map.tileHeights),
      scene: map.scene === null ? Prisma.DbNull : toJson(map.scene),
    } as Prisma.MapUncheckedCreateInput,
  });
}

/** The parts of an edit as a scene stores them, on the map it is on. */
async function settledEdit(tx: Tx, campaignId: string, edit: SceneEdit, currentMapId: string | null): Promise<Partial<Scene>> {
  const { mapId, copyMap: copy, objectives, challenges, ...plain } = edit;
  const changed: Partial<Scene> = { ...plain };
  const onMap = mapId ?? currentMapId;
  if (mapId || copy || edit.entry) {
    const map = onMap ? await tx.map.findFirst({ where: { id: onMap, campaignId } }) : null;
    if (!map) throw mapId ? notFound('Map') : invalid('This scene has no map. Choose one first.');
    if (edit.entry?.some(({ x, y }) => x >= map.width || y >= map.height)) throw invalid('An entry square is outside the map');
    changed.mapId = copy ? (await copyMap(tx, map)).id : map.id;
  }
  if (objectives) changed.objectives = objectives.map((o) => ({ ...o, id: o.id ?? randomUUID() }));
  if (challenges) changed.challenges = challenges.map((c) => ({ ...c, id: c.id ?? randomUUID() }));
  // Squares marked on one map mean nothing on another, and nor does where the party stood.
  if (changed.mapId && changed.mapId !== currentMapId) {
    changed.left = {};
    if (!edit.entry) changed.entry = [];
  }
  return changed;
}

export async function addScene(campaignId: string, id: string, edit: SceneEdit): Promise<Scene> {
  return telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      const adventure = await holdAdventure(tx, campaignId, id);
      const scenes = scenesOf(adventure);
      if (scenes.length >= ADVENTURE_LIMITS.scenes) throw invalid(`An adventure can have ${ADVENTURE_LIMITS.scenes} scenes.`);
      const scene: Scene = {
        id: randomUUID(),
        name: '',
        mapId: '',
        readAloud: '',
        notes: '',
        entry: [],
        objectives: [],
        challenges: [],
        left: {},
        ...(await settledEdit(tx, campaignId, edit, null)),
      };
      await tx.adventure.update({ where: { id }, data: { scenes: toJson([...scenes, scene]) } });
      return scene;
    })
  );
}

export async function editScene(campaignId: string, id: string, sceneId: string, edit: SceneEdit): Promise<void> {
  await telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      const adventure = await holdAdventure(tx, campaignId, id);
      const scenes = scenesOf(adventure);
      const at = scenes.findIndex((s) => s.id === sceneId);
      if (at === -1) throw notFound('Scene');
      scenes[at] = { ...scenes[at], ...(await settledEdit(tx, campaignId, edit, scenes[at].mapId)) };
      await tx.adventure.update({ where: { id }, data: { scenes: toJson(scenes) } });
    })
  );
}

export async function deleteScene(campaignId: string, id: string, sceneId: string): Promise<void> {
  await telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      const adventure = await holdAdventure(tx, campaignId, id);
      const scenes = scenesOf(adventure);
      if (!scenes.some((s) => s.id === sceneId)) throw notFound('Scene');
      await tx.adventure.update({
        where: { id },
        data: {
          scenes: toJson(scenes.filter((s) => s.id !== sceneId)),
          ...(adventure.currentSceneId === sceneId ? { currentSceneId: null, textShown: false } : {}),
        },
      });
    })
  );
}

// ── Going to a scene ────────────────────────────────────────────────────────

/** A token for a character that has none yet, as the map route makes one. */
function characterToken(
  character: { id: string; name: string; userId: string; tokenImageUrl: string | null; figure: Prisma.JsonValue; data: Prisma.JsonValue },
  controlledBy: string | null,
  feetPerSquare: number
): Token {
  const sheet = (character.data ?? {}) as Record<string, unknown>;
  const speed = sheetSpeed(sheet);
  const sees = Math.max(darkvisionFeet(sheet), devilsSightFeet(sheet), keenSightFeet(sheet));
  return {
    id: randomUUID(),
    characterId: character.id,
    name: character.name,
    imageUrl: character.tokenImageUrl ?? '',
    position: { x: 0, y: 0 },
    size: { width: 1, height: 1 },
    layer: 'token',
    visible: true,
    controlledBy,
    rotation: 0,
    conditions: [],
    metadata: speed !== null ? { tactical: { speed } } : {},
    type: 'player',
    disposition: null,
    hp: null,
    showHpBar: false,
    notes: '',
    initiative: null,
    sightRadius: Math.floor(sees / (feetPerSquare || 5)),
    displayMode: 'pog',
    figure: readFigure(character.figure),
    statBlock: null,
    creatureTemplateId: null,
    obscured: false,
  };
}

/**
 * Put the table in a scene: its map becomes the current one, the party's
 * tokens stand on its entry squares (or where they stood when it was last
 * left), and a character with no token gets one. With a fight in the tracker
 * the DM is asked first (`FIGHT_RUNNING`), since it ends.
 *
 * Going to the scene the table is in already only brings those who are missing.
 */
export async function goToScene(campaignId: string, id: string, sceneId: string, options: { showText: boolean; endFight: boolean }): Promise<void> {
  await ensureFight(campaignId);
  const adventure = await prisma.adventure.findFirst({ where: { id, campaignId } });
  if (!adventure) throw notFound('Adventure');
  const scene = scenesOf(adventure).find((s) => s.id === sceneId);
  if (!scene) throw notFound('Scene');
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const staying = adventure.currentSceneId === sceneId && campaign?.currentMapId === scene.mapId;
  const fighting = getState(campaignId).combatants.length > 0;
  if (fighting && !staying && !options.endFight) {
    throw new AdventureRefusal(409, 'Conflict', 'A fight is under way. Going to another scene ends it.', 'FIGHT_RUNNING');
  }

  await telling(campaignId, async () => {
    const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
    if (!maps.some((m) => m.id === scene.mapId)) throw invalid('The map of this scene was deleted. Choose another in the scene’s editor.');
    // Only the maps this can change: the scene's, the one on the table, and those a character's token stands on.
    const involved = maps
      .filter((m) => m.id === scene.mapId || m.id === campaign?.currentMapId || readTokens(m.tokens).some((t) => t.characterId))
      .map((m) => m.id);
    await withMapsLocked(involved, (tx) => moveTable(tx, campaignId, id, sceneId, involved, options.showText));
  });

  if (fighting && !staying) clearState(campaignId);
  const map = await prisma.map.findUnique({ where: { id: scene.mapId } });
  if (map) {
    try {
      await broadcastMapData(getSocketInstance(), campaignId, map);
    } catch (error) {
      logger.warn('Map not sent to the table; the scene is current all the same', { err: error, mapId: map.id });
    }
  }
  await resendInitiative(campaignId, { evenWhenEmpty: true });
}

async function moveTable(tx: Tx, campaignId: string, id: string, sceneId: string, mapIds: string[], showText: boolean): Promise<void> {
  const [campaign] = await tx.$queryRaw<Array<{ currentMapId: string | null }>>`
    SELECT "currentMapId" FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
  const adventure = await holdAdventure(tx, campaignId, id);
  const scenes = scenesOf(adventure);
  const scene = scenes.find((s) => s.id === sceneId);
  if (!scene) throw notFound('Scene');
  const rows = await tx.map.findMany({ where: { id: { in: mapIds }, campaignId } });
  const target = rows.find((m) => m.id === scene.mapId);
  if (!target) throw invalid('The map of this scene was deleted. Choose another in the scene’s editor.');

  const tokens = new Map(rows.map((m) => [m.id, readTokens(m.tokens)]));
  const fromId = campaign?.currentMapId ?? null;
  const leaving = adventure.currentSceneId !== null && adventure.currentSceneId !== sceneId ? scenes.find((s) => s.id === adventure.currentSceneId) : undefined;
  const staying = adventure.currentSceneId === sceneId && fromId === scene.mapId;

  // Who comes along: each travelling character's token, wherever it is, and
  // what the players run besides (a familiar, a summoned beast) on the map
  // the table leaves.
  const party = (await partyOf(tx, campaignId, adventure)).filter((member) => member.travels);
  const search = [...new Set([fromId, scene.mapId, ...tokens.keys()].filter((m): m is string => m !== null && tokens.has(m)))];
  const arriving: Array<{ token: Token; from: string | null }> = [];
  for (const { character, role } of party) {
    const from = search.find((mapId) => tokens.get(mapId)!.some((t) => t.characterId === character.id));
    const found = from && tokens.get(from)!.find((t) => t.characterId === character.id);
    arriving.push(
      found
        ? { token: found, from: from! }
        : { token: characterToken(character, role === 'PLAYER' ? character.userId : null, target.feetPerSquare), from: null }
    );
  }
  if (fromId && fromId !== scene.mapId) {
    for (const token of tokens.get(fromId) ?? []) if (token.controlledBy && !token.characterId) arriving.push({ token, from: fromId });
  }

  // Remember where they stood in the scene the table leaves.
  if (leaving && leaving.mapId === fromId) {
    leaving.left = Object.fromEntries(arriving.filter((a) => a.from === fromId).map(({ token }) => [token.id, token.position]));
  }

  // In a scene the table is in already, those on its map stay where they are.
  const moving = staying ? arriving.filter((a) => a.from !== scene.mapId) : arriving;
  const movingIds = new Set(moving.map((a) => a.token.id));
  const characters = new Set(moving.flatMap((a) => (a.token.characterId ? [a.token.characterId] : [])));
  for (const { token, from } of moving) if (from) tokens.set(from, tokens.get(from)!.filter((t) => t.id !== token.id));
  // An older token of the same character, left on the scene's map, gives way to the one that arrives.
  const standing = tokens.get(scene.mapId)!.filter((t) => !movingIds.has(t.id) && !(t.characterId && characters.has(t.characterId)));
  if (standing.length + moving.length > MAP_LIMITS.maxTokens) throw invalid(tooManyTokensMessage(standing.length + moving.length));
  const places = placeParty(
    moving.map(({ token }) => ({ token, wanted: scene.left?.[token.id] })),
    scene.entry,
    standing.filter((t) => t.type !== 'object'),
    { width: target.width, height: target.height, heights: readTileHeights(target.tileHeights) }
  );
  tokens.set(scene.mapId, [...standing, ...moving.map(({ token }, i) => ({ ...token, position: places[i] }))]);

  for (const row of rows) {
    if (row.id === scene.mapId || moving.some((a) => a.from === row.id)) {
      await tx.map.update({ where: { id: row.id }, data: { tokens: toJson(tokens.get(row.id)) } });
    }
  }
  await tx.campaign.update({ where: { id: campaignId }, data: { currentMapId: scene.mapId } });
  await tx.adventure.updateMany({ where: { campaignId, id: { not: id }, currentSceneId: { not: null } }, data: { currentSceneId: null, textShown: false } });
  await tx.adventure.update({
    where: { id },
    data: { scenes: toJson(scenes), currentSceneId: sceneId, textShown: showText || (staying && adventure.textShown) },
  });
}

/**
 * Put the scene's monsters and the party in the initiative tracker: every
 * hostile creature on the map still standing, hidden ones too (only the DM
 * is sent those), and the party's tokens. Nobody rolls yet, and whoever is in
 * the tracker already stays as they are. Answers how many were added.
 */
export async function startSceneFight(campaignId: string, id: string, sceneId: string): Promise<{ added: number }> {
  await ensureFight(campaignId);
  const adventure = await prisma.adventure.findFirst({ where: { id, campaignId } });
  if (!adventure) throw notFound('Adventure');
  const scene = scenesOf(adventure).find((s) => s.id === sceneId);
  if (!scene) throw notFound('Scene');
  const [campaign, map, party] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
    prisma.map.findFirst({ where: { id: scene.mapId, campaignId }, select: { id: true, tokens: true } }),
    partyOf(prisma, campaignId, adventure),
  ]);
  if (adventure.currentSceneId !== sceneId || !map || campaign?.currentMapId !== scene.mapId) {
    throw invalid('Go to the scene first: the fight starts where the table is.');
  }
  const travels = new Set(party.filter((m) => m.travels).map((m) => m.character.id));
  const fighters = readTokens(map.tokens).filter((token) =>
    token.characterId ? travels.has(token.characterId) : token.controlledBy ? true : token.type !== 'object' && token.disposition === 'hostile' && (token.hp === null || token.hp === undefined || token.hp.current > 0)
  );
  // Read and written with nothing awaited between, so another change to the order is not lost.
  const state = getState(campaignId);
  const added = fighters
    .filter((token) => !state.combatants.some((c) => c.tokenId === token.id))
    .map((token): CombatantEntry => ({
      tokenId: token.id,
      mapId: map.id,
      name: token.name,
      imageUrl: token.imageUrl || '',
      initiative: null,
      hp: token.hp ?? null,
      type: token.type ?? 'npc',
      disposition: token.disposition ?? null,
    }));
  if (added.length > 0) {
    state.combatants = sortCombatants([...state.combatants, ...added]);
    setState(campaignId, state);
    await resendInitiative(campaignId);
  }
  return { added: added.length };
}

// ── Files ───────────────────────────────────────────────────────────────────

export async function exportAdventure(campaignId: string, id: string): Promise<AdventureFile> {
  const adventure = await prisma.adventure.findFirst({ where: { id, campaignId } });
  if (!adventure) throw notFound('Adventure');
  const scenes = scenesOf(adventure);
  if (scenes.length === 0) throw invalid('This adventure has no scenes to export yet.');
  const maps = await prisma.map.findMany({ where: { campaignId, id: { in: scenes.map((s) => s.mapId) } } });
  if (maps.length === 0) throw invalid('The maps of this adventure were deleted, so there is nothing to export.');
  const templateIds = maps.flatMap((m) => readTokens(m.tokens).flatMap((t) => (t.creatureTemplateId ? [t.creatureTemplateId] : [])));
  const templates = await prisma.creatureTemplate.findMany({ where: { id: { in: templateIds } }, select: { id: true, name: true } });
  return writeAdventureFile(
    { name: adventure.name, description: adventure.description, scenes, characters: readyOf(adventure) },
    maps,
    new Map(templates.map((t) => [t.id, t.name]))
  );
}

/** Create the maps and the adventure a file holds. Throws AdventureFileProblem for a file that is not one. */
export async function importAdventure(campaignId: string, file: AdventureFile): Promise<Adventure> {
  const creatures = [...new Set(file.maps.flatMap((map) => map.tokens.flatMap((t) => (t.creature ? [t.creature] : []))))];
  const templates = await prisma.creatureTemplate.findMany({
    where: { name: { in: creatures, mode: 'insensitive' }, OR: [{ source: 'srd' }, { campaignId }] },
    select: { id: true, name: true, source: true },
  });
  // The reference document's own creature before one of the campaign's with its name.
  const ids = new Map(templates.sort((a, b) => Number(a.source === 'srd') - Number(b.source === 'srd')).map((t) => [t.name.toLowerCase(), t.id]));
  return storeAdventure(campaignId, readAdventureFile(file, ids));
}

export const readAdventureUpload = (bytes: Buffer): AdventureFile => parseAdventureText(bytes.toString('utf8'));

async function storeAdventure(campaignId: string, read: ReadAdventure): Promise<Adventure> {
  return telling(campaignId, () =>
    prisma.$transaction(
      async (tx) => {
        await roomForAdventure(tx, campaignId);
        // Lists of maps are in the order they were made, so each is a millisecond after the last.
        const now = Date.now();
        for (const [i, map] of read.maps.entries()) {
          const { tokens, wallSegments, lights, fogData, tileHeights, scene, ...plain } = map;
          await tx.map.create({
            data: {
              ...plain,
              campaignId,
              imageUrl: '',
              baseLayerUrl: '',
              annotations: [],
              tokens: toJson(tokens),
              wallSegments: toJson(wallSegments),
              lights: toJson(lights),
              fogData: jsonOrNull(fogData),
              ...(tileHeights ? { tileHeights: toJson(tileHeights) } : {}),
              ...(scene ? { scene: toJson(scene) } : {}),
              createdAt: new Date(now + i),
            },
          });
        }
        return tx.adventure.create({
          data: { campaignId, name: read.name, description: read.description, scenes: toJson(read.scenes), characters: toJson(read.characters) },
        });
      },
      { timeout: 20_000 }
    )
  );
}
