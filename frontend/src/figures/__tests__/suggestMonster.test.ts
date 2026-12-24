import { describe, expect, it } from 'vitest';
import srd from '../../../../backend/src/rules/dnd/data/srd-5.2.1-monsters.json';
import { TokenLayer, TokenType, type Token } from '@/types';
import { tokenSentTo } from '@/utils/tokenMask';
import { GROUPS, type GroupId } from '../catalogue';
import { planOf, PLANS } from '../creatures';
import { MONSTER_BUILDS } from '../creatures/folk';
import { drawFigure, FIGURE_BOX, figureBoxOf } from '../drawFigure';
import { MONSTER_ROWS } from '../monsterTable';
import { isRoundMarker, ROUND_MARKER, standInFor } from '../standIn';
import { suggestMonster } from '../suggestMonster';
import type { FigureRecipe } from '../types';
import { drawn, recordingContext } from './recordingContext';

interface StatBlock {
  name: string;
  creatureType: string;
}

// The reference document's own creatures, as the server ships them.
const SRD: StatBlock[] = srd.monsters;

/** Bodies a creature of a type may have. Beasts, for one, never stand like people. */
const BODIES: Record<string, string> = {
  aberration: 'bug folk manta tentacled',
  beast: 'ape bird bug dragon biped fish frog quadruped seahorse serpent swarm tentacled',
  celestial: 'bird folk quadruped serpent',
  construct: 'folk golem quadruped thing',
  dragon: 'biped dragon folk',
  elemental: 'elemental folk serpent thing',
  fey: 'folk quadruped',
  fiend: 'folk ooze quadruped serpent',
  giant: 'folk thing',
  humanoid: 'folk quadruped',
  monstrosity: 'biped bird bug dragon folk fish manta quadruped serpent stirge tentacled thing',
  ooze: 'ooze',
  plant: 'plant',
  undead: 'folk quadruped spirit swarm',
};

/** What a name says outright, whatever the type. */
const NAMED: ReadonlyArray<[RegExp, string]> = [
  [/^(Young|Adult|Ancient) .* Dragon$|Dragon Wyrmling$/, 'dragon'],
  [/^Swarm of/, 'swarm'],
  [
    /\b(Wolf|Bear|Horse|Tiger|Lion|Boar|Elk|Goat|Rat|Hyena|Weasel|Badger|Crocodile|Lizard)$/,
    'quadruped',
  ],
  [/\b(Hawk|Eagle|Owl|Raven|Vulture|Bat)$/, 'bird'],
  [/\b(Shark|Whale)$/, 'fish'],
  [/\b(Spider|Scorpion|Crab|Beetle|Centipede|Wasp)$/, 'bug'],
  [/\b(Snake|Naga)$/, 'serpent'],
  [/\b(Fire|Water|Earth|Air) Elemental$/, 'elemental'],
  [/\b(Clay|Stone|Iron) Golem$/, 'golem'],
  [/\b(Fungus|Shrub|Tree|Treant)$/, 'plant'],
  [
    /\b(Giant|Hag|Devil|Mephit|Goblin|Hobgoblin|Captain|Warrior|Priest|Mage|Vampire|Zombie)$/,
    'folk',
  ],
];

const recipeOf = (name: string, creatureType?: string): FigureRecipe | undefined =>
  suggestMonster({ name, creatureType })?.figure.recipe;
const bodyOf = (name: string, creatureType?: string) => recipeOf(name, creatureType)?.parts.body;

