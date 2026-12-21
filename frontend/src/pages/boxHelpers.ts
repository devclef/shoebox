import { Clip } from '../api/client';

export function formatDuration(ms?: number): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return '';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function groupByDayOldest(clips: Clip[]): { day: string; clips: Clip[] }[] {
  const groups = new Map<string, Clip[]>();
  for (const clip of clips) {
    const list = groups.get(clip.local_date);
    if (list) list.push(clip);
    else groups.set(clip.local_date, [clip]);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, dayClips]) => ({ day, clips: dayClips }));
}
