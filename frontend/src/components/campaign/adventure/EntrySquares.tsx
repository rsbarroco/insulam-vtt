// ============================================
// Where the party arrives, marked on a small picture of the scene's map
//
// The squares are numbered: the first character takes the first, and so on.
// Seen from above, north up, with a dot where a creature or an object stands.
// ============================================

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { sceneFromAbove } from '@/components/campaign/map/iso/sceneFromAbove';
import Button from '@/components/ui/Button';
import mapService from '@/services/map.service';
import { readScene } from '@/utils/mapScene';
import type { Square } from '@/types/adventure';

export const MOST_ENTRY_SQUARES = 20;
const MOVES: Record<string, readonly [number, number]> = {
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export default function EntrySquares({
  campaignId,
  mapId,
  squares,
  onChange,
}: {
  campaignId: string;
  mapId: string;
  squares: Square[];
  onChange: (squares: Square[]) => void;
}) {
  const { data: map, isError } = useQuery({
    queryKey: ['adventure-map', campaignId, mapId],
    queryFn: () => mapService.getMap(campaignId, mapId),
    gcTime: 0,
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cursor, setCursor] = useState<Square | null>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!map || !canvas.current || !ctx) return;
    const side = Math.max(6, Math.min(32, Math.floor(1000 / Math.max(map.width, map.height))));
    canvas.current.width = map.width * side;
    canvas.current.height = map.height * side;
    const scene = readScene(map.scene);
    if (scene)
      ctx.drawImage(sceneFromAbove(scene, null), 0, 0, map.width * side, map.height * side);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.beginPath();
    for (let x = 0; x <= map.width; x++) {
      ctx.moveTo(x * side + 0.5, 0);
      ctx.lineTo(x * side + 0.5, map.height * side);
    }
    for (let y = 0; y <= map.height; y++) {
      ctx.moveTo(0, y * side + 0.5);
      ctx.lineTo(map.width * side, y * side + 0.5);
    }
    ctx.stroke();
    const middle = ({ x, y }: Square) => [(x + 0.5) * side, (map.height - y - 0.5) * side] as const;
    ctx.fillStyle = '#8b2f2f';
    for (const token of map.tokens ?? []) {
      if (token.characterId) continue;
      ctx.beginPath();
      ctx.arc(...middle(token.position), side * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(side * 0.7)}px sans-serif`;
    squares.forEach((square, i) => {
      const [x, y] = middle(square);
      ctx.fillStyle = '#1f4e8c';
      ctx.fillRect(x - side / 2, y - side / 2, side, side);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(i + 1), x, y + 1);
    });
    if (cursor) {
      const [x, y] = middle(cursor);
      ctx.strokeStyle = '#ffd34d';
      ctx.lineWidth = Math.max(2, side / 8);
      ctx.strokeRect(x - side / 2, y - side / 2, side, side);
      ctx.lineWidth = 1;
    }
  }, [map, squares, cursor]);

  if (isError) return <p className="text-sm text-danger-ink">The map could not be read.</p>;
  if (!map) return <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading the map" />;

  const toggle = (square: Square) => {
    const kept = squares.filter((s) => s.x !== square.x || s.y !== square.y);
    if (kept.length < squares.length) onChange(kept);
    else if (squares.length < MOST_ENTRY_SQUARES) onChange([...squares, square]);
  };
  const press = (event: MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - box.left) / box.width) * map.width);
    const y = map.height - 1 - Math.floor(((event.clientY - box.top) / box.height) * map.height);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    setCursor(null);
    toggle({ x, y });
  };
  const keys = (event: KeyboardEvent) => {
    const at = cursor ?? squares[0] ?? { x: 0, y: 0 };
    const move = MOVES[event.key];
    if (move) {
      setCursor({
        x: Math.min(map.width - 1, Math.max(0, at.x + move[0])),
        y: Math.min(map.height - 1, Math.max(0, at.y + move[1])),
      });
    } else if (event.key === 'Enter' || event.key === ' ') toggle(at);
    else return;
    event.preventDefault();
  };
  const picture = map.scene ? '' : map.imageUrl;

  return (
    <div className="space-y-1">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`Entry squares on ${map.name}: ${squares.length} marked. Move with the arrow keys, mark with Enter.`}
        onClick={press}
        onKeyDown={keys}
        onBlur={() => setCursor(null)}
        className="block w-full cursor-crosshair rounded-sm border border-moss-green/30 bg-surface bg-[length:100%_100%]"
        style={{
          aspectRatio: `${map.width} / ${map.height}`,
          ...(picture ? { backgroundImage: `url(${JSON.stringify(picture)})` } : {}),
        }}
      />
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-secondary">
        <span className="flex-1">
          Press a square to mark it, and again to take it off. The first character stands on 1. Dots
          are what already stands there.
        </span>
        {squares.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>
            Clear
          </Button>
        )}
      </p>
    </div>
  );
}
