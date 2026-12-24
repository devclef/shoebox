import { describe, expect, it, vi } from 'vitest';
import type { Clip, ClipState } from '../api/client';
import { keyToAction } from './keymap';
import {
  canRun,
  carriedBoxes,
  clipLabel,
  NO_CARRY,
  nextCarry,
  nextSavePayload,
  toggleSelected,
  unsavedPreselected,
  withPreselected,
  createSerialQueue,
  dayListParams,
  durationLabel,
  moveTo,
  nextAnnouncement,
  noteFor,
  seedNotes,
  snapshotOf,
  runDecision,
  slotsForLanding,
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

describe('Box carry-over (#249)', () => {
  const lake = { id: 'box-lake', name: 'Sample Lake Trip' };
  const home = { id: 'box-home', name: 'Sample Home Clips' };
  const dog = { id: 'box-dog', name: 'Sample Dog' };
  const fakeClip = (over: Partial<Clip> = {}): Clip =>
    ({
      id: 'clip-0001',
      filename: 'CLIP_0001.MP4',
      description: '',
      boxes: [],
      is_best: false,
      discarded_at: null,
      reviewed_at: null,
      ...over,
    }) as Clip;

  it('a not reviewed clip gets its default box plus the carried boxes', () => {
    const clip = fakeClip({ boxes: [home] });
    expect(carriedBoxes(clip, [lake.id])).toEqual([home.id, lake.id]);
    expect(carriedBoxes(clip, [home.id, lake.id])).toEqual([home.id, lake.id]);
  });

  it('carrying never removes a box the clip already has', () => {
    const clip = fakeClip({ boxes: [home, dog] });
    expect(carriedBoxes(clip, NO_CARRY)).toEqual([home.id, dog.id]);
    expect(carriedBoxes(clip, [lake.id])).toEqual([home.id, dog.id, lake.id]);
  });

  it('a reviewed clip shows only its saved boxes', () => {
    const clip = fakeClip({ boxes: [dog], reviewed_at: '2026-06-01T10:00:00Z' });
    expect(carriedBoxes(clip, [lake.id])).toEqual([dog.id]);
  });

  it('a preselected box can be toggled off, and the next clip does not get it', () => {
    const clip = fakeClip();
    const shown = carriedBoxes(clip, [lake.id, dog.id]);
    const after = toggleSelected(shown, lake.id);
    expect(after).toEqual([dog.id]);
    expect(toggleSelected(after, lake.id)).toEqual([dog.id, lake.id]);
    expect(nextCarry([lake.id, dog.id], { type: 'next', boxIds: after })).toEqual([dog.id]);
  });

  it('Best, Note and a box toggle keep the preselection', () => {
    const carry = [lake.id];
    const clip = fakeClip({ boxes: [home] });
    // Picked once, on landing.
    const pre = carriedBoxes(clip, carry).filter((id) => id !== home.id);
    const shown = withPreselected(clip, pre);
    expect(shown).toEqual([home.id, lake.id]);
    // The clip as the server returns it after setBest: reviewed_at is filled in.
    const bested = fakeClip({
      boxes: [home],
      is_best: true,
      description: 'a note',
      reviewed_at: '2026-06-01T10:00:00Z',
    });
    expect(withPreselected(bested, pre)).toEqual(shown);
    expect(unsavedPreselected(bested, pre)).toEqual([lake.id]);
    // A box toggle saves dog to the clip; lake is still shown, not saved.
    const toggled = fakeClip({ ...bested, boxes: [home, dog] });
    expect(withPreselected(toggled, pre)).toEqual([home.id, dog.id, lake.id]);
    expect(unsavedPreselected(toggled, pre)).toEqual([lake.id]);
    expect(carry).toEqual([lake.id]);
  });

  it('a clip that Best marked reviewed still shows its carried boxes', () => {
    const pre = [lake.id];
    const reviewed = fakeClip({ boxes: [], is_best: true, reviewed_at: '2026-06-01T10:00:00Z' });
    expect(withPreselected(reviewed, pre)).toEqual([lake.id]);
    expect(unsavedPreselected(reviewed, pre)).toEqual([lake.id]);
    // Turning the carried box off leaves nothing unsaved.
    const off = toggleSelected(pre, lake.id);
    expect(withPreselected(reviewed, off)).toEqual([]);
    expect(unsavedPreselected(reviewed, off)).toEqual([]);
    // Once saved, the box is the clip's own and nothing is left unsaved.
    const saved = fakeClip({ ...reviewed, boxes: [lake] });
    expect(withPreselected(saved, pre)).toEqual([lake.id]);
    expect(unsavedPreselected(saved, pre)).toEqual([]);
  });

  it('Next keeps the review time Best already set', () => {
    const clip = fakeClip({ boxes: [], is_best: true, reviewed_at: '2026-06-01T10:00:00Z' });
    const save = nextSavePayload(clip, 0, [lake.id], {}, new Date('2026-06-01T12:00:00Z'));
    expect(save.state).toMatchObject({
      box_ids: [lake.id],
      is_best: true,
      reviewed_at: '2026-06-01T10:00:00Z',
    });
  });

  it('Next after a kept clip carries its boxes; Throw out keeps the earlier carry', () => {
    const kept = nextCarry(NO_CARRY, { type: 'next', boxIds: [lake.id] });
    expect(kept).toEqual([lake.id]);
    const afterThrow = nextCarry(kept, { type: 'throwOut' });
    expect(afterThrow).toEqual([lake.id]);
    expect(carriedBoxes(fakeClip({ id: 'clip-0003' }), afterThrow)).toEqual([lake.id]);
  });

  it('going back, jumping or opening another day carries nothing', () => {
    const carry = [lake.id, dog.id];
    for (const type of ['back', 'jump', 'newDay'] as const) {
      const out = nextCarry(carry, { type });
      expect(out).toEqual([]);
      expect(carriedBoxes(fakeClip({ boxes: [home] }), out)).toEqual([home.id]);
    }
    expect(carry).toEqual([lake.id, dog.id]);
  });

  it('Next saves one state request and an undo snapshot of the clip as it was', () => {
    const clip = fakeClip({ boxes: [home], is_best: true, description: 'old note' });
    const shown = carriedBoxes(clip, [lake.id]);
    const now = new Date('2026-06-01T12:00:00Z');
    const save = nextSavePayload(clip, 2, shown, { [clip.id]: 'new note' }, now);
    expect(save).toEqual({
      videoId: 'clip-0001',
      state: {
        box_ids: [home.id, lake.id],
        is_best: true,
        note: 'new note',
        discarded: false,
        reviewed_at: '2026-06-01T12:00:00.000Z',
      },
      undo: {
        videoId: 'clip-0001',
        index: 2,
        state: {
          box_ids: [home.id],
          is_best: true,
          note: 'new note',
          discarded: false,
          reviewed_at: null,
        },
      },
    });
    expect(undoRequest([save.undo])?.state.reviewed_at).toBeNull();
  });
});

describe('slotsForLanding', () => {
  const nine = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9'];

  it('keeps the order when every shown box is already in a slot', () => {
    const order = [...nine];
    const out = slotsForLanding(order, ['b7', 'b2']);
    expect(out).toBe(order);
    expect(out).toEqual(nine);
  });

  it('moves a carried 10th box into the slots and keeps the rest in order', () => {
    const out = slotsForLanding([...nine], ['b10']);
    expect(out).toEqual(['b10', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8']);
    expect(out).toHaveLength(9);
  });

  it('brings in a default box that sits past the first nine', () => {
    const order = [...nine, 'default'];
    const out = slotsForLanding(order, ['b3', 'default']);
    expect(out.slice(0, 2)).toEqual(['b3', 'default']);
    expect(out).toHaveLength(9);
    expect(out.slice(2)).toEqual(['b1', 'b2', 'b4', 'b5', 'b6', 'b7', 'b8']);
  });

  it('keeps the order when no box is shown', () => {
    const order = [...nine];
    expect(slotsForLanding(order, [])).toBe(order);
  });
});
