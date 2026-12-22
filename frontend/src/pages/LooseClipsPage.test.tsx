import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => {
  return {
    videoApi: { list: vi.fn() },
    shoeboxApi: { getShoeboxes: vi.fn(), addVideoToShoebox: vi.fn() },
  };
});

import { shoeboxApi, videoApi } from '../api/client';
import {
  LOOSE_QUERY,
  boxChoiceLabel,
  loadBoxes,
  loadLooseClips,
  putClipInBox,
} from './LooseClipsPage';

const mockedVideoList = vi.mocked(videoApi.list);
const mockedGetShoeboxes = vi.mocked(shoeboxApi.getShoeboxes);
const mockedAddToShoebox = vi.mocked(shoeboxApi.addVideoToShoebox);

describe('LooseClipsPage data helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the server for clips in no Box', async () => {
    mockedVideoList.mockResolvedValueOnce([]);
    await loadLooseClips();
    expect(LOOSE_QUERY).toEqual({ box: 'none' });
    expect(mockedVideoList).toHaveBeenCalledWith({ box: 'none' });
  });

  it('loads the Boxes from the shoebox endpoint', async () => {
    mockedGetShoeboxes.mockResolvedValueOnce([]);
    await loadBoxes();
    expect(mockedGetShoeboxes).toHaveBeenCalledTimes(1);
  });

  it('adds the clip to the chosen Box', async () => {
    mockedAddToShoebox.mockResolvedValueOnce(undefined);
    await putClipInBox('box-1', 'clip-1');
    expect(mockedAddToShoebox).toHaveBeenCalledWith('box-1', 'clip-1');
  });

  it('refuses to add a clip without a Box', async () => {
    await expect(putClipInBox('', 'clip-1')).rejects.toThrow('Pick a Box first.');
    expect(mockedAddToShoebox).not.toHaveBeenCalled();
  });

  it('labels a Box with its name and, when present, its description', () => {
    const base = {
      id: 'box-1',
      name: 'Sample Lake Trip',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      clip_count: 0,
      best_count: 0,
      total_duration_ms: 0,
      newest_day: null,
    };
    expect(boxChoiceLabel(base)).toBe('Sample Lake Trip');
    expect(boxChoiceLabel({ ...base, description: 'Summer 2026' })).toBe(
      'Sample Lake Trip — Summer 2026'
    );
  });
});
