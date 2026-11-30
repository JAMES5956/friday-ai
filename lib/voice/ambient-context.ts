/**
 * Validates a short-lived transcript window supplied by an explicitly enabled
 * ambient-listening client. This module never records audio or persists text.
 * Callers must obtain consent and disclose the platform's speech-processing path.
 */
export const MAX_AMBIENT_UTTERANCES = 8;
export const MAX_AMBIENT_UTTERANCE_LENGTH = 500;
export const MAX_AMBIENT_CONTEXT_LENGTH = 2_400;

export function normalizeAmbientContext(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_AMBIENT_UTTERANCES) return null;

  const utterances: string[] = [];
  let totalLength = 0;

  for (const item of value) {
    if (typeof item !== "string") return null;
    const normalized = item.replace(/\\s+/g, " ").trim();
    if (!normalized || normalized.length > MAX_AMBIENT_UTTERANCE_LENGTH) return null;
    totalLength += normalized.length;
    if (totalLength > MAX_AMBIENT_CONTEXT_LENGTH) return null;
    utterances.push(normalized);
  }

  return utterances;
}
