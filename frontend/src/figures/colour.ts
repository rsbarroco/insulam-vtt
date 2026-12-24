// ============================================
// The colours of a drawn figure
//
// A recipe holds one base colour for each role. The darker and lighter tones a
// painted surface needs are worked out here: shadows lean towards violet and
// highlights towards warm white, so any base colour sits in the same light.
// ============================================

type Rgb = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/i;

export function isHexColour(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

function toRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

/** `amount` of `b` in `a`, from 0 to 1. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * amount) as Rgb);
}

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export const INK = '#2a1b2e';

/** The shadow tone of a surface. */
export const shadeOf = (hex: string, amount = 0.36): string => mix(hex, '#2d1b4e', amount);
/** The lit tone of a surface. */
export const lightOf = (hex: string, amount = 0.32): string => mix(hex, '#fff4da', amount);
/** The line drawn round a surface: its own colour, nearly black. */
export const lineOf = (hex: string): string => mix(hex, INK, 0.76);
/** A strand or fold on a surface: darker than it, or lighter where it is nearly black itself. */
export const strandOf = (hex: string, amount: number): string =>
  luminance(hex) < 0.22 ? lightOf(hex, 0.2) : shadeOf(hex, amount);
