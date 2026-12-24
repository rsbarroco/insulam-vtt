// ============================================
// FigureDialog — choosing what a character or creature stands as
//
// Render it while it is open. It closes itself after a save.
// ============================================

import { useState } from 'react';
import { PersonStanding } from 'lucide-react';
import { Modal } from '@/components/ui';
import type { Figure } from '@/figures/types';
import FigureEditor, { type FigureEditorProps } from './FigureEditor';

interface FigureDialogProps extends Pick<
  FigureEditorProps,
  'value' | 'name' | 'suggestion' | 'campaignId' | 'creatures' | 'note'
> {
  /** Stores the figure; the dialog stays open with the reason when it rejects. */
  onSave(figure: Figure | null): Promise<void>;
  onClose(): void;
}

export default function FigureDialog({ onSave, onClose, ...editor }: FigureDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Figure of ${editor.name.trim() || 'the token'}`}
      icon={PersonStanding}
      size="xl"
      layer="overlay"
      closeDisabled={busy}
    >
      <FigureEditor
        {...editor}
        onSave={async (figure) => {
          await onSave(figure);
          onClose();
        }}
        onCancel={onClose}
        onBusyChange={setBusy}
      />
    </Modal>
  );
}
