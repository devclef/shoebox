import { describe, expect, it } from 'vitest';
import {
  BOX_ID,
  EVENT_ID,
  VIDEO_ID,
  WATCH_DAY,
  clips,
  dayDetail,
  days,
  resolveFixture,
  shoebox,
  system,
  video,
} from './fixtures';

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

  it('ends paged loads with an empty second page', () => {
    expect(resolveFixture('GET', '/api/videos', `day=${WATCH_DAY}&offset=100`)).toEqual([]);
  });

  it('keeps ids consistent across fixtures', () => {
    expect(days.boxes[0].id).toBe(BOX_ID);
    expect(video.id).toBe(VIDEO_ID);
    expect(video.shoeboxes).toContain(BOX_ID);
    expect(dayDetail.day.events[0].id).toBe(EVENT_ID);
  });
});
