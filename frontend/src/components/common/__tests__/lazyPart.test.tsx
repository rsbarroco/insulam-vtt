/**
 * A part of the page that is gone from the server: the page loads itself
 * again once when nothing is lost by it, and says so otherwise.
 */
import { Suspense } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { partMissing } from '@/services/newVersion';
import { holdUnsavedWork } from '@/services/unsavedWork';
import { lazyPart } from '../lazyPart';

const page = (entry: string) => `<!doctype html><script type="module" src="${entry}"></script>`;
const serverHas = (entry: string) =>
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => page(entry) }));
const reload = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = '';
});

it('loads the page again for a new version, and only once for each', async () => {
  serverHas('/assets/index-new.js');
  expect(await partMissing(reload)).toBe('reloading');
  expect(await partMissing(reload)).toBe('newVersion');
  expect(reload).toHaveBeenCalledTimes(1);
  serverHas('/assets/index-newer.js');
  expect(await partMissing(reload)).toBe('reloading');
  expect(reload).toHaveBeenCalledTimes(2);
});

it('does not load the page again for the same version, or when the server is out of reach', async () => {
  serverHas('/assets/index-old.js');
  expect(await partMissing(reload)).toBe('unreachable');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  expect(await partMissing(reload)).toBe('unreachable');
  expect(reload).not.toHaveBeenCalled();
});

it('does not when it cannot note that it did', async () => {
  serverHas('/assets/index-new.js');
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new Error('refused');
    },
  });
  expect(await partMissing(reload)).toBe('newVersion');
  expect(reload).not.toHaveBeenCalled();
});

it('keeps the page while something typed, unsaved or in a dialog would be lost', async () => {
  serverHas('/assets/index-new.js');
  const { unmount } = render(<textarea aria-label="Message" />);
  fireEvent.input(screen.getByLabelText('Message'), { target: { value: 'half a mess' } });
  expect(await partMissing(reload)).toBe('newVersion');
  unmount();

  const release = holdUnsavedWork();
  expect(await partMissing(reload)).toBe('newVersion');
  release();

  const dialog = render(<div role="dialog" aria-label="Form" />);
  expect(await partMissing(reload)).toBe('newVersion');
  dialog.unmount();
  expect(reload).not.toHaveBeenCalled();
  expect(await partMissing(reload)).toBe('reloading');
});

it('leaves the rest of the page standing, says what to do, and closes what was asked for', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  serverHas('/assets/index-new.js');
  const Part = lazyPart<{ onClose: () => void }>(() => Promise.reject(new TypeError('gone')));
  const onClose = vi.fn();
  render(
    <div>
      <input aria-label="Name" defaultValue="" />
      <Suspense fallback={null}>
        <div role="dialog" aria-label="Edit" />
        <Part onClose={onClose} />
      </Suspense>
      <div role="dialog" aria-label="Under it" />
    </div>
  );
  expect(await screen.findByText('A new version is out')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});
