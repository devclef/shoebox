import { Clip, EventSpan, ExportFilter, NamedRef } from '../api/client';

export function formatDuration(ms?: number): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return '';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function groupByDayOldest(clips: Clip[]): { day: string; clips: Clip[] }[] {
  const groups = new Map<string, Clip[]>();
  for (const clip of clips) {
    const list = groups.get(clip.local_date);
    if (list) list.push(clip);
    else groups.set(clip.local_date, [clip]);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, dayClips]) => ({ day, clips: dayClips }));
}

// ---------------------------------------------------------------------------
// Box filter: ?event=<id>, ?year=<yyyy>, ?best=1
// ---------------------------------------------------------------------------

/** The Box page filter. At most one of `event` or `year` is set. */
export interface BoxFilter {
  event: string | null;
  year: number | null;
  best: boolean;
}

export const EVERYTHING: BoxFilter = { event: null, year: null, best: false };

/** Reads the filter from URL search params. `event` wins over `year`. */
export function parseBoxFilter(params: URLSearchParams): BoxFilter {
  const event = params.get('event')?.trim() || null;
  const yearText = params.get('year')?.trim() ?? '';
  const year = !event && /^\d{4}$/.test(yearText) ? Number(yearText) : null;
  const best = params.get('best') === '1';
  return { event, year, best };
}

/** Writes the filter as URL search params. Everything gives no params. */
export function serializeBoxFilter(filter: BoxFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.event) params.set('event', filter.event);
  else if (filter.year !== null) params.set('year', String(filter.year));
  if (filter.best) params.set('best', '1');
  return params;
}

// ---------------------------------------------------------------------------
// Events in a Box
// ---------------------------------------------------------------------------

/** An event seen on the Box's clips, with the day it started. */
export interface BoxEvent extends NamedRef {
  firstDay: string;
  lastDay: string;
}

/**
 * Lists the events on the given clips, newest start first. Start and end days
 * come from `spans` when known, else from the clips' own dates.
 */
export function eventsInClips(clips: Clip[], spans: EventSpan[] = []): BoxEvent[] {
  const spanById = new Map(spans.map((span) => [span.id, span]));
  const found = new Map<string, BoxEvent>();
  for (const clip of clips) {
    for (const ref of clip.events) {
      const seen = found.get(ref.id);
      if (seen) {
        if (clip.local_date < seen.firstDay) seen.firstDay = clip.local_date;
        if (clip.local_date > seen.lastDay) seen.lastDay = clip.local_date;
      } else {
        found.set(ref.id, {
          id: ref.id,
          name: ref.name,
          firstDay: clip.local_date,
          lastDay: clip.local_date,
        });
      }
    }
  }
  const events = Array.from(found.values()).map((event) => {
    const span = spanById.get(event.id);
    return span ? { ...event, firstDay: span.first_day, lastDay: span.last_day } : event;
  });
  return events.sort(compareEventsNewestFirst);
}

