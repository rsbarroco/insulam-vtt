// ============================================
// CreateMapModal Component
// Modal for DMs to create a new campaign map
// ============================================

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { MapPin, Loader2, ZoomIn, ZoomOut, Sparkles } from 'lucide-react';
import { sceneFromAbove } from './map/iso/sceneFromAbove';
import { blankScene, GROUNDS, type Ground, type MapScene } from '@/utils/mapScene';
import { buildReadyScene, READY_SCENES, readySceneInfo, type ReadySceneId } from '@/utils/readyScenes';
import { api } from '@/services/api';
import mapService from '@/services/map.service';
import type { Asset, CampaignMap, CreateMapRequest } from '@/types';
import { AssetType } from '@/types';
import AssetPicker from '@/components/assets/AssetPicker';
import { detectMapGrid, type GridDetectionResult } from '@/utils/detectMapGrid';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { unstretched } from '@/utils/pictureSquares';
import { withinMapLimits, feetPerSquareWithinLimits } from '@/utils/mapSize';
import { Button, Modal } from '@/components/ui';
import NumberField from '@/components/ui/NumberField';

interface CreateMapModalProps {
  isOpen: boolean;
  campaignId: string;
  onClose: () => void;
  onCreated: (map: CampaignMap) => void;
}

// ============================================
// MapPreviewCanvas
// Renders the selected map image with a grid overlay so the DM
// can verify their Width/Height/GridSize settings line up with
// any existing grid baked into the image.
// ============================================

const PREVIEW_PX = 280;

function MapPreviewCanvas({
  imageUrl,
  width,
  height,
  gridSize,
  zoom,
}: {
  imageUrl: string | null;
  width: number;
  height: number;
  gridSize: number;
  zoom: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear with parchment background
    ctx.clearRect(0, 0, PREVIEW_PX, PREVIEW_PX);
    ctx.fillStyle = '#E8E0D0';
    ctx.fillRect(0, 0, PREVIEW_PX, PREVIEW_PX);

    if (!imageUrl) {
      ctx.fillStyle = '#9C8E7A';
      ctx.font = '13px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Select a map image', PREVIEW_PX / 2, PREVIEW_PX / 2 - 10);
      ctx.fillText('to preview the grid', PREVIEW_PX / 2, PREVIEW_PX / 2 + 10);
      return;
    }

    const mapPixelW = width * gridSize;
    const mapPixelH = height * gridSize;

    // Scale the entire map to fit inside PREVIEW_PX, then apply zoom on top
    const baseScale = Math.min(PREVIEW_PX / mapPixelW, PREVIEW_PX / mapPixelH);
    const scale = baseScale * zoom;

    const drawW = mapPixelW * scale;
    const drawH = mapPixelH * scale;
    // Center the scaled map in the preview canvas
    const offsetX = (PREVIEW_PX - drawW) / 2;
    const offsetY = (PREVIEW_PX - drawH) / 2;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!canvasRef.current) return;
      const c = canvasRef.current;
      const cx = c.getContext('2d');
      if (!cx) return;

      // Redraw background (image load is async; state may have changed by now)
      cx.clearRect(0, 0, PREVIEW_PX, PREVIEW_PX);
      cx.fillStyle = '#E8E0D0';
      cx.fillRect(0, 0, PREVIEW_PX, PREVIEW_PX);

      // Map image
      cx.drawImage(img, offsetX, offsetY, drawW, drawH);

      // Grid overlay — clipped to the map bounds so lines don't bleed outside
      const cellSize = gridSize * scale;
      cx.save();
      cx.beginPath();
      cx.rect(offsetX, offsetY, drawW, drawH);
      cx.clip();

      cx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      cx.lineWidth = 1;

      for (let x = 0; x <= width; x++) {
        cx.beginPath();
        cx.moveTo(offsetX + x * cellSize, offsetY);
        cx.lineTo(offsetX + x * cellSize, offsetY + drawH);
        cx.stroke();
      }
      for (let y = 0; y <= height; y++) {
        cx.beginPath();
        cx.moveTo(offsetX, offsetY + y * cellSize);
        cx.lineTo(offsetX + drawW, offsetY + y * cellSize);
        cx.stroke();
      }

      cx.restore();
    };
    img.src = imageUrl;
  }, [imageUrl, width, height, gridSize, zoom]);

  return (
    <canvas
      ref={canvasRef}
      width={PREVIEW_PX}
      height={PREVIEW_PX}
      className="w-full rounded-sm border border-moss-green/30 bg-parchment/50"
      style={{ aspectRatio: '1 / 1' }}
      aria-label="Grid alignment preview"
    />
  );
}

