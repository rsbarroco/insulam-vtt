/**
 * A picture whose shape is not that of the squares chosen.
 *
 * Create Map starts at 20 by 20 squares and drew any picture over them, so a
 * wide one came out squashed with nobody told. It says so now, with the
 * squares that keep its shape one click away.
 */

import { it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/services/api', () => {
  const client = { getAssetUrl: (id: string) => `/api/assets/maps/${id}` };
  return { api: client, default: client };
});
vi.mock('@/services/map.service', () => ({ default: { createMap: vi.fn() } }));
vi.mock('@/utils/detectMapGrid', () => ({ detectMapGrid: vi.fn().mockResolvedValue(null) }));
vi.mock('@/components/assets/AssetPicker', () => ({
  default: ({ label, onSelect }: { label: string; onSelect: (asset: { id: string }) => void }) => (
    <button onClick={() => onSelect({ id: 'wide' })}>{label}</button>
  ),
}));

import CreateMapModal from '../CreateMapModal';

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => null,
    configurable: true,
  });
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null;
      naturalWidth = 3000;
      naturalHeight = 1500;
      set src(_: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
  );
});
afterAll(() => vi.unstubAllGlobals());

it('says the picture would be stretched, and offers the squares of its shape', async () => {
  render(<CreateMapModal isOpen campaignId="c1" onClose={vi.fn()} onCreated={vi.fn()} />);
  expect(screen.queryByText(/would stretch it/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Map Image' }));

  expect(await screen.findByText(/3000×1500 pixels: 20×20 squares/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Use 20×10' }));
  expect(screen.queryByText(/would stretch it/)).not.toBeInTheDocument();
  expect(screen.getByText(/Canvas will be 1000×500px/)).toBeInTheDocument();
});
