import { describe, expect, it } from 'vitest';
import { Clip, EventSpan } from '../api/client';
import {
  EVERYTHING,
  buildShowOptions,
  exportFilterFor,
  filterClips,
  formatCardDate,
  formatClipCount,
  formatDayRange,
  formatDuration,
  formatGroupHeading,
  groupByDayOldest,
  groupClips,
  parseBoxFilter,
  serializeBoxFilter,
  showOptionKey,
} from './boxHelpers';

const makeClip = (id: string, localDate: string, fileName = `CLIP_${id}.MP4`): Clip => ({
  id,
  file_path: `/videos/${fileName}`,
  file_name: fileName,
  missing: false,
  created_at: '2026-07-04T10:00:00Z',
  updated_at: '2026-07-04T10:00:00Z',
  local_date: localDate,
  time_of_day: 'morning',
  is_best: false,
  reviewed_at: null,
  discarded_at: null,
  hidden_override: false,
  is_short: false,
  boxes: [],
  events: [],
});

describe('groupByDayOldest', () => {
  it('returns an empty list for no clips', () => {
    expect(groupByDayOldest([])).toEqual([]);
  });

  it('groups clips by local_date, sorted ascending', () => {
    const clips = [
      makeClip('a', '2026-07-05'),
      makeClip('b', '2026-07-04'),
      makeClip('c', '2026-07-06'),
    ];
    const groups = groupByDayOldest(clips);
    expect(groups.map((g) => g.day)).toEqual(['2026-07-04', '2026-07-05', '2026-07-06']);
  });

  it('keeps the API order of clips within each day', () => {
    const clips = [
      makeClip('a', '2026-07-05'),
      makeClip('b', '2026-07-04'),
      makeClip('c', '2026-07-05'),
      makeClip('d', '2026-07-04'),
    ];
    const groups = groupByDayOldest(clips);
    expect(groups).toEqual([
      { day: '2026-07-04', clips: [clips[1], clips[3]] },
      { day: '2026-07-05', clips: [clips[0], clips[2]] },
    ]);
  });
});

describe('formatDuration', () => {
  it('returns an empty string for missing or invalid input', () => {
    expect(formatDuration(undefined)).toBe('');
    expect(formatDuration(Number.NaN)).toBe('');
  });

  it('formats milliseconds as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(5000)).toBe('0:05');
    expect(formatDuration(65000)).toBe('1:05');
    expect(formatDuration(600000)).toBe('10:00');
  });

  it('floors partial seconds', () => {
    expect(formatDuration(1999)).toBe('0:01');
    expect(formatDuration(59999)).toBe('0:59');
  });
});

const LAKE = { id: 'ev-lake', name: 'Sample Lake Trip' };
const BIRTHDAY = { id: 'ev-bday', name: 'Test Birthday' };
const CAMP = { id: 'ev-camp', name: 'Fake Camp Week' };

const spans: EventSpan[] = [
  { ...LAKE, first_day: '2026-07-01', last_day: '2026-07-10' },
  { ...BIRTHDAY, first_day: '2026-07-04', last_day: '2026-07-04' },
  { ...CAMP, first_day: '2026-12-17', last_day: '2026-12-20' },
];

const clipWith = (
  id: string,
  localDate: string,
  extra: Partial<Clip> = {},
): Clip => ({ ...makeClip(id, localDate), ...extra });

describe('parseBoxFilter and serializeBoxFilter', () => {
  it('defaults to Everything', () => {
    expect(parseBoxFilter(new URLSearchParams(''))).toEqual(EVERYTHING);
    expect(serializeBoxFilter(EVERYTHING).toString()).toBe('');
  });

  it('round trips event, year and best', () => {
    for (const text of ['event=ev-camp', 'year=2026', 'best=1', 'event=ev-lake&best=1', 'year=2025&best=1']) {
      const filter = parseBoxFilter(new URLSearchParams(text));
      expect(serializeBoxFilter(filter).toString()).toBe(text);
      expect(parseBoxFilter(serializeBoxFilter(filter))).toEqual(filter);
    }
  });

  it('keeps only the event when both event and year are given', () => {
    expect(parseBoxFilter(new URLSearchParams('event=ev-camp&year=2026'))).toEqual({
      event: 'ev-camp',
      year: null,
      best: false,
    });
  });

  it('ignores a bad year and a best value other than 1', () => {
    expect(parseBoxFilter(new URLSearchParams('year=26&best=yes'))).toEqual(EVERYTHING);
  });
});

describe('buildShowOptions', () => {
  it('lists Everything, events newest first, then years newest first', () => {
    const clips = [
      clipWith('0001', '2025-03-02'),
      clipWith('0002', '2026-07-04', { events: [LAKE, BIRTHDAY] }),
      clipWith('0003', '2026-12-18', { events: [CAMP] }),
    ];
    expect(buildShowOptions(clips, spans).map((o) => o.label)).toEqual([
      'Everything',
      'Fake Camp Week',
      'Test Birthday',
      'Sample Lake Trip',
      'All of 2026',
      'All of 2025',
    ]);
    expect(showOptionKey({ event: null, year: 2025, best: false })).toBe('year:2025');
  });
});