// ============================================
// DimensionField
// Number input paired with a range slider for easier adjustment
// ============================================

function DimensionField({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
}) {
  return (
    <div>
      <label className="block text-xs text-stone-gray/70 mb-1">{label}</label>
      <NumberField
        value={value}
        // A number on its way to another, out of range, is not a size yet.
        onChange={(v) => {
          if (v >= min && v <= max) onChange(v);
        }}
        min={min}
        max={max}
        className="input-cozy"
      />
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="w-full mt-1.5 accent-moss-green cursor-pointer"
        aria-label={`${label} slider`}
      />
    </div>
  );
}

// ============================================
// Starting without a picture: one ground all over, or a ready scene
// ============================================

type StartFrom = 'picture' | 'ground' | 'ready';

const STARTS: ReadonlyArray<{ id: StartFrom; label: string }> = [
  { id: 'picture', label: 'A picture' },
  { id: 'ground', label: 'Blank ground' },
  { id: 'ready', label: 'A ready scene' },
];

const BASE_GROUNDS = GROUNDS.filter((ground) => ground !== 'none');

/** A scene drawn from above, as the top-down view will show it. */
function ScenePreview({ scene, className }: { scene: MapScene; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const picture = sceneFromAbove(scene, null, 700_000);
    canvas.width = picture.width;
    canvas.height = picture.height;
    ctx.drawImage(picture, 0, 0);
  }, [scene]);
  return <canvas ref={ref} width={96} height={72} className={className} aria-hidden="true" />;
}

const choiceClass = (on: boolean) =>
  `rounded-lg border p-2 text-left text-sm text-ink transition-colors ${
    on ? 'border-brand ring-2 ring-brand bg-surface' : 'border-moss-green/30 bg-surface/60 hover:border-moss-green/60'
  }`;

function GroundChoice({ value, onChange }: { value: Ground; onChange: (ground: Ground) => void }) {
  const samples = useMemo(() => BASE_GROUNDS.map((ground) => ({ ground, scene: blankScene(3, 2, ground) })), []);
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="group" aria-label="Ground to start with">
      {samples.map(({ ground, scene }) => (
        <button
          key={ground}
          type="button"
          aria-pressed={value === ground}
          onClick={() => onChange(ground)}
          className={`${choiceClass(value === ground)} capitalize`}
        >
          <ScenePreview scene={scene} className="mb-1 block w-full rounded-sm" />
          {ground}
        </button>
      ))}
    </div>
  );
}

function ReadyChoice({ value, onChange }: { value: ReadySceneId; onChange: (id: ReadySceneId) => void }) {
  const samples = useMemo(
    () => READY_SCENES.map((id) => ({ id, ...readySceneInfo(id), scene: buildReadyScene(id).scene })),
    []
  );
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Ready scene to start from">
      {samples.map(({ id, name, about, cols, rows, scene }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={choiceClass(value === id)}
        >
          <ScenePreview scene={scene} className="mb-2 block w-full rounded-sm" />
          <span className="block font-medium">{name}</span>
          <span className="block text-xs text-ink-muted">
            {about} {cols}×{rows} squares.
          </span>
        </button>
      ))}
    </div>
  );
}

// ============================================
// CreateMapModal
// ============================================

