// ============================================
// Adventures — the DM's scenes, in order, and running them
//
// The panel lists the campaign's adventures and, for the open one, its
// scenes. Going to a scene changes the table's map and brings the party; what
// the players see of it is only what they are shown (SceneBanner).
// ============================================

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bed,
  BookMarked,
  Download,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import ConfirmDialog, { type ConfirmVariant } from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { adventuresKey, useAdventures } from '@/hooks/useAdventures';
import { api } from '@/services/api';
import { useCharacterHp, useCombatState, useTokenListIgnoringMovement } from '@/stores/gameStore';
import { GameSystem } from '@/types';
import type { Adventure, AdventureScene, SceneEdit } from '@/types/adventure';
import { apiErrorCode, apiErrorMessage } from '@/utils/errors';
import { isTokenDead } from '../map/tokenHitTest';
import SceneCard from './SceneCard';
import SceneEditor from './SceneEditor';

const SHOW_TEXT_KEY = 'insulam.adventure.showText';
const startsShowing = () => {
  try {
    return localStorage.getItem(SHOW_TEXT_KEY) !== 'no';
  } catch {
    return true;
  }
};

interface Question {
  title: string;
  message: string;
  confirmLabel: string;
  variant: ConfirmVariant;
  confirm: () => void;
}

