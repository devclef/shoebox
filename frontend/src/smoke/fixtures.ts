// Fake API replies for the browser smoke test (issue #242). Every body is
// typed with the client's exported types, so a change to the API contract
// breaks `tsc --noEmit` here instead of failing silently in the browser.
// All data is made up.

import type {
  BestCountResponse,
  Clip,
  ClipState,
  DayDetail,
  DaysResponse,
  DaySummary,
  EventSpan,
  EventSummary,
  LocationUsage,
  MissingVideoWithSuggestions,
  ScanStatusResponse,
  Settings,
  Shoebox,
  ShoeboxUsage,
  StripDay,
  Tag,
  TagUsage,
  VideoWithMetadata,
} from '../api/client';

// Ids the pages open. They match across every fixture below.
export const BOX_ID = '00000000-0000-4000-8000-0000000000b1';
export const OTHER_BOX_ID = '00000000-0000-4000-8000-0000000000b2';
export const VIDEO_ID = '00000000-0000-4000-8000-000000000001';
export const EVENT_ID = '00000000-0000-4000-8000-0000000000e1';
export const TAG_ID = '00000000-0000-4000-8000-0000000000a1';
export const WATCH_DAY = '2026-12-19';
export const BEST_YEAR = 2026;
export const TODAY = '2026-12-23';

const STAMP = '2026-12-20T10:00:00Z';

const boxRef = { id: BOX_ID, name: 'Sample Lake Trip' };
const eventRef = { id: EVENT_ID, name: 'Fake Camp Week' };

function clip(n: number, overrides: Partial<Clip> = {}): Clip {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const fileName = `CLIP_${String(n).padStart(4, '0')}.MP4`;
  return {
    id,
    file_path: `/media/fake/${fileName}`,
    file_name: fileName,
    title: `Fake clip ${n}`,
    created_date: `${WATCH_DAY}T09:${String(n).padStart(2, '0')}:00Z`,
    file_size: 1_000_000 * n,
    duration: 12,
    missing: false,
    created_at: STAMP,
    updated_at: STAMP,
    local_date: WATCH_DAY,
    time_of_day: `09:${String(n).padStart(2, '0')}`,
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    original_file_path: null,
    boxes: [],
    events: [eventRef],
    ...overrides,
  };
}

export const clips = {
  boxed: clip(1, { id: VIDEO_ID, is_best: true, reviewed_at: STAMP, boxes: [boxRef] }),
  loose: clip(2),
  short: clip(3, { duration: 2, is_short: true }),
  thrownOut: clip(4, { discarded_at: STAMP, reviewed_at: STAMP }),
} satisfies Record<string, Clip>;

const dayClips: Clip[] = [clips.boxed, clips.loose];

export const daySummary = {
  date: WATCH_DAY,
  clip_count: 4,
  unreviewed_count: 2,
  reviewed_count: 2,
  best_count: 1,
  short_count: 1,
  thrown_out_count: 1,
  total_duration_ms: 38_000,
  events: [eventRef],
  has_note: true,
  review_state: 'in_progress',
} satisfies DaySummary;

const olderDay = {
  ...daySummary,
  date: '2026-11-02',
  clip_count: 1,
  unreviewed_count: 1,
  reviewed_count: 0,
  best_count: 0,
  short_count: 0,
  thrown_out_count: 0,
  total_duration_ms: 12_000,
  events: [],
  has_note: false,
  review_state: 'not_started',
} satisfies DaySummary;

// ---- Home's next day with hidden short clips (issue #274) ----------------
// The oldest new day, so Home shows it on the large card. It has more
// visible clips than thumbnails, and short clips the card must not count.

export const HOME_DAY = '2026-12-12';
export const HOME_DAY_VISIBLE_CLIPS = 9;
export const HOME_DAY_SHORT_CLIPS = 2;

/** Clip n of HOME_DAY, filmed one minute apart from 10:00. */
function homeClip(n: number, overrides: Partial<Clip> = {}): Clip {
  const time = `10:${String(n).padStart(2, '0')}`;
  const fileName = `HOME_${String(n).padStart(4, '0')}.MP4`;
  return {
    ...clip(1),
    id: `00000000-0000-4000-8000-0000000d${String(n).padStart(4, '0')}`,
    file_path: `/media/fake/${fileName}`,
    file_name: fileName,
    title: `Fake home clip ${n}`,
    created_date: `${HOME_DAY}T${time}:00Z`,
    file_size: 3_000_000 + n,
    local_date: HOME_DAY,
    time_of_day: time,
    is_best: false,
    boxes: [],
    events: [],
    ...overrides,
  };
}