export default function CreateMapModal({
  isOpen,
  campaignId,
  onClose,
  onCreated,
}: CreateMapModalProps) {
  // What the map starts from
  const [startFrom, setStartFrom] = useState<StartFrom>('picture');
  const [baseGround, setBaseGround] = useState<Ground>('grass');
  const [readyScene, setReadyScene] = useState<ReadySceneId>(READY_SCENES[0]);

  // Asset selection
  const [mapAssetId, setMapAssetId] = useState<string | null>(null);
  const [spiritAssetId, setSpiritAssetId] = useState<string | null>(null);

  // Map metadata
  const [name, setName] = useState('');
  const [width, setWidth] = useState(20);
  const [height, setHeight] = useState(20);
  const [gridSize, setGridSize] = useState(50);
  const [feetPreset, setFeetPreset] = useState<'5' | '10' | 'custom'>('5');
  const [feetCustom, setFeetCustom] = useState(5);
  const [diagonalRule, setDiagonalRule] = useState<'flat' | 'alternating'>('flat');

  // Preview zoom (1 = fit-to-preview, higher zooms in)
  const [previewZoom, setPreviewZoom] = useState(1);

  // Auto-detected grid suggestion
  const [detectedGrid, setDetectedGrid] = useState<GridDetectionResult | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  const feetPerSquare = feetPreset === 'custom' ? feetCustom : parseInt(feetPreset);

  // Submit state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset all state when the modal closes
  useEffect(() => {
    if (!isOpen) {
      setStartFrom('picture');
      setBaseGround('grass');
      setReadyScene(READY_SCENES[0]);
      setMapAssetId(null);
      setSpiritAssetId(null);
      setName('');
      setWidth(20);
      setHeight(20);
      setGridSize(50);
      setFeetPreset('5');
      setFeetCustom(5);
      setDiagonalRule('flat');
      setPreviewZoom(1);
      setDetectedGrid(null);
      setIsDetecting(false);
      setError(null);
    }
  }, [isOpen]);

  // When the map image changes, attempt to auto-detect the grid
  useEffect(() => {
    if (!mapAssetId) {
      setDetectedGrid(null);
      return;
    }
    let cancelled = false;
    setIsDetecting(true);
    setDetectedGrid(null);
    detectMapGrid(api.getAssetUrl(mapAssetId, 'maps'))
      .then((result) => {
        if (!cancelled) setDetectedGrid(result);
      })
      .catch(() => { /* detection failure is non-fatal */ })
      .finally(() => { if (!cancelled) setIsDetecting(false); });
    return () => { cancelled = true; };
  }, [mapAssetId]);

  // The picture's own size, to say when the squares would stretch it.
  const [pictureSize, setPictureSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    setPictureSize(null);
    if (!mapAssetId) return;
    const picture = new Image();
    picture.onload = () =>
      setPictureSize({ width: picture.naturalWidth, height: picture.naturalHeight });
    picture.src = api.getAssetUrl(mapAssetId, 'maps');
    return () => {
      picture.onload = null;
    };
  }, [mapAssetId]);
  const fitting = startFrom === 'picture' && pictureSize ? unstretched(pictureSize, { width, height }) : null;

  const handleMapAssetSelect = (asset: Asset | null) => {
    setMapAssetId(asset?.id ?? null);
    setPreviewZoom(1); // reset zoom when switching images
  };

  const applyDetectedGrid = () => {
    if (!detectedGrid) return;
    const fitted = withinMapLimits(detectedGrid);
    setWidth(fitted.width);
    setHeight(fitted.height);
    setGridSize(fitted.gridSize);
    setDetectedGrid(null); // dismiss banner after applying
  };

  const handleSpiritAssetSelect = (asset: Asset | null) => {
    setSpiritAssetId(asset?.id ?? null);
  };

  const canSubmit = (startFrom !== 'picture' || !!mapAssetId) && name.trim().length > 0 && !isSubmitting;

  const handleClose = useCallback(() => onClose(), [onClose]);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const data: CreateMapRequest = {
        name: name.trim(),
        ...(startFrom === 'ready'
          ? { readyScene } // It has its own size.
          : startFrom === 'ground'
            ? { baseGround, width, height }
            : { imageUrl: mapAssetId!, width, height }),
        gridSize,
        feetPerSquare,
        diagonalRule,
        ...(startFrom === 'picture' && spiritAssetId ? { spiritLayerUrl: spiritAssetId } : {}),
      };
      const map = await mapService.createMap(campaignId, data);
      onCreated(map);
      onClose();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
          'Failed to create map. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const ready = readySceneInfo(readyScene);
  const size = startFrom === 'ready' ? { width: ready.cols, height: ready.rows } : { width, height };
  const blankPreview = useMemo(() => blankScene(width, height, baseGround), [width, height, baseGround]);

  // URL for the preview canvas — derived from the selected asset ID
  const previewImageUrl = mapAssetId ? api.getAssetUrl(mapAssetId, 'maps') : null;

  if (!isOpen) return null;

  return (
    <Modal open={isOpen} onClose={handleClose} title="Create Map" icon={MapPin} size="xl" closeDisabled={isSubmitting}>
            {/* Body */}
            <div className="space-y-6">
              {/* Error */}
              {error && (
                <div role="alert" className="p-3 bg-danger/10 border border-danger/20 rounded-lg text-danger-ink text-sm">
                  {error}
                </div>
              )}

              <div>
                <span className="block text-sm font-medium text-stone-gray mb-2">Start from</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Start from">
                  {STARTS.map(({ id, label }) => (
                    <Button
                      key={id}
                      size="sm"
                      variant={startFrom === id ? 'primary' : 'ghost'}
                      aria-pressed={startFrom === id}
                      onClick={() => setStartFrom(id)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                {startFrom !== 'picture' && (
                  <p className="mt-2 text-xs text-ink-muted">
                    Add ground and scenery in the tactical view, with the Build tools. A picture can be added later in Edit Map.
                  </p>
                )}
              </div>

              {startFrom === 'ground' && <GroundChoice value={baseGround} onChange={setBaseGround} />}
              {startFrom === 'ready' && <ReadyChoice value={readyScene} onChange={setReadyScene} />}

              {/* Map Image. Upload New offers the DM's personal library,
                  selected at first, or the campaign's. Every member can
                  browse the campaign's library, and a prepared map's picture
                  is the DM's until they switch to it, which a personal
                  picture is (players read it only through the map on
                  screen); a campaign picture stays with the table if the DM
                  leaves. */}
              {startFrom === 'picture' && (
                <>
              <AssetPicker
                label="Map Image"
                required
                type={AssetType.MAP}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image to get started."
                selectedAssetId={mapAssetId}
                onSelect={handleMapAssetSelect}
                campaignOption={campaignId}
              />

              {/* Spirit Layer, uploaded the same way */}
              <AssetPicker
                label="Spirit Layer Image (optional)"
                type={AssetType.MAP}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image to get started."
                selectedAssetId={spiritAssetId}
                onSelect={handleSpiritAssetSelect}
                campaignOption={campaignId}
              />
                </>
              )}

              {/* Map Name */}
              <div>
                <label className="block text-sm font-medium text-stone-gray mb-1">
                  Map Name <span className="text-danger-ink">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Tavern Interior, World Map..."
                  className="input-cozy"
                  maxLength={100}
                />
              </div>

              {/* Two-column section: controls (left) + grid preview (right) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">

                {/* ── Left: Dimensions + Grid Settings ── */}
                <div className="space-y-6">

                  {/* Map Dimensions */}
                  <div>
                    <label className="block text-sm font-medium text-stone-gray mb-3">
                      Map Dimensions
                    </label>
                    <div className="space-y-3">
                      {startFrom !== 'ready' && (<>
                      <DimensionField
                        label="Width (grid squares)"
                        value={width}
                        onChange={setWidth}
                        min={MAP_LIMITS.minSide}
                        max={MAP_LIMITS.maxSide}
                      />
                      <DimensionField
                        label="Height (grid squares)"
                        value={height}
                        onChange={setHeight}
                        min={MAP_LIMITS.minSide}
                        max={MAP_LIMITS.maxSide}
                      />
                      </>)}
                      <DimensionField
                        label="Grid Size (px/square)"
                        value={gridSize}
                        onChange={setGridSize}
                        min={MAP_LIMITS.minGridSize}
                        max={MAP_LIMITS.maxGridSize}
                      />
                    </div>
                    {fitting && (
                      <div role="status" className="mt-2 rounded-lg border border-warning/30 bg-warning/10 p-2 text-xs text-ink">
                        <p>
                          The picture is {pictureSize!.width}×{pictureSize!.height} pixels: {width}×{height} squares
                          would stretch it out of shape.
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setWidth(fitting.width);
                            setHeight(fitting.height);
                          }}
                        >
                          Use {fitting.width}×{fitting.height}
                        </Button>
                      </div>
                    )}
                    <p className="text-xs text-stone-gray/50 mt-2">
                      Canvas will be {size.width * gridSize}×{size.height * gridSize}px
                    </p>
                  </div>

                  {/* Grid Settings */}
                  <div className="border border-moss-green/20 rounded-lg p-4 space-y-4 bg-moss-green/5">
                    <h3 className="text-sm font-medium text-brand-ink">Grid Settings</h3>

                    {/* Grid Scale */}
                    <div>
                      <label className="block text-xs font-medium text-stone-gray mb-2">Grid Scale</label>
                      <div className="flex gap-2 flex-wrap">
                        {(['5', '10'] as const).map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setFeetPreset(v)}
                            className={`px-3 py-1.5 rounded-lg text-sm transition-colors border ${
                              feetPreset === v
                                ? 'bg-moss-green text-brand-text border-moss-green'
                                : 'bg-paper-white text-stone-gray border-moss-green/30 hover:border-moss-green/60'
                            }`}
                          >
                            {v} ft
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setFeetPreset('custom')}
                          className={`px-3 py-1.5 rounded-lg text-sm transition-colors border ${
                            feetPreset === 'custom'
                              ? 'bg-moss-green text-brand-text border-moss-green'
                              : 'bg-paper-white text-stone-gray border-moss-green/30 hover:border-moss-green/60'
                          }`}
                        >
                          Custom
                        </button>
                        {feetPreset === 'custom' && (
                          <input
                            type="number"
                            value={feetCustom}
                            onChange={(e) => setFeetCustom(feetPerSquareWithinLimits(e.target.value))}
                            min={MAP_LIMITS.minFeetPerSquare}
                            max={MAP_LIMITS.maxFeetPerSquare}
                            className="input-cozy w-20"
                            placeholder="ft"
                          />
                        )}
                      </div>
                      <p className="text-xs text-stone-gray/50 mt-1">How many feet each grid square represents.</p>
                    </div>

                    {/* Diagonal Movement */}
                    <div>
                      <label className="block text-xs font-medium text-stone-gray mb-2">Diagonal Movement</label>
                      <div className="space-y-2">
                        <label className="flex items-start gap-3 cursor-pointer group">
                          <input
                            type="radio"
                            name="diagonalRule-create"
                            value="flat"
                            checked={diagonalRule === 'flat'}
                            onChange={() => setDiagonalRule('flat')}
                            className="mt-0.5 accent-moss-green"
                          />
                          <div>
                            <span className="text-sm text-stone-gray group-hover:text-brand-ink transition-colors">
                              Flat — every square costs the same
                            </span>
                            <p className="text-xs text-stone-gray/50">D&D 5e default</p>
                          </div>
                        </label>
                        <label className="flex items-start gap-3 cursor-pointer group">
                          <input
                            type="radio"
                            name="diagonalRule-create"
                            value="alternating"
                            checked={diagonalRule === 'alternating'}
                            onChange={() => setDiagonalRule('alternating')}
                            className="mt-0.5 accent-moss-green"
                          />
                          <div>
                            {/* TODO(ui): this reads 5/10/5/10 ft whatever the Grid Scale;
                                at 10 ft a square it is 10/20/10/20 ft. Word it from the
                                scale, or as "every second diagonal costs double". */}
                            <span className="text-sm text-stone-gray group-hover:text-brand-ink transition-colors">
                              Alternating — 5/10/5/10 ft diagonals
                            </span>
                            <p className="text-xs text-stone-gray/50">Pathfinder 2e default</p>
                          </div>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── Right: Grid Preview + Zoom ── */}
                {startFrom === 'ground' && (
                  <div className="space-y-3">
                    <span className="block text-sm font-medium text-stone-gray">Preview</span>
                    <ScenePreview scene={blankPreview} className="block max-h-80 max-w-full rounded-sm border border-moss-green/30" />
                  </div>
                )}
                {startFrom === 'picture' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-stone-gray">Grid Preview</label>
                    <div className="flex items-center gap-2">
                      {isDetecting && (
                        <span className="flex items-center gap-1 text-xs text-stone-gray/50">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Analysing…
                        </span>
                      )}
                      <span className="text-xs text-stone-gray/50 tabular-nums">{previewZoom.toFixed(2)}×</span>
                    </div>
                  </div>

                  <MapPreviewCanvas
                    imageUrl={previewImageUrl}
                    width={width}
                    height={height}
                    gridSize={gridSize}
                    zoom={previewZoom}
                  />

                  {/* Zoom control */}
                  <div className="flex items-center gap-2">
                    <ZoomOut className="w-4 h-4 text-stone-gray/50 shrink-0" />
                    <input
                      type="range"
                      min="0.1"
                      max="4"
                      step="0.05"
                      value={previewZoom}
                      onChange={(e) => setPreviewZoom(parseFloat(e.target.value))}
                      className="flex-1 accent-moss-green cursor-pointer"
                      aria-label="Preview zoom level"
                    />
                    <ZoomIn className="w-4 h-4 text-stone-gray/50 shrink-0" />
                  </div>

                  {/* Auto-detect suggestion banner */}
                  {detectedGrid && (
                    <div className="flex items-start gap-2 p-2.5 bg-warning/10 border border-warning/30 rounded-lg">
                      <Sparkles className="w-4 h-4 text-warning-ink shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-warning-ink">Grid detected</p>
                        <p className="text-xs text-warning-ink mt-0.5">
                          {detectedGrid.width}×{detectedGrid.height} squares · {detectedGrid.gridSize}px/sq
                          <span className="text-warning-ink ml-1">
                            ({Math.round(detectedGrid.confidence * 100)}% confidence)
                          </span>
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={applyDetectedGrid}
                          className="text-xs px-2 py-1 bg-warning/15 border border-warning/30 text-warning-ink rounded-sm hover:bg-warning/25 transition-colors"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetectedGrid(null)}
                          className="text-xs px-2 py-1 text-warning-ink hover:text-warning-ink transition-colors"
                          aria-label="Dismiss suggestion"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )}

                  {!isDetecting && !detectedGrid && mapAssetId && (
                    <p className="text-xs text-stone-gray/50 text-center leading-relaxed">
                      No grid detected automatically.<br />Use the sliders to align manually.
                    </p>
                  )}

                  {!mapAssetId && (
                    <p className="text-xs text-stone-gray/50 text-center leading-relaxed">
                      Zoom in to verify the grid aligns<br />with the lines on your map image.
                    </p>
                  )}
                </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="sticky bottom-0 bg-parchment/80 backdrop-blur-xs border-t border-moss-green/20 px-6 py-4 flex items-center justify-end gap-3">
              <Button
                type="button"
                onClick={onClose}
                variant="secondary"
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Create Map
              </Button>
            </div>
    </Modal>
  );
}