describe('filterClips', () => {
  const clips = [
    clipWith('0001', '2025-12-30', { is_best: true }),
    clipWith('0002', '2026-01-02', { is_best: true }),
    clipWith('0003', '2026-01-03'),
    clipWith('0004', '2026-12-18', { events: [CAMP] }),
  ];

  it('filters by year and best together', () => {
    const shown = filterClips(clips, { event: null, year: 2026, best: true });
    expect(shown.map((c) => c.id)).toEqual(['0002']);
  });

  it('filters by event', () => {
    const shown = filterClips(clips, { event: CAMP.id, year: null, best: false });
    expect(shown.map((c) => c.id)).toEqual(['0004']);
  });

  it('keeps every clip for Everything', () => {
    expect(filterClips(clips, EVERYTHING)).toHaveLength(4);
  });
});

describe('groupClips', () => {
  it('groups clips with no event by month, newest first', () => {
    const clips = [
      clipWith('0001', '2026-10-05'),
      clipWith('0002', '2026-11-20'),
      clipWith('0003', '2026-11-02'),
    ];
    const groups = groupClips(clips);
    expect(groups.map(formatGroupHeading)).toEqual(['November 2026 · 2 clips', 'October 2026 · 1 clip']);
  });

  it('puts a clip in two events once, under the event that started last', () => {
    const shared = clipWith('0001', '2026-07-04', { events: [LAKE, BIRTHDAY] });
    const lakeOnly = clipWith('0002', '2026-07-02', { events: [LAKE] });
    const groups = groupClips([shared, lakeOnly], spans);
    expect(groups.map((g) => [g.key, g.clips.map((c) => c.id)])).toEqual([
      ['event:ev-bday', ['0001']],
      ['event:ev-lake', ['0002']],
    ]);
  });

  it('mixes event and month groups newest first', () => {
    const groups = groupClips(
      [
        clipWith('0001', '2026-11-03'),
        clipWith('0002', '2026-12-18', { events: [CAMP] }),
        clipWith('0003', '2026-07-03', { events: [LAKE] }),
      ],
      spans,
    );
    expect(groups.map((g) => g.key)).toEqual(['event:ev-camp', 'month:2026-11', 'event:ev-lake']);
  });

  it('falls back to clip dates when the event span is not known', () => {
    const groups = groupClips([
      clipWith('0001', '2026-12-19', { events: [CAMP] }),
      clipWith('0002', '2026-12-17', { events: [CAMP] }),
    ]);
    expect(formatGroupHeading(groups[0])).toBe('Fake Camp Week · 17 to 19 December · 2 clips');
  });

  it('sorts each group best first, then by date', () => {
    const clips = [
      clipWith('0001', '2026-12-20', { events: [CAMP] }),
      clipWith('0002', '2026-12-19', { events: [CAMP], is_best: true }),
      clipWith('0003', '2026-12-17', { events: [CAMP] }),
      clipWith('0004', '2026-12-18', { events: [CAMP], is_best: true }),
    ];
    const [group] = groupClips(clips, spans);
    expect(group.clips.map((c) => c.id)).toEqual(['0004', '0002', '0003', '0001']);
    expect(formatGroupHeading(group)).toBe('Fake Camp Week · 17 to 20 December · 4 clips');
  });
});

describe('text helpers', () => {
  it('formats the card date', () => {
    expect(formatCardDate('2026-12-19')).toBe('19 Dec');
    expect(formatCardDate('2026-01-05')).toBe('5 Jan');
  });

  it('formats day ranges across months and years', () => {
    expect(formatDayRange('2026-11-30', '2026-12-02')).toBe('30 November to 2 December');
    expect(formatDayRange('2026-12-30', '2027-01-02')).toBe('30 December 2026 to 2 January');
    expect(formatDayRange('2026-07-04', '2026-07-04')).toBe('4 July');
  });

  it('formats the header count', () => {
    const clips = [
      clipWith('0001', '2026-12-17', { is_best: true }),
      clipWith('0002', '2026-12-18'),
    ];
    expect(formatClipCount(clips)).toBe('2 clips · 1 marked best');
    expect(formatClipCount([clips[1]])).toBe('1 clip · 0 marked best');
  });
});

describe('exportFilterFor', () => {
  it('maps the filter to the export filter', () => {
    expect(exportFilterFor('box-1', EVERYTHING)).toEqual({ box: 'box-1' });
    expect(exportFilterFor('box-1', { event: CAMP.id, year: null, best: true })).toEqual({
      box: 'box-1',
      event: CAMP.id,
    });
    expect(exportFilterFor('box-1', { event: null, year: 2026, best: false })).toEqual({
      box: 'box-1',
      year: 2026,
    });
  });
});