export default function AdventurePanel({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { campaign } = useCampaign();
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => (dirty ? setLeaving(true) : onClose());

  if (!campaign) return null;
  return (
    <SlideOver
      open={isOpen}
      onClose={close}
      className="max-w-xl overflow-y-auto bg-paper-white shadow-2xl"
    >
      <Adventures
        campaignId={campaign.id}
        dnd={campaign.gameSystem === GameSystem.DND_5E}
        onClose={onClose}
        onDirtyChange={setDirty}
      />
      <ConfirmDialog
        isOpen={leaving}
        title="Leave without saving?"
        message="The scene has changes that are not saved."
        confirmLabel="Leave"
        variant="warning"
        onConfirm={() => {
          setLeaving(false);
          setDirty(false);
          onClose();
        }}
        onCancel={() => setLeaving(false)}
      />
    </SlideOver>
  );
}

function Adventures({
  campaignId,
  dnd,
  onClose,
  onDirtyChange,
}: {
  campaignId: string;
  dnd: boolean;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { data: adventures, isError } = useAdventures(campaignId);
  const client = useQueryClient();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [newName, setNewName] = useState('');
  const file = useRef<HTMLInputElement>(null);

  // The one being played, or the only one, is open from the start; "back" (an empty choice) leads to the list.
  const playing =
    adventures?.find((a) => a.currentSceneId) ??
    (adventures?.length === 1 ? adventures[0] : undefined);
  const open = adventures?.find((a) => a.id === (chosen ?? playing?.id));

  /** Make a change, take its answer into the list, and say what went wrong if it did. */
  const change = async (
    doing: () => Promise<Adventure | void>,
    problem: string
  ): Promise<Adventure | null> => {
    setBusy(true);
    try {
      const after = await doing();
      if (!after) return null;
      client.setQueryData<Adventure[]>(adventuresKey(campaignId), (all = []) =>
        all.some((a) => a.id === after.id)
          ? all.map((a) => (a.id === after.id ? after : a))
          : [...all, after]
      );
      return after;
    } catch (error) {
      showToast(apiErrorMessage(error) ?? problem, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const start = async (making: () => Promise<Adventure>, problem: string) => {
    const made = await change(making, problem);
    if (made) setChosen(made.id);
  };

  const rest = { busy, change, ask: setQuestion, onClose, onDirtyChange };

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-moss-green/20 bg-paper-white px-6 py-4">
        {open ? (
          <Button
            type="button"
            variant="ghost"
            iconOnly
            icon={ArrowLeft}
            aria-label="All adventures"
            onClick={() => setChosen('')}
          />
        ) : (
          <BookMarked className="h-6 w-6 shrink-0 text-brand-ink" aria-hidden="true" />
        )}
        <SlideOverTitle className="min-w-0 flex-1 text-xl font-bold text-brand-ink">
          {open?.name ?? 'Adventures'}
        </SlideOverTitle>
        <SlideOverClose
          className="rounded-lg p-2 transition-colors hover:bg-moss-green/10"
          iconClassName="w-5 h-5 text-stone-gray"
        />
      </header>

      <div className="space-y-6 p-6">
        {isError && (
          <p className="text-sm text-danger-ink">
            The adventures could not be read. Close this panel and open it again.
          </p>
        )}
        {!adventures && !isError && (
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-brand-ink" aria-label="Loading" />
        )}
        {open && (
          <OneAdventure
            key={open.id}
            campaignId={campaignId}
            adventure={open}
            {...rest}
            dnd={dnd}
            onDeleted={() => setChosen(null)}
          />
        )}
        {adventures && !open && (
          <>
            {adventures.length > 0 && (
              <ul className="space-y-2">
                {adventures.map((adventure) => (
                  <li key={adventure.id}>
                    <button
                      type="button"
                      onClick={() => setChosen(adventure.id)}
                      className="w-full rounded-cozy border border-moss-green/20 bg-surface p-3 text-left hover:border-brand"
                    >
                      <span className="block font-semibold text-ink">{adventure.name}</span>
                      <span className="block text-xs text-ink-secondary">
                        {adventure.scenes.length}{' '}
                        {adventure.scenes.length === 1 ? 'scene' : 'scenes'}
                        {adventure.currentSceneId && ' · being played'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <section className="space-y-3">
              {adventures.length === 0 && (
                <p className="text-sm text-ink">
                  An adventure is a row of scenes: each has a map with its monsters, a text to read
                  aloud, your notes, objectives and challenges. You go from one to the next with a
                  press.
                </p>
              )}
              {dnd && (
                <Button
                  type="button"
                  icon={Sparkles}
                  variant={adventures.length === 0 ? 'primary' : 'secondary'}
                  disabled={busy}
                  onClick={() =>
                    void start(
                      () => api.addSampleAdventure(campaignId),
                      'The sample adventure could not be added'
                    )
                  }
                >
                  Add the sample adventure
                </Button>
              )}
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void start(
                    () => api.createAdventure(campaignId, newName.trim()),
                    'The adventure could not be created'
                  );
                  setNewName('');
                }}
              >
                <Input
                  aria-label="Name of a new adventure"
                  placeholder="Name of a new adventure"
                  maxLength={200}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  icon={Plus}
                  className="shrink-0"
                  disabled={busy || !newName.trim()}
                >
                  Create
                </Button>
              </form>
              <Button
                type="button"
                variant="ghost"
                icon={Upload}
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                Import from a file
              </Button>
              <input
                ref={file}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label="Adventure file"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = '';
                  if (picked)
                    void start(
                      () => api.importAdventure(campaignId, picked),
                      'The file could not be imported'
                    );
                }}
              />
            </section>
          </>
        )}
      </div>

      <ConfirmDialog
        isOpen={question !== null}
        title={question?.title ?? ''}
        message={question?.message ?? ''}
        confirmLabel={question?.confirmLabel}
        variant={question?.variant}
        onConfirm={() => {
          question?.confirm();
          setQuestion(null);
        }}
        onCancel={() => setQuestion(null)}
      />
    </>
  );
}

function OneAdventure({
  campaignId,
  adventure,
  dnd,
  busy,
  change,
  ask,
  onClose,
  onDirtyChange,
  onDeleted,
}: {
  campaignId: string;
  adventure: Adventure;
  dnd: boolean;
  busy: boolean;
  change: (doing: () => Promise<Adventure | void>, problem: string) => Promise<Adventure | null>;
  ask: (question: Question) => void;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onDeleted: () => void;
}) {
  const { user } = useAuth();
  const { socket } = useWebSocket();
  const { currentMap } = useCampaign();
  const { showToast } = useToast();
  const tokens = useTokenListIgnoringMovement();
  const combat = useCombatState();
  const characterHp = useCharacterHp();
  const [showText, setShowText] = useState(startsShowing);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const markDirty = useCallback(() => onDirtyChange(true), [onDirtyChange]);

  const { id, scenes } = adventure;
  const current = scenes.find(
    (scene) => scene.id === adventure.currentSceneId && scene.mapId === currentMap?.id
  );
  const travelling = adventure.party.filter((member) => member.travels);
  const present = tokens.filter(
    (token) =>
      token.characterId && travelling.some((member) => member.characterId === token.characterId)
  );
  const party = present.map((token) => ({
    id: token.id,
    name: token.name,
    asked: token.controlledBy !== null && token.controlledBy !== user?.id,
  }));
  const missing = travelling.filter(
    (member) => !present.some((token) => token.characterId === member.characterId)
  ).length;
  const offered = adventure.characters.filter((character) => !character.taken);

  const go = async (scene: AdventureScene, endFight = false) => {
    let fight = false;
    const arrived = await change(async () => {
      try {
        // Bringing late arrivals to the scene already on the table shows nothing new.
        return await api.goToScene(campaignId, id, scene.id, {
          showText: scene.id === current?.id ? adventure.textShown : showText,
          endFight,
        });
      } catch (error) {
        if (apiErrorCode(error) !== 'FIGHT_RUNNING') throw error;
        fight = true;
        return undefined;
      }
    }, 'The table could not go to that scene');
    if (fight) {
      ask({
        title: 'A fight is under way',
        message: `Going to “${scene.name}” ends the fight and empties the initiative tracker. Everyone keeps their Hit Points, and this scene stays as it is now.`,
        confirmLabel: 'End the fight and go',
        variant: 'warning',
        confirm: () => void go(scene, true),
      });
    } else if (arrived && travelling.length === 0) {
      showToast(
        'Nobody travels with the party yet: a player needs a character in this campaign.',
        'info'
      );
    }
  };

  const fightHere = (scene: AdventureScene) =>
    void change(async () => {
      const { added } = await api.startSceneFight(campaignId, id, scene.id);
      showToast(
        added > 0
          ? `${added} in the tracker. Roll initiative in the Initiative tab.`
          : 'Everyone here is in the tracker already.',
        'success'
      );
      onClose();
    }, 'The fight could not be started');

  /** A Long Rest for each who travels, one after the other, as from the roster. A Short Rest has choices, so it stays there. */
  const longRest = () =>
    change(async () => {
      const said: string[] = [];
      let left = false;
      for (const member of travelling) {
        // A Long Rest raises nobody from the dead: the roster's menu gives one to a single character, should you wish.
        const token = present.find((t) => t.characterId === member.characterId);
        if (token && isTokenDead(token, characterHp)) {
          said.push(`${member.name} is dead`);
          continue;
        }
        const answer = await socket?.rest(member.characterId, 'long');
        if (!answer) return;
        // One at 0 Hit Points cannot start a rest: the answer names it.
        if (!answer.ok && answer.atZero) left = true;
        said.push(answer.ok ? answer.summary : answer.atZero ? answer.error : `${member.name}: ${answer.error}`);
      }
      if (left) said.push('To give one all the same, use its menu in the roster');
      showToast(said.join('. '), 'success');
    }, 'The rest could not be given');

  const editScene = (sceneId: string, edit: SceneEdit) =>
    change(() => api.updateScene(campaignId, id, sceneId, edit), 'The scene could not be saved');

  const stopEditing = () => {
    onDirtyChange(false);
    setEditing(null);
  };

  if (editing) {
    const scene = scenes.find((s) => s.id === editing) ?? null;
    return (
      <SceneEditor
        campaignId={campaignId}
        scene={scene}
        saving={busy}
        onDirty={markDirty}
        onCancel={stopEditing}
        onSave={async (edit) => {
          const saved = scene
            ? await editScene(scene.id, edit)
            : await change(
                () => api.addScene(campaignId, id, edit),
                'The scene could not be added'
              );
          if (saved) stopEditing();
        }}
      />
    );
  }

  return (
    <>
      <div className="space-y-2">
        {adventure.description && (
          <p className="whitespace-pre-line text-sm text-ink">{adventure.description}</p>
        )}
        {scenes.length > 0 && (
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={showText}
              onChange={(event) => {
                setShowText(event.target.checked);
                try {
                  localStorage.setItem(SHOW_TEXT_KEY, event.target.checked ? 'yes' : 'no');
                } catch {
                  // Kept for this visit only.
                }
              }}
            />
            Show the players the text to read when we go to a scene
          </label>
        )}
      </div>

      <ol className="space-y-3">
        {scenes.map((scene, i) => (
          <SceneCard
            key={scene.id}
            scene={scene}
            number={i + 1}
            count={scenes.length}
            current={scene === current}
            textShown={adventure.textShown}
            busy={busy}
            party={scene === current ? party : []}
            missing={scene === current ? missing : 0}
            fighting={combat.combatants.length > 0}
            onGo={() => void go(scene)}
            onFight={() => fightHere(scene)}
            onShowText={(textShown) =>
              void change(
                () => api.updateAdventure(campaignId, id, { textShown }),
                'The text could not be shown'
              )
            }
            onEdit={() => setEditing(scene.id)}
            onChange={(edit) => void editScene(scene.id, edit)}
            onMove={(by) => {
              const order = scenes.map((s) => s.id);
              [order[i], order[i + by]] = [order[i + by], order[i]];
              void change(
                () => api.updateAdventure(campaignId, id, { order }),
                'The order could not be saved'
              );
            }}
            onDelete={() =>
              ask({
                title: 'Delete this scene?',
                message: `“${scene.name}” goes with its texts, objectives and challenges. Its map stays in the Map Library.`,
                confirmLabel: 'Delete the scene',
                variant: 'danger',
                confirm: () =>
                  void change(
                    () => api.deleteScene(campaignId, id, scene.id),
                    'The scene could not be deleted'
                  ),
              })
            }
            resolve={(check) =>
              socket
                ? socket.resolveCheck(check)
                : Promise.resolve({ ok: false, error: 'Not connected to server' })
            }
          />
        ))}
      </ol>
      <Button
        type="button"
        variant="secondary"
        icon={Plus}
        disabled={busy}
        onClick={() => setEditing('new')}
      >
        Add a scene
      </Button>

      <section className="space-y-2 border-t border-moss-green/20 pt-4">
        <h3 className="font-semibold text-ink">The party</h3>
        <p className="text-sm text-ink-secondary">
          Whoever is ticked goes along from scene to scene.
        </p>
        {adventure.party.length === 0 && (
          <p className="text-sm text-ink">No character is in this campaign yet.</p>
        )}
        <ul className="space-y-1">
          {adventure.party.map((member) => (
            <li key={member.characterId}>
              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={member.travels}
                  disabled={busy}
                  onChange={(e) =>
                    void change(
                      () =>
                        api.updateAdventure(campaignId, id, {
                          party: { [member.characterId]: e.target.checked },
                        }),
                      'That could not be saved'
                    )
                  }
                />
                {member.name} <span className="text-ink-secondary">({member.ownerName})</span>
              </label>
            </li>
          ))}
        </ul>
        {dnd && travelling.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            icon={Bed}
            disabled={busy || combat.active}
            title={combat.active ? 'Not in the middle of a fight' : undefined}
            onClick={() => void longRest()}
          >
            Long Rest for the party
          </Button>
        )}
        {offered.length > 0 && (
          <div className="space-y-2 pt-2">
            <p className="text-sm text-ink">
              Players without a character are offered these. Take one yourself to fill the party.
            </p>
            <ul className="space-y-1">
              {offered.map((character) => (
                <li key={character.index} className="flex items-center gap-2 text-sm text-ink">
                  <span className="flex-1">
                    {character.name} <span className="text-ink-secondary">· {character.about}</span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={`Take ${character.name}`}
                    onClick={() =>
                      void change(async () => {
                        const taken = await api.takeReadyCharacter(campaignId, id, character.index);
                        // Taken to fill the party, so it goes along, as a DM's character otherwise does not.
                        return api.updateAdventure(campaignId, id, {
                          party: { [taken.character.id]: true },
                        });
                      }, 'The character could not be taken')
                    }
                  >
                    Take
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void change(
                  () => api.updateAdventure(campaignId, id, { characters: [] }),
                  'That could not be saved'
                )
              }
            >
              Stop offering them
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-3 border-t border-moss-green/20 pt-4">
        {renaming !== null && (
          <form
            className="flex gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              if (
                await change(
                  () => api.updateAdventure(campaignId, id, { name: renaming.trim() }),
                  'The name could not be saved'
                )
              )
                setRenaming(null);
            }}
          >
            <Input
              aria-label="Adventure name"
              autoFocus
              maxLength={200}
              value={renaming}
              onChange={(e) => setRenaming(e.target.value)}
            />
            <Button type="submit" disabled={busy || !renaming.trim()}>
              Save
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            icon={Pencil}
            onClick={() => setRenaming(renaming === null ? adventure.name : null)}
          >
            Rename
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            icon={Download}
            disabled={busy || scenes.length === 0}
            onClick={() =>
              void change(
                () => api.downloadAdventure(campaignId, id, adventure.name),
                'The adventure could not be exported'
              )
            }
          >
            Export to a file
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            icon={Trash2}
            className="ml-auto text-danger-ink"
            disabled={busy}
            onClick={() =>
              ask({
                title: 'Delete this adventure?',
                message: `“${adventure.name}” and its ${scenes.length} scenes are deleted. Their maps stay in the Map Library.`,
                confirmLabel: 'Delete the adventure',
                variant: 'danger',
                confirm: () =>
                  void change(async () => {
                    await api.deleteAdventure(campaignId, id);
                    onDeleted();
                  }, 'The adventure could not be deleted'),
              })
            }
          >
            Delete
          </Button>
        </div>
      </section>
    </>
  );
}
