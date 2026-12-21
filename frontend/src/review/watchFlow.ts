import type { ClipListParams, ClipState } from '../api/client';
import { nextSlots } from './boxSlots';

export type WatchPhase = 'loading' | 'watching' | 'end' | 'error';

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
