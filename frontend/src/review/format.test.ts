import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDay, formatDuration, localToday } from './format';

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
