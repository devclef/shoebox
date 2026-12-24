const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Format seconds as `1h 05m` or `4m 12s`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${pad2(m)}m`;
  return `${m}m ${pad2(s)}s`;
}

/** Readable local date from `YYYY-MM-DD`, parsed without timezone shift. */
export function formatDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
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

/**
 * Long English day from `YYYY-MM-DD`, parsed as a local date:
 * `Saturday 19 December`, with the year added when it is not `now`'s year.
 */
export function formatLongDay(isoDate: string, now: Date = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const date = new Date(year, Number(match[2]) - 1, Number(match[3]));
  const text = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? text : `${text} ${date.getFullYear()}`;
}

/** A clip's day written out, from its local day or else its created date. */
export function clipDayLabel(
  clip: { local_date?: string; created_date?: string },
  now: Date = new Date(),
): string {
  const day = clip.local_date || clip.created_date;
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return 'Unknown date';
  return formatLongDay(day, now);
}

/** Box counts: `38 clips · 6 best`, `1 clip`, or `no clips yet`. */
export function formatBoxCounts(clips: number, best: number): string {
  if (clips <= 0) return 'no clips yet';
  const clipText = `${clips} ${clips === 1 ? 'clip' : 'clips'}`;
  return best > 0 ? `${clipText} · ${best} best` : clipText;
}

/** Today's local date as `YYYY-MM-DD`. */
export function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
