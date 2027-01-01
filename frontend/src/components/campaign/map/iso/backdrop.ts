// ============================================
// What lies round the board in the tactical view
//
// The board would end in a hard cut on the bare page. A band of ground a few
// squares wide lies round it instead, at the foot of its edge, and fades into
// the page, so it suits a light theme and a dark one alike. It has a canvas of
// its own under the board's, drawn again only when the camera, the size or
// what it shows changes: a frame of the board costs nothing more for it.
//
// Beyond the board there is nothing to know. While any square is unknown to
// the viewer, a band that would be taken from the ground is plain darkness,
// so that it tells nothing of what is under the fog.
// ============================================

import { GROUNDS, type Backdrop, type MapScene } from '@/utils/mapScene';
import { clear, noise, smoothstep } from './artColour';
import { groundTile, makeCanvas } from './groundArt';
import { isoMetrics, projectPoint, type IsoView, type Point } from './projection';
import { DARK } from './sceneSight';

/** What is drawn: a chosen backdrop, or darkness where something is unknown. */
export type Surroundings = Backdrop | 'dark';

/** How far the band reaches, in squares. */
export const BAND = 5;
/** The foot of the board's edge is this far below the board, in height steps (as drawTerrain's rim). */
const RIM = 2;

const SUGGESTS: Record<(typeof GROUNDS)[number], Backdrop> = {
  none: 'none',
  grass: 'meadow',
  dirt: 'meadow',
  stone: 'stone',
  cobble: 'stone',
  sand: 'sand',
  water: 'sea',
  snow: 'snow',
  wood: 'stone',
  lava: 'stone',
  rock: 'stone',
};

/**
 * What lies round a board: what the DM chose, or what most of the squares
 * along its edge suggest. Water counts only where it is most of the edge, so
 * that a river does not make a sea.
 */
export function surroundings(scene: MapScene | null, someUnknown: boolean): Surroundings {
  if (scene?.backdrop) return scene.backdrop;
  if (someUnknown) return 'dark';
  if (!scene) return 'none';
  const { cols, rows, ground } = scene;
  const votes = new Map<Backdrop, number>();
  let all = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (x > 0 && y > 0 && x < cols - 1 && y < rows - 1) continue;
      const kind = SUGGESTS[GROUNDS[ground[y * cols + x]] ?? 'none'];
      votes.set(kind, (votes.get(kind) ?? 0) + 1);
      all++;
    }
  }
  if ((votes.get('sea') ?? 0) * 2 <= all) votes.delete('sea');
  let best: Backdrop = 'none';
  for (const [kind, count] of votes) if (count > (votes.get(best) ?? 0)) best = kind;
  return best;
}

const LOOKS: Record<
  Exclude<Surroundings, 'none' | 'dark'>,
  { ground: (typeof GROUNDS)[number]; haze: string; most: number; dim: number }
> = {
  meadow: { ground: 'grass', haze: '#7fa35c', most: 0.6, dim: 0.06 },
  sand: { ground: 'sand', haze: '#d3bb87', most: 0.6, dim: 0.05 },
  snow: { ground: 'snow', haze: '#d9e3ec', most: 0.55, dim: 0.08 },
  sea: { ground: 'water', haze: '#4d92ad', most: 0.45, dim: 0.12 },
  stone: { ground: 'stone', haze: '#4a4556', most: 0.55, dim: 0.5 },
};

/** How strong the band is at a point, counted in squares from the board's edge. */
export function bandAt(distance: number, wobble: number): number {
  if (distance >= BAND) return 0;
  return 1 - smoothstep(0.5, BAND - 0.4, distance + (wobble - 0.5) * 1.7 * Math.min(1, distance));
}

let last: { key: string; canvas: HTMLCanvasElement; level: number } | null = null;

