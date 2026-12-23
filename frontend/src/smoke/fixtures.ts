// Fake API replies for the browser smoke test (issue #242). Every body is
// typed with the client's exported types, so a change to the API contract
// breaks `tsc --noEmit` here instead of failing silently in the browser.
// All data is made up.

import type {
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

/** Answers API calls like resolveFixture, and remembers the carry day's saves. */
export interface CarryBackend {
  resolve(method: string, pathname: string, search?: string, body?: unknown): unknown;
  /** The carry day's clips as saved so far. */
  clips(): Clip[];
}

/** A fresh backend per test, so no test sees another test's saves. */
export function createCarryBackend(): CarryBackend {
  let saved: Clip[] = carryClips.map((c) => ({ ...c, boxes: [...c.boxes] }));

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
  const detail = (): DayDetail => ({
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
  });

  return {
    clips: () => saved,
    resolve(method, pathname, search = '', body) {
      const path = pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/';
      const verb = method.toUpperCase();
      const query = new URLSearchParams(search);

      if (verb === 'GET' && path === `/days/${CARRY_DAY}`) return detail();
      if (verb === 'GET' && path === '/videos' && query.get('day') === CARRY_DAY) {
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