function compareEventsNewestFirst(a: BoxEvent, b: BoxEvent): number {
  return (
    b.firstDay.localeCompare(a.firstDay) ||
    b.lastDay.localeCompare(a.lastDay) ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

function yearOf(day: string): number {
  return Number(day.slice(0, 4));
}

// ---------------------------------------------------------------------------
// Show chips
// ---------------------------------------------------------------------------

export interface ShowOption {
  key: string;
  label: string;
  event: string | null;
  year: number | null;
}

/** Everything, then each event newest first, then 'All of <year>' newest first. */
export function buildShowOptions(clips: Clip[], spans: EventSpan[] = []): ShowOption[] {
  const options: ShowOption[] = [{ key: 'everything', label: 'Everything', event: null, year: null }];
  for (const event of eventsInClips(clips, spans)) {
    options.push({ key: `event:${event.id}`, label: event.name, event: event.id, year: null });
  }
  const years = Array.from(new Set(clips.map((clip) => yearOf(clip.local_date)))).sort(
    (a, b) => b - a,
  );
  for (const year of years) {
    options.push({ key: `year:${year}`, label: `All of ${year}`, event: null, year });
  }
  return options;
}

/** The chip key that matches the filter. */
export function showOptionKey(filter: BoxFilter): string {
  if (filter.event) return `event:${filter.event}`;
  if (filter.year !== null) return `year:${filter.year}`;
  return 'everything';
}

// ---------------------------------------------------------------------------
// Filtering, grouping, sorting
// ---------------------------------------------------------------------------

/** Keeps the clips that match the event or year, and only best ones when asked. */
export function filterClips(clips: Clip[], filter: BoxFilter): Clip[] {
  return clips.filter((clip) => {
    if (filter.event && !clip.events.some((ref) => ref.id === filter.event)) return false;
    if (!filter.event && filter.year !== null && yearOf(clip.local_date) !== filter.year) {
      return false;
    }
    if (filter.best && !clip.is_best) return false;
    return true;
  });
}

/** Best clips first, then by date and time, oldest first. */
export function compareClipsBestFirst(a: Clip, b: Clip): number {
  if (a.is_best !== b.is_best) return a.is_best ? -1 : 1;
  return (
    a.local_date.localeCompare(b.local_date) ||
    (a.created_date ?? '').localeCompare(b.created_date ?? '') ||
    a.file_name.localeCompare(b.file_name) ||
    a.id.localeCompare(b.id)
  );
}

export function sortClipsBestFirst(clips: Clip[]): Clip[] {
  return [...clips].sort(compareClipsBestFirst);
}

export type ClipGroup =
  | { kind: 'event'; key: string; event: BoxEvent; clips: Clip[] }
  | { kind: 'month'; key: string; month: string; clips: Clip[] };

/**
 * Groups clips by event, newest first. A clip in several events goes once,
 * under the event that started last. Clips with no event group by month.
 * Each group is sorted best first, then by date.
 */
export function groupClips(clips: Clip[], spans: EventSpan[] = []): ClipGroup[] {
  const events = eventsInClips(clips, spans);
  const rank = new Map(events.map((event, index) => [event.id, index]));
  const byEvent = new Map<string, Clip[]>();
  const byMonth = new Map<string, Clip[]>();

  for (const clip of clips) {
    let bestId: string | null = null;
    for (const ref of clip.events) {
      const r = rank.get(ref.id);
      if (r !== undefined && (bestId === null || r < (rank.get(bestId) as number))) bestId = ref.id;
    }
    const [map, key] = bestId ? [byEvent, bestId] : [byMonth, clip.local_date.slice(0, 7)];
    const list = map.get(key);
    if (list) list.push(clip);
    else map.set(key, [clip]);
  }

  type Dated = { start: string; group: ClipGroup };
  const dated: Dated[] = [];
  for (const event of events) {
    const list = byEvent.get(event.id);
    if (!list) continue;
    dated.push({
      start: event.firstDay,
      group: { kind: 'event', key: `event:${event.id}`, event, clips: sortClipsBestFirst(list) },
    });
  }
  for (const [month, list] of byMonth) {
    dated.push({
      start: `${month}-01`,
      group: { kind: 'month', key: `month:${month}`, month, clips: sortClipsBestFirst(list) },
    });
  }
  // Newest first. Stable sort keeps the event order for equal start days.
  return dated.sort((a, b) => b.start.localeCompare(a.start)).map((d) => d.group);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function dayParts(day: string): { year: number; month: number; date: number } {
  const [year, month, date] = day.split('-').map(Number);
  return { year, month: month - 1, date };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** 'November 2026' for '2026-11'. */
export function formatMonth(month: string): string {
  const { year, month: m } = dayParts(`${month}-01`);
  return `${MONTHS[m]} ${year}`;
}

/** '17 to 20 December', '30 November to 2 December', or '17 December'. */
export function formatDayRange(firstDay: string, lastDay: string): string {
  const a = dayParts(firstDay);
  const b = dayParts(lastDay);
  if (firstDay === lastDay) return `${a.date} ${MONTHS[a.month]}`;
  const yearA = a.year !== b.year ? ` ${a.year}` : '';
  if (a.month === b.month && a.year === b.year) return `${a.date} to ${b.date} ${MONTHS[b.month]}`;
  return `${a.date} ${MONTHS[a.month]}${yearA} to ${b.date} ${MONTHS[b.month]}`;
}

/** 'Fake Camp Week · 17 to 20 December · 11 clips' or 'November 2026 · 3 clips'. */
export function formatGroupHeading(group: ClipGroup): string {
  const count = plural(group.clips.length, 'clip');
  if (group.kind === 'month') return `${formatMonth(group.month)} · ${count}`;
  const range = formatDayRange(group.event.firstDay, group.event.lastDay);
  return `${group.event.name} · ${range} · ${count}`;
}

/** '19 Dec' for '2026-12-19'. */
export function formatCardDate(day: string): string {
  const { month, date } = dayParts(day);
  return `${date} ${MONTHS[month].slice(0, 3)}`;
}

/** '49 clips · 10 marked best'. */
export function formatClipCount(clips: Clip[]): string {
  const best = clips.filter((clip) => clip.is_best).length;
  return `${plural(clips.length, 'clip')} · ${best} marked best`;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** The SendToResolvePanel filter that matches the clips showing. */
export function exportFilterFor(boxId: string, filter: BoxFilter): ExportFilter {
  if (filter.event) return { box: boxId, event: filter.event };
  if (filter.year !== null) return { box: boxId, year: filter.year };
  return { box: boxId };
}
