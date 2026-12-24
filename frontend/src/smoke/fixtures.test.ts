import { describe, expect, it } from 'vitest';
import {
  BOX_ID,
  CAMP_DAY,
  CAMP_DAY_CLIP_COUNT,
  CAMP_EVENT_SUMMARY_TEXT,
  CAMP_THROWN_OUT_BEFORE,
  EVENT_ID,
  MIN_WATCH_PLAYER_WIDTH_PX,
  SMALL_CONTROL_ALLOWLIST,
  VIEWPORTS,
  VIDEO_ID,
  WATCH_DAY,
  PALETTE_HEX,
  PALETTE_RGB,
  CARRY_BOX_NAMES,
  CARRY_DAY,
  carryClips,
  campDayDetail,
  campDaySummary,
  campStrip,
  clips,
  colorAlpha,
  createCarryBackend,
  createEndOfDayBackend,
  dayDetail,
  days,
  END_COUNTS_TEXT,
  END_DAY,
  END_EVENT_SIZE,
  END_NEXT_DAY,
  endClips,
  event,
  eventSummary,
  fitsInViewport,
  gridRowCount,
  hexToRgb,
  isOpaqueColor,
  resolveFixture,
  screenshotName,
  shoebox,
  shoeboxes,
  showsAppHeader,
  strip,
  system,
  undersizedButtons,
  unnamedButtons,
  video,
  wordmarkProblem,
  BOX_FILTER_PATH,
  BOX_GROUP_HEADING,
  BOX_RESOLVE_SUMMARY,
  BEST_COUNT_TEXT,
  BEST_MONTH_HEADING,
  BEST_PATH,
  BEST_RESOLVE_SUMMARY,
  BEST_YEAR,
  HOME_DAY,
  HOME_DAY_MORE,
  HOME_DAY_MORE_NARROW,
  HOME_DAY_SHORT_CLIPS,
  HOME_DAY_SUBTITLE,
  HOME_DAY_VISIBLE_CLIPS,
  HOME_LAYOUT_PX,
  homeDayDetail,
  homeDaySummary,
  type WordmarkStyle,
} from './fixtures';
import {
  HOME_SIDE_PADDING,
  MAX_THUMBNAILS,
  hiddenCount,
  nextDaySubtitle,
  pickNextDay,
  pickThumbnails,
  sortOldestFirst,
} from '../components/home/homeHelpers';
import theme, { palette } from '../theme';
import { summaryText } from '../components/watch/AroundThisDay';
import { dayClips } from '../components/watch/ThisDay';
import type {
  Clip,
  ClipState,
  DayDetail,
  DaysResponse,
  EventSpan,
  EventSummary,
  StripDay,
} from '../api/client';
import { countsLine, nextNewDay, stillEvents, topBox } from '../review/endOfDay';
import { filterClips, formatGroupHeading, groupClips, parseBoxFilter } from '../pages/boxHelpers';

