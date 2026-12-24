import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PictureProblem } from '@/figures/figurePicture';
import type { Raster } from '@/figures/pictureTools';
import { suggestRecipe } from '@/figures/suggestRecipe';
import type { Figure, PictureFigure } from '@/figures/types';
import FigureDialog from '../FigureDialog';

/** 10 by 20 pixels: a body 4 wide from row 2 to 17, on nothing or on white. */
const body = (ground: number[] = [0, 0, 0, 0]): Raster => {
  const data = new Uint8ClampedArray(10 * 20 * 4);
  for (let i = 0; i < 200; i++) {
    const x = i % 10;
    const y = Math.floor(i / 10);
    data.set(x >= 3 && x < 7 && y >= 2 && y < 18 ? [90, 40, 40, 255] : ground, i * 4);
  }
  return { data, width: 10, height: 20 };
};

const openPictureFile = vi.fn<(file: File) => Promise<Raster>>();
const openStoredPicture = vi.fn<(address: string) => Promise<Raster>>();
const uploadTokenPicture = vi.fn();

// jsdom has no canvas: the files are read and written by stand-ins, the work
// on the pixels is the real one.
vi.mock('@/figures/figurePicture', async (original) => {
  const { layOut } = await import('@/figures/pictureTools');
  return {
    ...(await original<object>()),
    openPictureFile: (file: File) => openPictureFile(file),
    openStoredPicture: (address: string) => openStoredPicture(address),
    pictureOf: ({ width, height }: Raster) =>
      Object.assign(document.createElement('canvas'), {
        width,
        height,
        naturalWidth: width,
        naturalHeight: height,
      }),
    figureFiles: (sides: Parameters<typeof layOut>[0]) => {
      const sheet = layOut(sides);
      return Promise.resolve({
        files: sides.map((_, i) => new File(['x'], `${i}.png`)),
        footX: sheet.foot.x / sheet.width,
        footY: sheet.foot.y / sheet.height,
        taller: sheet.height / sides[0].height,
      });
    },
  };
});
vi.mock('@/utils/tokenPicture', () => ({
  uploadTokenPicture: (...given: unknown[]) => uploadTokenPicture(...given),
}));
vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: { uploadLimits: { TOKEN: 3 * 1024 * 1024 } } }),
}));

const suggestion = suggestRecipe({ race: 'Dwarf', class: 'Cleric' });
const file = new File(['x'], 'hero.png', { type: 'image/png' });
const saved: PictureFigure = {
  kind: 'picture',
  front: '/api/assets/tokens/a',
  scale: 1.25,
  footX: 0.5,
  footY: 0.9,
};

function open(props: Partial<React.ComponentProps<typeof FigureDialog>> = {}) {
  const onSave = vi.fn<(figure: Figure | null) => Promise<void>>().mockResolvedValue();
  const onClose = vi.fn();
  render(
    <FigureDialog
      value={null}
      name="Brynja"
      campaignId="camp-1"
      onSave={onSave}
      onClose={onClose}
      {...props}
    />
  );
  return {
    onSave: props.onSave ? vi.mocked(props.onSave) : onSave,
    onClose,
    user: userEvent.setup(),
  };
}
/** The way that is shown; the other is kept, hidden. */
const panel = () =>
  within(screen.getByRole('tabpanel', { name: /^(Upload a picture|Make a character)$/ }));
const save = () => fireEvent.click(panel().getByRole('button', { name: 'Save figure' }));
const slide = (name: string, value: number) =>
  fireEvent.change(panel().getByRole('slider', { name }), { target: { value } });

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  openPictureFile.mockReset().mockResolvedValue(body());
  openStoredPicture.mockReset().mockResolvedValue(body());
  let uploads = 0;
  uploadTokenPicture
    .mockReset()
    .mockImplementation(async () => `/api/assets/tokens/new-${++uploads}`);
});
afterEach(() => vi.restoreAllMocks());

