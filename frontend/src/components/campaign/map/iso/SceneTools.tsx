// ============================================
// The DM's panel for building a scene in the tactical view
//
// Ground on one side, scenery on the other, and what can be done with a piece
// that is chosen on the board. ./useSceneEditor.ts does the work.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { MousePointer2, PaintBucket, Redo2, RotateCw, Trash2, Undo2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { GROUNDS, PROP_KINDS, SCENE_LIMITS, type Ground, type PropKindId } from '@/utils/mapScene';
import { drawPropPreview } from './drawProps';
import { groundSwatch } from './groundArt';
import { PROP_ART } from './propArt';
import { BRUSH_SIZES } from './sceneBrush';
import type { SceneEditor } from './useSceneEditor';

const KINDS = Object.keys(PROP_KINDS) as PropKindId[];
const GROUPS = [...new Set(KINDS.map((kind) => PROP_KINDS[kind].group))];

const GROUND_LABELS: Record<Ground, string> = {
  none: 'None',
  grass: 'Grass',
  dirt: 'Dirt',
  stone: 'Stone',
  cobble: 'Cobble',
  sand: 'Sand',
  water: 'Water',
  snow: 'Snow',
  wood: 'Wood',
  lava: 'Lava',
};

const picked = (on: boolean) =>
  on
    ? 'border-brand ring-2 ring-brand bg-surface'
    : 'border-moss-green/30 hover:border-moss-green/70 bg-surface/60';

function GroundSwatch({ ground }: { ground: Ground }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (ground === 'none') {
      // What the map has underneath: an empty square, crossed out.
      ctx.strokeStyle = '#a8483f';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(14, canvas.height - 14);
      ctx.lineTo(canvas.width - 14, 14);
      ctx.stroke();
    } else ctx.drawImage(groundSwatch(ground, canvas.width), 0, 0);
  }, [ground]);
  return (
    <canvas ref={ref} width={96} height={64} className="block h-7 w-full rounded-sm sm:h-10" />
  );
}

function PropPreview({
  kind,
  tint,
  turn,
  small = false,
}: {
  kind: PropKindId;
  tint?: string;
  turn?: number;
  /** Smaller on a narrow screen. */
  small?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawPropPreview(ref.current, kind, tint, turn);
  }, [kind, tint, turn]);
  return (
    <canvas
      ref={ref}
      width={112}
      height={112}
      className={`block h-14 w-14 ${small ? 'max-sm:h-10 max-sm:w-10' : ''}`}
    />
  );
}

/** Blocks, size and colour: the same for a piece about to be placed and one on the board. */
function PropSettings({
  kind,
  blocks,
  scale,
  tint,
  onChange,
}: {
  kind: PropKindId;
  blocks: boolean;
  scale: number;
  tint: string | undefined;
  onChange: (patch: { blocks?: true; scale?: number; tint?: string }) => void;
}) {
  // The size is saved when the slider is let go, not at every step on the way.
  const [size, setSize] = useState(scale);
  useEffect(() => setSize(scale), [scale]);
  const settle = () => size !== scale && onChange({ scale: size });
  return (
    <div className="flex items-center gap-3 text-sm text-ink sm:block sm:space-y-1.5">
      <label className="flex min-h-8 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={blocks}
          onChange={(event) =>
            onChange({ blocks: event.target.checked || undefined } as { blocks?: true })
          }
          aria-label="Nobody can walk through it"
          className="h-4 w-4 accent-moss-green"
        />
        <span className="sm:hidden">Blocks</span>
        <span className="max-sm:hidden">Nobody can walk through it</span>
      </label>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span className="max-sm:sr-only">Size</span>
          <input
            type="range"
            min={SCENE_LIMITS.minScale}
            max={SCENE_LIMITS.maxScale}
            step={0.05}
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
            onPointerUp={settle}
            onKeyUp={settle}
            onBlur={settle}
            className="min-w-0 flex-1 cursor-pointer accent-moss-green"
          />
        </label>
        {'tint' in PROP_KINDS[kind] && (
          <label className="flex items-center gap-2">
            <span className="max-sm:sr-only">Colour</span>
            <input
              type="color"
              value={tint ?? PROP_ART[kind].colour ?? '#999999'}
              onChange={(event) => onChange({ tint: event.target.value })}
              className="h-8 w-10 cursor-pointer rounded-sm border border-moss-green/30 bg-transparent"
            />
          </label>
        )}
      </div>
    </div>
  );
}

