// ============================================
// Copying an area of a scene, and the stamps a campaign keeps
//
// An area is chosen by dragging over it. Copied, it is in hand and is put
// down as often as wanted, turned with R; saved, it is kept with the campaign
// and can be put down on any of its maps.
// ============================================

import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Eraser, RotateCw, Save, SquareDashedMousePointer, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useToast } from '@/contexts/ToastContext';
import api, { type SavedStamp } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { STAMP_LIMITS } from '@/utils/sceneStamp';
import type { SceneEditor } from './useSceneEditor';

export default function StampTools({ editor }: { editor: SceneEditor }) {
  const { campaignId, area, hand, tool } = editor;
  const { showToast } = useToast();
  const [stamps, setStamps] = useState<SavedStamp[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!campaignId) return;
    let here = true;
    api.getSceneStamps(campaignId).then(
      (list) => here && setStamps(list),
      (error) => {
        if (!here) return;
        setStamps([]);
        showToast(apiErrorMessage(error) ?? 'The stamps could not be read', 'error');
      }
    );
    return () => {
      here = false;
    };
  }, [campaignId, showToast]);

  const attempt = async (run: () => Promise<void>, failed: string) => {
    setBusy(true);
    try {
      await run();
    } catch (error) {
      showToast(apiErrorMessage(error) ?? failed, 'error');
    }
    setBusy(false);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const stamp = editor.cut();
    const called = name.trim();
    if (!campaignId || !stamp || !called) return;
    void attempt(async () => {
      const saved = await api.saveSceneStamp(campaignId, called, stamp);
      setStamps((list) => [...(list ?? []), saved]);
      setName('');
    }, 'The stamp could not be saved');
  };
  const remove = (stamp: SavedStamp) => {
    if (!campaignId) return;
    void attempt(async () => {
      await api.deleteSceneStamp(campaignId, stamp.id);
      setStamps((list) => (list ?? []).filter(({ id }) => id !== stamp.id));
    }, 'The stamp could not be deleted');
  };

  return (
    <div className="min-h-0 space-y-2 overflow-y-auto p-0.5 text-sm text-ink">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          variant={tool === 'select' ? 'secondary' : 'ghost'}
          icon={SquareDashedMousePointer}
          iconOnly
          aria-label="Choose an area on the map"
          title="Choose an area on the map"
          aria-pressed={tool === 'select'}
          onClick={() => editor.setTool('select')}
        />
        {tool === 'select' && area && (
          <>
            <Button
              size="sm"
              variant="ghost"
              icon={Copy}
              title="Copy (Ctrl+C)"
              onClick={editor.copyArea}
            >
              Copy
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={Eraser}
              title="Take away its scenery and walls (Delete)"
              onClick={editor.clearArea}
            >
              Clear
            </Button>
            <span className="text-xs text-ink-muted">
              {area.width}×{area.height}
            </span>
          </>
        )}
        {tool === 'stamp' && hand && (
          <Button
            size="sm"
            variant="ghost"
            icon={RotateCw}
            title="Turn it (R)"
            onClick={editor.turn}
          >
            Turn
          </Button>
        )}
      </div>
      {tool === 'select' && !area && (
        <p className="text-ink-muted">Drag over an area to copy it or keep it as a stamp.</p>
      )}
      {tool === 'stamp' && (
        <p className="text-ink-muted">Click where it goes, as often as you like.</p>
      )}
      {tool === 'select' && area && (
        <form onSubmit={save} className="flex gap-1">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={STAMP_LIMITS.maxNameLength}
            placeholder="Name for a stamp"
            aria-label="Name for a stamp"
            className="input-cozy min-w-0 flex-1 py-1 text-sm"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            icon={Save}
            disabled={busy || !name.trim()}
          >
            Save
          </Button>
        </form>
      )}
      {stamps && stamps.length > 0 && (
        <ul aria-label="Stamps of this campaign" className="space-y-0.5">
          {stamps.map((stamp) => (
            <li key={stamp.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={hand === stamp.stamp}
                onClick={() => editor.takeStamp(stamp.stamp)}
                className={`min-h-8 min-w-0 flex-1 truncate rounded-md border px-2 text-left ${
                  hand === stamp.stamp && tool === 'stamp'
                    ? 'border-brand bg-surface ring-2 ring-brand'
                    : 'border-moss-green/30 bg-surface/60 hover:border-moss-green/70'
                }`}
              >
                {stamp.name}{' '}
                <span className="text-xs text-ink-muted">
                  {stamp.stamp.cols}×{stamp.stamp.rows}
                </span>
              </button>
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                iconOnly
                disabled={busy}
                aria-label={`Delete the stamp ${stamp.name}`}
                onClick={() => remove(stamp)}
              />
            </li>
          ))}
        </ul>
      )}
      {stamps?.length === 0 && (
        <p className="text-xs text-ink-muted">This campaign has no stamps yet.</p>
      )}
    </div>
  );
}