/** The band from above, `level` pixels to a square, with the board's own place left dark. */
function bandPicture(kind: Surroundings, cols: number, rows: number) {
  const key = `${kind}:${cols}x${rows}`;
  if (last?.key === key) return last;
  const wide = cols + BAND * 2;
  const high = rows + BAND * 2;
  const level = Math.max(2, Math.min(32, Math.floor(1500 / Math.max(wide, high))));
  const canvas = makeCanvas(wide * level, high * level);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  const shade = `rgb(${DARK.join(', ')})`;
  if (kind === 'none' || kind === 'dark') {
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  } else {
    const look = LOOKS[kind];
    const tile = groundTile(look.ground, 32);
    ctx.save();
    ctx.scale(level / 32, level / 32);
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, wide * 32, high * 32);
    }
    ctx.restore();
    ctx.fillStyle = shade;
    ctx.globalAlpha = look.dim;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
  }

  // Its strength at a few points to a square, laid over it smoothly.
  const per = Math.min(4, level);
  const small = makeCanvas(wide * per, high * per);
  const smallCtx = small.getContext('2d');
  const image = smallCtx?.createImageData?.(small.width, small.height);
  const haze = makeCanvas(small.width, small.height);
  const hazeCtx = haze.getContext('2d');
  const veil = hazeCtx?.createImageData?.(small.width, small.height);
  if (!smallCtx || !image || !hazeCtx || !veil) return null;
  const tint = kind === 'none' || kind === 'dark' ? null : LOOKS[kind];
  const rgb = (tint ? clear(tint.haze, 1).match(/\d+/g)! : []).map(Number);
  for (let j = 0; j < small.height; j++) {
    for (let i = 0; i < small.width; i++) {
      const x = (i + 0.5) / per - BAND;
      const y = (j + 0.5) / per - BAND;
      const distance = Math.hypot(Math.max(0, -x, x - cols), Math.max(0, -y, y - rows));
      const at = (j * small.width + i) * 4;
      const strength =
        kind === 'none'
          ? 0.34 * (1 - smoothstep(0, 1.6, distance))
          : bandAt(
              kind === 'dark' ? Math.max(0, distance - 1.2) * (BAND / (BAND - 1.2)) : distance,
              noise(x * 0.55, y * 0.55, 3) * 0.7 + noise(x * 1.4, y * 1.4, 4) * 0.3
            );
      image.data[at + 3] = strength * 255;
      if (!tint) continue;
      // Farther off, the ground is lost in one colour; at the foot of the board it is in its shade.
      const foot = 0.42 * (1 - smoothstep(0, 0.9, distance));
      const far = tint.most * smoothstep(0.4, BAND * 0.8, distance);
      const colour = foot > far ? DARK : rgb;
      for (let c = 0; c < 3; c++) veil.data[at + c] = colour[c];
      veil.data[at + 3] = Math.max(foot, far) * 255;
    }
  }
  ctx.imageSmoothingEnabled = true;
  if (tint) {
    hazeCtx.putImageData(veil, 0, 0);
    ctx.drawImage(haze, 0, 0, width, height);
  }
  smallCtx.putImageData(image, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(small, 0, 0, width, height);
  last = { key, canvas, level };
  return last;
}

/** Draw what lies round the board, under where drawIsoScene draws it with the same camera. */
export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  view: IsoView,
  camera: { readonly zoom: number; readonly pan: Point },
  canvas: { width: number; height: number },
  kind: Surroundings,
  /** How dark the open ground is, 0 to 1. */
  night: number
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const band = bandPicture(kind, view.cols, view.rows);
  if (!band) return;
  // Darkness lies round the squares themselves, whose edge is not to be made out.
  const down = (kind === 'dark' ? RIM / 2 : RIM) * isoMetrics(view.gridSize).stepH;
  const o = projectPoint(-BAND, view.rows + BAND, 0, view);
  const x = projectPoint(1 - BAND, view.rows + BAND, 0, view);
  const y = projectPoint(-BAND, view.rows + BAND - 1, 0, view);
  const k = camera.zoom / band.level;
  ctx.setTransform(
    (x.x - o.x) * k,
    (x.y - o.y) * k,
    (y.x - o.x) * k,
    (y.y - o.y) * k,
    o.x * camera.zoom + camera.pan.x,
    (o.y + down) * camera.zoom + camera.pan.y
  );
  ctx.drawImage(band.canvas, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (night <= 0 || kind === 'none' || kind === 'dark') return;
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = `rgba(${DARK.join(', ')}, ${night})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-over';
}