describe('resolveFixture', () => {
  it('answers the routes the pages open, with or without the /api prefix', () => {
    expect(resolveFixture('GET', '/api/days', '?today=2026-12-23')).toBe(days);
    expect(resolveFixture('GET', '/days')).toBe(days);
    expect(resolveFixture('get', `/api/days/${WATCH_DAY}`)).toBe(dayDetail);
    expect(resolveFixture('GET', `/api/shoeboxes/${BOX_ID}`)).toBe(shoebox);
    expect(resolveFixture('GET', `/api/videos/${VIDEO_ID}`)).toBe(video);
    expect(resolveFixture('GET', '/api/system')).toBe(system);
    expect(resolveFixture('GET', `/api/events/${EVENT_ID}/summary`)).toBeDefined();
  });

  it('returns undefined for an unknown route or method', () => {
    expect(resolveFixture('GET', '/api/nope')).toBeUndefined();
    expect(resolveFixture('GET', '/api/days/2001-01-01')).toBeUndefined();
    expect(resolveFixture('DELETE', '/api/days')).toBeUndefined();
  });

  it('filters GET /videos by the page query', () => {
    expect(resolveFixture('GET', '/api/videos', '?box=none')).toEqual([clips.loose]);
    expect(resolveFixture('GET', '/api/videos', 'hidden=true')).toEqual([clips.short]);
    expect(resolveFixture('GET', '/api/videos', 'discarded=true')).toEqual([clips.thrownOut]);
    expect(resolveFixture('GET', '/api/videos', `box=${BOX_ID}&order=oldest`)).toEqual([
      clips.boxed,
    ]);
    expect(resolveFixture('GET', '/api/videos', 'best=true&year=2026')).toEqual([clips.boxed]);
  });

  it('counts Best clips per year for GET /videos/best-count', () => {
    expect(resolveFixture('GET', '/api/videos/best-count', `year=${BEST_YEAR}`)).toEqual({
      year: BEST_YEAR,
      count: 1,
    });
    expect(resolveFixture('GET', '/api/videos/best-count', 'year=1999')).toEqual({
      year: 1999,
      count: 0,
    });
  });

  it('ends paged loads with an empty second page', () => {
    expect(resolveFixture('GET', '/api/videos', `day=${WATCH_DAY}&offset=100`)).toEqual([]);
  });

  it('keeps ids consistent across fixtures', () => {
    expect(days.boxes[0].id).toBe(BOX_ID);
    expect(video.id).toBe(VIDEO_ID);
    // GET /videos/{id} lists the clip's Boxes by name.
    expect(video.shoeboxes).toEqual([days.boxes[0].name]);
    expect(dayDetail.day.events[0].id).toBe(EVENT_ID);
  });
});

describe('createCarryBackend', () => {
  const [first, second] = carryClips;
  const boxIds = shoeboxes.map((b) => b.id);

  it('serves a day of two unreviewed clips in no box', () => {
    const backend = createCarryBackend();
    const detail = backend.resolve('GET', `/api/days/${CARRY_DAY}`) as DayDetail;
    expect(detail.day.date).toBe(CARRY_DAY);
    expect(detail.clips.map((c) => c.file_name)).toEqual(['CLIP_0001.MP4', 'CLIP_0002.MP4']);
    expect(detail.clips.every((c) => c.reviewed_at === null && c.boxes.length === 0)).toBe(true);
    expect(CARRY_BOX_NAMES).toContain('Sample Lake Trip');
    expect(CARRY_BOX_NAMES).toHaveLength(2);
  });

  it('remembers boxes added and removed, and lists them on the next load', () => {
    const backend = createCarryBackend();
    for (const id of boxIds) {
      expect(backend.resolve('PUT', `/api/shoeboxes/${id}/videos/${first.id}`)).toBeNull();
    }
    const listed = backend.resolve('GET', '/api/videos', `day=${CARRY_DAY}&offset=0`) as Clip[];
    expect(listed[0].boxes.map((b) => b.id)).toEqual(boxIds);
    expect(backend.resolve('GET', '/api/videos', `day=${CARRY_DAY}&offset=100`)).toEqual([]);

    backend.resolve('DELETE', `/api/shoeboxes/${boxIds[0]}/videos/${first.id}`);
    expect(backend.clips()[0].boxes.map((b) => b.id)).toEqual([boxIds[1]]);
  });

  it('marks a clip reviewed and applies a saved state', () => {
    const backend = createCarryBackend();
    const reviewed = backend.resolve('POST', `/api/videos/${first.id}/reviewed`) as Clip;
    expect(reviewed.reviewed_at).not.toBeNull();

    const state: ClipState = {
      box_ids: boxIds,
      is_best: true,
      note: 'fake note',
      discarded: false,
      reviewed_at: '2026-12-21T12:00:00Z',
    };
    const saved = backend.resolve('PUT', `/api/videos/${second.id}/state`, '', state) as Clip;
    expect(saved.boxes.map((b) => b.id)).toEqual(boxIds);
    expect(saved.is_best).toBe(true);
    expect(saved.description).toBe('fake note');
    expect(saved.reviewed_at).toBe('2026-12-21T12:00:00Z');
  });

  it('marks Best like the server: reviewed too, and an earlier review time kept', () => {
    const backend = createCarryBackend();
    const best = backend.resolve('PUT', `/api/videos/${first.id}/best`) as Clip;
    expect(best.is_best).toBe(true);
    expect(best.reviewed_at).not.toBeNull();

    backend.resolve('PUT', `/api/videos/${second.id}/state`, '', {
      box_ids: [],
      is_best: false,
      note: null,
      discarded: false,
      reviewed_at: '2026-12-21T09:00:00Z',
    } satisfies ClipState);
    const unbest = backend.resolve('DELETE', `/api/videos/${second.id}/best`) as Clip;
    expect(unbest.is_best).toBe(false);
    expect(unbest.reviewed_at).toBe('2026-12-21T09:00:00Z');
  });

  it('starts fresh per backend and falls back to the shared fixtures', () => {
    const one = createCarryBackend();
    one.resolve('PUT', `/api/shoeboxes/${BOX_ID}/videos/${first.id}`);
    expect(createCarryBackend().clips()[0].boxes).toEqual([]);
    expect(carryClips[0].boxes).toEqual([]);
    expect(one.resolve('GET', '/api/shoeboxes')).toBe(shoeboxes);
    expect(one.resolve('PUT', `/api/shoeboxes/${BOX_ID}/videos/not-a-clip`)).toBeUndefined();
  });
});

