// ============================================
// The DM's "Preview Player View": the button and the picker of whose eyes to
// look through, over either view of the map.
// ============================================

import type { CampaignMembership, Token } from '@/types';
import {
  decodePreviewSelection,
  defaultPreviewSelection,
  encodePreviewSelection,
  type PreviewOption,
} from './map/previewSelection';
import type { PreviewChoice } from './usePreviewChoice';

interface PreviewControlsProps {
  preview: PreviewChoice;
  choices: readonly PreviewOption[];
  memberships: readonly CampaignMembership[];
  tokens: readonly Token[];
  /** On the tactical view, whose turn bar grows tall: up in the corner where there is room. */
  clearOfTurnBar?: boolean;
}

export default function PreviewControls({
  preview,
  choices,
  memberships,
  tokens,
  clearOfTurnBar = false,
}: PreviewControlsProps) {
  return (
    <div className={`absolute bottom-20 right-2 z-30 flex ${clearOfTurnBar ? 'min-[1400px]:bottom-auto min-[1400px]:top-2' : ''} items-center gap-1`}>
      {preview.on && (
        <select
          value={preview.selection ? encodePreviewSelection(preview.selection) : ''}
          onChange={(e) => preview.setSelection(decodePreviewSelection(e.target.value))}
          aria-label="Player or token to preview as"
          className="px-2 py-1.5 rounded-sm text-xs bg-ink/85 text-paper border border-ink/40"
        >
          {choices.length === 0 && <option value="">Nothing to preview</option>}
          {(['players', 'tokens'] as const).map((group) => {
            const entries = choices.filter((o) => o.group === group);
            if (entries.length === 0) return null;
            return (
              <optgroup key={group} label={group === 'players' ? 'Players' : 'Tokens'}>
                {entries.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      )}
      <button
        onClick={() => {
          if (!preview.on && preview.selection === null)
            preview.setSelection(defaultPreviewSelection(memberships, tokens));
          preview.setOn(!preview.on);
        }}
        className={`px-3 py-1.5 rounded text-xs font-medium transition-colors border ${
          preview.on
            ? 'bg-info/30 text-info-ink border-info/50'
            : // ink/paper invert together, so this stays a legible contrast
              // chip over the map on both light and dark themes
              'bg-ink/85 text-paper border-ink/40 hover:bg-ink'
        }`}
        title={
          preview.on
            ? 'Back to DM view (see all)'
            : 'Preview this map as one of your players sees it'
        }
        aria-label="Toggle DM player view preview"
      >
        {preview.on ? '👁 DM View' : '🎭 Preview Player View'}
      </button>
    </div>
  );
}