const homeVisible: Clip[] = Array.from({ length: HOME_DAY_VISIBLE_CLIPS }, (_, i) =>
  homeClip(i + 1),
);
const homeShort: Clip[] = Array.from({ length: HOME_DAY_SHORT_CLIPS }, (_, i) =>
  homeClip(HOME_DAY_VISIBLE_CLIPS + i + 1, { duration: 2, is_short: true }),
);
// clip_count keeps the short clips, as the backend's DAY_AGGREGATES_SQL does.
// Nothing is reviewed yet, so the subtitle has no "done" part.
export const homeDaySummary = {
  ...daySummary,
  date: HOME_DAY,
  clip_count: HOME_DAY_VISIBLE_CLIPS + HOME_DAY_SHORT_CLIPS,
  unreviewed_count: HOME_DAY_VISIBLE_CLIPS + HOME_DAY_SHORT_CLIPS,
  reviewed_count: 0,
  best_count: 0,
  short_count: HOME_DAY_SHORT_CLIPS,
  thrown_out_count: 0,
  total_duration_ms: (HOME_DAY_VISIBLE_CLIPS * 12 + HOME_DAY_SHORT_CLIPS * 2) * 1000,
  events: [],
  has_note: false,
  review_state: 'not_started',
} satisfies DaySummary;

export const homeDayDetail = {
  day: homeDaySummary,
  note: null,
  clips: homeVisible,
  short_clips: homeShort,
  thrown_out: [],
  summary: {
    reviewed: 0,
    boxed: [],
    best: 0,
    with_note: 0,
    thrown_out: 0,
    still_unreviewed: HOME_DAY_VISIBLE_CLIPS + HOME_DAY_SHORT_CLIPS,
  },
  next_day: WATCH_DAY,
  previous_day: null,
} satisfies DayDetail;

/** The large card's subtitle for HOME_DAY: visible clips, then the hidden short clips. */
export const HOME_DAY_SUBTITLE =
  '9 clips · 2 short clips hidden · the first of 2 new days, oldest first';

/** "+N" on the sixth thumbnail at 1440px: 9 visible clips, 6 thumbnails. */
export const HOME_DAY_MORE = '+3';

/** "+N" on the third thumbnail below the lg breakpoint: 9 visible clips, 3 shown. */
export const HOME_DAY_MORE_NARROW = '+6';

export const days = {
  today: TODAY,
  window_days: 14,
  new: [homeDaySummary, daySummary],
  older: { day_count: 1, clip_count: 1, days: [olderDay] },
  boxes: [{ ...boxRef, clip_count: 1 }],
  best_years: [BEST_YEAR],
} satisfies DaysResponse;

export const dayDetail = {
  day: daySummary,
  note: 'A fake note about the fake day.',
  clips: dayClips,
  short_clips: [clips.short],
  thrown_out: [clips.thrownOut],
  summary: {
    reviewed: 2,
    boxed: [{ ...boxRef, count: 1 }],
    best: 1,
    with_note: 0,
    thrown_out: 1,
    still_unreviewed: 2,
  },
  next_day: null,
  previous_day: null,
} satisfies DayDetail;

export const strip = {
  around: WATCH_DAY,
  days: [
    {
      date: '2026-12-18',
      clip_count: 0,
      unreviewed_count: 0,
      best_count: 0,
      events: [],
      is_around: false,
    },
    {
      date: WATCH_DAY,
      clip_count: 4,
      unreviewed_count: 2,
      best_count: 1,
      events: [eventRef],
      is_around: true,
    },
  ],
} satisfies { around: string; days: StripDay[] };

// ---- A full camp day for the watch day panel (issue #248) ----------------
// 62 clips on the last day of 'Fake Camp Week': enough to wrap the This day
// grid onto more than one row at 1440px and at 820px.

export const CAMP_DAY = '2026-12-20';
export const CAMP_DAY_CLIP_COUNT = 62;
/** Clips the day response lists as thrown out before this visit. */
export const CAMP_THROWN_OUT_BEFORE = 4;

/** Clip n of the camp day, filmed one minute apart from 08:00. */
function campClip(n: number, overrides: Partial<Clip> = {}): Clip {
  const minutes = 8 * 60 + n;
  const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const fileName = `CAMP_${String(n).padStart(4, '0')}.MP4`;
  return {
    ...clip(1),
    id: `00000000-0000-4000-8000-0000000c${String(n).padStart(4, '0')}`,
    file_path: `/media/fake/${fileName}`,
    file_name: fileName,
    title: `Fake camp clip ${n}`,
    created_date: `${CAMP_DAY}T${time}:00Z`,
    file_size: 2_000_000 + n,
    local_date: CAMP_DAY,
    time_of_day: time,
    ...overrides,
  };
}

const campQueueCount = CAMP_DAY_CLIP_COUNT - CAMP_THROWN_OUT_BEFORE;

/** The watch queue: the first clips are reviewed, some best, two thrown out this visit. */
const campQueue: Clip[] = Array.from({ length: campQueueCount }, (_, i) => {
  const n = i + 1;
  if (n > 12) return campClip(n);
  return campClip(n, {
    reviewed_at: STAMP,
    is_best: n % 3 === 0,
    discarded_at: n === 5 || n === 10 ? STAMP : null,
  });
});

const campThrownOut: Clip[] = Array.from({ length: CAMP_THROWN_OUT_BEFORE }, (_, i) =>
  campClip(campQueueCount + i + 1, { reviewed_at: STAMP, discarded_at: STAMP }),
);

