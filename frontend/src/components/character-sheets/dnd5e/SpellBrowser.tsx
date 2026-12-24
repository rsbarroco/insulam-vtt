/**
 * The spells of the reference document, to add to a sheet: searched by name,
 * filtered by level and class, each with its text on request. The dialog
 * stays open, so several can be added one after the other.
 */

import { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import api from '@/services/api';
import type { DndSpell, DndSpellSummary } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { browseSpells, classesNamed, spellClasses, spellKey, spellKind } from './spellBrowsing';

interface SpellBrowserProps {
  campaignId: string;
  spells: DndSpellSummary[];
  /** The sheet's Class boxes, as typed. */
  classText: string;
  /** The names of the cantrips and spells the sheet has. */
  onSheet: string[];
  /** The level shown first: 0 for cantrips, '' for every level. */
  startLevel?: number | '';
  /** Whether the sheet's list has room for one more spell of this level. */
  hasRoom: (spell: DndSpellSummary) => boolean;
  onAdd: (spell: DndSpellSummary) => void;
  onClose: () => void;
}

const OWN = 'own';
const ALL = 'all';

const SPELL_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function SpellText({ spell }: { spell: DndSpell }) {
  const facts = [
    ['Range', spell.range],
    ['Components', `${spell.components.join(', ')}${spell.material ? ` (${spell.material})` : ''}`],
    ['Duration', spell.duration],
    ['Classes', spell.classes.join(', ')],
  ];
  return (
    <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="font-semibold text-ink-secondary">{name}</dt>
            <dd className="text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {spell.description.map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
      {spell.higherLevels && (
        <p>
          <strong>{spell.level === 0 ? 'Cantrip Upgrade.' : 'With a higher-level slot.'}</strong>{' '}
          {spell.higherLevels}
        </p>
      )}
    </>
  );
}

export default function SpellBrowser({
  campaignId,
  spells,
  classText,
  onSheet,
  startLevel = '',
  hasRoom,
  onAdd,
  onClose,
}: SpellBrowserProps) {
  const classes = useMemo(() => spellClasses(spells), [spells]);
  const own = useMemo(() => classesNamed(classText, classes), [classText, classes]);
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<number | ''>(startLevel);
  const [from, setFrom] = useState(own.length > 0 ? OWN : ALL);
  const [openId, setOpenId] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, DndSpell | { error: string }>>({});
  const [said, setSaid] = useState('');

  const shown = useMemo(
    () =>
      browseSpells(spells, {
        search,
        level,
        classes: from === ALL ? null : from === OWN ? own : [from],
      }),
    [spells, search, level, from, own]
  );
  const known = new Set(onSheet.map(spellKey));

  const toggle = (spell: DndSpellSummary) => {
    if (openId === spell.id) return setOpenId(null);
    setOpenId(spell.id);
    const text = texts[spell.id];
    if (text && !('error' in text)) return;
    const keep = (entry: DndSpell | { error: string }) =>
      setTexts((all) => ({ ...all, [spell.id]: entry }));
    setTexts(({ [spell.id]: _failed, ...others }) => others);
    api
      .getDndSpell(campaignId, spell.id)
      .then((answer) => keep(answer.spell))
      .catch((error) =>
        keep({
          error: apiErrorMessage(error) || 'The text could not be loaded. Close it and try again.',
        })
      );
  };

  const add = (spell: DndSpellSummary) => {
    if (known.has(spellKey(spell.name)) || !hasRoom(spell)) return;
    onAdd(spell);
    setSaid(`${spell.name} added to your ${spell.level === 0 ? 'cantrips' : 'spells'}.`);
  };

  return (
    <Modal open onClose={onClose} title="Add spells" icon={BookOpen} size="lg" fitViewport>
      <div className="flex flex-wrap gap-2 shrink-0">
        <input
          type="search"
          data-autofocus
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name…"
          aria-label="Search spells by name"
          className="input-cozy text-sm flex-1 basis-full sm:basis-40"
        />
        <select
          value={level}
          onChange={(event) =>
            setLevel(event.target.value === '' ? '' : Number(event.target.value))
          }
          aria-label="Spell level"
          className="input-cozy text-sm flex-1 min-w-0"
        >
          <option value="">Any level</option>
          <option value={0}>Cantrips</option>
          {SPELL_LEVELS.map((entry) => (
            <option key={entry} value={entry}>
              Level {entry}
            </option>
          ))}
        </select>
        <select
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          aria-label="Spell list"
          className="input-cozy text-sm flex-1 min-w-0"
        >
          {own.length > 0 && <option value={OWN}>Yours ({own.join(', ')})</option>}
          <option value={ALL}>Every class</option>
          {classes.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-ink-secondary py-2 shrink-0" role="status">
        {said && `${said} `}
        {shown.length === 0
          ? 'No spell matches.'
          : `${shown.length} spell${shown.length === 1 ? '' : 's'}`}
      </p>

      <ul aria-label="Spells" className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
        {shown.map((spell) => {
          const open = openId === spell.id;
          const text = texts[spell.id];
          const has = known.has(spellKey(spell.name));
          const off = has || !hasRoom(spell);
          return (
            <li key={spell.id} className="bg-paper border border-ink/20 rounded-lg p-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(spell)}
                  className="flex-1 min-w-0 text-left flex items-start gap-1.5 rounded-sm focus:outline-hidden focus:ring-2 focus:ring-brand"
                >
                  {open ? (
                    <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-ink-muted" aria-hidden />
                  ) : (
                    <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-ink-muted" aria-hidden />
                  )}
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{spell.name}</span>
                    <span className="block text-xs text-ink-secondary">
                      {[
                        spellKind(spell),
                        // "Action or Ritual" says the second itself, and the mark below says it too.
                        spell.castingTime.replace(/ or Ritual$/, ''),
                        spell.ritual && 'Ritual',
                        spell.concentration && 'Concentration',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </button>
                {/* Kept in place once the spell is on the sheet, so the keyboard keeps its place in the list. */}
                <Button
                  type="button"
                  size="sm"
                  variant={has ? 'ghost' : 'primary'}
                  aria-disabled={off}
                  aria-label={
                    has
                      ? `${spell.name} is on the sheet`
                      : off
                        ? `${spell.name}: the list is full`
                        : `Add ${spell.name}`
                  }
                  onClick={() => add(spell)}
                  className={off ? 'shrink-0 cursor-default' : 'shrink-0'}
                >
                  {has ? 'On the sheet' : off ? 'Full' : 'Add'}
                </Button>
              </div>
              {open && (
                <div className="mt-2 pt-2 border-t border-ink/10 text-sm text-ink space-y-2">
                  {!text ? (
                    <p className="text-ink-muted">Loading…</p>
                  ) : 'error' in text ? (
                    <p role="alert" className="text-danger-ink">
                      {text.error}
                    </p>
                  ) : (
                    <SpellText spell={text} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="pt-2 text-[11px] text-ink-muted shrink-0">
        For a spell of your own, close this and use + Add Spell, or type a cantrip in its box. Text
        from the System Reference Document 5.2.1 by Wizards of the Coast LLC, licensed under CC BY
        4.0.
      </p>
    </Modal>
  );
}
