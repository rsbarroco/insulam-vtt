// ============================================
// Adventures: what a scene holds, and what a file of one may say
//
// The routes check a request with these, and the import checks a file with
// AdventureFileSchema: every object is strict, so a field this version does
// not know refuses the file instead of being lost without a word.
// ============================================

import { z } from 'zod';
import { SKILL_CHECKS, type SkillCheck } from '../rules/dnd/checks';
import { FacingSchema, FigureSchema } from './figures';
import { MapSideSchema, GridSizeSchema, FeetPerSquareSchema, MAP_LIMITS } from './maps';
import { LightSourceSchema, MAX_LIGHT_SOURCES, MAX_WALL_SEGMENTS, WallSegmentSchema } from './walls';
import { NpcStatBlockSchema } from './statBlock';
import { TokenHpSchema, TokenSightRadiusSchema, TokenSizeSchema, TOKEN_DISPOSITIONS } from './tokens';
import { CharacterChoicesSchema } from './characterBuild';

export const ADVENTURE_LIMITS = {
  /** Adventures in one campaign. */
  perCampaign: 50,
  scenes: 30,
  nameLength: 200,
  descriptionLength: 2000,
  readAloudLength: 5000,
  notesLength: 10_000,
  objectives: 20,
  objectiveLength: 300,
  challenges: 20,
  entrySquares: 20,
  characters: 8,
  /** An adventure file, in bytes. The sample's four maps take about 50 KB. */
  fileBytes: 4 * 1024 * 1024,
  /** Values one file may hold, counted on its text before it is parsed. */
  fileValues: 600_000,
  /** How deeply a file nests objects and lists: a stat block's entries are the deepest. */
  fileDepth: 16,
} as const;

const L = ADVENTURE_LIMITS;
const name = z.string().trim().min(1, 'A name is required').max(L.nameLength, `A name can be at most ${L.nameLength} characters`);
const square = z.object({ x: z.number().int().min(0).max(MAP_LIMITS.maxSide - 1), y: z.number().int().min(0).max(MAP_LIMITS.maxSide - 1) }).strict();
const itemId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/, 'An id is up to 64 letters, digits and dashes');

const ObjectiveFields = {
  text: z.string().trim().min(1, 'An objective needs a text').max(L.objectiveLength),
  /** Kept from the players. */
  secret: z.boolean(),
};

const ChallengeFields = {
  name,
  kind: z.enum(['check', 'save']),
  skill: z.enum(Object.keys(SKILL_CHECKS) as [SkillCheck, ...SkillCheck[]]).optional(),
  ability: z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']).optional(),
  dc: z.number().int().min(1).max(40),
  /** What a success or a failure means, for the DM. */
  note: z.string().max(1000).default(''),
};
type ChallengeRoll = { kind: 'check' | 'save'; skill?: string; ability?: string };
const oneRoll = (c: ChallengeRoll) => (c.kind === 'save' ? c.ability !== undefined && c.skill === undefined : (c.skill === undefined) !== (c.ability === undefined));
const ONE_ROLL = { message: 'A check names one skill or one ability, and a saving throw one ability' };

const readAloud = z.string().max(L.readAloudLength, `The text to read aloud can be at most ${L.readAloudLength} characters`);
const notes = z.string().max(L.notesLength, `The notes can be at most ${L.notesLength} characters`);
const entry = z.array(square).max(L.entrySquares, `A scene has at most ${L.entrySquares} entry squares`);

/** A scene's own fields, all of them optional: what an edit sends. */
export const SceneEditSchema = z
  .object({
    name: name.optional(),
    mapId: z.uuid('A scene names its map by id').optional(),
    /** Use a copy of that map, so that playing the scene leaves the map as it is. */
    copyMap: z.boolean().optional(),
    readAloud: readAloud.optional(),
    notes: notes.optional(),
    entry: entry.optional(),
    objectives: z.array(z.object({ id: itemId.optional(), ...ObjectiveFields, done: z.boolean() }).strict()).max(L.objectives).optional(),
    challenges: z.array(z.object({ id: itemId.optional(), ...ChallengeFields }).strict().refine(oneRoll, ONE_ROLL)).max(L.challenges).optional(),
  })
  .strict();
export type SceneEdit = z.infer<typeof SceneEditSchema>;

export const NewSceneSchema = SceneEditSchema.refine((scene) => scene.name !== undefined && scene.mapId !== undefined, {
  message: 'A scene needs a name and a map',
});

export const NewAdventureSchema = z.object({ name, description: z.string().max(L.descriptionLength).default('') }).strict();

export const AdventureEditSchema = z
  .object({
    name: name.optional(),
    description: z.string().max(L.descriptionLength).optional(),
    /** Every scene's id, in the new order. */
    order: z.array(itemId).max(L.scenes).optional(),
    /** By character id, whether it travels with the party; null goes back to the usual. */
    party: z.record(z.uuid(), z.boolean().nullable()).optional(),
    /** Show the current scene's text to the players, or take it off their screens. */
    textShown: z.boolean().optional(),
    /** Only an empty list: the ready characters are no longer offered. */
    characters: z.array(z.never()).max(0).optional(),
  })
  .strict();

export const GoSchema = z
  .object({
    /** Show the players the text to read aloud. */
    showText: z.boolean().default(false),
    /** The DM has been told a fight is under way, and it may end. */
    endFight: z.boolean().default(false),
  })
  .strict();

// ── Stored ──────────────────────────────────────────────────────────────────