const campBest = campQueue.filter((c) => c.is_best).length;
const campReviewed = campQueue.filter((c) => c.reviewed_at).length + CAMP_THROWN_OUT_BEFORE;

export const campDaySummary = {
  ...daySummary,
  date: CAMP_DAY,
  clip_count: CAMP_DAY_CLIP_COUNT,
  unreviewed_count: CAMP_DAY_CLIP_COUNT - campReviewed,
  reviewed_count: campReviewed,
  best_count: campBest,
  short_count: 0,
  thrown_out_count: CAMP_THROWN_OUT_BEFORE + 2,
  total_duration_ms: CAMP_DAY_CLIP_COUNT * 12_000,
  has_note: false,
} satisfies DaySummary;

export const campDayDetail = {
  day: campDaySummary,
  note: null,
  clips: campQueue,
  short_clips: [],
  thrown_out: campThrownOut,
  summary: {
    reviewed: campReviewed,
    boxed: [],
    best: campBest,
    with_note: 0,
    thrown_out: CAMP_THROWN_OUT_BEFORE + 2,
    still_unreviewed: CAMP_DAY_CLIP_COUNT - campReviewed,
  },
  next_day: null,
  previous_day: WATCH_DAY,
} satisfies DayDetail;

/** 14 strip days from 2026-12-14, with the camp week on the 18th to the 20th. */
export function campStripDays(): StripDay[] {
  return Array.from({ length: 14 }, (_, i) => {
    const date = `2026-12-${String(14 + i).padStart(2, '0')}`;
    const clipCount =
      date === CAMP_DAY ? CAMP_DAY_CLIP_COUNT : date === WATCH_DAY ? daySummary.clip_count : 0;
    const best = date === CAMP_DAY ? campBest : date === WATCH_DAY ? daySummary.best_count : 0;
    return {
      date,
      clip_count: clipCount,
      unreviewed_count: date === CAMP_DAY ? campDaySummary.unreviewed_count : 0,
      best_count: best,
      events: date >= '2026-12-18' && date <= CAMP_DAY ? [eventRef] : [],
      is_around: date === CAMP_DAY,
    };
  });
}

export const campStrip = { around: CAMP_DAY, days: campStripDays() } satisfies {
  around: string;
  days: StripDay[];
};

export const shoebox = {
  ...boxRef,
  description: 'Fake box for the smoke test',
  created_at: STAMP,
  updated_at: STAMP,
  clip_count: 1,
  best_count: 1,
  total_duration_ms: 12_000,
  newest_day: WATCH_DAY,
} satisfies Shoebox;

export const shoeboxes = [
  shoebox,
  {
    id: OTHER_BOX_ID,
    name: 'Test Birthday',
    created_at: STAMP,
    updated_at: STAMP,
    clip_count: 0,
    best_count: 0,
    total_duration_ms: 0,
    newest_day: null,
  },
] satisfies Shoebox[];

export const shoeboxUsage = shoeboxes.map((b) => ({
  id: b.id,
  name: b.name,
  video_count: b.clip_count,
  clip_count: b.clip_count,
  best_count: b.best_count,
  total_duration_ms: b.total_duration_ms,
  newest_day: b.newest_day,
})) satisfies ShoeboxUsage[];

export const video = {
  ...clips.boxed,
  tags: ['fake-tag'],
  // GET /videos/{id} sends Box names, not ids.
  shoeboxes: [boxRef.name],
} satisfies VideoWithMetadata;

export const searchResults = [
  video,
  { ...clips.loose, tags: [], shoeboxes: [] },
] satisfies VideoWithMetadata[];

export const missingVideos = [
  {
    ...clip(5, { missing: true }),
    tags: [],
    shoeboxes: [],
    suggestion: {
      candidate_path: '/media/fake/moved/CLIP_0005.MP4',
      duration: 12,
      duration_match: true,
      file_size_match: null,
      created_date_match: null,
    },
  },
] satisfies MissingVideoWithSuggestions[];

export const bestYears = [BEST_YEAR] satisfies number[];

/** GET /videos/best-count: the one Best clip is in BEST_YEAR. */
function bestCount(search: URLSearchParams): BestCountResponse {
  const year = Number(search.get('year'));
  return { year, count: year === BEST_YEAR ? 1 : 0 };
}

export const event = {
  ...eventRef,
  first_day: '2026-12-18',
  last_day: CAMP_DAY,
  clip_count: daySummary.clip_count + campDaySummary.clip_count,
} satisfies EventSpan;

export const events = [event] satisfies EventSpan[];

// The camp week's totals: the watch day and the camp day.
export const eventSummary = {
  event,
  day_count: 3,
  days_with_clips: 2,
  clip_count: daySummary.clip_count + campDaySummary.clip_count,
  unreviewed_count: daySummary.unreviewed_count + campDaySummary.unreviewed_count,
  best_count: daySummary.best_count + campDaySummary.best_count,
  thrown_out_count: daySummary.thrown_out_count + campDaySummary.thrown_out_count,
  total_duration_ms: daySummary.total_duration_ms + campDaySummary.total_duration_ms,
  boxes: [{ ...boxRef, count: 1 }],
} satisfies EventSummary;

