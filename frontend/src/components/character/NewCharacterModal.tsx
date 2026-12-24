/**
 * New Character Modal
 * Modal dialog for creating a new character with game system templates
 */

import { Suspense, useState, FormEvent, useEffect, useRef } from 'react';
import { lazyPart } from '@/components/common/lazyPart';
import { Loader2, PersonStanding, User, Sparkles } from 'lucide-react';
import { Modal } from '@/components/ui';
import { Character, GameSystem, Campaign } from '@/types';
import { GAME_SYSTEM_OPTIONS, gameSystemName } from '@/constants/game-systems';
import { SHEET_NAME_MAX } from '@/constants/sheetLimits';
import api from '@/services/api';
import Button from '@/components/ui/Button';
import { apiErrorMessage, apiValidationIssues, errorMessage, errorSummary } from '@/utils/errors';
import DndCharacterBuilder from './dnd/DndCharacterBuilder';
import { initialState, stillToChoose, toChoices, toDraft, type BuilderState } from './dnd/builderState';
import type { DndRulesCatalogue } from '@/types';
import { firstFigure } from '@/figures/characterFigure';

const FigureEditor = lazyPart(() => import('@/components/figures/FigureEditor'));

/** The template choice that builds the sheet by the campaign's D&D rules, instead of copying a starter sheet. */
const GUIDED = 'guided';

/** Set when the character was made and publishing it as a template was not. */
export interface TemplatePublishFailure {
  templateFailed: true;
  /** The server's reason, when it gave one. */
  reason?: string;
}

interface NewCharacterModalProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The character was created. The second argument is set when Create &
   * Publish as Template made the character and failed to publish it, so the
   * page can say so once this dialog has closed.
   */
  onSuccess: (character: Character, templateFailure?: TemplatePublishFailure) => void;
  /** If provided, character will be assigned to this campaign */
  campaign?: Pick<Campaign, 'id' | 'gameSystem'>;
  /** Start with the guided builder chosen, where the campaign has one. */
  startGuided?: boolean;
  /** If provided, this game system will be pre-selected and locked */
  preselectedGameSystem?: GameSystem | null;
}

interface TemplateOption {
  value: string;
  label: string;
  description: string;
}

const TEMPLATE_OPTIONS_BY_SYSTEM: Record<string, TemplateOption[]> = {
  [GameSystem.DND_5E]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty Level 1 character',
    },
    {
      value: 'fighter',
      label: 'Level 1 Fighter (Example)',
      description: 'A pre-built Fighter with standard array stats',
    },
  ],
  [GameSystem.PATHFINDER_2E]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty Level 1 character',
    },
    {
      value: 'fighter',
      label: 'Level 1 Fighter (Example)',
      description: 'A pre-built Dwarf Fighter',
    },
  ],
  [GameSystem.SHADOWRUN_6E]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty character',
    },
    {
      value: 'streetsamurai',
      label: 'Street Samurai (Example)',
      description: 'A combat-focused runner with cyberware',
    },
  ],
  [GameSystem.CALL_OF_CTHULHU_7E]: [
    {
      value: 'blank',
      label: 'Blank Investigator Sheet',
      description: 'Start with an empty investigator',
    },
    {
      value: 'privateinvestigator',
      label: 'Private Investigator (Example)',
      description: 'A gritty private eye ready for mysteries',
    },
  ],
};

