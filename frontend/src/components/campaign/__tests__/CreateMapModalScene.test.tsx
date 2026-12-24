/**
 * A map without a picture: Create Map can start from one ground all over, or
 * from a ready scene, and Edit Map does not then ask for a picture.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/services/api', () => {
  const client = {
    getAssetUrl: (id: string) => id,
    getAssetThumbnailUrl: (id: string) => id,
    listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }),
  };
  return { api: client, default: client };
});
const h = vi.hoisted(() => ({ createMap: vi.fn(), updateMap: vi.fn() }));
vi.mock('@/services/map.service', () => ({ default: h }));
vi.mock('@/components/assets/AssetPicker', () => ({
  default: ({ label }: { label: string }) => <p>{label}</p>,
}));

import type { CampaignMap } from '@/types';
import CreateMapModal from '../CreateMapModal';
import EditMapModal from '../EditMapModal';

beforeEach(() => {
  // The previews draw on a canvas, which the test page does not have.
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value: () => null,
    configurable: true,
  });
  h.createMap.mockReset().mockResolvedValue({ id: 'new' });
  h.updateMap.mockReset().mockResolvedValue({ id: 'map' });
});

const submit = () => screen.getByRole('button', { name: 'Create Map' });
function start(from: string) {
  render(<CreateMapModal isOpen campaignId="camp" onClose={vi.fn()} onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: from }));
  fireEvent.change(screen.getByPlaceholderText(/Tavern Interior/), { target: { value: 'Glade' } });
}

describe('Create Map without a picture', () => {
  it('sends the ground and the size', async () => {
    start('Blank ground');
    expect(screen.queryByText('Map Image')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'snow' }));
    fireEvent.click(submit());
    await waitFor(() => expect(h.createMap).toHaveBeenCalled());
    const sent = h.createMap.mock.calls[0][1];
    expect(sent).toMatchObject({ name: 'Glade', baseGround: 'snow', width: 20, height: 20 });
    expect(sent).not.toHaveProperty('imageUrl');
  });

  it('sends a ready scene, which has its own size', async () => {
    start('A ready scene');
    expect(screen.queryByLabelText('Width (grid squares) slider')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Dungeon hall/ }));
    fireEvent.click(submit());
    await waitFor(() => expect(h.createMap).toHaveBeenCalled());
    const sent = h.createMap.mock.calls[0][1];
    expect(sent).toMatchObject({ readyScene: 'dungeonHall' });
    for (const key of ['width', 'height', 'imageUrl', 'baseGround'])
      expect(sent).not.toHaveProperty(key);
  });

  it('still needs a picture when starting from one', () => {
    start('A picture');
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
  });
});

it('saves the settings of a map without a picture', async () => {
  const map = {
    id: 'map',
    name: 'Glade',
    imageUrl: '',
    width: 20,
    height: 20,
    gridSize: 50,
  } as CampaignMap;
  render(<EditMapModal isOpen campaignId="camp" map={map} onClose={vi.fn()} onUpdated={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText('Map name...'), { target: { value: 'Dell' } });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(h.updateMap).toHaveBeenCalled());
  expect(h.updateMap.mock.calls[0][2]).toEqual({ name: 'Dell' });
});