export const settings = { short_clip_seconds: 3 } satisfies Settings;

export const scanStatus = {
  in_progress: false,
  new_videos_count: 0,
  updated_videos_count: 0,
  missing_count: 1,
} satisfies ScanStatusResponse;

// The JSON that `Config` in src/config.rs serializes to (serde renames kept).
export interface SystemConfigJson {
  server: { host: string; port: number };
  database: { url: string; max_connections: number };
  media: {
    mediaSourcePaths: {
      sources: {
        name: string;
        path: string;
        originalPath: string | null;
        originalExtension: string | null;
        defaultShoebox: string | null;
      }[] | null;
    };
    source_paths: {
      name: string | null;
      path: string;
      original_path: string | null;
      original_extension: string | null;
      default_shoebox: string | null;
    }[];
    exportBasePath: string;
    thumbnailPath: string;
    maxConcurrentTasks: number;
  };
}

export const system = {
  server: { host: '127.0.0.1', port: 3000 },
  database: { url: 'postgres://fake:fake@localhost/fake', max_connections: 5 },
  media: {
    mediaSourcePaths: {
      sources: [
        {
          name: 'fake',
          path: '/media/fake',
          originalPath: null,
          originalExtension: null,
          defaultShoebox: null,
        },
      ],
    },
    source_paths: [
      {
        name: 'fake',
        path: '/media/fake',
        original_path: null,
        original_extension: null,
        default_shoebox: null,
      },
    ],
    exportBasePath: '/exports/fake',
    thumbnailPath: '/thumbnails/fake',
    maxConcurrentTasks: 2,
  },
} satisfies SystemConfigJson;

export const tags = [{ id: TAG_ID, name: 'fake-tag', created_at: STAMP }] satisfies Tag[];

export const tagUsage = [{ id: TAG_ID, name: 'fake-tag', video_count: 1 }] satisfies TagUsage[];

export const locations = ['Fake Lake'] satisfies string[];

export const locationUsage = [{ name: 'Fake Lake', video_count: 1 }] satisfies LocationUsage[];

/** GET /videos: pick the clips that match the page's filter query. */
function listClips(search: URLSearchParams): Clip[] {
  // Every list page loads in pages; the second page is always empty.
  if (Number(search.get('offset') ?? '0') > 0) return [];
  if (search.get('discarded') === 'true') return [clips.thrownOut];
  if (search.get('hidden') === 'true') return [clips.short];
  if (search.get('best') === 'true') return [clips.boxed];
  const box = search.get('box');
  if (box === 'none') return [clips.loose];
  if (box === BOX_ID) return [clips.boxed];
  if (box !== null) return [];
  if (search.get('day') === WATCH_DAY) return dayClips;
  return [clips.boxed, clips.loose, clips.short];
}

type Handler = (search: URLSearchParams) => unknown;

// Keyed by "METHOD /path", with the path after /api.
const routes: Record<string, Handler> = {
  'GET /days': () => days,
  'GET /days/strip': (search) => (search.get('around') === CAMP_DAY ? campStrip : strip),
  [`GET /days/${WATCH_DAY}`]: () => dayDetail,
  [`GET /days/${CAMP_DAY}`]: () => campDayDetail,
  [`GET /days/${HOME_DAY}`]: () => homeDayDetail,
  'GET /shoeboxes': () => shoeboxes,
  'GET /shoeboxes/usage': () => shoeboxUsage,
  [`GET /shoeboxes/${BOX_ID}`]: () => shoebox,
  [`GET /shoeboxes/${BOX_ID}/videos`]: () => [VIDEO_ID],
  // Loose clips puts its one clip in the first Box (issue #253).
  [`PUT /shoeboxes/${BOX_ID}/videos/${clips.loose.id}`]: () => ({}),
  'GET /videos': listClips,
  'POST /videos/search': () => searchResults,
  'GET /videos/best-years': () => bestYears,
  'GET /videos/best-count': bestCount,
  'GET /videos/missing': () => missingVideos,
  [`GET /videos/${VIDEO_ID}`]: () => video,
  // The clip page unmarks its Best clip (issue #253).
  [`DELETE /videos/${VIDEO_ID}/best`]: () => ({ ...clips.boxed, is_best: false }),
  'GET /events': () => events,
  [`GET /events/${EVENT_ID}/summary`]: () => eventSummary,
  'GET /settings': () => settings,
  'GET /scan/status': () => scanStatus,
  'GET /system': () => system,
  'GET /tags': () => tags,
  'GET /tags/usage': () => tagUsage,
  'GET /locations': () => locations,
  'GET /locations/usage': () => locationUsage,
};

/**
 * The fake reply body for an API call, or undefined for a route with no
 * fixture. `pathname` may include the `/api` prefix; `search` is the query
 * string, with or without the leading `?`.
 */
