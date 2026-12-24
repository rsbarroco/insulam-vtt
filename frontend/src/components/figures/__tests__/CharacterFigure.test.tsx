/**
 * Where a character's own figure is set: from the roster, and as the last step
 * of building a character. All of them write the character.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestRecipe } from '@/figures/suggestRecipe';
import type { Figure } from '@/figures/types';
import { CampaignRole, GameSystem, type Campaign, type Character } from '@/types';
import { exportCharacterToJSON, validateImportedCharacter } from '@/utils/character-export';

const made: Figure = { kind: 'made', recipe: suggestRecipe({ race: 'Elf', class: 'Wizard' }) };
const picture: Figure = {
  kind: 'picture',
  front: '/api/assets/tokens/a',
  scale: 1,
  footX: 0.5,
  footY: 1,
};
const sheet = { race: 'Dwarf', class: 'Cleric' };

const api = vi.hoisted(() => ({
  updateCharacter: vi.fn(),
  createCharacter: vi.fn(),
  getStarterSheet: vi.fn(),
  buildDndCharacter: vi.fn(),
  getDndBuildQuestions: vi.fn(),
  getCampaignCharacters: vi.fn(),
  getCharacter: vi.fn(),
}));
const seat = vi.hoisted(() => ({ role: 'PLAYER', userId: 'p1' }));
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'c1', memberships: [{ userId: seat.userId, role: seat.role }] },
    currentMap: null,
    userRole: seat.role,
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: seat.userId } }) }));
// The editor has its own tests. Here: what it is given, and where a save goes.
vi.mock('../FigureEditor', () => ({
  default: (props: {
    value: Figure | null;
    suggestion?: unknown;
    onSave(figure: Figure | null): Promise<void>;
    onCancel(): void;
    cancelLabel?: string;
  }) => (
    <div data-testid="editor" data-suggestion={JSON.stringify(props.suggestion)}>
      <button onClick={() => void props.onSave({ ...picture }).catch(() => {})}>Save it</button>
      <button onClick={props.onCancel}>{props.cancelLabel ?? 'Cancel'}</button>
    </div>
  ),
}));
vi.mock('@/components/character/dnd/DndCharacterBuilder', async () => {
  const { useEffect } = await import('react');
  function Builder({ onCatalogue, onLacking }: { onCatalogue(catalogue: unknown): void; onLacking(lacking: string[]): void }) {
    useEffect(() => {
      onCatalogue({});
      onLacking([]);
    }, [onCatalogue, onLacking]);
    return null;
  }
  return { default: Builder };
});
vi.mock('@/components/character/dnd/builderState', () => ({
  initialState: () => ({}),
  toChoices: () => ({}),
  toDraft: () => ({}),
  stillToChoose: () => [],
}));

import CampaignRoster from '@/components/campaign/CampaignRoster';
import NewCharacterModal from '@/components/character/NewCharacterModal';
import CharacterFigureDialog from '../CharacterFigureDialog';

const character = (over: Partial<Character> = {}): Character =>
  ({
    id: 'ch1',
    userId: 'p1',
    campaignId: 'c1',
    name: 'Brynja',
    gameSystem: GameSystem.DND_5E,
    data: sheet,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  }) as unknown as Character;

beforeEach(() => {
  vi.clearAllMocks();
  seat.role = 'PLAYER';
  seat.userId = 'p1';
  api.updateCharacter.mockImplementation(async (_id: string, change: Partial<Character>) => ({
    character: character(change),
  }));
  api.createCharacter.mockImplementation(async (body: Partial<Character>) => ({
    character: character(body),
  }));
  api.getStarterSheet.mockResolvedValue({ data: sheet });
  api.buildDndCharacter.mockResolvedValue({ sheet });
  api.getDndBuildQuestions.mockResolvedValue({ questions: [], errors: [], choices: {} });
});

describe('the character figure dialog', () => {
  it('stores the figure on the character, starting from what the sheet suggests', async () => {
    const onSaved = vi.fn();
    render(<CharacterFigureDialog character={character()} onClose={vi.fn()} onSaved={onSaved} />);
    expect((await screen.findByTestId('editor')).dataset.suggestion).toBe(
      JSON.stringify(suggestRecipe(sheet))
    );
    fireEvent.click(screen.getByText('Save it'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.anything(), true));
    expect(api.updateCharacter).toHaveBeenCalledWith('ch1', {
      figure: picture,
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
  });

  it('still stores it when the sheet changed meanwhile, and says the version is not the open one', async () => {
    const stale = { response: { status: 409, data: { code: 'STALE_CHARACTER' } } };
    api.updateCharacter.mockRejectedValueOnce(stale);
    const onSaved = vi.fn();
    render(<CharacterFigureDialog character={character()} onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.click(await screen.findByText('Save it'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.anything(), false));
    expect(api.updateCharacter).toHaveBeenLastCalledWith('ch1', { figure: picture });
  });
});

describe('a new character', () => {
  const show = () => {
    const onClose = vi.fn();
    const campaign = { id: 'c1', name: 'Table', gameSystem: GameSystem.DND_5E };
    render(
      <NewCharacterModal
        isOpen
        onClose={onClose}
        onSuccess={vi.fn()}
        campaign={campaign as unknown as Campaign}
      />
    );
    fireEvent.change(screen.getByLabelText(/Character Name/), { target: { value: 'Brynja' } });
    return onClose;
  };
  const create = () => fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
  const sent = () => api.createCharacter.mock.calls[0][0] as Partial<Character>;

  it('built by the rules stands as the suggested figure, and Skip keeps it', async () => {
    const onClose = show();
    fireEvent.click(screen.getByRole('radio', { name: /Build by the campaign/ }));
    create();
    expect(await screen.findByRole('dialog', { name: 'Make its figure' })).toBeInTheDocument();
    expect(sent().figure).toEqual({ kind: 'made', recipe: suggestRecipe(sheet) });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('Skip'));
    expect(onClose).toHaveBeenCalled();
    expect(api.updateCharacter).not.toHaveBeenCalled();
  });

  it('takes the figure chosen in that step', async () => {
    const onClose = show();
    fireEvent.click(screen.getByRole('radio', { name: /Build by the campaign/ }));
    create();
    fireEvent.click(await screen.findByText('Save it'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.updateCharacter).toHaveBeenCalledWith('ch1', { figure: picture });
  });

  it('from the blank sheet gets no figure and no step', async () => {
    const onClose = show();
    create();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent().figure).toBeUndefined();
    expect(screen.queryByText('Make its figure')).toBeNull();
  });
});

describe('the roster', () => {
  const member = (userId: string) => ({
    userId,
    userName: userId,
    userAvatar: null,
    role: CampaignRole.PLAYER,
    joinedAt: '2026-10-01T00:00:00.000Z',
    characters: [
      {
        id: `${userId}-char`,
        name: `Hero of ${userId}`,
        tokenImageUrl: null,
        gameSystem: null,
        userId,
        hp: { current: 5, max: 10, temp: 0 },
      },
    ],
  });
  beforeEach(() => {
    api.getCampaignCharacters.mockResolvedValue({ roster: [member('p1'), member('p2')] });
    api.getCharacter.mockResolvedValue({ character: character() });
  });

  it('offers a player the figure of their own character only', async () => {
    render(<CampaignRoster />);
    fireEvent.click(await screen.findByRole('button', { name: 'Figure of Hero of p1' }));
    expect(screen.queryByRole('button', { name: 'Figure of Hero of p2' })).toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Figure of Brynja' })).toBeInTheDocument();
    expect(api.getCharacter).toHaveBeenCalledWith('p1-char');
  });

  it('offers the DM both, and a spectator neither', async () => {
    seat.role = 'DM';
    seat.userId = 'dm';
    const { unmount } = render(<CampaignRoster />);
    expect(await screen.findAllByRole('button', { name: /^Figure of/ })).toHaveLength(2);
    unmount();
    seat.role = 'SPECTATOR';
    seat.userId = 'p1';
    render(<CampaignRoster />);
    expect(await screen.findByText('Hero of p1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Figure of/ })).toBeNull();
  });
});

describe('a character file', () => {
  const file = (figure: Figure) =>
    validateImportedCharacter(
      JSON.parse(JSON.stringify(exportCharacterToJSON(character({ figure }))))
    );

  it('carries a made figure, and leaves out a picture this server alone holds', () => {
    expect(file(made).character?.figure).toEqual(made);
    expect(file(picture)).toMatchObject({ valid: true });
    expect(file(picture).character).not.toHaveProperty('figure');
  });
});
