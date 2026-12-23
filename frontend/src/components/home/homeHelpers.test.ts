import { describe, expect, it } from 'vitest';
import type { Clip, DaySummary } from '../../api/client';
import {
  hiddenCount,
  nextDaySubtitle,
  olderPileSummary,
  pickNextDay,
  pickThumbnails,
  shortClipLine,
  sortOldestFirst,
  watchLabel,
} from './homeHelpers';

const makeDay = (date: string, over: Partial<DaySummary> = {}): DaySummary => ({
  date,
  clip_count: 26,
  unreviewed_count: 26,
  reviewed_count: 0,
  best_count: 0,
  short_count: 0,
  thrown_out_count: 0,
  total_duration_ms: 600_000,
  events: [],
  has_note: false,
  review_state: 'not_started',
  ...over,
});

const makeClip = (n: number): Clip => {
  const name = `CLIP_${String(n).padStart(4, '0')}.MP4`;
  return {
    id: `clip-${n}`,
    file_path: `/videos/${name}`,
    file_name: name,
    missing: false,
    created_at: '2026-07-04T10:00:00Z',
    updated_at: '2026-07-04T10:00:00Z',
    local_date: '2026-07-04',
    time_of_day: 'morning',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    boxes: [],
    events: [],
  };
};

const clips = (count: number): Clip[] => Array.from({ length: count }, (_, i) => makeClip(i + 1));

describe('sortOldestFirst', () => {
  it('puts the oldest day first and leaves the input alone', () => {
    const days = [makeDay('2026-07-06'), makeDay('2026-07-04'), makeDay('2026-07-05')];
    expect(sortOldestFirst(days).map((d) => d.date)).toEqual([
      '2026-07-04',
      '2026-07-05',
      '2026-07-06',
    ]);
    expect(days[0].date).toBe('2026-07-06');
  });
});

describe('pickNextDay', () => {
  it('picks the oldest day', () => {
    const days = [makeDay('2026-07-06'), makeDay('2026-07-04')];
    expect(pickNextDay(days)?.date).toBe('2026-07-04');
  });

  it('skips a finished day', () => {
    const done = makeDay('2026-07-04', {
      unreviewed_count: 0,
      reviewed_count: 26,
      review_state: 'done',
    });
    expect(pickNextDay([makeDay('2026-07-05'), done])?.date).toBe('2026-07-05');
  });

  it('returns null with no new days', () => {
    expect(pickNextDay([])).toBeNull();
  });
});

describe('nextDaySubtitle', () => {
  it('says which of the new days it is', () => {
    const days = ['2026-07-04', '2026-07-05', '2026-07-06', '2026-07-07'].map((d) => makeDay(d));
    expect(nextDaySubtitle(days[0], days)).toBe(
      '26 clips · the first of 4 new days, oldest first'
    );
  });

  it('is just the clip count with one new day', () => {
    const day = makeDay('2026-07-04');
    expect(nextDaySubtitle(day, [day])).toBe('26 clips');
  });

  it('adds event names and progress', () => {
    const day = makeDay('2026-07-04', {
      reviewed_count: 3,
      unreviewed_count: 23,
      review_state: 'in_progress',
      events: [{ id: 'e1', name: 'Fake Camp Week' }],
    });
    expect(nextDaySubtitle(day, [day, makeDay('2026-07-05')])).toBe(
      '26 clips · Fake Camp Week · the first of 2 new days, oldest first · 3 of 26 done'
    );
  });

  it('uses one clip for a single clip', () => {
    const day = makeDay('2026-07-04', { clip_count: 1, unreviewed_count: 1 });
    expect(nextDaySubtitle(day, [day])).toBe('1 clip');
  });

  it('counts only visible clips and says how many short clips are hidden', () => {
    const day = makeDay('2026-07-04', { short_count: 3 });
    expect(nextDaySubtitle(day, [day])).toBe('23 clips · 3 short clips hidden');
  });

  it('uses one short clip for a single hidden short clip', () => {
    const day = makeDay('2026-07-04', { short_count: 1 });
    expect(nextDaySubtitle(day, [day])).toBe('25 clips · 1 short clip hidden');
  });

  it('puts the hidden part before events and keeps progress on every clip', () => {
    const day = makeDay('2026-07-04', {
      short_count: 3,
      reviewed_count: 5,
      unreviewed_count: 21,
      review_state: 'in_progress',
      events: [{ id: 'e1', name: 'Fake Camp Week' }],
    });
    expect(nextDaySubtitle(day, [day])).toBe(
      '23 clips · 3 short clips hidden · Fake Camp Week · 5 of 26 done'
    );
  });

  it('has no hidden part when the day has no short clips', () => {
    const day = makeDay('2026-07-04', { short_count: 0 });
    const subtitle = nextDaySubtitle(day, [day]);
    expect(subtitle).toBe('26 clips');
    expect(subtitle).not.toContain('hidden');
  });

  it('never counts below zero visible clips', () => {
    const day = makeDay('2026-07-04', { clip_count: 2, unreviewed_count: 2, short_count: 5 });
    expect(nextDaySubtitle(day, [day])).toBe('0 clips · 5 short clips hidden');
  });
});