export default function SceneTools({ editor }: { editor: SceneEditor }) {
  const [group, setGroup] = useState<(typeof GROUPS)[number]>(GROUPS[0]);
  const { tool, choice, chosen } = editor;
  const onGround = tool === 'ground' || tool === 'fill';

  return (
    <section
      aria-label="Build the scene"
      className="glass-panel pointer-events-auto flex min-h-0 w-full flex-col gap-2 bg-parchment/95 p-3 backdrop-blur-xs max-sm:mt-auto max-sm:max-h-[60%] max-sm:shrink-0 max-sm:gap-1.5 max-sm:p-2 sm:w-80"
    >
      <div className="flex items-center gap-1">
        <div className="flex flex-1 gap-1" role="group" aria-label="What to build">
          <Button
            size="sm"
            variant={onGround ? 'secondary' : 'ghost'}
            aria-pressed={onGround}
            onClick={() => editor.setTool('ground')}
          >
            Ground
          </Button>
          <Button
            size="sm"
            variant={onGround ? 'ghost' : 'secondary'}
            aria-pressed={!onGround}
            onClick={() => editor.setTool('place')}
          >
            Scenery
          </Button>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={Undo2}
          iconOnly
          aria-label="Undo scene edit"
          title="Undo (Ctrl+Z)"
          disabled={!editor.canUndo}
          onClick={editor.undo}
        />
        <Button
          size="sm"
          variant="ghost"
          icon={Redo2}
          iconOnly
          aria-label="Redo scene edit"
          title="Redo (Ctrl+Shift+Z)"
          disabled={!editor.canRedo}
          onClick={editor.redo}
        />
        <Button
          size="sm"
          variant="ghost"
          icon={X}
          iconOnly
          aria-label="Stop building"
          title="Stop building (Esc)"
          onClick={() => editor.setOpen(false)}
        />
      </div>

      {onGround ? (
        <div className="min-h-0 space-y-2 overflow-y-auto p-0.5">
          <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Ground">
            {GROUNDS.map((ground) => (
              <button
                key={ground}
                type="button"
                aria-pressed={editor.ground === ground}
                onClick={() => editor.setGround(ground)}
                className={`rounded-md border p-0.5 text-center text-xs text-ink transition-colors ${picked(editor.ground === ground)}`}
              >
                <GroundSwatch ground={ground} />
                {GROUND_LABELS[ground]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Brush size">
            {BRUSH_SIZES.map((size) => {
              const on = tool === 'ground' && editor.size === size;
              return (
                <Button
                  key={size}
                  size="sm"
                  variant={on ? 'secondary' : 'ghost'}
                  aria-pressed={on}
                  aria-label={`Brush ${size} by ${size}`}
                  onClick={() => {
                    editor.setTool('ground');
                    editor.setSize(size);
                  }}
                >
                  {size}×{size}
                </Button>
              );
            })}
            <Button
              size="sm"
              variant={tool === 'fill' ? 'secondary' : 'ghost'}
              icon={PaintBucket}
              iconOnly
              aria-label="Fill joined squares of one ground"
              title="Fill joined squares of one ground"
              aria-pressed={tool === 'fill'}
              onClick={() => editor.setTool('fill')}
            />
          </div>
        </div>
      ) : (
        <>
          <div
            className="flex shrink-0 items-center gap-1 overflow-x-auto p-0.5 sm:flex-wrap"
            role="group"
            aria-label="Kinds of scenery"
          >
            <Button
              size="sm"
              variant={tool === 'pick' ? 'secondary' : 'ghost'}
              icon={MousePointer2}
              iconOnly
              aria-label="Choose a piece on the map, to move or change it"
              title="Choose a piece on the map, to move or change it"
              aria-pressed={tool === 'pick'}
              onClick={() => editor.setTool('pick')}
            />
            {GROUPS.map((name) => {
              const on = tool === 'place' && group === name;
              return (
                <Button
                  key={name}
                  size="sm"
                  variant={on ? 'secondary' : 'ghost'}
                  className="shrink-0 px-2!"
                  aria-pressed={on}
                  onClick={() => {
                    setGroup(name);
                    editor.setTool('place');
                  }}
                >
                  {name}
                </Button>
              );
            })}
          </div>

          {tool === 'place' && (
            <>
              <div
                className="flex shrink-0 gap-1.5 overflow-auto p-0.5 sm:grid sm:min-h-0 sm:shrink sm:grid-cols-4"
                role="group"
                aria-label={group}
              >
                {KINDS.filter((kind) => PROP_KINDS[kind].group === group).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={choice.kind === kind}
                    onClick={() => editor.pickKind(kind)}
                    className={`flex w-[4.5rem] shrink-0 flex-col items-center rounded-md border p-0.5 text-center text-xs leading-tight text-ink transition-colors sm:w-auto ${picked(choice.kind === kind)}`}
                  >
                    <PropPreview kind={kind} />
                    {PROP_KINDS[kind].label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 border-t border-moss-green/20 pt-1.5 sm:items-start sm:pt-2">
                <button
                  type="button"
                  onClick={editor.turn}
                  title="Turn it (R)"
                  aria-label={`Turn the ${PROP_KINDS[choice.kind].label.toLowerCase()}`}
                  className={`relative shrink-0 rounded-md border p-0.5 ${picked(false)}`}
                >
                  <PropPreview kind={choice.kind} tint={choice.tint} turn={choice.turn} small />
                  <RotateCw
                    className="absolute right-0.5 bottom-0.5 h-4 w-4 rounded-full bg-parchment p-0.5 text-ink"
                    aria-hidden="true"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <PropSettings
                    kind={choice.kind}
                    blocks={choice.blocks}
                    scale={choice.scale}
                    tint={choice.tint}
                    onChange={(patch) =>
                      editor.setChoice(
                        (before) =>
                          ({
                            ...before,
                            ...patch,
                            ...('blocks' in patch ? { blocks: Boolean(patch.blocks) } : {}),
                          }) as typeof before
                      )
                    }
                  />
                </div>
              </div>
            </>
          )}

          {tool === 'pick' &&
            (chosen ? (
              <div className="min-h-0 space-y-2 overflow-y-auto p-0.5">
                <div className="flex items-center gap-1">
                  <span className="flex-1 truncate font-medium text-ink">
                    {PROP_KINDS[chosen.kind].label}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={RotateCw}
                    onClick={editor.turnChosen}
                    title="Turn it (R)"
                  >
                    Turn
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    onClick={editor.deleteChosen}
                    title="Remove it (Delete)"
                  >
                    Remove
                  </Button>
                </div>
                <PropSettings
                  key={chosen.id}
                  kind={chosen.kind}
                  blocks={Boolean(chosen.blocks)}
                  scale={chosen.scale ?? 1}
                  tint={chosen.tint}
                  onChange={editor.changeChosen}
                />
              </div>
            ) : (
              <p className="text-sm text-ink-muted">
                Choose a piece on the map to turn, change or remove it. Drag it to move it.
              </p>
            ))}
        </>
      )}
      <p className="text-xs text-ink-muted max-sm:hidden">
        {tool === 'pick' || tool === 'place'
          ? `${editor.count} of ${SCENE_LIMITS.maxProps} pieces. `
          : 'Drag over squares to paint. '}
        Drag with the right button, or with two fingers, to move the map.
      </p>
    </section>
  );
}
