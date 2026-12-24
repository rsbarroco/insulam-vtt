/**
 * Sign-up on a site that takes no new accounts.
 *
 * The page let a person fill the form in and pick a password, and only the
 * server's answer said registration was closed. It asks first now.
 */

import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const getRegistrationStatus = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ register: vi.fn(), authenticated: false }),
}));
vi.mock('@/services/api', () => ({ api: { getRegistrationStatus } }));

import RegisterPage from '../RegisterPage';

const open = () =>
  render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>
  );

it('says registration is closed instead of showing the form', async () => {
  getRegistrationStatus.mockResolvedValue({ allowRegistration: false });
  open();
  expect(await screen.findByText('Registration is closed.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
});

it('shows the form when it is open, or when the answer could not be read', async () => {
  getRegistrationStatus.mockResolvedValueOnce({ allowRegistration: true });
  const { unmount } = open();
  expect(await screen.findByLabelText('Email')).toBeInTheDocument();
  unmount();
  getRegistrationStatus.mockRejectedValueOnce(new Error('offline'));
  open();
  expect(await screen.findByLabelText('Email')).toBeInTheDocument();
});