export function resolveFixture(method: string, pathname: string, search = ''): unknown {
  const path = pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/';
  const handler = routes[`${method.toUpperCase()} ${path}`];
  return handler ? handler(new URLSearchParams(search)) : undefined;
}

// ---- Box carry-over on the watch page (issue #249) -----------------------
// A day of two clips nobody has watched, and a small backend that remembers
// what the page saves, so a Box picked on clip 1 is still there on reload.

/** A day with two not-reviewed clips and no Box yet. */
export const CARRY_DAY = '2026-12-21';

const carryClipBase = (n: number, id: string): Clip =>
  clip(n, {
    id,
    created_date: `${CARRY_DAY}T10:${String(n).padStart(2, '0')}:00Z`,
    local_date: CARRY_DAY,
  });

/** CLIP_0001.MP4 and CLIP_0002.MP4, both unreviewed and in no box. */
export const carryClips = [
  carryClipBase(1, '00000000-0000-4000-8000-0000000000c1'),
  carryClipBase(2, '00000000-0000-4000-8000-0000000000c2'),
] satisfies Clip[];

/** The Box names the carry-over smoke case selects on clip 1. */
export const CARRY_BOX_NAMES = shoeboxes.map((b) => b.name);

/** Answers API calls like resolveFixture, and remembers one day's saves. */
export interface CarryBackend {
  resolve(method: string, pathname: string, search?: string, body?: unknown): unknown;
  /** The day's clips as saved so far. */
  clips(): Clip[];
}

/** A backend that remembers the clip saves of `day`, which starts with the clips `start`. */
function createDayBackend(
  day: string,
  start: readonly Clip[],
  detail: (saved: Clip[]) => DayDetail,
): CarryBackend {
  let saved: Clip[] = start.map((c) => ({ ...c, boxes: [...c.boxes] }));

  const refOf = (boxId: string) => {
    const box = shoeboxes.find((b) => b.id === boxId);
    return box ? { id: box.id, name: box.name } : undefined;
  };
  const update = (id: string, change: (c: Clip) => Clip): Clip | undefined => {
    const current = saved.find((c) => c.id === id);
    if (!current) return undefined;
    const next = change(current);
    saved = saved.map((c) => (c.id === id ? next : c));
    return next;
  };

  return {
    clips: () => saved,
    resolve(method, pathname, search = '', body) {
      const path = pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/';
      const verb = method.toUpperCase();
      const query = new URLSearchParams(search);

      if (verb === 'GET' && path === `/days/${day}`) return detail(saved);
      if (verb === 'GET' && path === '/videos' && query.get('day') === day) {
        return Number(query.get('offset') ?? '0') > 0 ? [] : saved;
      }

      const inBox = /^\/shoeboxes\/([^/]+)\/videos\/([^/]+)$/.exec(path);
      if (inBox && (verb === 'PUT' || verb === 'DELETE')) {
        const [, boxId, videoId] = inBox;
        const ref = refOf(boxId);
        const changed = update(videoId, (c) => {
          const rest = c.boxes.filter((b) => b.id !== boxId);
          return { ...c, boxes: verb === 'PUT' && ref ? [...rest, ref] : rest };
        });
        if (changed) return null;
      }

      const reviewed = /^\/videos\/([^/]+)\/reviewed$/.exec(path);
      if (reviewed && verb === 'POST') {
        const changed = update(reviewed[1], (c) => ({ ...c, reviewed_at: STAMP }));
        if (changed) return changed;
      }

      // Like SET_BEST_SQL: Best also marks the clip reviewed if it was not.
      const best = /^\/videos\/([^/]+)\/best$/.exec(path);
      if (best && (verb === 'PUT' || verb === 'DELETE')) {
        const changed = update(best[1], (c) => ({
          ...c,
          is_best: verb === 'PUT',
          reviewed_at: c.reviewed_at ?? STAMP,
        }));
        if (changed) return changed;
      }

      const state = /^\/videos\/([^/]+)\/state$/.exec(path);
      if (state && verb === 'PUT') {
        const s = body as ClipState;
        const changed = update(state[1], (c) => ({
          ...c,
          boxes: s.box_ids.map(refOf).filter((b): b is NonNullable<typeof b> => b !== undefined),
          is_best: s.is_best,
          description: s.note ?? undefined,
          discarded_at: s.discarded ? STAMP : null,
          reviewed_at: s.reviewed_at,
        }));
        if (changed) return changed;
      }

      return resolveFixture(method, pathname, search);
    },
  };
}

/** A fresh backend per test, so no test sees another test's saves. */
export function createCarryBackend(): CarryBackend {
  return createDayBackend(CARRY_DAY, carryClips, (saved) => ({
    ...dayDetail,
    day: {
      ...daySummary,
      date: CARRY_DAY,
      clip_count: saved.length,
      short_count: 0,
      thrown_out_count: 0,
    },
    clips: saved,
    short_clips: [],
    thrown_out: [],
  }));
}

