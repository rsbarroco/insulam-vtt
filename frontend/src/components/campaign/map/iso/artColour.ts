// ============================================
// Colour and repeatable randomness for the scene's drawings
//
// Shadows lean towards a cool violet and lights towards a warm cream, so
// everything drawn sits in the same light. The "random" numbers come from
// where a thing is, so a drawing never changes between two frames.
//
// Pure: no canvas.
// ============================================

type Rgb = readonly [number, number, number];

const SHADOW: Rgb = [38, 28, 62];
const LIGHT: Rgb = [255, 244, 212];

const parsed = new Map<string, Rgb>();
function rgb(hex: string): Rgb {
  let value = parsed.get(hex);
  if (!value) {
    const n = parseInt(hex.slice(1), 16);
    value = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    parsed.set(hex, value);
  }
  return value;
}

const toHex = (c: Rgb) =>
  `#${c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;

const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** One colour part of the way to another. */
export function mix(a: string, b: string, t: number): string {
  return toHex(blend(rgb(a), rgb(b), t));
}

/** A colour in more light (above 1) or less (below 1). */
export function tone(hex: string, light: number): string {
  const base = rgb(hex);
  return toHex(
    light < 1
      ? blend(base, SHADOW, Math.min(1, (1 - light) * 0.85))
      : blend(base, LIGHT, Math.min(1, (light - 1) * 0.9))
  );
}

/** A colour with an opacity, for a canvas. */
export function clear(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** A number from 0 to 1 that depends only on the numbers given. */
export function hash(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** A stream of numbers from 0 to 1, the same every time for the same seed. */
export function sequence(seed: number): () => number {
  let i = 0;
  return () => hash(seed, i++, 91);
}

/** Smooth noise from 0 to 1 over the plane, one bump for each whole step. */
export function noise(x: number, y: number, seed = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const tx = ease(x - x0);
  const ty = ease(y - y0);
  const top = hash(x0, y0, seed) * (1 - tx) + hash(x0 + 1, y0, seed) * tx;
  const bottom = hash(x0, y0 + 1, seed) * (1 - tx) + hash(x0 + 1, y0 + 1, seed) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** 0 below `from`, 1 above `to`, and a soft step between. */
export function smoothstep(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
