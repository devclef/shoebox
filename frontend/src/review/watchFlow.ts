import type { Clip, ClipListParams, ClipState } from '../api/client';
import { nextSlots } from './boxSlots';

export type WatchPhase = 'loading' | 'watching' | 'short' | 'end' | 'error';

export interface UndoEntry {
  videoId: string;
  index: number;
  state: ClipState;
}

/** The day's clips are always asked for oldest first. */
export function dayListParams(day: string): ClipListParams {
  return { day, order: 'oldest' };
}

export function clipLabel(index: number, total: number): string {
  return `Clip ${index + 1} of ${total}`;
}

/** Where a move to `target` lands. Past the last clip is the 'end' phase. */
export function moveTo(
  target: number,
  total: number,
): { phase: 'watching' | 'end'; index: number } {
  if (target >= total) return { phase: 'end', index: total };
  return { phase: 'watching', index: Math.max(0, target) };
}

/** Box slots change only when the clip changes. */
export function slotsOnClipChange(
  previous: string[],
  used: string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  return fromIndex === toIndex ? previous : nextSlots(previous, used);
}

export interface DecisionHooks<T> {
  onSuccess: (result: T, undo: UndoEntry) => void;
  onFailure: () => void;
}

/**
 * Run one request. A decision counts (undo entry, advance) only after the
 * request succeeds; on failure only `onFailure` runs and the clip stays.
 */
export async function runDecision<T>(
  before: UndoEntry,
  request: () => Promise<T>,
  hooks: DecisionHooks<T>,
): Promise<boolean> {
  try {
    const result = await request();
    hooks.onSuccess(result, before);
    return true;
  } catch {
    hooks.onFailure();
    return false;
  }
}

/** The request that Undo sends: the saved state of the last decision. */
export function undoRequest(
  stack: UndoEntry[],
): { videoId: string; state: ClipState; rest: UndoEntry[] } | null {
  const entry = stack[stack.length - 1];
  if (!entry) return null;
  return { videoId: entry.videoId, state: entry.state, rest: stack.slice(0, -1) };
}

/** Clip.duration is in milliseconds; show m:ss. */
export function durationLabel(ms?: number | null): string {
  if (ms === undefined || ms === null) return 'unknown';
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface NoteSource {
  id: string;
  description?: string;
}

/** The Note to show: an edited one, else the saved one (description). */
export function noteFor(clip: NoteSource, notes: Record<string, string>): string {
  return notes[clip.id] ?? clip.description ?? '';
}

/** Notes map seeded from the saved Notes of freshly loaded clips. */
export function seedNotes(clips: NoteSource[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of clips) out[c.id] = c.description ?? '';
  return out;
}

/** The state Undo restores: never a null Note over a saved one. */
export function snapshotOf(
  clip: Clip,
  notes: Record<string, string>,
): ClipState {
  return {
    box_ids: clip.boxes.map((b) => b.id),
    is_best: clip.is_best,
    note: noteFor(clip, notes),
    discarded: clip.discarded_at !== null,
    reviewed_at: clip.reviewed_at,
  };
}

export interface Announcement {
  text: string;
  seq: number;
}

/** Every announcement gets a new sequence number, so repeats are read again. */
export function nextAnnouncement(prev: Announcement, text: string): Announcement {
  return { text, seq: prev.seq + 1 };
}

/** Keyboard actions are ignored while a request is running. */
export function canRun(busy: boolean, saving: boolean): boolean {
  return !busy && !saving;
}

export const DAY_PAGE_SIZE = 100;

/** Fetch every page of the day's clips until a short page comes back. */
export async function fetchAllClips(
  fetchPage: (params: ClipListParams) => Promise<Clip[]>,
  day: string,
  pageSize: number = DAY_PAGE_SIZE,
): Promise<Clip[]> {
  const all: Clip[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchPage({ ...dayListParams(day), limit: pageSize, offset });
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}

/** Runs work one after another; `busy` is true while any work is waiting or running. */
export function createSerialQueue(onBusyChange: (busy: boolean) => void) {
  let pending = 0;
  let tail: Promise<unknown> = Promise.resolve();
  return {
    isBusy: () => pending > 0,
    enqueue<T>(work: () => Promise<T>): Promise<T> {
      pending += 1;
      if (pending === 1) onBusyChange(true);
      const result = tail.then(work);
      tail = result
        .catch(() => undefined)
        .finally(() => {
          pending -= 1;
          if (pending === 0) onBusyChange(false);
        });
      return result;
    },
  };
}