describe('createEndOfDayBackend (issue #250)', () => {
  const detailOf = (backend: ReturnType<typeof createEndOfDayBackend>) =>
    backend.resolve('GET', `/api/days/${END_DAY}`) as DayDetail;
  const stripOf = (backend: ReturnType<typeof createEndOfDayBackend>) =>
    (backend.resolve('GET', '/api/days/strip', `around=${END_DAY}&days=60`) as { days: StripDay[] })
      .days;
  const setEvents = (backend: ReturnType<typeof createEndOfDayBackend>, ids: string[]) =>
    backend.resolve('PUT', `/api/days/${END_DAY}/events`, '', { event_ids: ids }) as EventSpan[];

  it('serves a day in no Event with one clip still to watch', () => {
    const detail = detailOf(createEndOfDayBackend());
    expect(detail.day.date).toBe(END_DAY);
    expect(detail.day.events).toEqual([]);
    expect(detail.clips).toHaveLength(3);
    expect(detail.short_clips).toEqual([]);
    expect(detail.thrown_out).toHaveLength(1);
    expect(detail.summary.still_unreviewed).toBe(1);
  });

  it('keeps its counts in step with the clips after the last one is saved', () => {
    const backend = createEndOfDayBackend();
    backend.resolve('PUT', `/api/videos/${endClips[2].id}/state`, '', {
      box_ids: [BOX_ID],
      is_best: false,
      note: null,
      discarded: false,
      reviewed_at: '2026-12-22T12:00:00Z',
    } satisfies ClipState);

    const { day, summary, clips: kept, thrown_out } = detailOf(backend);
    expect(countsLine(summary)).toBe(END_COUNTS_TEXT);
    expect(summary.still_unreviewed).toBe(0);
    expect(summary.reviewed).toBe(kept.length);
    expect(summary.thrown_out).toBe(thrown_out.length);
    expect(summary.boxed.map((b) => b.count)).toEqual([3, 1]);
    expect(topBox(summary.boxed)?.id).toBe(BOX_ID);
    expect(day.clip_count).toBe(kept.length);
    expect(day.best_count).toBe(kept.filter((c) => c.is_best).length);
    expect(day.review_state).toBe('done');
  });

  it('offers the next new day without changing the shared days', () => {
    const backend = createEndOfDayBackend();
    const list = backend.resolve('GET', '/api/days', `today=${END_NEXT_DAY}`) as DaysResponse;
    expect(nextNewDay(list.new, END_DAY)).toBe(END_NEXT_DAY);
    expect(days.new.map((d) => d.date)).toEqual([HOME_DAY, WATCH_DAY]);
  });

  it('adds the day to the earlier Event, and takes it off again', () => {
    const backend = createEndOfDayBackend();
    const summaryOf = () =>
      backend.resolve('GET', `/api/events/${EVENT_ID}/summary`) as EventSummary;
    expect(stillEvents(stripOf(backend), END_DAY, [])).toEqual({
      date: CAMP_DAY,
      events: [{ id: EVENT_ID, name: 'Fake Camp Week' }],
    });
    expect(summaryOf()).toBe(eventSummary);

    const saved = setEvents(backend, [EVENT_ID]);
    expect(saved).toEqual([
      { id: EVENT_ID, name: event.name, first_day: event.first_day, last_day: END_DAY },
    ]);
    const { day, clips: kept } = detailOf(backend);
    expect(day.events.map((e) => e.id)).toEqual([EVENT_ID]);
    expect(kept.every((c) => c.events[0].id === EVENT_ID)).toBe(true);
    expect(stripOf(backend).find((d) => d.is_around)?.events).toEqual(day.events);
    const span = Date.parse(END_DAY) - Date.parse(event.first_day);
    expect(END_EVENT_SIZE.days).toBe(span / 86_400_000 + 1);
    expect(summaryOf().day_count).toBe(END_EVENT_SIZE.days);
    expect(summaryOf().clip_count).toBe(END_EVENT_SIZE.clips);

    expect(setEvents(backend, [])).toEqual([]);
    expect(detailOf(backend).day.events).toEqual([]);
  });

  it('starts fresh per backend and falls back to the shared fixtures', () => {
    const one = createEndOfDayBackend();
    setEvents(one, [EVENT_ID]);
    one.resolve('POST', `/api/videos/${endClips[2].id}/reviewed`);
    expect(detailOf(createEndOfDayBackend()).day.events).toEqual([]);
    expect(endClips[2].reviewed_at).toBeNull();
    expect(one.resolve('GET', '/api/shoeboxes')).toBe(shoeboxes);
    expect(one.resolve('GET', '/api/nope')).toBeUndefined();
  });
});

