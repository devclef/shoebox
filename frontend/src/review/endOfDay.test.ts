import { describe, expect, it } from 'vitest';
import type { Clip, CountedRef, DaySummary, NamedRef, StripDay } from '../api/client';
import {
  countsLine,
  eventSizeLine,
  firstLine,
  keepers,
  nextNewDay,
  stillEvents,
  topBox,
} from './endOfDay';

const TODAY = '2026-12-19';
const camp: NamedRef = { id: 'event-camp', name: 'Fake Camp Week' };
const birthday: NamedRef = { id: 'event-birthday', name: 'Test Birthday' };

describe('nextNewDay', () => {
  const days = (...list: [string, number][]) =>
    list.map(([date, unreviewed_count]) => ({ date, unreviewed_count }) as DaySummary);

  it.each<[string, [string, number][], string | null]>([
    ['no days', [], null],
    ['only the current day', [[TODAY, 3]], null],
    ['the first later day, from unsorted input', [['2026-12-22', 1], ['2026-12-17', 1], ['2026-12-20', 1], [TODAY, 1]], '2026-12-20'],
    ['the earliest other day when today is the last', [[TODAY, 1], ['2026-12-18', 1], ['2026-12-16', 1]], '2026-12-16'],
    ['a later day past one with nothing unreviewed', [['2026-12-20', 0], ['2026-12-21', 2]], '2026-12-21'],
    ['no day with anything unreviewed', [['2026-12-18', 0], ['2026-12-20', 0]], null],
  ])('handles %s', (_name, list, expected) => {
    const input = days(...list);
    const before = structuredClone(input);
    expect(nextNewDay(input, TODAY)).toBe(expected);
    expect(input).toEqual(before);
  });
});

describe('stillEvents', () => {
  const strip = (date: string, clip_count: number, events: NamedRef[] = []) =>
    ({ date, clip_count, events }) as StripDay;

  it.each<[string, StripDay[], NamedRef[], ReturnType<typeof stillEvents>]>([
    ['an empty strip', [], [], null],
    ['no earlier day with clips', [strip('2026-12-18', 0, [camp]), strip(TODAY, 2, [camp]), strip('2026-12-20', 2, [camp])], [], null],
    ['the last earlier day with clips, from unsorted input', [strip('2026-12-17', 4, [camp]), strip('2026-12-18', 0), strip('2026-12-15', 2, [birthday])], [], { date: '2026-12-17', events: [camp] }],
    ['an earlier day with several events', [strip('2026-12-18', 4, [camp, birthday])], [], { date: '2026-12-18', events: [camp, birthday] }],
    ['a day that already has one of the events', [strip('2026-12-18', 4, [camp, birthday])], [camp], { date: '2026-12-18', events: [birthday] }],
    ['a day that already has the event', [strip('2026-12-18', 4, [camp])], [camp], null],
    ['a last day without events, with no look further back', [strip('2026-12-17', 4, [camp]), strip('2026-12-18', 1)], [], null],
  ])('handles %s', (_name, days, current, expected) => {
    expect(stillEvents(days, TODAY, current)).toEqual(expected);
  });
});

describe('countsLine', () => {
  it.each([
    [16, 4, 2, '18 clips watched · 16 kept, 4 of them marked best · 2 thrown out'],
    [2, 1, 0, '2 clips watched · 2 kept, 1 of them marked best'],
    [3, 0, 1, '4 clips watched · 3 kept · 1 thrown out'],
    [1, 1, 0, '1 clip watched · 1 kept, marked best'],
    [1, 0, 0, '1 clip watched · 1 kept'],
    [0, 0, 1, '1 clip watched · 1 thrown out'],
    [0, 0, 0, '0 clips watched'],
    // Best clips that are not reviewed yet do not go above the kept count.
    [0, 2, 0, '0 clips watched'],
    [2, 3, 0, '2 clips watched · 2 kept, 2 of them marked best'],
  ])('%i kept, %i best, %i thrown out', (reviewed, best, thrown_out, expected) => {
    expect(countsLine({ reviewed, best, thrown_out })).toBe(expected);
  });
});

describe('firstLine', () => {
  it.each([
    [0, "You've watched it all"],
    [1, '1 clip still to watch'],
    [3, '3 clips still to watch'],
  ])('%i left', (left, expected) => {
    expect(firstLine(left)).toBe(expected);
  });
});

describe('eventSizeLine', () => {
  const now = new Date(2026, 11, 24);

  it.each<[number, number, string | null | undefined, string]>([
    [4, 119, undefined, 'The event is now 4 days and 119 clips.'],
    [1, 1, null, 'The event is now 1 day and 1 clip.'],
    [4, 119, '2026-12-18', 'Carried over from Friday 18 December. The event is now 4 days and 119 clips.'],
    [2, 1, '2025-12-31', 'Carried over from Wednesday 31 December 2025. The event is now 2 days and 1 clip.'],
  ])('%i days, %i clips, from %s', (days, clips, from, expected) => {
    expect(eventSizeLine(days, clips, from, now)).toBe(expected);
  });
});

describe('topBox', () => {
  const box = (id: string, name: string, count: number): CountedRef => ({ id, name, count });
  const lake = box('box-lake', 'Sample Lake Trip', 4);
  const party = box('box-party', 'Test Birthday', 4);

  it.each<[string, CountedRef[], CountedRef | null]>([
    ['no boxes', [], null],
    ['only an empty box', [{ ...lake, count: 0 }], null],
    ['the biggest box', [lake, { ...party, count: 5 }], { ...party, count: 5 }],
    ['a tie, by name', [party, lake], lake],
    ['a tie with the same name, by id', [{ ...lake, id: 'box-z' }, lake], lake],
  ])('handles %s', (_name, boxed, expected) => {
    const before = structuredClone(boxed);
    expect(topBox(boxed)).toEqual(expected);
    expect(boxed).toEqual(before);
  });
});

describe('keepers', () => {
  const clip = (n: number, time: string | undefined, over: Partial<Clip> = {}) =>
    ({
      id: `clip-${n}`,
      file_name: `CLIP_000${n}.MP4`,
      created_date: time && `${TODAY}T${time}:00Z`,
      created_at: '2026-12-20T08:00:00',
      reviewed_at: '2026-12-21T10:00:00Z',
      discarded_at: null,
      ...over,
    }) as Clip;

  it('merges long and short clips in filmed order, without the other clips', () => {
    const detail = {
      clips: [
        clip(1, '09:00'),
        clip(2, '11:00'),
        clip(3, '08:00', { reviewed_at: null }),
        clip(4, '08:30', { discarded_at: '2026-12-21T10:00:00Z' }),
      ],
      short_clips: [clip(6, '10:00'), clip(5, '10:00'), clip(7, undefined)],
    };
    const before = structuredClone(detail);
    expect(keepers(detail).map((c) => c.id)).toEqual(['clip-7', 'clip-1', 'clip-5', 'clip-6', 'clip-2']);
    expect(detail).toEqual(before);
  });

  it('returns nothing for a day with no reviewed clips', () => {
    expect(keepers({ clips: [clip(1, '09:00', { reviewed_at: null })], short_clips: [] })).toEqual([]);
  });
});