// ---- The end of day screen (issue #250) ----------------------------------
// A day in no Event, two days after the camp week. Two clips are reviewed, one
// is still to watch and one was thrown out before. Every count is worked out
// from the saved clips; like the server's, counts leave thrown-out clips out.

export const END_DAY = '2026-12-22';
/** The new day after END_DAY, which the screen's main link opens. */
export const END_NEXT_DAY = '2026-12-23';

const endClip = (n: number, overrides: Partial<Clip>): Clip =>
  clip(n, {
    id: `00000000-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`,
    created_date: `${END_DAY}T11:${String(n).padStart(2, '0')}:00Z`,
    local_date: END_DAY,
    time_of_day: `11:${String(n).padStart(2, '0')}`,
    events: [],
    ...overrides,
  });

const otherBoxRef = { id: OTHER_BOX_ID, name: 'Test Birthday' };

export const endClips = [
  endClip(1, { reviewed_at: STAMP, is_best: true, boxes: [boxRef, otherBoxRef] }),
  endClip(2, { reviewed_at: STAMP, boxes: [boxRef] }),
  endClip(3, {}),
  endClip(4, { reviewed_at: STAMP, discarded_at: STAMP }),
] satisfies Clip[];

/** The counts line once clip 3 is kept too. */
export const END_COUNTS_TEXT = '4 clips watched · 3 kept, 1 of them marked best · 1 thrown out';

/** The camp week's size with END_DAY in it: 18 to 22 December, 66 clips and 3 more. */
export const END_EVENT_SIZE = { days: 5, clips: 69 } as const;

function endDayDetail(saved: Clip[], dayEvents: EventSpan[]): DayDetail {
  const refs = dayEvents.map(({ id, name }) => ({ id, name }));
  const all = saved.map((c) => ({ ...c, events: refs }));
  const kept = all.filter((c) => !c.discarded_at);
  const thrownOut = all.filter((c) => c.discarded_at);
  const reviewed = kept.filter((c) => c.reviewed_at).length;
  const best = kept.filter((c) => c.is_best).length;
  return {
    day: {
      date: END_DAY,
      clip_count: kept.length,
      unreviewed_count: kept.length - reviewed,
      reviewed_count: reviewed,
      best_count: best,
      short_count: 0,
      thrown_out_count: thrownOut.length,
      total_duration_ms: kept.length * 12_000,
      events: refs,
      has_note: false,
      review_state: reviewed === kept.length ? 'done' : 'in_progress',
    },
    note: null,
    clips: kept,
    short_clips: [],
    thrown_out: thrownOut,
    summary: {
      reviewed,
      boxed: [boxRef, otherBoxRef]
        .map((b) => ({ ...b, count: kept.filter((c) => c.boxes.some((x) => x.id === b.id)).length }))
        .filter((b) => b.count > 0),
      best,
      with_note: kept.filter((c) => c.description).length,
      thrown_out: thrownOut.length,
      still_unreviewed: kept.length - reviewed,
    },
    next_day: END_NEXT_DAY,
    previous_day: WATCH_DAY,
  };
}

/** A fresh backend for END_DAY that also remembers the Events the day is in. */
export function createEndOfDayBackend(): CarryBackend {
  let dayEvents: EventSpan[] = [];
  const base = createDayBackend(END_DAY, endClips, (saved) => endDayDetail(saved, dayEvents));
  const today = () => endDayDetail(base.clips(), dayEvents).day;

  const summary = (): EventSummary => {
    const day = today();
    // The day stretches the Event to END_DAY, so its size grows with it.
    const [span] = dayEvents;
    if (!span) return eventSummary;
    return {
      ...eventSummary,
      event: span,
      day_count: END_EVENT_SIZE.days,
      days_with_clips: eventSummary.days_with_clips + 1,
      clip_count: eventSummary.clip_count + day.clip_count,
      unreviewed_count: eventSummary.unreviewed_count + day.unreviewed_count,
      best_count: eventSummary.best_count + day.best_count,
      thrown_out_count: eventSummary.thrown_out_count + day.thrown_out_count,
      total_duration_ms: eventSummary.total_duration_ms + day.total_duration_ms,
    };
  };

  const stripAroundEnd = (): { around: string; days: StripDay[] } => ({
    around: END_DAY,
    days: campStripDays().map((d) => {
      if (d.date !== END_DAY) return { ...d, is_around: false };
      const { clip_count, unreviewed_count, best_count, events: refs } = today();
      return { ...d, clip_count, unreviewed_count, best_count, events: refs, is_around: true };
    }),
  });

  return {
    clips: base.clips,
    resolve(method, pathname, search = '', body) {
      const path = pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '');
      switch (`${method.toUpperCase()} ${path}`) {
        case 'GET /days':
          return {
            ...days,
            new: [...days.new, today(), { ...homeDaySummary, date: END_NEXT_DAY }],
          } satisfies DaysResponse;
        case 'GET /days/strip':
          return stripAroundEnd();
        case `GET /events/${EVENT_ID}/summary`:
          return summary();
        case `PUT /days/${END_DAY}/events`: {
          const ids = (body as { event_ids: string[] }).event_ids;
          dayEvents = events
            .filter((e) => ids.includes(e.id))
            .map(({ id, name, first_day }) => ({ id, name, first_day, last_day: END_DAY }));
          return dayEvents;
        }
        default:
          return base.resolve(method, pathname, search, body);
      }
    },
  };
}

