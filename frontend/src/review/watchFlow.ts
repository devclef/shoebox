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

const VISIBLE_SLOTS = 9;

/**
 * Slot order for the clip just landed on. Every box the clip shows as
 * selected (its own and the carried ones) must have a visible numbered
 * slot. The order stays as it is when they all fit in the first nine;
 * otherwise the shown boxes move to the front.
 */
export function slotsForLanding(currentOrder: string[], shownIds: string[]): string[] {
  const visible = currentOrder.slice(0, VISIBLE_SLOTS);
  if (shownIds.every((id) => visible.includes(id))) return currentOrder;
  return nextSlots(currentOrder, shownIds);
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

/** Box ids carried from the last kept clip to the next clip. */
export type BoxCarry = string[];

export const NO_CARRY: BoxCarry = [];

type CarryClip = Pick<Clip, 'boxes' | 'reviewed_at'>;

/**
 * The boxes to show as selected on `clip`. A clip not yet reviewed gets its
 * own boxes (such as the source's default box) plus the carried ones; a
 * reviewed clip shows only its saved boxes. Carrying never removes a box.
 */
export function carriedBoxes(clip: CarryClip, carry: BoxCarry): string[] {
  const own = clip.boxes.map((b) => b.id);
  if (clip.reviewed_at) return own;
  const out = [...own];
  for (const id of carry) if (!out.includes(id)) out.push(id);
  return out;
}

/**
 * The boxes to show on a clip after landing: its saved boxes plus the
 * carried ones picked at landing (`preselected`). The clip's reviewed_at is
 * not read here, so Best (which the server marks reviewed), a Note or a box
 * toggle keeps the carried boxes shown until Next saves them.
 */
export function withPreselected(
  clip: Pick<Clip, 'boxes'>,
  preselected: string[],
): string[] {
  const own = clip.boxes.map((b) => b.id);
  return [...own, ...preselected.filter((id) => !own.includes(id))];
}

/** Carried boxes picked at landing that the clip has not saved yet. */
export function unsavedPreselected(
  clip: Pick<Clip, 'boxes'>,
  preselected: string[],
): string[] {
  const own = clip.boxes.map((b) => b.id);
  return preselected.filter((id) => !own.includes(id));
}

export type CarryEvent =
  | { type: 'next'; boxIds: string[] }
  | { type: 'throwOut' }
  | { type: 'back' }
  | { type: 'jump' }
  | { type: 'newDay' };

/**
 * What to carry after a move. Next after a kept clip carries its selected
 * boxes; Throw out keeps the earlier carry; back, jump and a new day clear it.
 */
export function nextCarry(prev: BoxCarry, event: CarryEvent): BoxCarry {
  switch (event.type) {
    case 'next':
      return [...event.boxIds];
    case 'throwOut':
      return prev;
    case 'back':
    case 'jump':
    case 'newDay':
      return NO_CARRY;
    default: {
      const never: never = event;
      return never;
    }
  }
}

/** Turn one box on or off in the shown selection. */
export function toggleSelected(selected: string[], boxId: string): string[] {
  return selected.includes(boxId)
    ? selected.filter((id) => id !== boxId)
    : [...selected, boxId];
}

export interface NextSave {
  videoId: string;
  state: ClipState;
  undo: UndoEntry;
}

/**
 * The one request Next sends: the shown boxes, Best and Note, marked
 * reviewed now (or at its earlier review time, such as one set by Best).
 * `undo` holds the clip as saved, so one Undo restores it.
 */
export function nextSavePayload(
  clip: Clip,
  index: number,
  boxIds: string[],
  notes: Record<string, string>,
  now: Date,
): NextSave {
  return {
    videoId: clip.id,
    state: {
      box_ids: [...boxIds],
      is_best: clip.is_best,
      note: noteFor(clip, notes),
      discarded: false,
      reviewed_at: clip.reviewed_at ?? now.toISOString(),
    },
    undo: { videoId: clip.id, index, state: snapshotOf(clip, notes) },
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
