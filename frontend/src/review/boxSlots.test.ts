import { describe, expect, it } from 'vitest';
import { nextSlots } from './boxSlots';

describe('nextSlots', () => {
  it('returns an empty list when there are no Boxes', () => {
    expect(nextSlots([], [])).toEqual([]);
  });

  it('keeps the previous order when no Boxes were used', () => {
    expect(nextSlots(['box-a', 'box-b', 'box-c'], [])).toEqual([
      'box-a',
      'box-b',
      'box-c',
    ]);
  });

  it('puts freshly used Boxes first, most recent first', () => {
    expect(nextSlots([], ['box-b', 'box-a'])).toEqual(['box-b', 'box-a']);
    expect(nextSlots(['box-c'], ['box-b', 'box-a'])).toEqual([
      'box-b',
      'box-a',
      'box-c',
    ]);
  });

  it('removes duplicates within and across both lists', () => {
    expect(nextSlots(['box-a', 'box-b', 'box-a'], ['box-b', 'box-c', 'box-c'])).toEqual(
      ['box-b', 'box-c', 'box-a']
    );
  });

  it('keeps the most recent position for a repeated Box', () => {
    expect(nextSlots(['box-a', 'box-b'], ['box-b'])).toEqual([
      'box-b',
      'box-a',
    ]);
  });

  it('limits the result to nine slots', () => {
    const recent = Array.from({ length: 12 }, (_, index) => `box-${index + 1}`);

    expect(nextSlots(recent, [])).toEqual(recent.slice(0, 9));
    expect(nextSlots(recent, [])).toHaveLength(9);
  });

  it('fills nine slots with used Boxes before the previous order', () => {
    const recent = Array.from({ length: 12 }, (_, index) => `recent-${index + 1}`);
    const used = ['used-1', 'used-2'];

    const slots = nextSlots(recent, used);

    expect(slots).toHaveLength(9);
    expect(slots.slice(0, 2)).toEqual(used);
    expect(slots.slice(2)).toEqual(recent.slice(0, 7));
  });

  it('does not mutate its inputs', () => {
    const recent = ['box-a', 'box-b'];
    const used = ['box-b', 'box-c'];

    nextSlots(recent, used);

    expect(recent).toEqual(['box-a', 'box-b']);
    expect(used).toEqual(['box-b', 'box-c']);
  });
});
