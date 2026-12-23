// Fake API replies for the browser smoke test (issue #242). Every body is
// typed with the client's exported types, so a change to the API contract
// breaks `tsc --noEmit` here instead of failing silently in the browser.
// All data is made up.

import type {
  Clip,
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

export const days = {
  today: TODAY,
  window_days: 14,
  new: [daySummary],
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
  shoeboxes: [BOX_ID],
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

export const event = {
  ...eventRef,
  first_day: '2026-12-18',
  last_day: '2026-12-20',
  clip_count: 4,
} satisfies EventSpan;

export const events = [event] satisfies EventSpan[];

export const eventSummary = {
  event,
  day_count: 3,
  days_with_clips: 1,
  clip_count: 4,
  unreviewed_count: 2,
  best_count: 1,
  thrown_out_count: 1,
  total_duration_ms: 38_000,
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
  'GET /days/strip': () => strip,
  [`GET /days/${WATCH_DAY}`]: () => dayDetail,
  'GET /shoeboxes': () => shoeboxes,
  'GET /shoeboxes/usage': () => shoeboxUsage,
  [`GET /shoeboxes/${BOX_ID}`]: () => shoebox,
  [`GET /shoeboxes/${BOX_ID}/videos`]: () => [VIDEO_ID],
  'GET /videos': listClips,
  'POST /videos/search': () => searchResults,
  'GET /videos/best-years': () => bestYears,
  'GET /videos/missing': () => missingVideos,
  [`GET /videos/${VIDEO_ID}`]: () => video,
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
