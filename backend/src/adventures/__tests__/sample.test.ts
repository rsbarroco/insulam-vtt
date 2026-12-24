/**
 * The adventure that comes with the app: it always imports, every creature,
 * item and spell in it exists, its characters are valid under every
 * campaign's rules, its fights fit the party, and nobody starts in a tree.
 */

import { readFileSync } from 'fs';
import path from 'path';
import { buildCharacter } from '../../rules/dnd/buildCharacter';
import { findMonster } from '../../rules/dnd/monsters';
import { findSpell } from '../../rules/dnd/spells';
import { allRules } from '../../rules/dnd/rulesText';
import { CHARACTER_RULE_KEYS, type CharacterRules } from '../../utils/characterRules';
import { propSquares, type SceneProp } from '../../utils/mapScene';
import { sceneLights } from '../../utils/sceneRules';
import { creatureSees } from '../../utils/spirit-layer';
import { findSrdArmor } from '../../utils/srdArmor';
import { findSrdWeapon } from '../../utils/srdWeapons';
import { validateCharacterData } from '../../validators/game-systems';
import { parseAdventureText, readAdventureFile } from '../adventureFile';
import { placeParty } from '../partyPlacement';
import { sampleAdventure } from '../sample';

const text = readFileSync(path.join(__dirname, '../data/the-quiet-bell.json'), 'utf8');
const file = sampleAdventure();
const read = readAdventureFile(file, new Map());

/** The most experience points of monsters a character of level 3 meets in one fight, by difficulty (SRD 5.2.1). */
const BUDGET = { low: 150, moderate: 225, high: 400 };

