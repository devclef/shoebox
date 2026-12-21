import { describe, expect, it, vi } from 'vitest';
import type { ClipState } from '../api/client';
import { keyToAction } from './keymap';
import {
  clipLabel,
  dayListParams,
  moveTo,
  runDecision,
  slotsOnClipChange,
  undoRequest,
  type UndoEntry,
} from './watchFlow';

const state: ClipState = {
  box_ids: ['a'],
  is_best: false,
  note: 'hi',
  discarded: false,
  reviewed_at: null,
};
const entry = (videoId: string, index = 0): UndoEntry => ({ videoId, index, state });
const key = (k: string) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false });

describe('watch flow', () => {
  it('asks for the day oldest first and labels clip N of M', () => {
    expect(dayListParams('2026-01-02')).toEqual({ day: '2026-01-02', order: 'oldest' });
    expect(clipLabel(0, 3)).toBe('Clip 1 of 3');
    expect(clipLabel(2, 3)).toBe('Clip 3 of 3');
  });

  it('routes keys through keyToAction', () => {
    expect(keyToAction(key('x'), false)).toBe('throwOut');
    expect(keyToAction(key('3'), false)).toEqual({ type: 'toggleBox', slot: 3 });
    expect(keyToAction(key('x'), true)).toBeNull();
  });

  it('a failed request shows the failure and keeps the clip', async () => {
    const onSuccess = vi.fn();
    const onFailure = vi.fn();
    const ok = await runDecision(entry('v1'), () => Promise.reject(new Error('x')), {
      onSuccess,
      onFailure,
    });
    expect(ok).toBe(false);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('Throw out advances after success', async () => {
    let landing = { phase: 'watching' as 'watching' | 'end', index: 0 };
    const ok = await runDecision(entry('v1'), () => Promise.resolve('done'), {
      onSuccess: () => {
        landing = moveTo(1, 3);
      },
      onFailure: vi.fn(),
    });
    expect(ok).toBe(true);
    expect(landing).toEqual({ phase: 'watching', index: 1 });
  });

  it('Undo sends the saved state and pops the entry', () => {
    const stack = [entry('v1'), entry('v2', 1)];
    const req = undoRequest(stack);
    expect(req?.videoId).toBe('v2');
    expect(req?.state).toBe(state);
    expect(req?.rest).toEqual([entry('v1')]);
    expect(undoRequest([])).toBeNull();
  });

  it('slots change only on clip change', () => {
    const prev = ['a', 'b', 'c'];
    expect(slotsOnClipChange(prev, ['c'], 1, 1)).toBe(prev);
    expect(slotsOnClipChange(prev, ['c'], 1, 2)).toEqual(['c', 'a', 'b']);
  });

  it('the last clip leads to the end phase', () => {
    expect(moveTo(2, 3)).toEqual({ phase: 'watching', index: 2 });
    expect(moveTo(3, 3)).toEqual({ phase: 'end', index: 3 });
    expect(moveTo(-1, 3)).toEqual({ phase: 'watching', index: 0 });
  });
});