// ---- Computed-style checks (issue #243) ----------------------------------
// Pure helpers for the smoke suite's layout checks, so their rules are unit
// tested without a browser. The browser side only reads computed styles.

/** Touch targets must be at least this tall (WCAG 2.5.5). */
export const MIN_BUTTON_HEIGHT_PX = 44;

/** At 1440px wide, `main` must use at least this much of the page. */
export const MIN_MAIN_WIDTH_PX = 1200;

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  phone: { width: 390, height: 844 },
} as const;

/**
 * Home's content Stack as the browser computes it (issue #275): 20px at the
 * sides below the theme's lg breakpoint, 48px at lg and wider, with the same
 * 40px top and 44px gap between sections at every width.
 */
export const HOME_LAYOUT_PX = {
  sidePhone: '20px',
  sideWide: '48px',
  top: '40px',
  sectionGap: 44,
} as const;

/** A visible button as the browser measured it. */
export interface MeasuredButton {
  /** aria-label, or the trimmed text when there is none. */
  name: string;
  /** The ARIA role, e.g. 'button' or 'tab'. */
  role: string;
  height: number;
}

/** A control that is meant to be smaller than MIN_BUTTON_HEIGHT_PX. */
export interface SmallControl {
  /** Match by accessible name. */
  name?: string;
  /** Match every control with this role. */
  role?: string;
  reason: string;
}

export const SMALL_CONTROL_ALLOWLIST: readonly SmallControl[] = [
  {
    name: 'Show as normal',
    reason: 'size="xs" row action in the Hidden clip list, one per clip',
  },
  { name: 'Throw out', reason: 'size="xs" row action in the Hidden clip list, one per clip' },
  { name: 'Put in Box', reason: 'size="xs" row action in the Loose clip list, one per clip' },
  { name: 'Restore', reason: 'size="xs" row action in the Thrown out clip list, one per clip' },
  { name: 'Edit note', reason: 'size="xs" inline icon next to a clip note on the Box page' },
  {
    name: 'Increase short clip seconds',
    reason: 'NumberInput stepper arrow on /system; the arrow keys on the field do the same',
  },
  {
    name: 'Decrease short clip seconds',
    reason: 'NumberInput stepper arrow on /system; the arrow keys on the field do the same',
  },
  ...['Tags', 'Locations', 'Shoeboxes', 'Events'].map((name) => ({
    name,
    role: 'tab',
    reason: 'Chakra Tab on /manage; Tabs keep their own size scale, not Button sizes',
  })),
];

function isAllowedSmall(button: MeasuredButton, allowlist: readonly SmallControl[]): boolean {
  return allowlist.some(
    (entry) =>
      (entry.name === undefined || entry.name === button.name) &&
      (entry.role === undefined || entry.role === button.role) &&
      (entry.name !== undefined || entry.role !== undefined),
  );
}

/** Buttons shorter than the minimum that the allowlist does not name. */
export function undersizedButtons(
  buttons: readonly MeasuredButton[],
  allowlist: readonly SmallControl[] = SMALL_CONTROL_ALLOWLIST,
  minHeight = MIN_BUTTON_HEIGHT_PX,
): string[] {
  return buttons
    .filter((b) => b.height < minHeight && !isAllowedSmall(b, allowlist))
    .map((b) => `${b.role} "${b.name}" is ${b.height}px high`);
}

/** Buttons with no aria-label and no text, so a screen reader cannot name them. */
export function unnamedButtons(buttons: readonly MeasuredButton[]): string[] {
  return buttons
    .filter((b) => b.name.trim() === '')
    .map((b) => `${b.role} with no accessible name (${b.height}px high)`);
}

// ---- The Boxes and Box pages (issue #251) ---------------------------------

/** The Box page opened on the fixture event with Best only on. */
export const BOX_FILTER_PATH = `/boxes/${BOX_ID}?event=${EVENT_ID}&best=1`;

/** The group heading the filtered Box page shows for the fixture clip. */
export const BOX_GROUP_HEADING = `${eventRef.name} · 18 to 20 December · 1 clip`;

/** The Send to Resolve summary line on BOX_FILTER_PATH. */
export const BOX_RESOLVE_SUMMARY = `${boxRef.name} · ${eventRef.name} · 1 clip`;

// ---- Best of year and Send to Resolve (issue #252) ------------------------

/** The Best of year page for the one year that has Best clips. */
export const BEST_PATH = `/best/${BEST_YEAR}`;

/** The Send to Resolve summary line on BEST_PATH. */
export const BEST_RESOLVE_SUMMARY = `Best of ${BEST_YEAR} · 1 clip`;

