// ============================================
// Repeated marks inside a shape: mail rings, scales, fur, studs
// ============================================

import { jitter, type Brush, type Path } from '../pen';
import { lightOf, shadeOf } from '../colour';

function box(path: Path): [number, number, number, number] {
  const xs = path.map((p) => p[0]);
  const ys = path.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Rows of small rings. To be drawn clipped to `path`. */
export function mail(b: Brush, path: Path, metal: string, size = 5): void {
  const [x0, y0, x1, y1] = box(path);
  const { ctx } = b;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = shadeOf(metal, 0.72);
  ctx.globalAlpha *= 0.62;
  ctx.beginPath();
  for (let row = 0, y = y0; y < y1 + size; row++, y += size * 0.74) {
    for (let x = x0 + (row % 2 ? size / 2 : 0); x < x1 + size; x += size) {
      ctx.moveTo(x + size * 0.46, y);
      ctx.arc(x, y, size * 0.46, 0, Math.PI);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** Overlapping rounded scales. To be drawn clipped to `path`. */
export function scales(b: Brush, path: Path, base: string, size = 9): void {
  const [x0, y0, x1, y1] = box(path);
  for (let y = y1 + size, row = 0; y > y0 - size; y -= size * 0.72, row++) {
    for (let x = x0 + (row % 2 ? size / 2 : 0) - size; x < x1 + size; x += size) {
      const plate: Path = [
        [x - size * 0.5, y - size * 0.6, 1],
        [x + size * 0.5, y - size * 0.6, 1],
        [x + size * 0.46, y + size * 0.1],
        [x, y + size * 0.5],
        [x - size * 0.46, y + size * 0.1],
      ];
      b.fill(plate, base);
      b.outline(plate, shadeOf(base, 0.68), 0.9);
      b.stroke(
        [
          [x - size * 0.28, y - size * 0.1],
          [x - size * 0.05, y + size * 0.28],
        ],
        1.1,
        lightOf(base, 0.6),
        0.7
      );
    }
  }
}

/** Short tufts of fur. To be drawn clipped to `path`. */
export function fur(b: Brush, path: Path, base: string, seed = 1): void {
  const [x0, y0, x1, y1] = box(path);
  let n = seed;
  for (let y = y0 + 3; y < y1 + 4; y += 6.5) {
    for (let x = x0 + jitter(n) * 5; x < x1; x += 7) {
      n++;
      const lean = (jitter(n) - 0.5) * 4;
      const dark = jitter(n + 90) > 0.4;
      b.stroke(
        [
          [x, y],
          [x + lean * 0.4, y + 4],
          [x + lean, y + 8],
        ],
        2,
        dark ? shadeOf(base, 0.6) : lightOf(base, 0.5),
        0.55,
        'end'
      );
    }
  }
}