describe("Home's next day with hidden short clips", () => {
  it('is the large card day and answers its day route', () => {
    expect(pickNextDay(sortOldestFirst(days.new))).toBe(homeDaySummary);
    expect(resolveFixture('GET', `/api/days/${HOME_DAY}`)).toBe(homeDayDetail);
    expect(homeDayDetail.day).toBe(homeDaySummary);
  });

  it('keeps the summary counts in step with the clip lists', () => {
    expect(homeDayDetail.clips).toHaveLength(HOME_DAY_VISIBLE_CLIPS);
    expect(homeDayDetail.short_clips).toHaveLength(HOME_DAY_SHORT_CLIPS);
    expect(homeDayDetail.short_clips.every((c) => c.is_short)).toBe(true);
    expect(homeDaySummary.short_count).toBe(homeDayDetail.short_clips.length);
    expect(homeDaySummary.clip_count).toBe(
      homeDayDetail.clips.length + homeDayDetail.short_clips.length,
    );
    const all = [...homeDayDetail.clips, ...homeDayDetail.short_clips];
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(all.every((c) => c.local_date === HOME_DAY)).toBe(true);
    // More visible clips than thumbnails, so the card shows a "+N".
    expect(HOME_DAY_VISIBLE_CLIPS).toBeGreaterThan(MAX_THUMBNAILS);
  });

  it('matches the subtitle and "+N" texts the smoke case expects', () => {
    expect(nextDaySubtitle(homeDaySummary, days.new)).toBe(HOME_DAY_SUBTITLE);
    const thumbs = pickThumbnails(homeDayDetail.clips);
    expect(`+${thumbs[thumbs.length - 1].more}`).toBe(HOME_DAY_MORE);
    expect(`+${hiddenCount(homeDayDetail.clips.length, 3)}`).toBe(HOME_DAY_MORE_NARROW);
  });
});

