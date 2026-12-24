// ============================================
// FigurePreview — a figure on its tile, facing each of the four ways
//
// Drawn by the tactical scene's own code, so what stands here is what stands
// on the board.
// ============================================

import { useEffect, useRef } from 'react';
import {
  drawStandingToken,
  figureBox,
  figureSide,
  type FigurePicture,
  type IsoFigure,
  type IsoToken,
} from '@/components/campaign/map/iso/drawFigures';
import {
  cellDiamond,
  footprintCentre,
  type IsoView,
} from '@/components/campaign/map/iso/projection';
import type { Facing } from '@/figures/types';

/** One side of the figure as it is being made: a picture and its foot, as shares of it. */
export interface PreviewSide {
  picture: FigurePicture;
  footX: number;
  footY: number;
  scale: number;
}

const VIEW: IsoView = { cols: 1, rows: 1, gridSize: 100, rotation: 0 };
const CELL = { x: 0, y: 0 };
/** The box each is drawn in, in iso pixels, and where in it the tile's middle is. */
const BOX = { width: 164, height: 230, foot: 184 };

/** In the order a figure is turned round, starting towards the viewer. */
const FACINGS: ReadonlyArray<{ facing: Facing; label: string }> = [
  { facing: 1, label: 'East' },
  { facing: 2, label: 'South' },
  { facing: 3, label: 'West' },
  { facing: 0, label: 'North' },
];

function drawOnTile(
  ctx: CanvasRenderingContext2D,
  facing: Facing,
  front: PreviewSide,
  back?: PreviewSide
): void {
  const { side } = figureSide(facing, VIEW);
  const { picture, ...place } = (side === 'back' && back) || front;
  const figure: IsoFigure = { kind: 'picture', front: picture, ...place };
  const token: IsoToken = {
    id: 'preview',
    cell: CELL,
    size: { width: 1, height: 1 },
    image: undefined,
    colour: '#5f7a5a',
    alpha: 1,
    figure,
    facing,
  };
  const foot = footprintCentre(CELL, token.size, 0, VIEW);
  const box = figureBox({ ...token, figure }, foot, VIEW);
  // A tall figure is seen from further away, tile and all.
  const zoom = Math.min(
    1,
    (BOX.foot - 6) / (foot.y - box.y),
    (BOX.width / 2 - 2) / Math.max(foot.x - box.x, box.x + box.width - foot.x)
  );
  ctx.translate(BOX.width / 2, BOX.foot);
  ctx.scale(zoom, zoom);
  ctx.translate(-foot.x, -foot.y);

  const { top, right, bottom, left } = cellDiamond(CELL, 0, VIEW);
  ctx.beginPath();
  for (const corner of [top, right, bottom, left]) ctx.lineTo(corner.x, corner.y);
  ctx.closePath();
  ctx.fillStyle = '#b9b39c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawStandingToken(ctx, token, { view: VIEW, heights: null }, zoom);
}

function Tile({
  facing,
  label,
  front,
  back,
}: {
  facing: Facing;
  label: string;
  front: PreviewSide;
  back?: PreviewSide;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const density = 2;
    canvas.width = BOX.width * density;
    canvas.height = BOX.height * density;
    ctx.scale(density, density);
    drawOnTile(ctx, facing, front, back);
  }, [facing, front, back]);
  return (
    <figure className="min-w-0">
      <canvas
        ref={ref}
        role="img"
        aria-label={`The figure facing ${label.toLowerCase()}`}
        className="block w-full"
        style={{ aspectRatio: `${BOX.width} / ${BOX.height}` }}
      />
      <figcaption className="text-center text-xs text-ink-secondary">{label}</figcaption>
    </figure>
  );
}

export default function FigurePreview({ front, back }: { front: PreviewSide; back?: PreviewSide }) {
  return (
    <div className="grid grid-cols-4 gap-1 rounded-cozy bg-surface p-2">
      {FACINGS.map(({ facing, label }) => (
        <Tile key={facing} facing={facing} label={label} front={front} back={back} />
      ))}
    </div>
  );
}
