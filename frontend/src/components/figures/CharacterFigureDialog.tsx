// ============================================
// CharacterFigureDialog — a character's own figure
//
// The character holds the figure and the server repaints its tokens, so this
// is the one place a player sets it, wherever it was opened from.
// ============================================

import { useMemo } from 'react';
import { suggestionFor } from '@/figures/characterFigure';
import type { Figure } from '@/figures/types';
import { api } from '@/services/api';
import type { Character } from '@/types';
import { isStaleCharacterSave } from '@/utils/staleCharacter';
import FigureDialog from './FigureDialog';

interface CharacterFigureDialogProps {
  character: Character;
  onClose(): void;
  /**
   * The character as stored. `current` is false when it had changed since the
   * given one was loaded, so an open sheet editor must not take the new
   * version for the one it is editing.
   */
  onSaved(character: Character, current: boolean): void;
}

export default function CharacterFigureDialog({
  character,
  onClose,
  onSaved,
}: CharacterFigureDialogProps) {
  const suggestion = useMemo(
    () => suggestionFor(character.gameSystem, character.data),
    [character.gameSystem, character.data]
  );

  const store = async (figure: Figure | null) => {
    const { id, updatedAt } = character;
    try {
      const { character: stored } = await api.updateCharacter(id, { figure, updatedAt });
      onSaved(stored, true);
    } catch (error) {
      if (!isStaleCharacterSave(error)) throw error;
      // Hit points and the like changed meanwhile. The figure undoes none of it.
      const { character: stored } = await api.updateCharacter(id, { figure });
      onSaved(stored, false);
    }
  };

  return (
    <FigureDialog
      value={character.figure ?? null}
      name={character.name}
      suggestion={suggestion}
      campaignId={character.campaignId}
      onSave={store}
      onClose={onClose}
    />
  );
}
