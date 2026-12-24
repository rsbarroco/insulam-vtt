// ============================================
// Choosing what walls are made of and what lies round the board
//
// Parts of the DM's panel for building a scene (./SceneTools.tsx).
// ============================================

import { useEffect, useRef } from 'react';
import { BACKDROPS, WALL_MATERIALS, type Backdrop, type WallMaterial } from '@/utils/mapScene';
import type { SceneEditor } from './useSceneEditor';
import { drawWallSwatch } from './wallArt';

const MATERIAL_LABELS: Record<WallMaterial, string> = {
  plaster: 'Plaster',
  stone: 'Stone',
  brick: 'Brick',
  planks: 'Planks',
  rock: 'Rock',
  palisade: 'Palisade',
  low: 'Discreet',
};

const BACKDROP_LABELS: Record<Backdrop, string> = {
  none: 'Nothing',
  meadow: 'Meadow haze',
  sand: 'Sand haze',
  snow: 'Snow haze',
  sea: 'Open sea',
  stone: 'Dark stone',
};

function WallSwatch({ material }: { material: WallMaterial }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawWallSwatch(ref.current, material);
  }, [material]);
  return (
    <canvas
      ref={ref}
      width={112}
      height={84}
      aria-hidden="true"
      className="mx-auto block h-7 w-full max-w-14 object-contain sm:h-10"
    />
  );
}

/** What the next walls are made of, and what all the others are. */
export function WallMaterials({ editor }: { editor: SceneEditor }) {
  return (
    <>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Made of">
        {([null, ...WALL_MATERIALS] as const).map((material) => {
          const on = editor.material === material;
          return (
            <button
              key={material ?? 'map'}
              type="button"
              aria-pressed={on}
              title={material ? undefined : 'What the whole map’s walls are made of'}
              onClick={() => editor.setMaterial(material)}
              className={`rounded-md border p-0.5 text-center text-xs text-ink transition-colors ${
                on
                  ? 'border-brand bg-surface ring-2 ring-brand'
                  : 'border-moss-green/30 bg-surface/60 hover:border-moss-green/70'
              }`}
            >
              {material ? (
                <WallSwatch material={material} />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-7 items-center justify-center text-base text-ink-muted sm:h-10"
                >
                  ★
                </span>
              )}
              {material ? MATERIAL_LABELS[material] : 'As the map'}
            </button>
          );
        })}
      </div>
      <label className="flex min-h-8 items-center gap-2 text-sm text-ink">
        <span className="flex-1">The whole map’s walls</span>
        <select
          value={editor.wallMaterial ?? ''}
          onChange={({ target }) =>
            editor.setLook({ wallMaterial: (target.value || null) as WallMaterial | null })
          }
          className="input-cozy w-auto! py-1 text-sm"
        >
          <option value="">By the ground beside</option>
          {WALL_MATERIALS.map((material) => (
            <option key={material} value={material}>
              {MATERIAL_LABELS[material]}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

/** What lies round the board. */
export function BackdropPicker({ editor }: { editor: SceneEditor }) {
  return (
    <label className="flex min-h-8 items-center gap-2 text-sm text-ink">
      <span className="flex-1">Round the map</span>
      <select
        value={editor.backdrop ?? ''}
        onChange={({ target }) =>
          editor.setLook({ backdrop: (target.value || null) as Backdrop | null })
        }
        className="input-cozy w-auto! py-1 text-sm"
      >
        <option value="">By the ground at its edge</option>
        {BACKDROPS.map((backdrop) => (
          <option key={backdrop} value={backdrop}>
            {BACKDROP_LABELS[backdrop]}
          </option>
        ))}
      </select>
    </label>
  );
}
