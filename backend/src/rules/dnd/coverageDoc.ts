// ============================================
// The list of what is left to the table, as docs/DM_GUIDE.md prints it: from
// data/spell-coverage.json and data/feature-coverage.json, with what the rows
// of spellConditions.ts and spellZones.ts say of their own spells.
//
// Pure: the two tables in, Markdown out.
// ============================================

import features from './data/feature-coverage.json';
import coverage from './data/spell-coverage.json';
import { spellConditionsOf } from './spellConditions';
import { allSpells, type Spell } from './spells';
import { zoneSpellOf } from './spellZones';

/** One spell's line: what the server does (`resolvedBy`), and what is left to the table and why. */
export interface SpellCoverage {
  does: string[];
  table?: string;
}

/** One feature's line: where its rule is applied, and what is left to the table and why. */
export interface FeatureCoverage {
  /** The class, subclass, option list, species or feat it belongs to. */
  of: string;
  name: string;
  /** The module or handler that applies it, or `sheet` when the character builder or its editor writes it in. */
  in?: string;
  table?: string;
}

export const SPELL_COVERAGE: Readonly<Record<string, SpellCoverage>> = coverage;
export const FEATURE_COVERAGE: readonly FeatureCoverage[] = features;

export const APPENDIX_START = '<!-- left-to-the-table:start (written by backend/src/rules/dnd/__tests__/coverage.test.ts) -->';
export const APPENDIX_END = '<!-- left-to-the-table:end -->';

/** Everything of a spell that is the table's, from its own line and from the tables that resolve it. */
export function leftOf(spell: Spell): string | null {
  const parts = [SPELL_COVERAGE[spell.id]?.table, spellConditionsOf(spell)?.table, zoneSpellOf(spell)?.table].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? [...new Set(parts)].join('; ') : null;
}

const SHORT: Readonly<Record<string, string>> = { 'Eldritch Invocation Options': 'Invocation', 'Metamagic Options': 'Metamagic' };

const bullets = (names: Map<string, string[]>) => [...names].map(([reason, of]) => `- **${of.join(', ')}:** ${reason}.`);

function byReason(entries: ReadonlyArray<{ name: string; reason: string }>): string[] {
  const groups = new Map<string, string[]>();
  for (const { name, reason } of entries) groups.set(reason, [...(groups.get(reason) ?? []), name]);
  return bullets(groups);
}

/** The appendix, without its markers. */
export function coverageAppendix(): string {
  const spells = allSpells()
    .map((spell) => ({ spell, name: spell.name, reason: leftOf(spell) }))
    .filter((entry): entry is { spell: Spell; name: string; reason: string } => entry.reason !== null);
  const whole = spells.filter(({ spell }) => SPELL_COVERAGE[spell.id].does.includes('cast only'));
  const part = spells.filter(({ spell }) => !SPELL_COVERAGE[spell.id].does.includes('cast only'));
  const listed = FEATURE_COVERAGE.filter((row): row is FeatureCoverage & { table: string } => row.table !== undefined);
  const label = (row: FeatureCoverage) => (row.of === row.name ? row.name : `${row.name} (${SHORT[row.of] ?? row.of})`);
  return [
    '**Spells the table plays.** Cast from the attack menu, each spends its slot and its action, keeps its concentration and its time, and shows its text in the chat. What it does is yours:',
    '',
    ...byReason(whole),
    '',
    '**Spells resolved in part.** The server does the rest of each; these are yours:',
    '',
    ...byReason(part),
    '',
    '**Features the table plays.**',
    '',
    ...byReason(listed.filter((row) => !row.in).map((row) => ({ name: label(row), reason: row.table }))),
    '',
    '**Features resolved in part.**',
    '',
    ...byReason(listed.filter((row) => row.in).map((row) => ({ name: label(row), reason: row.table }))),
  ].join('\n');
}
