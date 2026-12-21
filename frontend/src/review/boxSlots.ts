const MAX_SLOTS = 9;

/**
 * Build the Box slot order for the next clip.
 *
 * `used` holds the Boxes used in the flow most recently, most-recent first;
 * `recent` is the previous slot order, also most-recent first. The freshly
 * used Boxes take the low numbers, then the previous order fills the
 * remaining slots. The result never repeats a Box and holds at most nine.
 */
export function nextSlots(recent: string[], used: string[]): string[] {
  const slots: string[] = [];
  const seen = new Set<string>();

  for (const id of [...used, ...recent]) {
    if (seen.has(id)) continue;
    seen.add(id);
    slots.push(id);
    if (slots.length === MAX_SLOTS) break;
  }

  return slots;
}
