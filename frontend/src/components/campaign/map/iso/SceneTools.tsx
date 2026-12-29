// ============================================
// The DM's panel for building a scene in the tactical view
//
// Ground on one side, scenery on the other, and what can be done with a piece
// that is chosen on the board. ./useSceneEditor.ts does the work.
// ============================================

import { useEffect, useRef, useState } from 'react';
import {
  MousePointer2,
  PaintBucket,
  Redo2,
  RotateCw,
  Sprout,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  COVERS,
  GROUNDS,
  LIGHT_KINDS,
  PROP_KINDS,
  ROOM_KINDS,
  SCENE_LIMITS,
  type Ground,
  type PropCover,
  type PropKindId,
  type SceneProp,
} from '@/utils/mapScene';
import { PROP_RULES, propRule } from '@/utils/sceneRules';
import { drawPropPreview } from './drawProps';
import { groundSwatch } from './groundArt';
import { PROP_ART } from './propArt';
import { BRUSH_SIZES } from './sceneBrush';
import { DENSITIES, SCATTERS, type Density, type ScatterTheme } from './sceneScatter';
import type { WallMode } from './sceneWalls';
import { BackdropPicker, WallMaterials } from './LookTools';
import StampTools from './StampTools';
import type { SceneEditor, SceneTool } from './useSceneEditor';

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
  rock: 'Rock',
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

const COVER_NAMES: Record<PropCover, string> = {
  none: 'No cover',
  half: 'Half cover',
  'three-quarters': 'Three-quarters',
  total: 'Total cover',
};