export default function NewCharacterModal({
  isOpen,
  onClose,
  onSuccess,
  campaign,
  preselectedGameSystem,
  startGuided,
}: NewCharacterModalProps) {
  const [name, setName] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(
    campaign?.id || null
  );
  const [gameSystem, setGameSystem] = useState<GameSystem | null>(
    preselectedGameSystem || campaign?.gameSystem || null
  );
  const firstTemplate =
    startGuided && campaign && (preselectedGameSystem || campaign.gameSystem) === GameSystem.DND_5E ? GUIDED : 'blank';
  const [selectedTemplate, setSelectedTemplate] = useState<string>(firstTemplate);
  const [availableCampaigns, setAvailableCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [error, setError] = useState('');
  const errorBox = useRef<HTMLDivElement>(null);
  // Enter in the name field submits too, with the buttons off the screen.
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);
  // The guided D&D builder: what is chosen so far, and the campaign's rules once loaded.
  const [builder, setBuilder] = useState<BuilderState>(initialState);
  const [catalogue, setCatalogue] = useState<DndRulesCatalogue | null>(null);
  // What the builder still asks for; null while the rules load.
  const [lacking, setLacking] = useState<string[] | null>(null);
  // The character just built by the rules, while its figure is offered: the dialog's last step.
  const [figureStep, setFigureStep] = useState<Character | null>(null);
  const [savingFigure, setSavingFigure] = useState(false);
  const guided = selectedTemplate === GUIDED && gameSystem === GameSystem.DND_5E && !!selectedCampaignId;

  // Fetch user's campaigns when modal opens
  useEffect(() => {
    if (isOpen && !campaign) {
      fetchUserCampaigns();
    }
  }, [isOpen, campaign]);

  // The game system follows the chosen campaign's, Flexible for a campaign
  // with none: a D&D campaign and then a Flexible one left D&D chosen, with
  // nothing locking it. A new system starts from its blank sheet.
  const chooseCampaign = (campaignId: string | null) => {
    setSelectedCampaignId(campaignId);
    // Building by the rules is a campaign's; without one, back to a starter sheet.
    if (!campaignId && selectedTemplate === GUIDED) setSelectedTemplate('blank');
    const chosen = availableCampaigns.find((c) => c.id === campaignId);
    if (!chosen) return;
    const system = chosen.gameSystem ?? null;
    if (system !== gameSystem) {
      setGameSystem(system);
      setSelectedTemplate('blank');
    }
  };

  const fetchUserCampaigns = async () => {
    setLoadingCampaigns(true);
    try {
      const response = await api.listCampaigns();
      setAvailableCampaigns(response.campaigns);
    } catch (err) {
      console.error('Failed to fetch campaigns:', errorSummary(err));
    } finally {
      setLoadingCampaigns(false);
    }
  };

  const isGameSystemLocked = (): boolean => {
    // If preselected (from campaign context), lock it
    if (preselectedGameSystem !== undefined) {
      return true;
    }

    // A chosen campaign decides the system, Flexible for a campaign with none:
    // the server takes only a character of the campaign's own system.
    if (selectedCampaignId && availableCampaigns.length > 0) {
      return availableCampaigns.some((c) => c.id === selectedCampaignId);
    }

    return false;
  };

  const getTemplateOptions = (): TemplateOption[] => {
    if (!gameSystem) {
      return [
        {
          value: 'blank',
          label: 'Blank Character',
          description: 'Start with an empty flexible character sheet',
        },
        {
          value: 'basic',
          label: 'Basic Template',
          description: 'Attributes, Skills, Inventory, and Background sections',
        },
      ];
    }

    const options = TEMPLATE_OPTIONS_BY_SYSTEM[gameSystem] || [];
    // Building by the rules needs a campaign: the rules are the campaign's.
    if (gameSystem === GameSystem.DND_5E && selectedCampaignId) {
      return [
        ...options,
        {
          value: GUIDED,
          label: 'Build by the campaign’s rules',
          description:
            'Choose a species, a background, classes, ability scores and feats, and the sheet is filled in for you',
        },
      ];
    }
    return options;
  };

  /**
   * When true, the sheet is also published as a shared template after the
   * character is created. Held in a ref rather than state because the second
   * submit button sets it immediately before the form submits, and a state
   * update would not have landed by the time handleSubmit reads it.
   */
  const alsoPublishTemplate = useRef(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    // Read once and cleared for every way this submit ends, so a create that
    // fails or is stopped here does not publish on the next plain Create.
    const publishTemplate = alsoPublishTemplate.current;
    alsoPublishTemplate.current = false;

    // Validation
    if (name.trim().length < 2) {
      setError('Character name must be at least 2 characters');
      return;
    }

    // The server and the sheet editors take names up to SHEET_NAME_MAX.
    if (name.trim().length > SHEET_NAME_MAX) {
      setError(`Character name can be at most ${SHEET_NAME_MAX} characters`);
      return;
    }

    setLoading(true);

    try {
      // Always fetch the template from the backend (even for 'blank') so that
      // the character is created with all required schema fields populated.
      let templateData: Record<string, unknown> = {};
      if (guided) {
        if (!catalogue) {
          setError('The campaign’s rules are still loading');
          return;
        }
        try {
          // What the server asks for these choices, and what it makes of the answers.
          const { questions, choices } = await api.getDndBuildQuestions(selectedCampaignId!, toDraft(builder, catalogue));
          const open = stillToChoose(builder, catalogue, questions);
          if (open.length > 0) {
            setError(`Still to choose:\n${open.map((item) => `• ${item}`).join('\n')}`);
            return;
          }
          const built = await api.buildDndCharacter(selectedCampaignId!, toChoices(name, builder, catalogue, choices));
          templateData = built.sheet;
        } catch (buildErr) {
          // The server lists everything the rules refuse about the choices.
          const reasons = (buildErr as { response?: { data?: { errors?: unknown } } }).response?.data?.errors;
          setError(
            Array.isArray(reasons) && reasons.length > 0
              ? reasons.map((reason) => `• ${String(reason)}`).join('\n')
              : (apiErrorMessage(buildErr) ?? 'The character could not be built')
          );
          return;
        }
      } else if (selectedTemplate) {
        const systemParam = gameSystem || 'null';
        const starter = await api.getStarterSheet(systemParam, selectedTemplate);
        templateData = starter.data || {};
      }

      // Create character using the api client. A sheet that says who the
      // character is suggests its figure, which it stands as from the start;
      // the blank sheet's species and class are only placeholders.
      const response = await api.createCharacter({
        name: name.trim(),
        campaignId: selectedCampaignId || undefined,
        gameSystem: gameSystem || undefined,
        data: templateData as unknown as import('@/types').CharacterData,
        figure: selectedTemplate === 'blank' ? undefined : firstFigure(gameSystem, templateData),
      });

      // Optionally publish the character's sheet as a shared template: the
      // sheet as the server stored it, with the name and anything else it
      // filled in, and not the starter sheet sent. Done after the character
      // exists, and failing softly: the character is the thing the user asked
      // for, so a template error must not lose it. The dialog closes either
      // way, so the failure goes to the page to say.
      let templateFailure: TemplatePublishFailure | undefined;
      if (publishTemplate) {
        try {
          await api.createCharacterTemplate({
            name: name.trim(),
            gameSystem: response.character.gameSystem ?? null,
            data: response.character.data,
          });
        } catch (templateErr) {
          const reason = apiErrorMessage(templateErr);
          templateFailure = reason ? { templateFailed: true, reason } : { templateFailed: true };
        }
      }

      // Reset form
      setName('');
      setSelectedCampaignId(campaign?.id || null);
      setGameSystem(preselectedGameSystem || campaign?.gameSystem || null);
      setSelectedTemplate(firstTemplate);
      setBuilder(initialState());

      // Notify parent
      if (templateFailure) {
        onSuccess(response.character, templateFailure);
      } else {
        onSuccess(response.character);
      }

      // The guided builder ends with the figure; anything else closes here.
      if (guided) setFigureStep(response.character);
      else onClose();
    } catch (err) {
      // Show detailed validation errors if available
      const issues = apiValidationIssues(err);
      if (issues) {
        const errorList = issues
          .map((e) => `• ${e.path}: ${e.message}`)
          .join('\n');
        setError(`${apiErrorMessage(err)}\n\n${errorList}`);
        console.error('Validation errors:', issues);
      } else {
        setError(apiErrorMessage(err) || errorMessage(err) || 'Failed to create character');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setName('');
      setSelectedCampaignId(campaign?.id || null);
      setGameSystem(preselectedGameSystem || campaign?.gameSystem || null);
      setSelectedTemplate(firstTemplate);
      setBuilder(initialState());
      setError('');
      onClose();
    }
  };

  const isFormValid = name.trim().length >= 2 && (!guided || lacking?.length === 0);

  // The character exists already, so leaving in any way skips the step.
  const leaveFigureStep = () => {
    setFigureStep(null);
    onClose();
  };

  if (isOpen && figureStep) {
    const suggested = figureStep.figure?.kind === 'made' ? figureStep.figure.recipe : undefined;
    return (
      <Modal open onClose={leaveFigureStep} title="Make its figure" icon={PersonStanding} size="xl" closeDisabled={savingFigure}>
        <Suspense fallback={<Loader2 className="w-6 h-6 mx-auto animate-spin text-brand-ink" />}>
          <FigureEditor
            value={null}
            suggestion={suggested}
            name={figureStep.name}
            campaignId={figureStep.campaignId}
            note={`${figureStep.name} is ready, and stands on the tactical map as this figure, made from the sheet. Change it now, or skip: Figure on the character’s sheet opens it again.`}
            cancelLabel="Skip"
            onBusyChange={setSavingFigure}
            onSave={async (figure) => {
              await api.updateCharacter(figureStep.id, { figure });
              leaveFigureStep();
            }}
            onCancel={leaveFigureStep}
          />
        </Suspense>
      </Modal>
    );
  }

  return (
    <Modal open={isOpen} onClose={handleClose} title="Create New Character" icon={User} size="lg" closeDisabled={loading}>
              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* Character Name */}
                <div>
                  <label
                    htmlFor="characterName"
                    className="block text-sm font-semibold text-ink mb-2"
                  >
                    Character Name <span className="text-danger-ink">*</span>
                  </label>
                  <input
                    type="text"
                    id="characterName"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aria Moonshadow"
                    disabled={loading}
                    maxLength={SHEET_NAME_MAX}
                    className="input-cozy w-full disabled:opacity-50 disabled:cursor-not-allowed"
                    data-autofocus
                    required
                  />
                  <p className="mt-1 text-xs text-ink-muted">
                    Give your character a memorable name (2-{SHEET_NAME_MAX} characters)
                  </p>
                </div>

                {/* Campaign Selection (if not from campaign context) */}
                {!campaign && (
                  <div>
                    <label
                      htmlFor="campaign"
                      className="block text-sm font-semibold text-ink mb-2"
                    >
                      Campaign <span className="text-ink-muted">(optional)</span>
                    </label>
                    <select
                      id="campaign"
                      value={selectedCampaignId || ''}
                      onChange={(e) => chooseCampaign(e.target.value || null)}
                      disabled={loading || loadingCampaigns}
                      className="input-cozy w-full disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">Unassigned Character</option>
                      {availableCampaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.gameSystem && ` (${gameSystemName(c.gameSystem)})`}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-ink-muted">
                      Assign to a campaign now, or leave unassigned for later
                    </p>
                  </div>
                )}

                {/* Game System Selection */}
                <div>
                  <label
                    htmlFor="gameSystem"
                    className="block text-sm font-semibold text-ink mb-2"
                  >
                    Game System{' '}
                    {isGameSystemLocked() ? (
                      <span className="text-ink-muted">(from campaign)</span>
                    ) : (
                      <span className="text-ink-muted">(optional)</span>
                    )}
                  </label>
                  <select
                    id="gameSystem"
                    value={gameSystem || ''}
                    onChange={(e) => {
                      setGameSystem((e.target.value as GameSystem) || null);
                      setSelectedTemplate('blank'); // Reset template when game system changes
                    }}
                    disabled={loading || isGameSystemLocked()}
                    className="input-cozy w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <option value="">Flexible (No System)</option>
                    {GAME_SYSTEM_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-ink-muted">
                    {isGameSystemLocked()
                      ? 'Game system is inherited from the selected campaign'
                      : 'Select a game system to use pre-built templates'}
                  </p>
                </div>

                {/* Template Selection (only if game system is selected) */}
                {gameSystem && (
                  <div>
                    <label
                      htmlFor="template"
                      className="block text-sm font-semibold text-ink mb-2"
                    >
                      Character Template
                    </label>
                    <div className="space-y-3">
                      {getTemplateOptions().map((template) => (
                        <label
                          key={template.value}
                          className={`flex items-start p-4 rounded-lg border-2 cursor-pointer transition-all ${
                            selectedTemplate === template.value
                              ? 'border-moss-green bg-moss-green/5'
                              : 'border-ink/10 hover:border-moss-green/50'
                          } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          <input
                            type="radio"
                            name="template"
                            value={template.value}
                            checked={selectedTemplate === template.value}
                            onChange={(e) => setSelectedTemplate(e.target.value)}
                            disabled={loading}
                            className="mt-1 mr-3"
                          />
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-ink">
                                {template.label}
                              </span>
                              {template.value !== 'blank' && (
                                <Sparkles className="w-4 h-4 text-accent-ink" />
                              )}
                            </div>
                            <p className="text-sm text-ink-muted mt-1">
                              {template.description}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-ink-muted">
                      Templates pre-fill the character sheet with example data
                    </p>
                  </div>
                )}

                {guided && (
                  <DndCharacterBuilder
                    campaignId={selectedCampaignId!}
                    state={builder}
                    onChange={setBuilder}
                    onCatalogue={setCatalogue}
                    onLacking={setLacking}
                    disabled={loading}
                  />
                )}

                {/* Info Box */}
                <div className="rounded-lg p-4 bg-moss-green/10 border border-moss-green/30">
                  <p className="text-sm text-ink">
                    <strong className="text-brand-ink">Note:</strong> After
                    creation, the character appears in your list. Choose Edit
                    Character from its card&apos;s menu to fill in the rest of
                    its sheet.
                  </p>
                </div>

                {/* What stopped the last try, beside the button that was pressed:
                    the guided form is several screens long, and a message at
                    its top was out of sight. */}
                {error && (
                  <div
                    ref={errorBox}
                    role="alert"
                    className="bg-spirit-red/10 border border-spirit-red/30 rounded-lg p-4 max-h-60 overflow-y-auto"
                  >
                    <p className="text-sm text-danger-ink font-medium whitespace-pre-wrap">{error}</p>
                  </div>
                )}

                {guided && !!lacking?.length && (
                  <p role="status" className="text-sm text-ink-muted">
                    <strong className="text-ink">Still to choose:</strong> {lacking.join(', ')}.
                  </p>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <Button
                    type="button"
                    onClick={handleClose}
                    disabled={loading}
                    variant="secondary" className="flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancel
                  </Button>

                  <Button
                    type="submit"
                    disabled={loading || !isFormValid}
                    className="flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <User className="w-4 h-4 inline-block mr-2" />
                        Create Character
                      </>
                    )}
                  </Button>
                </div>

                {/* Publish the same sheet for others to copy, in one step. */}
                <div className="pt-1">
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={loading || !isFormValid}
                    onClick={() => { alsoPublishTemplate.current = true; }}
                    title="Create this character and also publish it as a template others can copy"
                    className="w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Create &amp; Publish as Template
                  </Button>
                </div>
              </form>
    </Modal>
  );
}
