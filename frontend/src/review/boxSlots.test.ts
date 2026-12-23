import { describe, expect, it } from 'vitest';
import { applyClipCounts, boxCountLabel, nextSlots, type CountedClip } from './boxSlots';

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

describe('boxCountLabel', () => {
  it('shows clips and best', () => {
    expect(boxCountLabel(12, 3)).toBe('12 clips · 3 best');
    expect(boxCountLabel(0, 0)).toBe('0 clips · 0 best');
  });

  it('says clip for one clip', () => {
    expect(boxCountLabel(1, 1)).toBe('1 clip · 1 best');
  });
});

describe('applyClipCounts', () => {
  const boxes = () => [
    { id: 'lake', name: 'Sample Lake Trip', clip_count: 4, best_count: 1 },
    { id: 'birthday', name: 'Test Birthday', clip_count: 2, best_count: 0 },
  ];
  const clip = (over: Partial<CountedClip> = {}): CountedClip => ({
    boxes: [],
    is_best: false,
    discarded_at: null,
    ...over,
  });

  it('adds one clip when the clip goes into a Box', () => {
    const out = applyClipCounts(boxes(), clip(), clip({ boxes: [{ id: 'lake' }] }));
    expect(out[0]).toMatchObject({ clip_count: 5, best_count: 1 });
    expect(out[1]).toMatchObject({ clip_count: 2, best_count: 0 });
  });

  it('takes one clip away when the clip comes out of a Box', () => {
    const out = applyClipCounts(
      boxes(),
      clip({ boxes: [{ id: 'lake' }] }),
      clip(),
    );
    expect(out[0]).toMatchObject({ clip_count: 3, best_count: 1 });
  });

  it('counts a Best clip in best too', () => {
    const inBest = clip({ boxes: [{ id: 'birthday' }], is_best: true });
    const added = applyClipCounts(boxes(), clip({ is_best: true }), inBest);
    expect(added[1]).toMatchObject({ clip_count: 3, best_count: 1 });
    const removed = applyClipCounts(added, inBest, clip({ is_best: true }));
    expect(removed[1]).toMatchObject({ clip_count: 2, best_count: 0 });
  });

  it('changes only best when Best is toggled on a clip in a Box', () => {
    const plain = clip({ boxes: [{ id: 'lake' }] });
    const best = clip({ boxes: [{ id: 'lake' }], is_best: true });
    expect(applyClipCounts(boxes(), plain, best)[0]).toMatchObject({
      clip_count: 4,
      best_count: 2,
    });
    expect(applyClipCounts(boxes(), best, plain)[0]).toMatchObject({
      clip_count: 4,
      best_count: 0,
    });
  });

  it('drops a thrown out clip from its Boxes', () => {
    const kept = clip({ boxes: [{ id: 'lake' }], is_best: true });
    const thrown = { ...kept, discarded_at: '2026-01-02T10:00:00Z' };
    expect(applyClipCounts(boxes(), kept, thrown)[0]).toMatchObject({
      clip_count: 3,
      best_count: 0,
    });
  });

  it('keeps untouched Boxes and does not mutate its inputs', () => {
    const input = boxes();
    const out = applyClipCounts(input, clip(), clip({ boxes: [{ id: 'lake' }] }));
    expect(out[1]).toBe(input[1]);
    expect(input[0].clip_count).toBe(4);
  });
});