describe('undersizedButtons', () => {
  it('passes buttons at or above 44px and reports shorter ones by name', () => {
    expect(
      undersizedButtons(
        [
          { name: 'Save', role: 'button', height: 44 },
          { name: 'Big', role: 'button', height: 48 },
          { name: 'Tiny', role: 'button', height: 11 },
        ],
        [],
      ),
    ).toEqual(['button "Tiny" is 11px high']);
  });

  it('skips allowlisted controls by name or by role', () => {
    const allowlist = [
      { name: 'Restore', reason: 'row action' },
      { role: 'tab', reason: 'tab scale' },
    ];
    expect(
      undersizedButtons(
        [
          { name: 'Restore', role: 'button', height: 24 },
          { name: 'Tags', role: 'tab', height: 40 },
          { name: 'Other', role: 'button', height: 24 },
        ],
        allowlist,
      ),
    ).toEqual(['button "Other" is 24px high']);
  });

  it('ignores an allowlist entry that names neither a control nor a role', () => {
    expect(
      undersizedButtons([{ name: 'X', role: 'button', height: 1 }], [{ reason: 'empty' }]),
    ).toHaveLength(1);
  });

  it('gives an accessible name and a reason for every allowlist entry', () => {
    for (const entry of SMALL_CONTROL_ALLOWLIST) {
      expect(entry.reason.length).toBeGreaterThan(0);
      expect(entry.name?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it('allows only the named /manage tabs, not every small tab', () => {
    expect(undersizedButtons([{ name: 'Tags', role: 'tab', height: 40 }])).toEqual([]);
    expect(undersizedButtons([{ name: 'Other tab', role: 'tab', height: 40 }])).toHaveLength(1);
  });

  it('allows the named NumberInput steppers but not unnamed buttons', () => {
    expect(
      undersizedButtons([
        { name: 'Increase short clip seconds', role: 'button', height: 19 },
        { name: 'Decrease short clip seconds', role: 'button', height: 20 },
      ]),
    ).toEqual([]);
    expect(undersizedButtons([{ name: '', role: 'button', height: 19 }])).toHaveLength(1);
  });
});

describe('unnamedButtons', () => {
  it('reports buttons with an empty or blank name and passes named ones', () => {
    expect(
      unnamedButtons([
        { name: 'Play the box', role: 'button', height: 44 },
        { name: '', role: 'button', height: 44 },
        { name: '   ', role: 'tab', height: 40 },
      ]),
    ).toEqual([
      'button with no accessible name (44px high)',
      'tab with no accessible name (40px high)',
    ]);
  });
});

describe('the filtered Box page fixtures', () => {
  it('opens the fixture event with Best only on', () => {
    const url = new URL(BOX_FILTER_PATH, 'http://localhost');
    expect(url.pathname).toBe(`/boxes/${BOX_ID}`);
    expect(parseBoxFilter(url.searchParams)).toEqual({ event: EVENT_ID, year: null, best: true });
  });

  it('expects the group heading the page builds from the fixture replies', () => {
    const boxClips = resolveFixture('GET', '/api/videos', `box=${BOX_ID}&order=oldest`) as Clip[];
    const spans = resolveFixture('GET', '/api/events') as EventSpan[];
    const filter = parseBoxFilter(new URL(BOX_FILTER_PATH, 'http://localhost').searchParams);
    const groups = groupClips(filterClips(boxClips, filter), spans);
    expect(groups.map(formatGroupHeading)).toEqual([BOX_GROUP_HEADING]);
    expect(groups[0].clips).toEqual([clips.boxed]);
  });
});

describe('colorAlpha and isOpaqueColor', () => {
  it.each([
    ['rgb(255, 255, 255)', 1],
    ['rgba(0, 0, 0, 0)', 0],
    ['rgba(10, 20, 30, 0.5)', 0.5],
    ['rgb(10 20 30 / 40%)', 0.4],
    ['color(srgb 1 1 1)', 1],
    ['transparent', 0],
  ])('reads %s as alpha %s', (color, alpha) => {
    expect(colorAlpha(color)).toBeCloseTo(alpha);
  });

  it('returns NaN for an unreadable value', () => {
    expect(colorAlpha('')).toBeNaN();
    expect(colorAlpha('not a colour')).toBeNaN();
  });

  it('calls only alpha 1 opaque', () => {
    expect(isOpaqueColor('rgb(247, 250, 252)')).toBe(true);
    expect(isOpaqueColor('rgba(0, 0, 0, 0)')).toBe(false);
    expect(isOpaqueColor('rgba(255, 255, 255, 0.99)')).toBe(false);
    expect(isOpaqueColor('')).toBe(false);
  });
});

describe('wordmarkProblem', () => {
  const gradient: WordmarkStyle = {
    backgroundImage: 'linear-gradient(135deg, rgb(1, 2, 3), rgb(4, 5, 6))',
    backgroundClip: 'text',
    webkitBackgroundClip: 'text',
    webkitTextFillColor: 'rgba(0, 0, 0, 0)',
    color: 'rgb(26, 32, 44)',
    width: 120,
    height: 36,
  };

  it('accepts clipped gradient text', () => {
    expect(wordmarkProblem(gradient)).toBeUndefined();
  });

  it('accepts solid text with no gradient', () => {
    expect(
      wordmarkProblem({
        ...gradient,
        backgroundImage: 'none',
        backgroundClip: 'border-box',
        webkitBackgroundClip: 'border-box',
        webkitTextFillColor: 'rgb(26, 32, 44)',
      }),
    ).toBeUndefined();
  });

  it('rejects transparent text whose gradient did not apply (the #243 bug)', () => {
    expect(wordmarkProblem({ ...gradient, backgroundImage: 'none' })).toMatch(/transparent/);
  });

  it('rejects a gradient that is not clipped to the text', () => {
    expect(
      wordmarkProblem({ ...gradient, backgroundClip: 'border-box', webkitBackgroundClip: '' }),
    ).toMatch(/transparent/);
  });

  it('rejects a wordmark with no size', () => {
    expect(wordmarkProblem({ ...gradient, width: 0 })).toMatch(/no size/);
  });
});

describe('screenshotName', () => {
  it('builds a file name from the page path and width', () => {
    expect(screenshotName('/', 1440)).toBe('home-1440.png');
    expect(screenshotName(`/watch/${WATCH_DAY}`, 820)).toBe(`watch-${WATCH_DAY}-820.png`);
    expect(screenshotName('/thrown-out', 1440)).toBe('thrown-out-1440.png');
    expect(screenshotName(`/boxes/${BOX_ID}/`, 820)).toBe(`boxes-${BOX_ID}-820.png`);
  });
});

describe('hexToRgb', () => {
  it('turns a 6-digit hex colour into the computed rgb() form', () => {
    expect(hexToRgb('#1b1c1e')).toBe('rgb(27, 28, 30)');
    expect(hexToRgb('#4FB3A9')).toBe('rgb(79, 179, 169)');
    expect(hexToRgb('e6e6e6')).toBe('rgb(230, 230, 230)');
  });

  it('throws on anything else', () => {
    expect(() => hexToRgb('#fff')).toThrow(/hex/);
    expect(() => hexToRgb('teal')).toThrow(/hex/);
  });
});

describe('PALETTE_HEX and PALETTE_RGB', () => {
  it('match the owner palette in theme.ts', () => {
    expect(PALETTE_HEX.canvas).toBe(palette['bg.canvas']);
    expect(PALETTE_HEX.text).toBe(palette['text.primary']);
    expect(PALETTE_HEX.actionBg).toBe(palette['action.bg']);
    expect(PALETTE_HEX.actionFg).toBe(palette['action.fg']);
  });

  it('hold the rgb() values the smoke suite reads', () => {
    expect(PALETTE_RGB).toEqual({
      canvas: 'rgb(27, 28, 30)',
      text: 'rgb(230, 230, 230)',
      actionBg: 'rgb(79, 179, 169)',
      actionFg: 'rgb(14, 26, 25)',
    });
  });
});

describe('watch page fixtures (issue #247)', () => {
  it('gives the watch day fake event and file names', () => {
    expect(dayDetail.day.date).toBe(WATCH_DAY);
    expect(dayDetail.day.events[0].name).toBe('Fake Camp Week');
    expect(dayDetail.clips[0].file_name).toBe('CLIP_0001.MP4');
  });
});

describe('camp day fixtures (issue #248)', () => {
  const all = dayClips(campDayDetail.clips, campDayDetail.thrown_out);

  it('serves a 62-clip day inside Fake Camp Week', () => {
    expect(resolveFixture('GET', `/api/days/${CAMP_DAY}`)).toBe(campDayDetail);
    expect(all).toHaveLength(CAMP_DAY_CLIP_COUNT);
    expect(CAMP_DAY_CLIP_COUNT).toBe(62);
    expect(campDayDetail.day.events[0].name).toBe('Fake Camp Week');
    expect(CAMP_DAY >= event.first_day && CAMP_DAY <= event.last_day).toBe(true);
    expect(all.every((c) => c.local_date === CAMP_DAY)).toBe(true);
  });

  it('gives every clip a unique id, file name and valid time', () => {
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.file_name)).size).toBe(all.length);
    for (const c of all) expect(c.time_of_day).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
  });

  it('has best, thrown-out and thrown-out-before-visit clips', () => {
    expect(campDayDetail.clips.filter((c) => c.is_best).length).toBeGreaterThan(0);
    expect(campDayDetail.clips.filter((c) => c.discarded_at).length).toBeGreaterThan(0);
    expect(campDayDetail.thrown_out).toHaveLength(CAMP_THROWN_OUT_BEFORE);
    expect(campDayDetail.thrown_out.every((c) => c.discarded_at !== null)).toBe(true);
    expect(campDaySummary.best_count).toBe(4);
  });

  it('answers the strip around the camp day with 14 days', () => {
    expect(resolveFixture('GET', '/api/days/strip', `around=${CAMP_DAY}&days=14`)).toBe(campStrip);
    expect(resolveFixture('GET', '/api/days/strip', `around=${WATCH_DAY}`)).toBe(strip);
    expect(campStrip.days).toHaveLength(14);
    expect(campStrip.days.filter((d) => d.is_around).map((d) => d.date)).toEqual([CAMP_DAY]);
    const camp = campStrip.days.find((d) => d.date === CAMP_DAY);
    expect(camp?.clip_count).toBe(CAMP_DAY_CLIP_COUNT);
  });

  it('sums the event summary over both days', () => {
    expect(resolveFixture('GET', `/api/events/${EVENT_ID}/summary`)).toBe(eventSummary);
    expect(eventSummary.days_with_clips).toBe(2);
    expect(eventSummary.clip_count).toBe(66);
    expect(eventSummary.best_count).toBe(5);
    expect(summaryText(eventSummary)).toBe(CAMP_EVENT_SUMMARY_TEXT);
  });
});

describe('gridRowCount', () => {
  it('counts distinct rounded top edges', () => {
    expect(gridRowCount([])).toBe(0);
    expect(gridRowCount([10, 10.2, 9.8])).toBe(1);
    expect(gridRowCount([10, 10, 60, 60, 110])).toBe(3);
  });
});

describe('showsAppHeader', () => {
  it('hides the app header on /watch and /watch/*', () => {
    expect(showsAppHeader('/watch')).toBe(false);
    expect(showsAppHeader(`/watch/${WATCH_DAY}`)).toBe(false);
  });

  it('shows it everywhere else', () => {
    expect(showsAppHeader('/')).toBe(true);
    expect(showsAppHeader('/boxes')).toBe(true);
    expect(showsAppHeader('/watchlist')).toBe(true);
  });
});

describe('fitsInViewport', () => {
  const viewport = VIEWPORTS.desktop;

  it('accepts a box fully inside', () => {
    expect(fitsInViewport({ x: 1000, y: 700, width: 300, height: 56 }, viewport)).toBe(true);
    expect(fitsInViewport({ x: 0, y: 0, width: 1440, height: 900 }, viewport)).toBe(true);
  });

  it('rejects a box past any edge or with no size', () => {
    expect(fitsInViewport({ x: 1000, y: 870, width: 300, height: 56 }, viewport)).toBe(false);
    expect(fitsInViewport({ x: 1200, y: 100, width: 300, height: 56 }, viewport)).toBe(false);
    expect(fitsInViewport({ x: -1, y: 100, width: 300, height: 56 }, viewport)).toBe(false);
    expect(fitsInViewport({ x: 10, y: -5, width: 300, height: 56 }, viewport)).toBe(false);
    expect(fitsInViewport({ x: 10, y: 10, width: 0, height: 56 }, viewport)).toBe(false);
  });

  it('uses an 850px player floor', () => {
    expect(MIN_WATCH_PLAYER_WIDTH_PX).toBe(850);
  });
});

describe('Best of year and Send to Resolve fixtures (issue #252)', () => {
  it('answers the Best of year list with the one Best clip, in December', () => {
    const list = resolveFixture(
      'GET',
      '/api/videos',
      `best=true&year=${BEST_YEAR}&limit=100&offset=0`,
    ) as Clip[];
    expect(list.map((c) => c.id)).toEqual([clips.boxed.id]);
    expect(list[0].local_date.slice(0, 7)).toBe(`${BEST_YEAR}-12`);
    expect(BEST_MONTH_HEADING).toBe('December');
    expect(BEST_PATH).toBe(`/best/${BEST_YEAR}`);
  });

  it('builds the summary lines from the box, event and clip count', () => {
    expect(BEST_RESOLVE_SUMMARY).toBe(`Best of ${BEST_YEAR} · 1 clip`);
    expect(BEST_COUNT_TEXT).toBe('1 clip, from every box');
    expect(BOX_RESOLVE_SUMMARY).toBe(`${shoebox.name} · ${event.name} · 1 clip`);
  });
});

describe('Home layout constants (issue #275)', () => {
  const px = (rem: string) => `${parseFloat(rem) * 16}px`;
  const lg = parseFloat(theme.breakpoints.lg);

  it('uses a phone viewport below lg and a desktop viewport at lg or wider', () => {
    expect(VIEWPORTS.phone.width).toBe(390);
    expect(VIEWPORTS.phone.width).toBeLessThan(lg);
    expect(VIEWPORTS.desktop.width).toBeGreaterThanOrEqual(lg);
  });

  it('matches the side padding tokens Home uses', () => {
    expect(px(theme.space[HOME_SIDE_PADDING.base])).toBe(HOME_LAYOUT_PX.sidePhone);
    expect(px(theme.space[HOME_SIDE_PADDING.lg])).toBe(HOME_LAYOUT_PX.sideWide);
  });

  it('keeps the 40px top and the 44px gap between sections', () => {
    expect(HOME_LAYOUT_PX.top).toBe('40px');
    expect(HOME_LAYOUT_PX.sectionGap).toBe(44);
  });
});
