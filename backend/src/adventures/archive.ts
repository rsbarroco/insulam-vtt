// ============================================
// Adventures in a campaign archive (.cozyvtt)
//
// The archive already carries every map, so a scene here only says which of
// them it plays on, by its place in the archive's list. A scene whose map did
// not make it across keeps its texts, and its DM is told to choose a map, as
// for a map deleted while the scene was prepared. What goes across is the
// preparation and which objectives are done; where the party last stood and
// who took a ready character belong to the players who stay behind.
// ============================================

import { randomUUID } from 'crypto';
import { z } from 'zod';
import { AdventureFileSchema, ReadyCharacterSchema, type ReadyCharacter, type Scene } from '../validators/adventures';

const FileScene = AdventureFileSchema.shape.scenes.element;

const ArchivedAdventureSchema = z.object({
  name: AdventureFileSchema.shape.name,
  description: AdventureFileSchema.shape.description,
  scenes: z.array(FileScene.extend({ map: z.number().int().min(0).nullable(), done: z.array(z.number().int().min(0)).default([]) })).max(30),
  characters: AdventureFileSchema.shape.characters,
});
export type ArchivedAdventure = z.infer<typeof ArchivedAdventureSchema>;

/** An adventure as the archive keeps it. `mapIds` are the archive's maps in order. */
export function archivedAdventure(
  adventure: { name: string; description: string; scenes: readonly Scene[]; characters: readonly ReadyCharacter[] },
  mapIds: readonly string[]
): ArchivedAdventure {
  return {
    name: adventure.name,
    description: adventure.description,
    scenes: adventure.scenes.map(({ name, mapId, readAloud, notes, entry, objectives, challenges }) => {
      const map = mapIds.indexOf(mapId);
      return {
        name,
        map: map < 0 ? null : map,
        readAloud,
        notes,
        entry,
        objectives: objectives.map(({ text, secret }) => ({ text, secret })),
        challenges: challenges.map(({ id: _id, ...challenge }) => challenge),
        done: objectives.flatMap((objective, i) => (objective.done ? [i] : [])),
      };
    }),
    characters: adventure.characters.map((character) => ReadyCharacterSchema.parse({ about: character.about, figure: character.figure, single: character.single, gestalt: character.gestalt })),
  };
}

/** The adventure of an archive as it is stored, or why it cannot be. `newMapIds` are by place in the archive, undefined for a map left out. */
export function restoredAdventure(
  raw: unknown,
  newMapIds: ReadonlyArray<string | undefined>
): { name: string; description: string; scenes: Scene[]; characters: ReadyCharacter[] } | { problem: string } {
  const parsed = ArchivedAdventureSchema.safeParse(raw);
  if (!parsed.success) return { problem: parsed.error.issues[0]?.message ?? 'It cannot be read.' };
  const { name, description, scenes, characters } = parsed.data;
  return {
    name,
    description,
    characters,
    scenes: scenes.map(({ map, done, objectives, challenges, ...scene }) => ({
      ...scene,
      id: randomUUID(),
      mapId: (map === null ? undefined : newMapIds[map]) ?? randomUUID(),
      objectives: objectives.map((objective, i) => ({ ...objective, id: randomUUID(), done: done.includes(i) })),
      challenges: challenges.map((challenge) => ({ ...challenge, id: randomUUID() })),
      left: {},
    })),
  };
}
