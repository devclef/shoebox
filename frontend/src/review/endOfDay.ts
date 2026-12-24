import type { Clip, CountedRef, DayDetail, DaysResponse, NamedRef, StripDay } from '../api/client';
import { formatLongDay } from './format';

const counted = (n: number, word: string): string => `${n} ${n === 1 ? word : `${word}s`}`;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The next new day to watch: the first later day with unreviewed clips, else
 * the earliest other one, else null. `YYYY-MM-DD` dates compare as text.
 */
export function nextNewDay(newDays: DaysResponse['new'], current: string): string | null {
  const dates = newDays
    .filter((d) => d.unreviewed_count > 0 && d.date !== current)
    .map((d) => d.date)
    .sort();
  return dates.find((date) => date > current) ?? dates[0] ?? null;
}

export interface StillEvents {
  /** The last earlier day with clips. */
  date: string;
  /** That day's Events which the current day does not have yet. */
  events: NamedRef[];
}

/**
 * The Events that may still be going on, from the last earlier day with clips.
 * Null when there is no such day or it adds no Event; older days are not tried.
 */
export function stillEvents(
  strip: StripDay[],
  current: string,
  currentEvents: NamedRef[],
): StillEvents | null {
  const last = strip
    .filter((d) => d.date < current && d.clip_count > 0)
    .reduce<StripDay | null>((best, d) => (best && best.date > d.date ? best : d), null);
  if (!last) return null;
  const has = new Set(currentEvents.map((e) => e.id));
  const events = last.events.filter((e) => !has.has(e.id));
  return events.length > 0 ? { date: last.date, events } : null;
}

/**
 * `18 clips watched · 16 kept, 4 of them marked best · 2 thrown out`, without
 * the parts that are zero. The API's `reviewed` leaves out thrown-out clips.
 */
export function countsLine(
  summary: Pick<DayDetail['summary'], 'reviewed' | 'best' | 'thrown_out'>,
): string {
  const { reviewed: kept, thrown_out: thrownOut } = summary;
  // The API's `best` also counts unreviewed clips, so it can be above `kept`.
  const best = Math.min(summary.best, kept);
  const parts = [`${counted(kept + thrownOut, 'clip')} watched`];
  if (kept > 0) {
    const bestText = kept === 1 ? 'marked best' : `${best} of them marked best`;
    parts.push(best > 0 ? `${kept} kept, ${bestText}` : `${kept} kept`);
  }
  if (thrownOut > 0) parts.push(`${thrownOut} thrown out`);
  return parts.join(' · ');
}

/** `You've watched it all`, or how many clips are still to watch. */
export function firstLine(stillUnreviewed: number): string {
  return stillUnreviewed > 0
    ? `${counted(stillUnreviewed, 'clip')} still to watch`
    : "You've watched it all";
}

/**
 * `The event is now 4 days and 119 clips.`, after `Carried over from Friday 18
 * December.` when the Event came from the day `carriedFrom`.
 */
export function eventSizeLine(
  days: number,
  clips: number,
  carriedFrom?: string | null,
  now?: Date,
): string {
  const size = `The event is now ${counted(days, 'day')} and ${counted(clips, 'clip')}.`;
  return carriedFrom ? `Carried over from ${formatLongDay(carriedFrom, now)}. ${size}` : size;
}

/** The Box with most clips; a tie goes to the first name, then the first id. */
export function topBox(boxed: CountedRef[]): CountedRef | null {
  const [top] = [...boxed].sort(
    (a, b) => b.count - a.count || compareText(a.name, b.name) || compareText(a.id, b.id),
  );
  return top && top.count > 0 ? top : null;
}

/**
 * The day's reviewed clips that are not thrown out, long and short together, in
 * the server's filmed order: `created_date` (missing first), `created_at`, name.
 */
export function keepers(detail: Pick<DayDetail, 'clips' | 'short_clips'>): Clip[] {
  return [...detail.clips, ...detail.short_clips]
    .filter((c) => c.reviewed_at && !c.discarded_at)
    .sort(
      (a, b) =>
        compareText(a.created_date ?? '', b.created_date ?? '') ||
        compareText(a.created_at, b.created_at) ||
        compareText(a.file_name, b.file_name),
    );
}