/** What a piece on the board does in the rules, where the DM wants it otherwise than its kind. */
function PropRules({
  prop,
  rules,
  onChange,
  onRoom,
}: {
  prop: SceneProp;
  /** Whether any of it counts on this map. */
  rules: boolean;
  onChange: SceneEditor['changeChosen'];
  onRoom: (on: boolean) => void;
}) {
  const usual = PROP_RULES[prop.kind];
  const box = 'h-4 w-4 accent-moss-green';
  return (
    <div className="space-y-1.5 border-t border-moss-green/20 pt-1.5 text-sm text-ink">
      {ROOM_KINDS.includes(prop.kind) && (
        <label className="flex min-h-8 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={Boolean(prop.room)}
            onChange={(event) => onRoom(event.target.checked)}
            className={box}
          />
          Its inside is a room, with walls and a door
        </label>
      )}
      {!prop.room && (
        <>
          <label className="flex min-h-8 items-center gap-2">
            <span className="flex-1">Gives cover</span>
            <select
              value={prop.cover ?? ''}
              onChange={(event) =>
                onChange({ cover: (event.target.value || undefined) as PropCover | undefined })
              }
              className="input-cozy w-auto! py-1 text-sm"
            >
              <option value="">Usual: {COVER_NAMES[usual.cover].toLowerCase()}</option>
              {COVERS.map((cover) => (
                <option key={cover} value={cover}>
                  {COVER_NAMES[cover]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-8 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={propRule(prop).sight}
              onChange={({ target }) =>
                onChange({ sight: target.checked === usual.sight ? undefined : target.checked })
              }
              className={box}
            />
            Blocks sight and light
          </label>
        </>
      )}
      {!rules && !prop.room && (
        <p className="text-xs text-ink-muted">
          Neither counts yet: switch on “Scenery counts in the rules” below.
        </p>
      )}
    </div>
  );
}

const WALL_MODES: [WallMode, string, string][] = [
  ['room', 'Room', 'Drag from one corner of a room to the other.'],
  ['line', 'Wall', 'Drag from corner to corner of the squares.'],
  ['door', 'Door', 'Click a wall to put a door in it, or the edge of a square.'],
  ['locked', 'Locked', 'Click a wall, or a door to lock it.'],
  ['window', 'Window', 'Click a wall. A window can be seen and shot through.'],
  ['paint', 'Material', 'Click a wall, or drag over several, to make it of what is chosen below.'],
  ['erase', 'Erase', 'Click a wall, a door or a window, or drag over several.'],
];

function WallTools({ editor }: { editor: SceneEditor }) {
  return (
    <div className="min-h-0 space-y-2 overflow-y-auto p-0.5">
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Walls and doors">
        {WALL_MODES.map(([mode, label]) => (
          <Button
            key={mode}
            size="sm"
            variant={editor.wallMode === mode ? 'secondary' : 'ghost'}
            aria-pressed={editor.wallMode === mode}
            className="px-2!"
            onClick={() => editor.setWallMode(mode)}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-sm text-ink-muted">
        {WALL_MODES.find(([mode]) => mode === editor.wallMode)?.[2]}
      </p>
      <WallMaterials editor={editor} />
      <p className="text-xs text-ink-muted max-sm:hidden">
        These are the map’s own walls: the top-down view has the same ones.
      </p>
    </div>
  );
}

function ScatterTools({ editor }: { editor: SceneEditor }) {
  const choices = <T extends string>(
    label: string,
    list: [T, string][],
    now: T,
    pick: (value: T) => void
  ) => (
    <div className="flex gap-1" role="group" aria-label={label}>
      {list.map(([value, name]) => (
        <Button
          key={value}
          size="sm"
          variant={now === value ? 'secondary' : 'ghost'}
          aria-pressed={now === value}
          onClick={() => pick(value)}
        >
          {name}
        </Button>
      ))}
    </div>
  );
  return (
    <div className="min-h-0 space-y-1.5 overflow-y-auto p-0.5">
      {choices(
        'What to scatter',
        Object.entries(SCATTERS).map(([id, { label }]) => [id as ScatterTheme, label]),
        editor.theme,
        editor.setTheme
      )}
      {choices(
        'How thick',
        (Object.keys(DENSITIES) as Density[]).map((id) => [id, id[0].toUpperCase() + id.slice(1)]),
        editor.density,
        editor.setDensity
      )}
      {choices(
        'Brush size',
        BRUSH_SIZES.map((size) => [String(size), `${size}×${size}`]),
        String(editor.size),
        (size) => editor.setSize(Number(size) as SceneEditor['size'])
      )}
      <p className="text-xs text-ink-muted">
        Drag over the squares. Water and squares in use stay as they are.
      </p>
    </div>
  );
}

const TABS: { label: string; tool: SceneTool; tools: SceneTool[] }[] = [
  { label: 'Ground', tool: 'ground', tools: ['ground', 'fill'] },
  { label: 'Scenery', tool: 'place', tools: ['place', 'pick', 'scatter'] },
  { label: 'Walls', tool: 'wall', tools: ['wall'] },
  { label: 'Stamps', tool: 'select', tools: ['select', 'stamp'] },
];

/** Blocks, size and colour: the same for a piece about to be placed and one on the board. */
function PropSettings({
  kind,
  blocks,
  scale,
  tint,
  light,
  room,
  onChange,
}: {
  kind: PropKindId;
  blocks: boolean;
  light: boolean;
  /** The walls round it say who gets in, so there is nothing to block. */
  room: boolean;
  scale: number;
  tint: string | undefined;
  onChange: (patch: { blocks?: true; light?: true; scale?: number; tint?: string }) => void;
}) {
  // The size is saved when the slider is let go, not at every step on the way.
  const [size, setSize] = useState(scale);
  useEffect(() => setSize(scale), [scale]);
  const settle = () => size !== scale && onChange({ scale: size });
  return (
    <div className="flex items-center gap-3 text-sm text-ink sm:block sm:space-y-1.5">
      {LIGHT_KINDS.includes(kind) && (
        <label
          className="flex min-h-8 cursor-pointer items-center gap-2"
          title="On a map with dynamic lighting"
        >
          <input
            type="checkbox"
            checked={light}
            onChange={(event) =>
              onChange({ light: event.target.checked || undefined } as { light?: true })
            }
            aria-label="Gives light on a map with dynamic lighting"
            className="h-4 w-4 accent-moss-green"
          />
          <span className="sm:hidden">Light</span>
          <span className="max-sm:hidden">Gives light</span>
        </label>
      )}
      <label className={`flex min-h-8 cursor-pointer items-center gap-2 ${room ? 'hidden' : ''}`}>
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
  const onScenery = tool === 'place' || tool === 'pick' || tool === 'scatter';

  return (
    <section
      aria-label="Build the scene"
      className="glass-panel pointer-events-auto flex min-h-0 w-full flex-col gap-2 bg-parchment/95 p-3 backdrop-blur-xs max-sm:mt-auto max-sm:max-h-[60%] max-sm:shrink-0 max-sm:gap-1.5 max-sm:p-2 sm:w-80"
    >
      <div className="flex items-center gap-1 max-sm:gap-0 sm:flex-wrap">
        <span className="hidden flex-1 font-medium text-ink sm:block">Build the scene</span>
        <div
          className="flex flex-1 gap-0.5 sm:order-last sm:basis-full"
          role="group"
          aria-label="What to build"
        >
          {TABS.map(({ label, tool: first, tools }) => (
            <Button
              key={label}
              size="sm"
              variant={tools.includes(tool) ? 'secondary' : 'ghost'}
              aria-pressed={tools.includes(tool)}
              className="max-sm:px-1! max-sm:text-xs! sm:flex-1 sm:px-2!"
              onClick={() => editor.setTool(first)}
            >
              {label}
            </Button>
          ))}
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

      {tool === 'wall' && <WallTools editor={editor} />}
      {(tool === 'select' || tool === 'stamp') && <StampTools editor={editor} />}
      {onGround && (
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
          <BackdropPicker editor={editor} />
        </div>
      )}
      {onScenery && (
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
            <Button
              size="sm"
              variant={tool === 'scatter' ? 'secondary' : 'ghost'}
              icon={Sprout}
              iconOnly
              aria-label="Scatter trees, rocks or grass over an area"
              title="Scatter trees, rocks or grass over an area"
              aria-pressed={tool === 'scatter'}
              onClick={() => editor.setTool('scatter')}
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

          {tool === 'scatter' && <ScatterTools editor={editor} />}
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
                    light={Boolean(choice.light)}
                    room={Boolean(choice.room)}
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
                  {ROOM_KINDS.includes(choice.kind) && (
                    <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={Boolean(choice.room)}
                        onChange={(event) =>
                          editor.setChoice((before) => ({ ...before, room: event.target.checked }))
                        }
                        className="h-4 w-4 accent-moss-green"
                      />
                      Its inside is a room
                    </label>
                  )}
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
                  light={Boolean(chosen.light)}
                  room={Boolean(chosen.room)}
                  onChange={editor.changeChosen}
                />
                <PropRules
                  prop={chosen}
                  rules={editor.rules}
                  onChange={editor.changeChosen}
                  onRoom={editor.setRoom}
                />
              </div>
            ) : (
              <p className="text-sm text-ink-muted">
                Choose a piece on the map to turn, change or remove it. Drag it to move it.
              </p>
            ))}
        </>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 border-t border-moss-green/20 pt-1 text-sm text-ink">
        <label
          className="flex min-h-7 cursor-pointer items-center gap-2"
          title="Scenery and walls give cover, tall scenery blocks sight, and undergrowth and furniture are Difficult Terrain"
        >
          <input
            type="checkbox"
            checked={editor.rules}
            onChange={(event) => editor.setRules(event.target.checked)}
            className="h-4 w-4 accent-moss-green"
          />
          Scenery counts in the rules
        </label>
        <label
          className="flex min-h-7 cursor-pointer items-center gap-2"
          title="Show the roofs of houses with a room inside while building"
        >
          <input
            type="checkbox"
            checked={editor.roofs}
            onChange={(event) => editor.setRoofs(event.target.checked)}
            className="h-4 w-4 accent-moss-green"
          />
          Roofs
        </label>
      </div>
      <p className="text-xs text-ink-muted max-sm:hidden">
        {tool === 'pick' || tool === 'place'
          ? `${editor.count} of ${SCENE_LIMITS.maxProps} pieces. `
          : onGround
            ? 'Drag over squares to paint. '
            : ''}
        Drag with the right button, or with two fingers, to move the map.
      </p>
    </section>
  );
}