describe('the figure of a reference creature', () => {
  it('is its own for every stat block', () => {
    expect(SRD).toHaveLength(330);
    const others = SRD.filter((creature) => suggestMonster(creature)?.by !== 'name');
    expect(others.map(({ name }) => name)).toEqual([]);
    expect(MONSTER_ROWS.map(([name]) => name).sort()).toEqual(SRD.map(({ name }) => name).sort());
  });

  it.each(SRD.map((creature) => [creature.name, creature] as const))(
    'fits: %s',
    (name, creature) => {
      const body = bodyOf(name, creature.creatureType)!;
      expect(PLANS).toHaveProperty(body);
      const type = Object.keys(BODIES).find((one) =>
        creature.creatureType
          .toLowerCase()
          .replace(/^swarm of \w+ /, '')
          .includes(one)
      )!;
      expect(BODIES[type].split(' '), creature.creatureType).toContain(body);
      const said = NAMED.find(([pattern]) => pattern.test(name));
      if (said) expect(body).toBe(said[1]);
    }
  );

  it('keeps within what the server stores of a recipe', () => {
    for (const { name } of SRD) {
      const { v, parts, colours } = recipeOf(name)!;
      expect(v).toBe(1);
      for (const record of [parts, colours]) {
        expect(Object.keys(record).length, name).toBeLessThanOrEqual(40);
        for (const key of Object.keys(record)) expect(key).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/);
      }
      for (const choice of Object.values(parts))
        expect(choice, name).toMatch(/^[a-zA-Z0-9_-]{1,40}$/);
      for (const colour of Object.values(colours)) expect(colour, name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('names only character parts that exist', () => {
    for (const { name } of SRD) {
      const { parts } = recipeOf(name)!;
      if (parts.body !== 'folk') continue;
      for (const [group, id] of Object.entries(parts)) {
        if (!(group in GROUPS) || (group === 'build' && id in MONSTER_BUILDS)) continue;
        expect(GROUPS[group as GroupId].parts, `${name}: ${group}=${id}`).toHaveProperty(id);
      }
    }
  });

  it('is drawn from both sides, mirrored too, and never the same for two creatures', () => {
    const seen = new Map<string, string>();
    for (const { name } of SRD) {
      const recipe = recipeOf(name)!;
      for (const side of ['front', 'back'] as const) {
        const recording = recordingContext();
        drawFigure(recording.ctx, recipe, side);
        expect(recording.depth(), name).toBe(0);
        expect(recording.calls.length, name).toBeGreaterThan(20);
        const mirrored = recordingContext();
        drawFigure(mirrored.ctx, recipe, side, { mirrored: true });
        expect(mirrored.depth(), name).toBe(0);
        if (side === 'back') continue;
        const picture = drawn(recording);
        expect(seen.get(picture), name).toBeUndefined();
        seen.set(picture, name);
      }
    }
  }, 60_000);
});

describe('the figure of a creature of someone’s own', () => {
  it('is the known creature its name starts with, however it is written', () => {
    for (const name of ['goblin warrior', 'Goblin Warrior 3', '  Goblin   Warrior (hurt)'])
      expect(recipeOf(name)).toBe(recipeOf('Goblin Warrior'));
    expect(recipeOf('Will-o’-Wisp')).toBe(recipeOf("Will-o'-Wisp"));
  });

  it('is what a word of its name says it is', () => {
    expect(recipeOf('Goblin Cook')).toBe(recipeOf('Goblin Warrior'));
    expect(recipeOf('Snow Wolves')).toBe(recipeOf('Wolf'));
    expect(bodyOf('Bandit of the Ravens')).toBe('folk');
    expect(suggestMonster({ name: 'Wolf Rider' })).toBeNull();
  });

  it('is by its type when the name says nothing', () => {
    expect(suggestMonster({ name: 'Zzyx', creatureType: 'Huge Ooze' })?.by).toBe('type');
    expect(bodyOf('Zzyx', 'Huge Ooze')).toBe('ooze');
    expect(bodyOf('Zzyx', 'Medium Swarm of Tiny Beasts')).toBe('quadruped');
  });

  it('is none when nothing is known, whatever the words', () => {
    for (const name of ['', '???', 'constructor', '__proto__', 'Zzyx'])
      expect(suggestMonster({ name, creatureType: 'constructor' })).toBeNull();
  });
});

describe('the box of a figure', () => {
  it('is a character’s for a character, and wider for a creature, feet in the middle', () => {
    expect(figureBoxOf({ v: 1, parts: {}, colours: {} })).toBe(FIGURE_BOX);
    expect(figureBoxOf({ v: 1, parts: { body: 'constructor' }, colours: {} })).toBe(FIGURE_BOX);
    const box = figureBoxOf(recipeOf('Ancient Red Dragon')!);
    expect(box.width).toBeGreaterThan(FIGURE_BOX.width);
    for (const plan of Object.values(PLANS)) expect(plan.box.footX * 2).toBe(plan.box.width);
  });
});

describe('standInFor', () => {
  const token = (over: Partial<Token> = {}): Token => ({
    id: 't',
    characterId: null,
    name: 'Owlbear',
    imageUrl: '',
    position: { x: 0, y: 0 },
    size: { width: 2, height: 2 },
    layer: TokenLayer.TOKEN,
    visible: true,
    controlledBy: null,
    rotation: 0,
    conditions: [],
    metadata: {},
    type: TokenType.NPC,
    disposition: null,
    hp: null,
    showHpBar: false,
    initiative: null,
    creatureTemplateId: 'c1',
    statBlock: { creatureType: 'Large Monstrosity' } as Token['statBlock'],
    ...over,
  });

  it('stands for a creature with no figure and no picture, for everyone', () => {
    const owlbear = recipeOf('Owlbear');
    expect(standInFor(token(), true)?.recipe).toBe(owlbear);
    expect(standInFor(tokenSentTo(token(), false), false)?.recipe).toBe(owlbear);
  });

  it('gives way to a figure, a picture and a character, and is not for objects', () => {
    expect(standInFor(token({ figure: ROUND_MARKER }), true)).toBeNull();
    expect(standInFor(token({ imageUrl: '/a.png' }), true)).toBeNull();
    expect(standInFor(token({ characterId: 'x' }), true)).toBeNull();
    expect(standInFor(token({ type: TokenType.OBJECT }), true)).toBeNull();
    expect(standInFor(token({ type: TokenType.PLAYER }), true)).toBeNull();
  });

  it('tells a player nothing of an obscured creature', () => {
    const obscured = token({ obscured: true });
    expect(planOf(standInFor(obscured, true)!.recipe)).not.toBeNull();
    expect(standInFor(tokenSentTo(obscured, false), false)).toBeNull();
  });

  it('tells a player nothing the DM renamed away, even if a stat block were sent', () => {
    const renamed = token({ name: 'Hooded Stranger' });
    expect(standInFor(renamed, true)?.recipe).toBe(recipeOf('Owlbear'));
    expect(standInFor(tokenSentTo(renamed, false), false)).toBeNull();
    expect(standInFor(renamed, false)).toBeNull();
  });

  it('gives the creatures of spells a figure of their kind', () => {
    const like = (name: string, as: string) =>
      expect([name, suggestMonster({ name })!.figure]).toEqual([
        name,
        suggestMonster({ name: as })!.figure,
      ]);
    like('Draconic Spirit', 'Young Silver Dragon');
    like('Otherworldly Steed', 'Warhorse');
    like('Owl (familiar)', 'Owl');
  });

  it('knows the figure that stands for a round marker', () => {
    expect(isRoundMarker(ROUND_MARKER)).toBe(true);
    expect(isRoundMarker(null)).toBe(false);
    expect(isRoundMarker(suggestMonster({ name: 'Wolf' })!.figure)).toBe(false);
  });
});
