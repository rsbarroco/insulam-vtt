/**
 * Every spell and every class, subclass, species and feat feature of the SRD 5.2.1 is resolved by the server or listed
 * as left to the table, with what the table does: data/spell-coverage.json and data/feature-coverage.json, and the
 * list docs/DM_GUIDE.md prints from them.
 *
 * What a spell's row `does` is worked out from the rules modules, never typed: after a change to them, run
 *   WRITE_RULES_COVERAGE=1 npx jest src/rules/dnd/__tests__/coverage.test.ts
 * which writes it and the guide's list again, then read the difference. The `table` texts are written by hand.
 */

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import classes from '../data/srd-5.2.1-classes.json';
import origins from '../data/srd-5.2.1-origins.json';
import { APPENDIX_END, APPENDIX_START, coverageAppendix, FEATURE_COVERAGE, leftOf, SPELL_COVERAGE } from '../coverageDoc';
import { resolvedBy } from '../spellCoverage';
import { allSpells } from '../spells';

const SOURCE = join(__dirname, '..', '..', '..');
const GUIDE = join(SOURCE, '..', '..', 'docs', 'DM_GUIDE.md');
const spells = allSpells();

if (process.env.WRITE_RULES_COVERAGE) {
  for (const spell of spells) (SPELL_COVERAGE as Record<string, { does: string[] }>)[spell.id].does = resolvedBy(spell);
  writeFileSync(join(__dirname, '..', 'data', 'spell-coverage.json'), `${JSON.stringify(SPELL_COVERAGE, null, 2)}\n`);
  const guide = readFileSync(GUIDE, 'utf8');
  const [start, end] = [guide.indexOf(APPENDIX_START) + APPENDIX_START.length, guide.indexOf(APPENDIX_END)];
  writeFileSync(GUIDE, `${guide.slice(0, start)}\n\n${coverageAppendix()}\n\n${guide.slice(end)}`);
}

describe('spells', () => {
  it('all have a row, and no row is of another spell', () => {
    expect(Object.keys(SPELL_COVERAGE).sort()).toEqual(spells.map((spell) => spell.id).sort());
  });

  it.each(spells.map((spell) => [spell.name, spell] as const))('%s: what its row says is what the server does, or why the table does it', (_name, spell) => {
    expect(SPELL_COVERAGE[spell.id].does).toEqual(resolvedBy(spell));
    if (SPELL_COVERAGE[spell.id].does.includes('cast only')) expect(leftOf(spell)).toEqual(expect.any(String));
  });
});

describe('features', () => {
  const all = new Set<string>();
  for (const entry of classes.classes) {
    for (const feature of entry.features) all.add(`${entry.name}: ${feature.name}`);
    for (const feature of entry.subclass.features) all.add(`${entry.subclass.name}: ${feature.name}`);
    for (const list of (entry as { optionLists?: Array<{ name: string; options: Array<{ name: string }> }> }).optionLists ?? []) {
      for (const option of list.options) all.add(`${list.name}: ${option.name}`);
    }
  }
  for (const species of origins.species) for (const trait of species.traits) all.add(`${species.name}: ${trait.name}`);
  for (const feat of origins.feats) all.add(`${feat.name}: ${feat.name}`);

  it('all have a row, and no row is of another feature', () => {
    expect(FEATURE_COVERAGE.map((row) => `${row.of}: ${row.name}`).sort()).toEqual([...all].sort());
  });

  it('are each applied somewhere, or say what the table does', () => {
    expect(FEATURE_COVERAGE.filter((row) => !row.in && !row.table)).toEqual([]);
  });

  it('name a module that reads them', () => {
    const plain = (text: string) => text.replace(/['’\\]/g, '').toLowerCase();
    const texts = new Map<string, string>();
    for (const row of FEATURE_COVERAGE) {
      if (!row.in || row.in === 'sheet') continue;
      const file = join(SOURCE, row.in);
      expect([row.name, existsSync(file)]).toEqual([row.name, true]);
      if (!texts.has(file)) texts.set(file, plain(readFileSync(file, 'utf8')));
      expect([row.name, row.in, texts.get(file)!.includes(plain(row.name))]).toEqual([row.name, row.in, true]);
    }
  });
});

it('the DM guide lists all that is left to the table', () => {
  const guide = readFileSync(GUIDE, 'utf8');
  expect(guide).toContain(`${APPENDIX_START}\n\n${coverageAppendix()}\n\n${APPENDIX_END}`);
});
