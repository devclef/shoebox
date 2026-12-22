import { describe, expect, it } from 'vitest';
import { Clip } from '../api/client';
import { formatDuration, groupByDayOldest } from './boxHelpers';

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