export interface Objective {
  id: string;
  text: string;
  secret: boolean;
  done: boolean;
}

export interface Challenge {
  id: string;
  name: string;
  kind: 'check' | 'save';
  skill?: SkillCheck;
  ability?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  dc: number;
  note: string;
}

export interface Scene {
  id: string;
  name: string;
  mapId: string;
  readAloud: string;
  notes: string;
  /** Where the party's tokens arrive, the first for the first of them. Squares count from the bottom-left. */
  entry: Array<{ x: number; y: number }>;
  objectives: Objective[];
  challenges: Challenge[];
  /** Where each of the party's tokens (by id) stood when the table last left the scene. */
  left: Record<string, { x: number; y: number }>;
}

/** A character players can take: how it is built, in one class and, under gestalt, in two. */
export const ReadyCharacterSchema = z
  .object({
    /** Two or three words on how it plays: "Holds the front line". */
    about: z.string().trim().min(1).max(200),
    figure: FigureSchema.nullable().default(null),
    single: CharacterChoicesSchema,
    gestalt: CharacterChoicesSchema,
  })
  .strict()
  .refine((c) => c.single.classes.length === 1 && c.gestalt.classes.length === 2, {
    message: 'A ready character is built in one class, and under gestalt in two',
  })
  .refine((c) => c.figure === null || c.figure.kind !== 'picture', { message: 'A figure in a file is one of the app’s own, not a picture' });
export type ReadyCharacter = z.infer<typeof ReadyCharacterSchema> & {
  /** The id of the character a player made of it. */
  takenAs?: string;
};

// ── A file ──────────────────────────────────────────────────────────────────

const FileTokenSchema = z
  .object({
    name,
    /** The monster of the reference document it is, or the creature its stat block was made for. */
    creature: name.optional(),
    /** Its own stat block, for a creature the reference document does not have as it is. */
    statBlock: NpcStatBlockSchema.optional(),
    type: z.enum(['npc', 'object']).default('npc'),
    x: square.shape.x,
    y: square.shape.y,
    size: TokenSizeSchema.optional(),
    visible: z.boolean(),
    disposition: z.enum(TOKEN_DISPOSITIONS).nullable(),
    hpMax: TokenHpSchema.shape.max.optional(),
    sightRadius: TokenSightRadiusSchema.optional(),
    figure: FigureSchema.optional(),
    facing: FacingSchema.optional(),
    notes: z.string().max(5000).optional(),
  })
  .strict()
  .refine((token) => token.figure?.kind !== 'picture', { message: 'A figure in a file is one of the app’s own, not a picture' });
export type FileToken = z.infer<typeof FileTokenSchema>;

const { id: _wallId, ...wallFields } = WallSegmentSchema.shape;
const { id: _lightId, ...lightFields } = LightSourceSchema.shape;

const FileMapSchema = z
  .object({
    name: z.string().trim().min(1).max(MAP_LIMITS.maxNameLength),
    width: MapSideSchema('Map width'),
    height: MapSideSchema('Map height'),
    gridSize: GridSizeSchema,
    feetPerSquare: FeetPerSquareSchema,
    diagonalRule: z.enum(['flat', 'alternating']),
    lightingEnabled: z.boolean(),
    fogEnabled: z.boolean(),
    globalIllumination: z.boolean(),
    explorationEnabled: z.boolean(),
    /** Ground and scenery (utils/mapScene.ts), checked against the map's size. */
    scene: z.object({ ground: z.array(z.number()), props: z.array(z.unknown()), rules: z.boolean().optional(), wallMaterial: z.string().optional(), backdrop: z.string().optional() }).strict().nullable(),
    /** Heights and marks, a number for each square from the bottom-left. */
    heights: z.array(z.number()).optional(),
    difficult: z.array(z.number()).optional(),
    blocked: z.array(z.number()).optional(),
    cliff: z.number().optional(),
    walls: z.array(z.object(wallFields).strict()).max(MAX_WALL_SEGMENTS),
    lights: z.array(z.object(lightFields).strict()).max(MAX_LIGHT_SOURCES),
    /** The squares already uncovered under fog, numbered from the top-left. */
    revealed: z.array(z.number().int().min(0)).optional(),
    tokens: z.array(FileTokenSchema).max(MAP_LIMITS.maxTokens),
  })
  .strict();
export type FileMap = z.infer<typeof FileMapSchema>;

export const ADVENTURE_FORMAT = 'cozyvtt-adventure';
export const ADVENTURE_VERSION = 1;

export const AdventureFileSchema = z
  .object({
    format: z.literal(ADVENTURE_FORMAT, 'This is not an adventure file'),
    version: z.literal(ADVENTURE_VERSION, 'This adventure file is of a version this server cannot read'),
    name,
    description: z.string().max(L.descriptionLength),
    maps: z.array(FileMapSchema).max(L.scenes),
    scenes: z
      .array(
        z
          .object({
            name,
            /** The map's place in `maps`, from 0. */
            map: z.number().int().min(0),
            readAloud,
            notes,
            entry,
            objectives: z.array(z.object(ObjectiveFields).strict()).max(L.objectives),
            challenges: z.array(z.object(ChallengeFields).strict().refine(oneRoll, ONE_ROLL)).max(L.challenges),
          })
          .strict()
      )
      .min(1, 'An adventure file needs a scene')
      .max(L.scenes),
    characters: z.array(ReadyCharacterSchema).max(L.characters),
  })
  .strict();
export type AdventureFile = z.infer<typeof AdventureFileSchema>;