describe('watchLabel', () => {
  it('says Start watching before any clip is done', () => {
    expect(watchLabel(makeDay('2026-07-04'))).toBe('Start watching');
  });

  it('says Keep watching once started', () => {
    expect(watchLabel(makeDay('2026-07-04', { reviewed_count: 3, unreviewed_count: 23 }))).toBe(
      'Keep watching'
    );
  });
});

describe('pickThumbnails', () => {
  it('shows all clips when there are six or fewer', () => {
    const thumbs = pickThumbnails(clips(6));
    expect(thumbs).toHaveLength(6);
    expect(thumbs.every((t) => t.more === undefined)).toBe(true);
  });

  it('puts +20 on the sixth thumbnail with 26 clips', () => {
    const thumbs = pickThumbnails(clips(26));
    expect(thumbs).toHaveLength(6);
    expect(thumbs[5].more).toBe(20);
    expect(thumbs[5].clip.file_name).toBe('CLIP_0006.MP4');
    expect(thumbs.slice(0, 5).every((t) => t.more === undefined)).toBe(true);
  });

  it('returns nothing for no clips', () => {
    expect(pickThumbnails([])).toEqual([]);
  });
});

describe('hiddenCount', () => {
  it('counts the clips past the third on a narrow screen', () => {
    expect(hiddenCount(26, 3)).toBe(23);
    expect(hiddenCount(4, 3)).toBe(1);
  });

  it('is undefined when every clip is shown', () => {
    expect(hiddenCount(3, 3)).toBeUndefined();
    expect(hiddenCount(0, 3)).toBeUndefined();
  });

  it('counts only visible clips on a day with short clips, like the subtitle', () => {
    const day = makeDay('2026-07-04', { short_count: 3 });
    const visible = day.clip_count - day.short_count;
    expect(hiddenCount(visible, 3)).toBe(20);
    expect(nextDaySubtitle(day, [day])).toBe(`${visible} clips · 3 short clips hidden`);
  });

  it('is undefined when only short clips go past the thumbnails', () => {
    const day = makeDay('2026-07-04', { clip_count: 5, unreviewed_count: 5, short_count: 2 });
    expect(hiddenCount(day.clip_count - day.short_count, 3)).toBeUndefined();
  });
});

describe('olderPileSummary', () => {
  it('counts clips and days', () => {
    expect(olderPileSummary({ day_count: 2, clip_count: 41, days: [] })).toBe(
      '41 clips on 2 days. Go through a day whenever you feel like it.'
    );
  });

  it('uses singular words for one', () => {
    expect(olderPileSummary({ day_count: 1, clip_count: 1, days: [] })).toBe(
      '1 clip on 1 day. Go through a day whenever you feel like it.'
    );
  });

  it('is null for an empty older pile', () => {
    expect(olderPileSummary({ day_count: 0, clip_count: 0, days: [] })).toBeNull();
  });
});

describe('shortClipLine', () => {
  it('names the limit', () => {
    expect(shortClipLine(3)).toBe('Hiding clips shorter than 3 seconds · change');
  });

  it('says nothing is hidden at 0', () => {
    expect(shortClipLine(0)).toBe('Not hiding short clips · change');
  });
});
