import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatBoxCounts,
  clipDayLabel,
  formatDay,
  formatDuration,
  formatLongDay,
  localToday,
} from './format';

describe('formatDuration', () => {
  it('formats hours and minutes', () => {
    expect(formatDuration(3900)).toBe('1h 05m');
  });
  it('formats minutes and seconds', () => {
    expect(formatDuration(252)).toBe('4m 12s');
  });
  it('handles zero and bad input', () => {
    expect(formatDuration(0)).toBe('0m 00s');
    expect(formatDuration(-5)).toBe('0m 00s');
  });
});

describe('formatDay', () => {
  it('does not shift the day', () => {
    expect(formatDay('2026-03-01')).toContain('1');
    expect(formatDay('2026-03-01')).toContain('2026');
  });
  it('returns bad input unchanged', () => {
    expect(formatDay('nope')).toBe('nope');
  });
});

describe('localToday', () => {
  afterEach(() => vi.useRealTimers());
  it('uses local date parts', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 5, 23, 59));
    expect(localToday()).toBe('2026-01-05');
  });
});

describe('formatLongDay', () => {
  const now = new Date(2026, 11, 23, 12, 0);

  it('leaves out the year in the current year', () => {
    expect(formatLongDay('2026-12-19', now)).toBe('Saturday 19 December');
  });
  it('adds the year for another year', () => {
    expect(formatLongDay('2025-12-20', now)).toBe('Saturday 20 December 2025');
  });
  it('parses as a local date with no off-by-one day', () => {
    expect(formatLongDay('2026-01-01', now)).toBe('Thursday 1 January');
    expect(formatLongDay('2026-03-01', now)).toBe('Sunday 1 March');
  });
  it('returns bad input unchanged', () => {
    expect(formatLongDay('nope', now)).toBe('nope');
  });
});

describe('clipDayLabel', () => {
  const now = new Date(2026, 11, 23, 12, 0);

  it('writes out the local day first', () => {
    const clip = { local_date: '2026-12-19', created_date: '2026-12-20T01:00:00Z' };
    expect(clipDayLabel(clip, now)).toBe('Saturday 19 December');
  });
  it('falls back to the created date', () => {
    expect(clipDayLabel({ created_date: '2025-12-20T09:00:00Z' }, now)).toBe(
      'Saturday 20 December 2025',
    );
  });
  it('says the date is unknown without a usable date', () => {
    expect(clipDayLabel({}, now)).toBe('Unknown date');
    expect(clipDayLabel({ created_date: 'nope' }, now)).toBe('Unknown date');
  });
});

describe('formatBoxCounts', () => {
  it('shows clips and best', () => {
    expect(formatBoxCounts(38, 6)).toBe('38 clips · 6 best');
  });
  it('drops the best part when best is 0', () => {
    expect(formatBoxCounts(1, 0)).toBe('1 clip');
    expect(formatBoxCounts(5, 0)).toBe('5 clips');
  });
  it('uses the singular clip', () => {
    expect(formatBoxCounts(1, 1)).toBe('1 clip · 1 best');
  });
  it('says no clips yet for 0 clips', () => {
    expect(formatBoxCounts(0, 0)).toBe('no clips yet');
  });
});