describe('the two ways', () => {
  it('starts with the maker when the sheet suggests a figure, and saves it as a made one', async () => {
    const { onSave, onClose } = open({ suggestion });
    expect(screen.getByRole('dialog', { name: 'Figure of Brynja' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Make a character' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({ kind: 'made', recipe: suggestion });
  });

  it('starts with the picture without a suggestion, moves by arrow keys and keeps what each way holds', async () => {
    const { user } = open();
    await user.upload(panel().getByLabelText(/Choose a picture/), file);
    await panel().findByRole('slider', { name: 'Size' });
    screen.getByRole('tab', { name: 'Upload a picture' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Make a character' })).toHaveFocus();
    expect(panel().queryByRole('slider', { name: 'Size' })).toBeNull();
    await user.keyboard('{ArrowLeft}');
    expect(panel().getByRole('slider', { name: 'Size' })).toBeInTheDocument();
  });

  it('goes back to the round marker', async () => {
    const { onSave, user } = open({ value: { kind: 'made', recipe: suggestion } });
    await user.click(screen.getByRole('button', { name: 'Use the round marker' }));
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it('stays open and says why when the figure is refused', async () => {
    const refused = Object.assign(new Error('403'), {
      isAxiosError: true,
      response: { status: 403, data: { message: 'You may not use that picture' } },
    });
    const { onClose } = open({ suggestion, onSave: vi.fn().mockRejectedValue(refused) });
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent('You may not use that picture');
    expect(onClose).not.toHaveBeenCalled();
    expect(panel().getByRole('button', { name: 'Save figure' })).toBeEnabled();
  });
});

describe('a picture of your own', () => {
  it('says the size the server takes, and why a file is refused', async () => {
    openPictureFile.mockRejectedValue(new PictureProblem('Choose a PNG or WebP picture.'));
    const { user } = open();
    expect(screen.getByText(/Up to 3 MB/)).toBeInTheDocument();
    await user.upload(screen.getByLabelText(/Choose a picture/), file);
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG or WebP picture.');
    expect(screen.getByRole('button', { name: 'Save figure' })).toBeDisabled();
  });

  it('cuts it out, stands it on its feet and uploads it to the campaign', async () => {
    const { onSave, user } = open();
    await user.upload(screen.getByLabelText(/Choose a picture/), file);
    expect(await screen.findByRole('slider', { name: 'Feet, top to bottom' })).toHaveValue('100');
    expect(screen.getAllByRole('img', { name: /The figure facing/ })).toHaveLength(4);
    expect(screen.queryByText(/no clear area/)).toBeNull();
    slide('Size', 1.5);
    slide('Feet, left to right', 25);
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(uploadTokenPicture).toHaveBeenCalledWith(expect.any(File), 'Brynja', 'camp-1', 'Figure');
    expect(onSave).toHaveBeenCalledWith({
      kind: 'picture',
      front: '/api/assets/tokens/new-1',
      scale: 1.5,
      footX: 0.25,
      footY: 1,
    });
  });

  it('takes a back, adjusted by itself and saved beside the front', async () => {
    const { onSave, user } = open();
    await user.upload(screen.getByLabelText(/Choose a picture/), file);
    await user.upload(await screen.findByLabelText('Add a back'), file);
    expect(await screen.findByRole('radio', { name: 'Back' })).toBeChecked();
    slide('Feet, left to right', 75);
    await user.click(screen.getByRole('radio', { name: 'Front' }));
    expect(screen.getByRole('slider', { name: 'Feet, left to right' })).toHaveValue('50');
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({
      front: '/api/assets/tokens/new-1',
      back: '/api/assets/tokens/new-2',
      // Feet 2 and 3 pixels in: a sheet of 5 with the foot on the third.
      footX: 0.6,
    });
  });

  it('says when nothing is clear, clears the background and puts it back', async () => {
    openPictureFile.mockResolvedValue(body([255, 255, 255, 255]));
    const { user } = open();
    await user.upload(screen.getByLabelText(/Choose a picture/), file);
    expect(await screen.findByText(/no clear area/)).toBeInTheDocument();
    const width = () =>
      screen.getByRole<HTMLCanvasElement>('img', { name: /mark where the feet are/ }).width;
    // The mark's canvas takes the picture's size: the whole of it, or the body alone.
    await waitFor(() => expect(width()).toBe(10));
    await user.click(screen.getByRole('button', { name: 'Clear the background' }));
    await waitFor(() => expect(width()).toBe(4));
    slide('How much to clear', 60);
    await user.click(screen.getByRole('button', { name: 'Undo clearing' }));
    await waitFor(() => expect(width()).toBe(10));
    expect(screen.getByText(/no clear area/)).toBeInTheDocument();
  });

  it('will not save when clearing left nothing', async () => {
    const white = [255, 255, 255, 255];
    const pale = body(white);
    for (let i = 0; i < pale.data.length; i++) if (pale.data[i] < 200) pale.data[i] = 240;
    openPictureFile.mockResolvedValue(pale);
    const { user } = open();
    await user.upload(screen.getByLabelText(/Choose a picture/), file);
    await user.click(await screen.findByRole('button', { name: 'Clear the background' }));
    expect(await screen.findByText(/Nothing of the picture is left/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save figure' })).toBeDisabled();
  });

  it('opens a saved one where it was, and uploads nothing when only its size or foot changes', async () => {
    const { onSave } = open({ value: saved });
    const size = await screen.findByRole('slider', { name: 'Size' });
    // The body is 16 of the picture's 20 rows: 1.25 of the picture is 1 of the body.
    expect(size).toHaveValue('1');
    slide('Size', 2);
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(uploadTokenPicture).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledWith({ ...saved, scale: 2.5 });
  });
});
