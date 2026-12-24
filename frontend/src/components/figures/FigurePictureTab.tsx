// ============================================
// FigurePictureTab — a figure from the player's own picture
//
// Everything happens in the browser until Save: the borders are cut off, the
// feet are found, a plain background can be cleared, and foot and size are
// set with the figure standing on a tile. Only the finished pictures are
// uploaded, as token pictures.
// ============================================

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ImagePlus, Trash2, Undo2, Upload } from 'lucide-react';
import { Button } from '@/components/ui';
import {
  figureFiles,
  openPictureFile,
  openStoredPicture,
  pictureOf,
} from '@/figures/figurePicture';
import {
  clearBackground,
  crop,
  drawnBox,
  findFeet,
  hasClearArea,
  type Raster,
  type Spot,
} from '@/figures/pictureTools';
import type { Figure, PictureFigure } from '@/figures/types';
import { useServerConfigQuery } from '@/hooks/queries';
import { AssetType } from '@/types';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { uploadTokenPicture } from '@/utils/tokenPicture';
import { formatUploadLimit, getUploadLimit } from '@/utils/uploadLimits';
import FigureFooter from './FigureFooter';
import FigurePreview from './FigurePreview';

export interface FigurePictureTabProps {
  value: PictureFigure | null;
  /** Whose figure it is; the uploaded pictures are named after them. */
  name: string;
  /** The campaign whose library the pictures go into; the user's own without one. */
  campaignId?: string | null;
  busy: boolean;
  /** Runs the save, upload included, and shows why it failed. */
  save(make: () => Promise<Figure>): void;
  onCancel(): void;
  cancelLabel: string;
}

type SideName = 'front' | 'back';
const SIDES: readonly SideName[] = ['front', 'back'];
const SIDE_LABEL: Record<SideName, string> = { front: 'Front', back: 'Back' };

/** One picture as it was opened, and what was chosen for it. */
interface Opened {
  raster: Raster;
  clear: boolean;
  /** How much of the background to clear, or null to leave it. */
  tolerance: number | null;
  /** The foot in the opened picture's pixels, or null for where it was found. */
  foot: Spot | null;
  /** Its address, while it is the picture that is already saved. */
  stored?: string;
}

const FIRST_TOLERANCE = 28;
const SIZE = { min: 0.4, max: 2.5, step: 0.05 } as const;
/** The server's own limits on a figure's scale. */
const STORED_SCALE = { min: 0.25, max: 4 } as const;
/** Height of a figure of size 1, in squares, as the scene draws it. */
const SQUARES = 1.6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The picture as it will stand: background cleared, borders cut off, foot placed. */
function usePrepared(opened: Opened | undefined) {
  const raster = opened?.raster;
  const tolerance = useDeferredValue(opened?.tolerance ?? null);
  const body = useMemo(() => {
    if (!raster) return null;
    const shown = tolerance === null ? raster : clearBackground(raster, tolerance);
    const box = drawnBox(shown);
    if (!box) return null;
    const cut = crop(shown, box);
    const feet = findFeet(cut) ?? { x: cut.width / 2, y: cut.height };
    return { picture: pictureOf(cut), box, feet, width: cut.width, height: cut.height };
  }, [raster, tolerance]);
  const placed = opened?.foot;
  return useMemo(() => {
    if (!body) return null;
    const foot = placed
      ? {
          x: clamp(placed.x - body.box.x, 0, body.width),
          y: clamp(placed.y - body.box.y, 0, body.height),
        }
      : body.feet;
    return { ...body, foot, footX: foot.x / body.width, footY: foot.y / body.height };
  }, [body, placed]);
}

