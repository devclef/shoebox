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

/** The count line on a Box slot: `<n> clips · <m> best`. */
export function boxCountLabel(clips: number, best: number): string {
  return `${clips} ${clips === 1 ? 'clip' : 'clips'} · ${best} best`;
}

export interface BoxCounts {
  id: string;
  clip_count: number;
  best_count: number;
}

export interface CountedClip {
  boxes: { id: string }[];
  is_best: boolean;
  discarded_at: string | null;
}

/**
 * Box counts after one clip changed from `before` to `after`. Like the
 * server, a thrown out clip counts in no Box. Boxes the change does not touch
 * are returned as the same objects.
 */
export function applyClipCounts<T extends BoxCounts>(
  boxes: T[],
  before: CountedClip,
  after: CountedClip,
): T[] {
  const ids = (c: CountedClip) =>
    new Set(c.discarded_at === null ? c.boxes.map((b) => b.id) : []);
  const was = ids(before);
  const now = ids(after);
  return boxes.map((box) => {
    const clipDelta = Number(now.has(box.id)) - Number(was.has(box.id));
    const bestDelta =
      Number(now.has(box.id) && after.is_best) - Number(was.has(box.id) && before.is_best);
    if (clipDelta === 0 && bestDelta === 0) return box;
    return {
      ...box,
      clip_count: Math.max(0, box.clip_count + clipDelta),
      best_count: Math.max(0, box.best_count + bestDelta),
    };
  });
}
