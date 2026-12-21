import { describe, expect, it, vi } from 'vitest';
import type { Clip, ClipState } from '../api/client';
import { keyToAction } from './keymap';
import {
  canRun,
  clipLabel,
  createSerialQueue,
  dayListParams,
  durationLabel,
  moveTo,
  nextAnnouncement,
  noteFor,
  seedNotes,
  snapshotOf,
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

describe('QA blocker regressions', () => {
  const clip = (over: Partial<Clip> = {}): Clip =>
    ({
      id: 'c1',
      description: 'server note',
      boxes: [{ id: 'b1', name: 'One' }],
      is_best: true,
      discarded_at: null,
      reviewed_at: null,
      ...over,
    }) as Clip;

  it('formats an API duration in milliseconds', () => {
    expect(durationLabel(12400)).toBe('0:12');
    expect(durationLabel(65000)).toBe('1:05');
    expect(durationLabel(null)).toBe('unknown');
  });

  it('shows and snapshots the server Note, so Undo keeps it', () => {
    const c = clip();
    expect(noteFor(c, {})).toBe('server note');
    expect(seedNotes([c])).toEqual({ c1: 'server note' });
    expect(snapshotOf(c, {}).note).toBe('server note');
    expect(snapshotOf(c, { c1: 'edited' }).note).toBe('edited');
  });

  it('ignores actions while busy or saving', () => {
    expect(canRun(false, false)).toBe(true);
    expect(canRun(true, false)).toBe(false);
    expect(canRun(false, true)).toBe(false);
  });

  it('a delayed Note save finishes before the next decision runs', async () => {
    const changes: boolean[] = [];
    const q = createSerialQueue((b) => changes.push(b));
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = q.enqueue(async () => {
      await gate;
      log.push('note saved');
    });
    const second = q.enqueue(async () => {
      log.push('decision');
    });
    await Promise.resolve();
    expect(log).toEqual([]);
    expect(q.isBusy()).toBe(true);
    release();
    await Promise.all([first, second]);
    await Promise.resolve();
    expect(log).toEqual(['note saved', 'decision']);
    expect(q.isBusy()).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it('equal Saved messages get different sequence values', () => {
    const a = nextAnnouncement({ text: '', seq: 0 }, 'Saved');
    const b = nextAnnouncement(a, 'Saved');
    expect(a.text).toBe(b.text);
    expect(b.seq).not.toBe(a.seq);
  });

  it('Undo works in the end phase after the last clip', () => {
    expect(moveTo(3, 3).phase).toBe('end');
    expect(keyToAction(key('u'), false)).toBe('undo');
    const req = undoRequest([entry('last', 2)]);
    expect(req?.videoId).toBe('last');
    expect(req?.state).toBe(state);
  });

  it('Escape in the Note sends one PUT; U then restores the pre-edit Note', async () => {
    const c = clip();
    const puts: { url: string; state: ClipState }[] = [];
    const setState = async (id: string, st: ClipState) => {
      puts.push({ url: `/api/videos/${id}/state`, state: st });
      return st;
    };
    let notes = seedNotes([c]);
    let stack: UndoEntry[] = [];
    // Escape: the field saves once (NoteField calls onSave a single time).
    const before = { videoId: c.id, index: 0, state: snapshotOf(c, notes) };
    await runDecision(
      before,
      () => setState(c.id, { ...snapshotOf(c, notes), note: 'edited' }),
      {
        onSuccess: (_r, undo) => {
          notes = { ...notes, [c.id]: 'edited' };
          stack = [...stack, undo];
        },
        onFailure: vi.fn(),
      },
    );
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toBe('/api/videos/c1/state');
    expect(puts[0].state.note).toBe('edited');
    // U once: restore the saved state.
    const req = undoRequest(stack);
    expect(req?.state.note).toBe('server note');
    await setState(req!.videoId, req!.state);
    notes = { ...notes, [c.id]: req!.state.note ?? '' };
    expect(notes[c.id]).toBe('server note');
    expect(puts).toHaveLength(2);
    expect(puts[1].state.note).toBe('server note');
  });
});
