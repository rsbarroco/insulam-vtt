// ============================================
// Questions, as the server puts them to a player
//
// What the builder and a level ask is worked out here on the server, by the
// rules, and sent as questions with their options; the client shows them and
// sends back what was picked, by question id. An answer that an earlier one
// took away (a spell of a class no longer taken) is dropped and asked again.
//
// Pure.
// ============================================

import type { ChoiceOption } from './featureChoices';
import type { Feat } from './origins';
import { findSpell, type Spell } from './spells';

export interface QuestionOption {
  value: string;
  label: string;
  /** What helps to choose: a spell's level and school, what a feat needs. */
  hint?: string;
  /** The rule's own text of the option. */
  detail?: string;
  /** Why it cannot be taken now. */
  disabled?: string;
}

export interface Question {
  id: string;
  title: string;
  text?: string;
  /** How many answers it needs, and how many it takes. */
  min: number;
  max: number;
  /** How many times one option can be taken: ability score points. */
  repeat?: number;
  options: QuestionOption[];
  picked: string[];
}

export type Answers = Readonly<Record<string, readonly string[]>>;

export const sameSpell = (a: string, b: string) => findSpell(a)?.id === findSpell(b)?.id;
export const spellHint = (spell: Spell) => [spell.level === 0 ? 'Cantrip' : `Level ${spell.level}`, spell.school, spell.concentration ? 'Concentration' : '', spell.ritual ? 'Ritual' : ''].filter(Boolean).join(', ');
export const spellOption = (spell: Spell): QuestionOption => ({ value: spell.name, label: spell.name, hint: spellHint(spell) });

export const optionOf = (option: ChoiceOption): QuestionOption => {
  const spell = option.grants?.spell ? findSpell(option.grants.spell) : null;
  return {
    value: option.label,
    label: option.label,
    ...(spell ? { hint: spellHint(spell) } : option.minLevel ? { hint: `Level ${option.minLevel}+` } : {}),
    // An option that is a feature of its own is said in the rules' words; a skill, a language or a spell is its name.
    ...(!option.grants && option.text.length > 0 ? { detail: option.text.join('\n\n') } : {}),
  };
};

/** A feat in the document's words. */
export const featDetail = (feat: Feat) => [feat.description, ...feat.benefits.map((benefit) => `${benefit.name}. ${benefit.text}`), feat.repeatable ?? ''].filter(Boolean).join('\n\n');

/** The questions put so far, with what was picked for each. */
export class Questions {
  asked: Question[] = [];
  errors: string[] = [];

  constructor(private readonly answers: Answers) {}

  /** Put a question and read its answer: what was picked and can be, no more than it takes. `refuse` says why one does not go with those picked before it. */
  ask(question: Omit<Question, 'picked'> & { fallback?: string[]; refuse?: (picked: string[], value: string) => string | null }): string[] {
    const { fallback, refuse, ...put } = question;
    if (put.max <= 0) return [];
    const given = this.answers[put.id];
    const wanted = given ? [...given] : (fallback ?? []);
    const picked: string[] = [];
    for (const value of wanted) {
      const option = put.options.find((entry) => entry.value === value);
      if (!option || option.disabled) {
        // An answer that an earlier answer took away (the spells of a class no longer taken) is asked again.
        continue;
      }
      if (picked.filter((other) => other === value).length >= (put.repeat ?? 1)) this.errors.push(`${put.title}: ${option.label} is chosen twice`);
      else if (picked.length >= put.max) this.errors.push(`${put.title}: choose ${put.max} at most`);
      else if (!refuse?.(picked, value)) picked.push(value);
    }
    const options = refuse
      ? put.options.map((option) => {
          const reason = option.disabled || picked.includes(option.value) ? null : refuse(picked, option.value);
          return reason ? { ...option, disabled: reason } : option;
        })
      : put.options;
    this.asked.push({ ...put, options, picked });
    return picked;
  }

  open(): string[] {
    return this.asked.filter((question) => question.picked.length < question.min).map((question) => question.title);
  }
}
