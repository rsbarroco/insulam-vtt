import { describe, expect, it } from 'vitest';
import {
  clearBackground,
  crop,
  drawnBox,
  findFeet,
  fitWithin,
  hasClearArea,
  layOut,
  pictureHeader,
  type Raster,
} from '../pictureTools';

const COLOURS: Record<string, number[]> = {
  '.': [0, 0, 0, 0],
  ',': [0, 0, 0, 5], // dust a compressed picture leaves in a clear area
  s: [0, 0, 0, 60], // a soft shadow
  '#': [160, 40, 40, 255],
  w: [250, 250, 250, 255],
  g: [215, 215, 215, 255],
  e: [205, 145, 145, 255], // an outline blended with white
};
/** A picture drawn in letters, one row to a line. */
function draw(...rows: string[]): Raster {
  return {
    data: new Uint8ClampedArray(rows.flatMap((row) => [...row].flatMap((c) => COLOURS[c]))),
    width: rows[0].length,
    height: rows.length,
  };
}
/** Which pixels are left, with half-clear ones as a digit of tenths. */
const shape = ({ data, width, height }: Raster): string[] =>
  Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const alpha = data[(y * width + x) * 4 + 3];
      return alpha === 0 ? '.' : alpha === 255 ? '#' : String(Math.floor(alpha / 25.6));
    }).join('')
  );

describe('cutting off empty borders', () => {
  it('finds the box around what is drawn, faint dust left out', () => {
    const picture = draw('......', '..#...', ',.##..', '......');
    expect(drawnBox(picture)).toEqual({ x: 2, y: 1, width: 2, height: 2 });
    expect(shape(crop(picture, { x: 2, y: 1, width: 2, height: 2 }))).toEqual(['#.', '##']);
  });
  it('finds nothing in an empty picture, and leaves a full one alone', () => {
    expect(drawnBox(draw('..', '..'))).toBeNull();
    const full = draw('##', '##');
    expect(crop(full, drawnBox(full)!)).toBe(full);
  });
  it('tells a clear background from none', () => {
    expect(hasClearArea(draw('.#', '##'))).toBe(true);
    expect(hasClearArea(draw('w#', '##'))).toBe(false);
  });
});

describe('finding the feet', () => {
  it('stands the figure under its lowest pixels, halfway between two feet', () => {
    expect(findFeet(draw('..###...', '..###...', '..#.#...', '........'))).toEqual({
      x: 3.5,
      y: 3,
    });
  });
  it('stands it under the lower foot, whatever is held out to the side', () => {
    expect(findFeet(draw('########', '.##.....', '.##.....'))).toEqual({ x: 2, y: 3 });
  });
  it('passes over a soft shadow on the ground', () => {
    expect(findFeet(draw('.##.....', '.##sssss', 'ssssssss'))).toEqual({ x: 2, y: 2 });
  });
  it('finds none in a picture with nothing solid', () => {
    expect(findFeet(draw('ss', 'ss'))).toBeNull();
  });
});

describe('clearing a background', () => {
  const plain = draw('wwwwww', 'ww##ww', 'w#ww#w', 'ww##ww', 'wwwwww');
  it('clears from the borders and keeps what the figure encloses', () => {
    expect(shape(clearBackground(plain, 20))).toEqual([
      '......',
      '..##..',
      '.####.',
      '..##..',
      '......',
    ]);
  });
  it('leaves the picture it was given as it was, so clearing can be undone', () => {
    const before = [...plain.data];
    clearBackground(plain, 20);
    expect([...plain.data]).toEqual(before);
  });
  it('clears the grey and white squares some programs draw for a clear area', () => {
    const squares = draw('wgwgwg', 'gw##wg', 'wg##gw', 'gwgwgw');
    expect(shape(clearBackground(squares, 10))).toEqual(['......', '..##..', '..##..', '......']);
  });
  it('does not take a figure that touches the border for the background', () => {
    const cut = draw(...Array<string>(14).fill('wwwwwwwwwwwwww'), 'wwwwwwww#wwwww');
    expect(shape(clearBackground(cut, 20))[14]).toBe('........#.....');
  });
  it('fades an outline that was blended with the background, and clears more as the tolerance grows', () => {
    const soft = draw('wwwww', 'we#ew', 'wwwww');
    expect(shape(clearBackground(soft, 60))[1]).toBe('.7#7.');
    expect(shape(clearBackground(soft, 110))[1]).toBe('..#..');
    expect(drawnBox(clearBackground(soft, 254))).toBeNull();
  });
});

describe('a front and a back on one foot', () => {
  it('keeps one picture as it is', () => {
    expect(layOut([{ width: 40, height: 80, foot: { x: 20, y: 78 } }])).toEqual({
      width: 40,
      height: 80,
      foot: { x: 20, y: 78 },
      places: [{ x: 0, y: 0, width: 40, height: 80 }],
    });
  });
  it('makes the back as tall as the front and puts both feet in the same place', () => {
    const sheet = layOut([
      { width: 40, height: 80, foot: { x: 10, y: 80 } },
      { width: 30, height: 40, foot: { x: 20, y: 35 } },
    ]);
    expect(sheet.foot).toEqual({ x: 40, y: 80 });
    expect(sheet.places).toEqual([
      { x: 30, y: 0, width: 40, height: 80 },
      { x: 0, y: 10, width: 60, height: 80 },
    ]);
    expect([sheet.width, sheet.height]).toEqual([70, 90]);
  });
});

describe('files', () => {
  const bytes = (text: string, ...more: Array<[number, number[]]>) => {
    const all = new Uint8Array(40);
    [...text].forEach((c, i) => (all[i] = c.charCodeAt(0)));
    for (const [at, values] of more) all.set(values, at);
    return all;
  };
  it('reads the size of a PNG and of the three kinds of WebP', () => {
    expect(
      pictureHeader(bytes('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', [16, [0, 0, 4, 0, 0, 0, 2, 1]]))
    ).toEqual({ type: 'png', width: 1024, height: 513 });
    const webp = (kind: string) => `RIFF\0\0\0\0WEBP${kind}`;
    expect(pictureHeader(bytes(webp('VP8X'), [24, [255, 3, 0, 9, 0, 0]]))).toEqual({
      type: 'webp',
      width: 1024,
      height: 10,
    });
    // 300 by 200, less one each, in fourteen bits and fourteen bits.
    const bits = 299 + 199 * 16384;
    expect(
      pictureHeader(
        bytes(webp('VP8L'), [20, [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, 0]])
      )
    ).toEqual({ type: 'webp', width: 300, height: 200 });
    expect(pictureHeader(bytes(webp('VP8 '), [26, [44, 1, 200, 0]]))).toEqual({
      type: 'webp',
      width: 300,
      height: 200,
    });
  });
  it('refuses anything else, whatever its name', () => {
    expect(pictureHeader(bytes('\xff\xd8\xff\xe0 JFIF'))).toBeNull();
    expect(pictureHeader(new Uint8Array(4))).toBeNull();
  });
  it('makes a large picture smaller and never a small one larger', () => {
    expect(fitWithin(6000, 9000, 1024)).toEqual({ width: 683, height: 1024 });
    expect(fitWithin(30, 40, 1024)).toEqual({ width: 30, height: 40 });
  });
});
