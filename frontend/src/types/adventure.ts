// Adventures as the server sends them: the DM's view, and what the table is shown.

import type { Figure } from '@/figures/types';
import type { CheckAbility } from '@/utils/abilityChecks';

export interface Square {
  x: number;
  y: number;
}

export interface SceneObjective {
  id: string;
  text: string;
  /** Kept from the players. */
  secret: boolean;
  done: boolean;
}

export interface SceneChallenge {
  id: string;
  name: string;
  kind: 'check' | 'save';
  skill?: string;
  ability?: CheckAbility;
  dc: number;
  /** What a success or a failure means, for the DM. */
  note: string;
}

export interface SceneMonster {
  tokenId: string;
  name: string;
  visible: boolean;
  disposition: 'friendly' | 'neutral' | 'hostile' | null;
  down: boolean;
}

export interface AdventureScene {
  id: string;
  name: string;
  mapId: string;
  /** Null when the map was deleted. */
  map: { id: string; name: string; width: number; height: number } | null;
  readAloud: string;
  notes: string;
  /** Where the party arrives, counted from the map's bottom-left square. */
  entry: Square[];
  objectives: SceneObjective[];
  challenges: SceneChallenge[];
  monsters: SceneMonster[];
}

/** What an edit of a scene sends; a new objective or challenge has no id yet. */
export interface SceneEdit {
  name?: string;
  mapId?: string;
  copyMap?: boolean;
  readAloud?: string;
  notes?: string;
  entry?: Square[];
  objectives?: Array<Omit<SceneObjective, 'id'> & { id?: string }>;
  challenges?: Array<Omit<SceneChallenge, 'id'> & { id?: string }>;
}

export interface Adventure {
  id: string;
  name: string;
  description: string;
  currentSceneId: string | null;
  textShown: boolean;
  scenes: AdventureScene[];
  party: Array<{ characterId: string; name: string; ownerName: string; travels: boolean }>;
  characters: Array<{ index: number; name: string; about: string; taken: boolean }>;
}

export interface AdventureEdit {
  name?: string;
  description?: string;
  order?: string[];
  party?: Record<string, boolean>;
  textShown?: boolean;
  characters?: [];
}

/** A character an adventure brings along, still free to take. */
export interface ReadyCharacter {
  adventureId: string;
  index: number;
  name: string;
  about: string;
  species: string;
  background: string;
  classes: string[];
  level: number;
  figure: Figure | null;
}

/** All a player is ever told of an adventure. */
export interface AdventureTable {
  text: string | null;
  objectives: Array<{ id: string; text: string; done: boolean }>;
  characters: ReadyCharacter[];
}
