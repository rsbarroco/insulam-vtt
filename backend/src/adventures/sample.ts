// ============================================
// The adventure that comes with the app
//
// `data/the-quiet-bell.json` is an adventure file like any a DM exports,
// written by scripts/sample-adventure.py. Its story, names and maps are our
// own; its monsters, items and spells are the reference document's.
// ============================================

import { AdventureFileSchema, type AdventureFile } from '../validators/adventures';
import file from './data/the-quiet-bell.json';

export function sampleAdventure(): AdventureFile {
  return AdventureFileSchema.parse(file);
}
