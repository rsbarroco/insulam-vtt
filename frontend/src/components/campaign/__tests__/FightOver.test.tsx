import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FightOver from '../FightOver';

it('offers the end of the fight, and ends it only when asked', () => {
  const end = vi.fn();
  const { rerender } = render(<FightOver over={false} waiting={[]} end={end} />);
  expect(screen.queryByRole('status')).toBeNull();
  rerender(<FightOver over waiting={['Ghoul']} end={end} />);
  expect(screen.getByText('Every hostile creature in the fight is down.')).toBeInTheDocument();
  expect(screen.getByText(/not in the fight: Ghoul/)).toBeInTheDocument();
  expect(end).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'End combat' }));
  expect(end).toHaveBeenCalledOnce();
});

it('goes away when the DM goes on, until a hostile creature stands and falls again', () => {
  const { rerender } = render(<FightOver over waiting={[]} end={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
  expect(screen.queryByRole('status')).toBeNull();
  rerender(<FightOver over={false} waiting={[]} end={vi.fn()} />);
  rerender(<FightOver over waiting={[]} end={vi.fn()} />);
  expect(screen.getByRole('status')).toBeInTheDocument();
});
