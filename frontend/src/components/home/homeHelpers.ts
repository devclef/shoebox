import type { Clip, DaySummary, DaysResponse } from '../../api/client';

export const MAX_THUMBNAILS = 6;

/** Home side padding: space token 5 (20px) below lg, 12 (48px) at lg and wider. */
export const HOME_SIDE_PADDING = { base: 5, lg: 12 } as const;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** New days, oldest first. Does not change the input. */
export function sortOldestFirst(days: DaySummary[]): DaySummary[] {
  return [...days].sort((a, b) => a.date.localeCompare(b.date));
}

/** Days that still have clips nobody has looked at. */
function daysToWatch(days: DaySummary[]): DaySummary[] {
  return sortOldestFirst(days).filter((d) => d.unreviewed_count > 0);
}

/** The oldest new day that still has unreviewed clips, or null. */
export function pickNextDay(days: DaySummary[]): DaySummary | null {
  return daysToWatch(days)[0] ?? null;
}

/** True when some clips of the day have been reviewed already. */
export function isStarted(day: DaySummary): boolean {
  return day.reviewed_count > 0;
}

/** Label of the main link on the large card. */
export function watchLabel(day: DaySummary): 'Start watching' | 'Keep watching' {
  return isStarted(day) ? 'Keep watching' : 'Start watching';
}

/**
 * Subtitle of the large card, e.g.
 * "23 clips · 3 short clips hidden · Fake Camp Week · the first of 4 new days, oldest first · 3 of 26 done".
 * The clip count is the visible clips only (clip_count minus short_count), the
 * same count the card's "+N" uses, so hidden short clips are never counted as
 * clips to see. The "short clips hidden" part is left out when there are none.
 * The "first of" part counts only the new days still to watch, and is left out
 * when the large card is the only one. The "done" part keeps clip_count,
 * because reviewed_count counts every clip of the day, short ones too.
 */
export function nextDaySubtitle(day: DaySummary, newDays: DaySummary[]): string {
  const visible = Math.max(0, day.clip_count - day.short_count);
  const parts = [plural(visible, 'clip')];
  if (day.short_count > 0) parts.push(`${plural(day.short_count, 'short clip')} hidden`);
  const events = day.events.map((e) => e.name).join(', ');
  if (events) parts.push(events);
  const remaining = daysToWatch(newDays).length;
  if (remaining > 1) parts.push(`the first of ${remaining} new days, oldest first`);
  if (isStarted(day)) parts.push(`${day.reviewed_count} of ${day.clip_count} done`);
  return parts.join(' · ');
}

export interface Thumb {
  clip: Clip;
  /** Set on the last thumbnail when there are clips not shown: the "+N" badge. */
  more?: number;
}

/**
 * Up to six thumbnails. When there are more clips, the sixth carries "+N",
 * where N counts the clips that have no thumbnail: 26 clips give "+20".
 */
export function pickThumbnails(clips: Clip[], max = MAX_THUMBNAILS): Thumb[] {
  if (clips.length <= max) return clips.map((clip) => ({ clip }));
  const thumbs: Thumb[] = clips.slice(0, max).map((clip) => ({ clip }));
  thumbs[max - 1] = { clip: clips[max - 1], more: clips.length - max };
  return thumbs;
}

/**
 * The "+N" for a narrow screen that shows only `shown` thumbnails, or
 * undefined when every clip has one: 26 clips and 3 shown give 23.
 * `clipCount` is the visible clip count (the day's clips without its short
 * clips), so hidden short clips are never in the "+N".
 */
export function hiddenCount(clipCount: number, shown: number): number | undefined {
  return clipCount > shown ? clipCount - shown : undefined;
}

/** The older pile line, or null when the pile is empty. */
export function olderPileSummary(older: DaysResponse['older']): string | null {
  if (older.day_count === 0 && older.clip_count === 0) return null;
  return `${plural(older.clip_count, 'clip')} on ${plural(older.day_count, 'day')}. Go through a day whenever you feel like it.`;
}

/** The short-clip line under the cards; 0 seconds means nothing is hidden. */
export function shortClipLine(seconds: number): string {
  if (seconds <= 0) return 'Not hiding short clips · change';
  return `Hiding clips shorter than ${plural(seconds, 'second')} · change`;
}
