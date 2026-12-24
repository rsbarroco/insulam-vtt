import { Button } from '@/components/ui';

interface FigureFooterProps {
  cancelLabel: string;
  busy: boolean;
  disabled?: boolean;
  onCancel(): void;
  onSave(): void;
}

/** Cancel and Save, in view at the foot of the dialog however far it scrolls. */
export default function FigureFooter({
  cancelLabel,
  busy,
  disabled,
  onCancel,
  onSave,
}: FigureFooterProps) {
  return (
    <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 flex justify-end gap-2 border-t border-ink/15 bg-surface-light px-6 py-3">
      <Button variant="ghost" disabled={busy} onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button loading={busy} disabled={disabled} onClick={onSave}>
        Save figure
      </Button>
    </div>
  );
}
