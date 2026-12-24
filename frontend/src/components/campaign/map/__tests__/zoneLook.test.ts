import { describe, expect, it, vi } from 'vitest';
import { drawZones } from '../layers/drawZones';
import { drawIsoZoneNames, drawIsoZonesOn } from '../iso/drawIsoZones';
import { drawZoneNames, edgeSpots, zoneLook } from '../zoneLook';

/** A context that keeps the colours it filled and stroked with, the dashes and the text. */
function recorder() {
  const log = {
    fills: [] as string[],
    strokes: [] as string[],
    dashes: [] as number[][],
    texts: [] as Array<{ text: string; x: number; y: number }>,
  };
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 6 }),
    fill() {
      log.fills.push(this.fillStyle);
    },
    stroke() {
      log.strokes.push(this.strokeStyle);
    },
    setLineDash: (dash: number[]) => log.dashes.push(dash),
    fillText: (text: string, x: number, y: number) => log.texts.push({ text, x, y }),
  };
  return { log, ctx: ctx as unknown as CanvasRenderingContext2D };
}

const look = (spell: string, damageType?: string) => zoneLook({ spell, damageType });

describe('zoneLook', () => {
  it('tells fire, ice, light and shadow apart by more than the colour', () => {
    const looks = ['Wall of Fire', 'Wall of Ice', 'Moonbeam', 'Darkness', 'Wall of Force'].map(
      (s) => look(s)
    );
    expect(new Set(looks.map((entry) => entry.rgb)).size).toBe(looks.length);
    expect(new Set(looks.map((entry) => entry.pattern)).size).toBe(looks.length);
  });

  it('follows the damage type its caster chose', () => {
    expect(look('Spirit Guardians', 'necrotic')).not.toEqual(look('Spirit Guardians'));
  });

  it('gives an unknown area a look', () => {
    expect(look('Something else').rgb).toBeTruthy();
  });
});

describe('drawing the areas', () => {
  const fire = {
    id: 'z',
    spell: 'Wall of Fire',
    look: look('Wall of Fire'),
    cells: [
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 2, y: 4 },
    ],
    hot: [{ x: 4, y: 3 }],
  };

  it('draws Wall of Fire in fire’s colour on the flat map, its name on the top edge', () => {
    const { log, ctx } = recorder();
    drawZones(ctx, [fire], { gridSize: 50, zoom: 1, mapHeight: 10 } as Parameters<
      typeof drawZones
    >[2]);
    expect(log.fills).toHaveLength(4);
    expect(log.fills.every((fill) => fill.includes(fire.look.rgb))).toBe(true);
    // Squares count from the bottom: the highest is the one at y = 4, five rows down of ten.
    expect(log.texts).toEqual([{ text: 'Wall of Fire', x: 125, y: 250 }]);
  });

  it('draws the same colour in the tactical view, only on the squares covered', () => {
    const { log, ctx } = recorder();
    const zone = {
      ...fire,
      cells: new Set(['2,3', '3,3']),
      hot: new Set(['4,3']),
    };
    const board = {
      heights: null,
      view: { cols: 10, rows: 10, tileWidth: 64, tileHeight: 32, stepHeight: 8, rotation: 0 },
    } as unknown as Parameters<typeof drawIsoZonesOn>[3];
    drawIsoZonesOn(ctx, { x: 2, y: 3 }, [zone], board, 1);
    drawIsoZonesOn(ctx, { x: 4, y: 3 }, [zone], board, 1);
    drawIsoZonesOn(ctx, { x: 9, y: 9 }, [zone], board, 1);
    expect(log.fills).toHaveLength(2);
    expect(log.fills.every((fill) => fill.includes(fire.look.rgb))).toBe(true);
    drawIsoZoneNames(ctx, [zone], board, 1);
    expect(log.texts.map((entry) => entry.text)).toEqual(['Wall of Fire']);
  });

  it('gives no name to an area that covers nothing', () => {
    expect(edgeSpots([])).toEqual([]);
    const { log, ctx } = recorder();
    drawZones(ctx, [{ ...fire, cells: [] }], { gridSize: 50, zoom: 1, mapHeight: 10 } as Parameters<
      typeof drawZones
    >[2]);
    expect(log.texts).toEqual([]);
  });

  it('keeps a name off the creature standing on the edge', () => {
    const { log, ctx } = recorder();
    const viewport = { gridSize: 50, zoom: 1, mapHeight: 10 } as Parameters<typeof drawZones>[2];
    const ogre = { x: 100, y: 200, w: 100, h: 100 };
    const cells = [
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 2, y: 4 },
      { x: 3, y: 4 },
    ];
    drawZones(ctx, [{ ...fire, cells }], viewport, [ogre]);
    // The whole upper side is behind it, so the name goes on the lower one.
    expect(log.texts).toEqual([{ text: 'Wall of Fire', x: 150, y: 350 }]);
  });

  it('stacks names that would fall on each other', () => {
    const { log, ctx } = recorder();
    const spots = [{ x: 100, y: 100 }];
    drawZoneNames(
      ctx,
      [
        { spell: 'Web', look: look('Web'), spots },
        { spell: 'Fog Cloud', look: look('Fog Cloud'), spots },
      ],
      1
    );
    expect(log.texts[1].y).toBeLessThan(log.texts[0].y - 10);
  });
});
