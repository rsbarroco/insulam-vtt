// ============================================
// Ready characters: a player takes one an adventure brings
//
// The adventure keeps the choices a character is built from, not its sheet,
// and the sheet is built when it is taken, by the same code as the guided
// builder and under the campaign's rules: in one class, or in two at a
// gestalt table.
// ============================================

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { buildCharacter } from '../rules/dnd/buildCharacter';
import { applyIdentityToSheet, validateCharacterData } from '../validators/game-systems';
import { readCharacterRules } from '../utils/characterRules';
import { addToMemberCharacters } from '../utils/memberCharacters';
import { jsonOrNull, toJson } from '../utils/prisma-json';
import { announceCharacter, roomForCharacter } from '../routes/characters';
import { AdventureRefusal, readyOf, telling } from './adventures';

export async function takeReadyCharacter(campaignId: string, adventureId: string, index: number, userId: string): Promise<Character> {
  const [campaign, user] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { gameSystem: true, characterRules: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
  ]);
  if (campaign?.gameSystem !== 'DND_5E') throw new AdventureRefusal(400, 'Validation Error', 'Ready characters are for a D&D 5e campaign');
  const rules = readCharacterRules(campaign.characterRules);

  const character = await telling(campaignId, () =>
    prisma.$transaction(async (tx) => {
      // Two players pressing at once: the second reads what the first took.
      await tx.$queryRaw`SELECT id FROM "Adventure" WHERE id = ${adventureId} FOR UPDATE`;
      const adventure = await tx.adventure.findFirst({ where: { id: adventureId, campaignId } });
      const characters = adventure ? readyOf(adventure) : [];
      const ready = characters[index];
      if (!ready) throw new AdventureRefusal(404, 'Not Found', 'That character is not offered');
      const choices = rules.gestalt ? ready.gestalt : ready.single;
      if (ready.takenAs && (await tx.character.count({ where: { id: ready.takenAs, campaignId } })) > 0) {
        throw new AdventureRefusal(409, 'Conflict', `${choices.name} has been taken by another player`);
      }
      const built = buildCharacter(choices, rules);
      if (!built.ok) throw new AdventureRefusal(400, 'Validation Error', `${choices.name} cannot be built under this campaign’s rules: ${built.errors[0]}`);
      if (built.open.length > 0) {
        throw new AdventureRefusal(400, 'Validation Error', `${choices.name} still has to choose under this campaign’s rules: ${built.open[0].title}`);
      }
      const checked = validateCharacterData('DND_5E', applyIdentityToSheet('DND_5E', built.sheet, choices.name, user?.displayName ?? ''));
      if (!checked.success) throw new AdventureRefusal(400, 'Validation Error', `${choices.name} does not fit the character sheet`);
      await roomForCharacter(tx, userId);
      const created = await tx.character.create({
        data: { userId, campaignId, gameSystem: 'DND_5E', name: choices.name, data: toJson(checked.data), figure: jsonOrNull(ready.figure) },
      });
      await addToMemberCharacters(tx, userId, campaignId, created.id);
      characters[index] = { ...ready, takenAs: created.id };
      await tx.adventure.update({ where: { id: adventureId }, data: { characters: toJson(characters) } });
      return created;
    })
  );
  announceCharacter(campaignId, 'character.assigned', character.id, userId);
  return character;
}
