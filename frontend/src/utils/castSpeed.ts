// ============================================
// The Speed a lasting spell or feature gives, read from the token
// (`metadata.spellEffects`), as the server's spellSpeed counts it
// (backend rules/dnd/castEffects.ts and timedFeatures.ts).
// ============================================

/** `fly: 'own'`: a Fly Speed equal to its Speed. `only`: it moves no other way. */
const SPEEDS: Readonly<Record<string, { add?: number; fly?: number | 'own'; only?: true }>> = {
  longstrider: { add: 10 },
  'large-form': { add: 10 },
  fly: { fly: 60 },
  'dragon-wings': { fly: 60 },
  'gaseous-form': { fly: 10, only: true },
  'draconic-flight': { fly: 'own' },
};

/** A Speed with what is on the creature: one that has none gains none. */
export function castSpeed(
  speed: number,
  metadata: Record<string, unknown> | null | undefined
): number {
  const effects = metadata?.spellEffects;
  if (speed <= 0 || !Array.isArray(effects)) return speed;
  const rows = effects.flatMap(
    (entry) => SPEEDS[(entry as { id?: string } | null)?.id ?? ''] ?? []
  );
  const walked = speed + (rows.find((row) => row.add)?.add ?? 0);
  return rows.reduce(
    (feet, { fly, only }) => (typeof fly !== 'number' ? feet : only ? fly : Math.max(feet, fly)),
    walked
  );
}