export default function FigurePictureTab({
  value,
  name,
  campaignId,
  busy,
  save,
  onCancel,
  cancelLabel,
}: FigurePictureTabProps) {
  const { data: serverConfig } = useServerConfigQuery();
  const limit = getUploadLimit(serverConfig, AssetType.TOKEN);
  const [opened, setOpened] = useState<Partial<Record<SideName, Opened>>>({});
  const [shown, setShown] = useState<SideName>('front');
  const [size, setSize] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  const [opening, setOpening] = useState(value !== null);
  const [said, setSaid] = useState('');
  const uid = useId();

  // The saved pictures, to be moved or made larger without choosing them again.
  const first = useRef(value);
  useEffect(() => {
    const stored = first.current;
    if (!stored) return;
    let left = false;
    const open = async (address: string): Promise<Opened> => {
      const raster = await openStoredPicture(address);
      const foot = { x: stored.footX * raster.width, y: stored.footY * raster.height };
      return { raster, clear: true, tolerance: null, foot, stored: address };
    };
    Promise.all([open(stored.front), stored.back ? open(stored.back) : undefined])
      .then(([front, back]) => {
        if (left) return;
        const box = drawnBox(front.raster);
        setSize((stored.scale * (box?.height ?? front.raster.height)) / front.raster.height);
        setOpened({ front, ...(back && { back }) });
      })
      .catch(() => {
        if (!left)
          setProblem('The saved picture could not be opened. Choose it again to change it.');
      })
      .finally(() => {
        if (!left) setOpening(false);
      });
    return () => {
      left = true;
    };
  }, []);

  const front = usePrepared(opened.front);
  const back = usePrepared(opened.back);
  const side = opened[shown];
  const body = shown === 'front' ? front : back;

  const change = (which: SideName, changes: Partial<Opened>) =>
    setOpened((now) => {
      const before = now[which];
      return before ? { ...now, [which]: { ...before, ...changes } } : now;
    });

  const choose = async (which: SideName, file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setOpening(true);
    try {
      const raster = await openPictureFile(file);
      if (!drawnBox(raster)) {
        setProblem('This picture is empty: every part of it is clear.');
        return;
      }
      const clear = hasClearArea(raster);
      setOpened((now) => ({ ...now, [which]: { raster, clear, tolerance: null, foot: null } }));
      setShown(which);
      setSaid(`${SIDE_LABEL[which]} picture opened.`);
    } catch (error) {
      setProblem(errorMessage(error) || 'This picture could not be opened.');
    } finally {
      setOpening(false);
    }
  };

  const make = async (): Promise<Figure> => {
    if (!front) throw new Error('Choose a picture first.');
    const parts = back ? [front, back] : [front];
    const stored = SIDES.flatMap((which) => opened[which]?.stored ?? []);
    const scaled = (taller: number) => clamp(size * taller, STORED_SCALE.min, STORED_SCALE.max);
    // The pictures already saved, in place: nothing to upload again.
    const together =
      !back ||
      (Math.abs((opened.front?.foot?.x ?? 0) - (opened.back?.foot?.x ?? 0)) < 0.5 &&
        Math.abs((opened.front?.foot?.y ?? 0) - (opened.back?.foot?.y ?? 0)) < 0.5);
    if (stored.length === parts.length && together && opened.front?.foot) {
      const { raster, foot } = opened.front;
      return {
        kind: 'picture',
        front: stored[0],
        ...(stored[1] && { back: stored[1] }),
        scale: scaled(raster.height / front.height),
        footX: foot.x / raster.width,
        footY: foot.y / raster.height,
      };
    }
    const { files, footX, footY, taller } = await figureFiles(parts, limit);
    const addresses: string[] = [];
    for (const file of files)
      addresses.push(await uploadTokenPicture(file, name, campaignId, 'Figure'));
    return {
      kind: 'picture',
      front: addresses[0],
      ...(addresses[1] && { back: addresses[1] }),
      scale: scaled(taller),
      footX,
      footY,
    };
  };

  const place = (spot: Spot) => {
    if (!body) return;
    change(shown, {
      foot: {
        x: body.box.x + clamp(spot.x, 0, 1) * body.width,
        y: body.box.y + clamp(spot.y, 0, 1) * body.height,
      },
    });
  };

  const preview = useMemo(() => {
    const of = (from: NonNullable<typeof front>) => ({
      picture: from.picture,
      footX: from.footX,
      footY: from.footY,
      scale: size,
    });
    return { front: front && of(front), back: back ? of(back) : undefined };
  }, [front, back, size]);

  return (
    <div className="flex flex-col gap-4 text-ink">
      <p className="text-sm text-ink-secondary">
        A PNG or WebP picture of the whole body with a clear background, seen a little from above
        and looking to the right. A second picture from behind is shown when the figure walks away.
        Its empty borders are cut off for you.
      </p>

      {problem && (
        <p role="alert" className="rounded-cozy bg-danger/10 p-3 text-sm text-danger-ink">
          {problem}
        </p>
      )}
      <span role="status" className="sr-only">
        {opening ? 'Opening the picture' : said}
      </span>

      {!opened.front ? (
        <FileButton
          label={opening ? 'Opening…' : 'Choose a picture'}
          busy={opening || busy}
          onFile={(file) => void choose('front', file)}
          large
          hint={`Up to ${formatUploadLimit(limit)} once prepared; larger pictures are made smaller for you.`}
        />
      ) : (
        <div className="flex flex-col gap-4 md:flex-row md:items-start">
          <div className="flex min-w-0 flex-col gap-3 md:w-72 md:shrink-0">
            {opened.back && (
              <fieldset className="grid grid-cols-2 gap-1 rounded-cozy bg-surface p-1">
                <legend className="sr-only">Picture to adjust</legend>
                {SIDES.map((which) => (
                  <label
                    key={which}
                    className="cursor-pointer rounded-cozy py-1.5 text-center text-sm font-medium text-ink-secondary has-checked:bg-brand has-checked:text-brand-text has-focus-visible:ring-2 has-focus-visible:ring-brand has-focus-visible:ring-offset-1"
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name={`${uid}-side`}
                      checked={shown === which}
                      onChange={() => setShown(which)}
                    />
                    {SIDE_LABEL[which]}
                  </label>
                ))}
              </fieldset>
            )}
            {body ? (
              <FootPicture
                picture={body.picture}
                footX={body.footX}
                footY={body.footY}
                onPlace={place}
              />
            ) : (
              <p role="alert" className="rounded-cozy bg-warning/10 p-3 text-sm text-warning-ink">
                Nothing of the picture is left. Clear less of it.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <FileButton
                label={`Change the ${shown}`}
                busy={opening || busy}
                onFile={(file) => void choose(shown, file)}
              />
              {opened.back ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Trash2}
                  disabled={busy}
                  onClick={() => {
                    setOpened(({ front: kept }) => ({ front: kept }));
                    setShown('front');
                    setSaid('The back picture was taken off.');
                  }}
                >
                  Remove the back
                </Button>
              ) : (
                <FileButton
                  label="Add a back"
                  add
                  busy={opening || busy}
                  onFile={(file) => void choose('back', file)}
                />
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {side && !side.clear && (
              <div className="space-y-2 rounded-cozy border border-warning/40 bg-warning/10 p-3 text-sm">
                {side.tolerance === null ? (
                  <>
                    <p className="text-warning-ink">
                      This picture has no clear area, so its background would stand on the board
                      with the figure.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        change(shown, { tolerance: FIRST_TOLERANCE });
                        setSaid('The background was cleared.');
                      }}
                    >
                      Clear the background
                    </Button>
                  </>
                ) : (
                  <>
                    <Slider
                      label="How much to clear"
                      value={side.tolerance}
                      min={2}
                      max={120}
                      step={1}
                      say={String(side.tolerance)}
                      onChange={(tolerance) => change(shown, { tolerance })}
                    />
                    <p className="text-xs text-ink-secondary">
                      Clears from the borders inwards, through colours like the border’s. It works
                      best on a plain background.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Undo2}
                      onClick={() => {
                        change(shown, { tolerance: null });
                        setSaid('The background was put back.');
                      }}
                    >
                      Undo clearing
                    </Button>
                  </>
                )}
              </div>
            )}

            {preview.front && <FigurePreview front={preview.front} back={preview.back} />}

            <Slider
              label="Size"
              value={size}
              {...SIZE}
              say={`${(size * SQUARES).toFixed(1)} squares tall`}
              onChange={setSize}
            />
            {body && (
              <>
                <Slider
                  label="Feet, left to right"
                  value={Math.round(body.footX * 1000) / 10}
                  min={0}
                  max={100}
                  step={0.5}
                  say={`${Math.round(body.footX * 100)}%`}
                  onChange={(x) => place({ x: x / 100, y: body.footY })}
                />
                <Slider
                  label="Feet, top to bottom"
                  value={Math.round(body.footY * 1000) / 10}
                  min={0}
                  max={100}
                  step={0.5}
                  say={`${Math.round(body.footY * 100)}%`}
                  onChange={(y) => place({ x: body.footX, y: y / 100 })}
                />
                {side?.foot && !side.stored && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => change(shown, { foot: null })}
                  >
                    Find the feet again
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <FigureFooter
        cancelLabel={cancelLabel}
        busy={busy}
        disabled={opening || !front || (opened.back !== undefined && !back)}
        onCancel={onCancel}
        onSave={() => {
          setProblem(null);
          save(make);
        }}
      />
    </div>
  );
}

// ── Controls ────────────────────────────────────────────────────────────────

interface FileButtonProps {
  label: string;
  busy: boolean;
  large?: boolean;
  add?: boolean;
  hint?: string;
  onFile(file: File | undefined): void;
}

/** A native file field under a button's looks: the keyboard and a finger open it alike. */
function FileButton({ label, busy, large, add, hint, onFile }: FileButtonProps) {
  const Icon = add ? ImagePlus : Upload;
  return (
    <label
      className={cn(
        'cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-brand has-focus-visible:ring-offset-2',
        'has-disabled:cursor-not-allowed has-disabled:opacity-50',
        large
          ? 'flex min-h-44 flex-col items-center justify-center gap-2 rounded-cozy border-2 border-dashed border-ink/25 bg-surface p-4 text-center hover:border-brand/60'
          : 'inline-flex min-h-9 items-center gap-2 rounded-cozy border border-ink/20 bg-surface px-3 py-1.5 text-sm font-medium hover:border-brand/60'
      )}
    >
      <Icon aria-hidden="true" className={large ? 'h-8 w-8 text-brand-ink' : 'h-4 w-4'} />
      <span className={large ? 'font-semibold' : undefined}>{label}</span>
      {hint && <span className="text-xs text-ink-secondary">{hint}</span>}
      <input
        type="file"
        accept="image/png,image/webp"
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          // The same file may be chosen again.
          event.target.value = '';
        }}
      />
    </label>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** The value in words, shown and read out. */
  say: string;
  onChange(value: number): void;
}

function Slider({ label, say, value, onChange, ...range }: SliderProps) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-ink-secondary">{say}</span>
      </span>
      <input
        type="range"
        {...range}
        value={value}
        aria-label={label}
        aria-valuetext={say}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-8 w-full cursor-pointer accent-brand"
      />
    </label>
  );
}

const CHECKS = {
  backgroundImage: 'repeating-conic-gradient(#d6d3d1 0% 25%, #f5f5f4 0% 50%)',
  backgroundSize: '16px 16px',
};

/** The picture with a mark at the feet, which follows the pointer. The sliders do the same by keyboard. */
function FootPicture({
  picture,
  footX,
  footY,
  onPlace,
}: {
  picture: HTMLCanvasElement;
  footX: number;
  footY: number;
  onPlace(share: Spot): void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext('2d')?.drawImage(picture, 0, 0);
  }, [picture]);
  const follow = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onPlace({
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    });
  };
  return (
    <div className="flex flex-col items-center gap-1 rounded-cozy bg-surface px-3 pt-3 pb-2">
      <div
        className="relative cursor-crosshair touch-none"
        style={CHECKS}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event);
        }}
      >
        <canvas
          ref={ref}
          role="img"
          aria-label="Your picture, with a mark where the feet are"
          className="block h-auto max-h-56 w-auto max-w-full md:max-h-80"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-4 w-8 -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-white bg-brand/50 outline-2 outline-black/70"
          style={{ left: `${footX * 100}%`, top: `${footY * 100}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-ink-secondary">Drag the mark to where the figure stands.</p>
    </div>
  );
}
