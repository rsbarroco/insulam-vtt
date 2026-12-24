// ============================================
// The mark of a creature at 0 hit points, in the initiative tracker and the
// roster: a picture and a word, so it does not rest on colour.
// ============================================

import { HeartCrack, HeartPulse, Skull } from 'lucide-react';
import { cn } from '@/utils/cn';
import { DOWN_LABELS, type DownState } from '@/utils/downState';

const LOOKS: Record<DownState, { icon: typeof Skull; className: string }> = {
  dying: { icon: HeartCrack, className: 'bg-danger/10 text-danger-ink border-danger/40' },
  stable: { icon: HeartPulse, className: 'bg-info/10 text-info-ink border-info/40' },
  dead: { icon: Skull, className: 'bg-ink/10 text-ink border-ink/40' },
};

export default function DownBadge({ state }: { state: DownState }) {
  const { icon: Icon, className } = LOOKS[state];
  const { label, title } = DOWN_LABELS[state];
  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-sm border px-1 text-xs font-medium',
        className
      )}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}