describe('the sample adventure', () => {
  it('passes the same reading an uploaded file does', () => {
    expect(parseAdventureText(text)).toEqual(file);
    expect(read.scenes).toHaveLength(4);
    expect(read.characters).toHaveLength(4);
  });

  it('has only monsters of the reference document, unchanged', () => {
    const tokens = file.maps.flatMap((map) => map.tokens);
    expect(tokens.length).toBeGreaterThan(20);
    for (const token of tokens) {
      expect(token.statBlock).toBeUndefined();
      expect([token.creature, findMonster(token.creature) !== null]).toEqual([token.creature, true]);
    }
  });

  it('keeps each fight inside what four characters of level 3 can take, and ends on the hardest', () => {
    const xp = read.scenes.map((scene) => {
      const map = read.maps.find((m) => m.id === scene.mapId)!;
      return map.tokens.filter((t) => t.disposition === 'hostile').reduce((sum, t) => sum + Number((t.statBlock as { xp: number }).xp), 0);
    });
    expect(xp[0]).toBeLessThanOrEqual(4 * BUDGET.low);
    expect(xp[1]).toBeLessThanOrEqual(4 * BUDGET.moderate);
    expect(xp[2]).toBeLessThanOrEqual(4 * BUDGET.moderate);
    expect(xp[3]).toBeGreaterThan(4 * BUDGET.moderate);
    expect(xp[3]).toBeLessThanOrEqual(4 * BUDGET.high);
  });

  const everyRule = Array.from({ length: 2 ** CHARACTER_RULE_KEYS.length }, (_, bits) =>
    Object.fromEntries(CHARACTER_RULE_KEYS.map((key, i) => [key, Boolean(bits & (1 << i))])) as unknown as CharacterRules
  );

  it.each(file.characters.map((c) => [c.single.name, c] as const))('builds %s whole under every mix of house rules', (_name, ready) => {
    for (const rules of everyRule) {
      const choices = rules.gestalt ? ready.gestalt : ready.single;
      const built = buildCharacter(choices, rules);
      if (!built.ok) throw new Error(`${JSON.stringify(rules)}: ${built.errors.join(' | ')}`);
      expect(built.open).toEqual([]);
      expect(built.sheet.level).toBe(3);
      expect(validateCharacterData('DND_5E', built.sheet).success).toBe(true);
    }
    expect(ready.figure?.kind).toBe('made');
    expect(ready.gestalt.name).toBe(ready.single.name);
    expect(ready.gestalt.species).toBe(ready.single.species);
  });

  it('names only spells and equipment the reference document has', () => {
    for (const ready of file.characters) {
      for (const choices of [ready.single, ready.gestalt]) {
        const spells = (choices.spells ?? []).flatMap((s) => [...(s.cantrips ?? []), ...(s.prepared ?? []), ...(s.spellbook ?? [])]);
        spells.push(...(choices.magicInitiate ?? []).flatMap((m) => [...m.cantrips, m.spell]));
        for (const spell of spells) expect([spell, findSpell(spell) !== null]).toEqual([spell, true]);
      }
      const built = buildCharacter(ready.single, { gestalt: false, abilityScoreCap22: false, featAndAbilityScores: false, freeBackgroundAbilityScores: false, freeOriginFeat: false });
      const inventory = built.ok ? (built.sheet.inventory as Array<{ name: string; equipped?: boolean }>) : [];
      for (const item of inventory.filter((i) => i.equipped)) {
        expect([item.name, Boolean(findSrdWeapon(item.name) || findSrdArmor(item.name) || item.name === 'Shield')]).toEqual([item.name, true]);
      }
    }
    // What the scenes hand out and call on, by the names the notes use.
    const rules = JSON.stringify(allRules());
    const notes = file.scenes.map((s) => s.notes).join(' ');
    expect(notes).toContain('Potions of Healing');
    expect(rules).toContain('Potion of Healing');
    expect(findSpell('Hold Person')).not.toBeNull();
  });

  it.each(read.maps.map((map) => [map.name, map] as const))('%s: no scenery overlaps, and everyone stands on open ground', (_name, map) => {
    const props = map.scene!.props as SceneProp[];
    const covered = new Map<number, string>();
    for (const prop of props) {
      if (prop.kind === 'banner' || prop.kind === 'lamp') continue;
      for (const square of propSquares(prop, map.width)) {
        expect([prop.kind, prop.x, prop.y, covered.get(square)]).toEqual([prop.kind, prop.x, prop.y, undefined]);
        covered.set(square, `${prop.kind} ${prop.x},${prop.y}`);
      }
    }
    const blocked = map.tileHeights?.blocked;
    for (const token of map.tokens) {
      expect([token.name, blocked?.[token.position.y * map.width + token.position.x] ?? 0]).toEqual([token.name, 0]);
    }
    const scene = read.scenes.find((s) => s.mapId === map.id)!;
    expect(scene.entry.length).toBeGreaterThanOrEqual(4);
    // Everyone of a full table arrives on a marked square: none is taken or blocked.
    const party = scene.entry.map(() => ({ token: { position: { x: 0, y: 0 }, size: { width: 1, height: 1 } } }));
    expect(placeParty(party, scene.entry, map.tokens, { width: map.width, height: map.height, heights: map.tileHeights })).toEqual(scene.entry);
  });

  it.each(read.maps.map((map) => [map.name, map] as const))('%s: its scenery counts in the rules, and no light is drawn twice', (_name, map) => {
    expect(map.scene!.rules).toBe(true);
    const own = sceneLights(map.scene, map.gridSize, 5);
    const burning = map.scene!.props.filter((prop) => ['lamp', 'torch', 'campfire', 'candle'].includes(prop.kind));
    expect(own).toHaveLength(burning.length);
    const at = (light: { x: number; y: number }) => `${light.x},${light.y}`;
    const places = [...own, ...map.lights].map(at);
    expect(new Set(places).size).toBe(places.length);
  });

  it.each(read.maps.map((map) => [map.name, map] as const))('%s: a party can walk from every entry square to every creature, the doors once open', (_name, map) => {
    const { width, height, gridSize } = map;
    const grid = map.tileHeights;
    const cross = (ax: number, ay: number, bx: number, by: number) =>
      map.wallSegments.some((wall) => {
        const w = { x1: wall.x1 / gridSize, y1: height - wall.y1 / gridSize, x2: wall.x2 / gridSize, y2: height - wall.y2 / gridSize };
        if (wall.type.startsWith('door')) return false;
        const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
        return (
          side(ax, ay, bx, by, w.x1, w.y1) !== side(ax, ay, bx, by, w.x2, w.y2) &&
          side(w.x1, w.y1, w.x2, w.y2, ax, ay) !== side(w.x1, w.y1, w.x2, w.y2, bx, by)
        );
      });
    const level = (x: number, y: number) => grid?.heights[y * width + x] ?? 0;
    const reach = (from: { x: number; y: number }) => {
      const seen = new Set([`${from.x},${from.y}`]);
      const queue = [from];
      while (queue.length > 0) {
        const { x, y } = queue.shift()!;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen.has(`${nx},${ny}`)) continue;
          if (grid?.blocked?.[ny * width + nx] || cross(x + 0.5, y + 0.5, nx + 0.5, ny + 0.5)) continue;
          if (grid?.cliff && level(nx, ny) - level(x, y) >= grid.cliff) continue;
          seen.add(`${nx},${ny}`);
          queue.push({ x: nx, y: ny });
        }
      }
      return seen;
    };
    for (const entry of read.scenes.find((scene) => scene.mapId === map.id)!.entry) {
      const there = reach(entry);
      expect(map.tokens.filter((token) => !there.has(`${token.position.x},${token.position.y}`)).map((token) => token.name)).toEqual([]);
    }
  });

  it('hides the island of the vault behind whole walls, and shows whoever stands past their end', () => {
    const map = read.maps.find((one) => one.name === 'The Bell Vault')!;
    const board = { ...map, wallSegments: map.wallSegments, globalIllumination: true };
    const at = (x: number, y: number) => ({ position: { x, y }, size: { width: 1, height: 1 }, sightRadius: 0 });
    // Diagonally past the end of the wall, both ways, at both ends.
    for (const [a, b] of [[at(4, 7), at(5, 8)], [at(4, 10), at(5, 9)]]) {
      expect(creatureSees(a, b, board)).toBe(true);
      expect(creatureSees(b, a, board)).toBe(true);
    }
    expect(creatureSees(at(4, 7), at(6, 7), board)).toBe(false);
  });
});
