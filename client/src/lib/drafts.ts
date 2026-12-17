// Unsent work in the composer, kept outside React so it survives switching rooms
// (and so the auto-reload in freshness.ts can tell if anything would be lost).

/** Typed but unsent text, per room. */
export const drafts = new Map<string, string>();

/** How many files are attached but not sent yet, per room. */
const attached = new Map<string, number>();

export function setAttachedCount(channelId: string, n: number) {
  if (n > 0) attached.set(channelId, n);
  else attached.delete(channelId);
}

/** Any draft text or attached files waiting anywhere? */
export function hasUnsentDrafts(): boolean {
  for (const v of drafts.values()) if (v.trim()) return true;
  for (const n of attached.values()) if (n > 0) return true;
  return false;
}
