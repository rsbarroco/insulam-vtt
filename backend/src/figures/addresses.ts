import type { Figure } from './types';

/**
 * The picture addresses a figure names: its front, and its back when it has
 * one. Takes whatever a JSON column holds, so a figure that cannot be read
 * names nothing.
 */
export function figureAddresses(figure: unknown): string[] {
  if (figure === null || typeof figure !== 'object') return [];
  const { kind, front, back } = figure as Partial<Extract<Figure, { kind: 'picture' }>>;
  if (kind !== 'picture') return [];
  return [front, back].filter((address): address is string => typeof address === 'string');
}