/** The count line under the Best of year heading. */
export const BEST_COUNT_TEXT = '1 clip, from every box';

/** The month heading for the Best clip, dated WATCH_DAY, in an en-US browser. */
export const BEST_MONTH_HEADING = 'December';

/** The Copy button for one clip, on both pages. */
export const COPY_ONE_CLIP = 'Copy 1 clip';

/**
 * The alpha of a computed CSS colour: 0 for `transparent`, the `/ a` or
 * fourth argument when there is one, and 1 otherwise. NaN when unreadable.
 */
export function colorAlpha(color: string): number {
  const value = color.trim().toLowerCase();
  if (value === '') return Number.NaN;
  if (value === 'transparent') return 0;
  const args = /^[a-z-]+\((.*)\)$/.exec(value)?.[1];
  if (args === undefined) return Number.NaN;
  let alpha: string | undefined;
  if (args.includes('/')) {
    alpha = args.split('/')[1];
  } else if (args.includes(',')) {
    alpha = args.split(',')[3];
  }
  if (alpha === undefined) return 1;
  const text = alpha.trim();
  return text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text);
}

export function isOpaqueColor(color: string): boolean {
  return colorAlpha(color) === 1;
}

/** The computed styles that decide whether the wordmark text shows. */
export interface WordmarkStyle {
  backgroundImage: string;
  backgroundClip: string;
  webkitBackgroundClip: string;
  webkitTextFillColor: string;
  color: string;
  width: number;
  height: number;
}

/** Why the wordmark is invisible, or undefined when it shows. */
export function wordmarkProblem(style: WordmarkStyle): string | undefined {
  if (!(style.width > 0 && style.height > 0)) {
    return `wordmark has no size (${style.width}x${style.height})`;
  }
  const clipped = [style.backgroundClip, style.webkitBackgroundClip].includes('text');
  const gradientText = clipped && style.backgroundImage !== '' && style.backgroundImage !== 'none';
  // With no -webkit-text-fill-color the browser fills text with `color`.
  const fill = style.webkitTextFillColor || style.color;
  const solidText = colorAlpha(fill) > 0;
  if (gradientText || solidText) return undefined;
  return `wordmark text is transparent with no clipped background image (fill ${fill}, background-image ${style.backgroundImage})`;
}

/** File name for a page screenshot: `/watch/2026-12-19` at 1440 -> `watch-2026-12-19-1440.png`. */
export function screenshotName(pagePath: string, width: number): string {
  const slug =
    pagePath
      .replace(/^\/+|\/+$/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'home';
  return `${slug}-${width}.png`;
}

// ---- The owner's palette (issue #245) ------------------------------------

/** `#1b1c1e` -> `rgb(27, 28, 30)`, the form a browser's computed style uses. */
export function hexToRgb(hex: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`not a 6-digit hex colour: ${hex}`);
  const n = parseInt(match[1], 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** Palette hex values the smoke suite expects; fixtures.test.ts checks them against theme.ts. */
export const PALETTE_HEX = {
  canvas: '#1b1c1e',
  text: '#e6e6e6',
  actionBg: '#4fb3a9',
  actionFg: '#0e1a19',
} as const;

/** The computed colours the browser must report for the palette. */
export const PALETTE_RGB = {
  canvas: hexToRgb(PALETTE_HEX.canvas),
  text: hexToRgb(PALETTE_HEX.text),
  actionBg: hexToRgb(PALETTE_HEX.actionBg),
  actionFg: hexToRgb(PALETTE_HEX.actionFg),
} as const;

/** The header's nav links, in order (issue #245). */
export const HEADER_NAV = ['Home', 'Boxes', 'Loose clips'] as const;

/** aria-label of the header's gear menu button. */
export const SETTINGS_MENU_LABEL = 'Settings and more';

// ---- The watch page layout (issue #247) ----------------------------------

/** The watch pages (/watch/*) draw their own header, so the app header and wordmark are hidden. */
export function showsAppHeader(pagePath: string): boolean {
  return !(pagePath === '/watch' || pagePath.startsWith('/watch/'));
}

/** At 1440x900 the watch page's player must be at least this wide. */
export const MIN_WATCH_PLAYER_WIDTH_PX = 850;

/** A box as getBoundingClientRect reports it. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when the whole box lies inside a viewport of this size. */
export function fitsInViewport(rect: Rect, viewport: { width: number; height: number }): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.x + rect.width <= viewport.width &&
    rect.y + rect.height <= viewport.height
  );
}

// ---- The watch day panel (issue #248) ------------------------------------

/** The Around this day heading's Event summary for the camp week fixtures. */
export const CAMP_EVENT_SUMMARY_TEXT = 'Fake Camp Week: 2 days · 66 clips · 5 best so far';

/** How many grid rows the thumbnails fill, from each tile's top edge in px. */
export function gridRowCount(tops: readonly number[]): number {
  return new Set(tops.map((top) => Math.round(top))).size;
}
