import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => {
  return {
    videoApi: {
      list: vi.fn(),
      setHiddenOverride: vi.fn(),
      discard: vi.fn(),
      restore: vi.fn(),
    },
  };
});

import { videoApi } from '../api/client';
import {
  HIDDEN_QUERY,
  loadHiddenClips,
  showClipAsNormal,
  throwOutClip,
} from './HiddenClipsPage';
import {
  THROWN_OUT_NOTE,
  THROWN_OUT_QUERY,
  loadThrownOutClips,
  restoreClip,
} from './ThrownOutPage';

const mockedVideoApi = vi.mocked(videoApi);

describe('HiddenClipsPage data helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the server for hidden clips', async () => {
    mockedVideoApi.list.mockResolvedValueOnce([]);
    expect(HIDDEN_QUERY).toEqual({ hidden: true });
    await loadHiddenClips();
    expect(mockedVideoApi.list).toHaveBeenCalledWith({ hidden: true });
  });

  it('shows a hidden clip as normal', async () => {
    await showClipAsNormal('clip-1');
    expect(mockedVideoApi.setHiddenOverride).toHaveBeenCalledWith('clip-1', true);
  });

  it('throws out a hidden clip', async () => {
    await throwOutClip('clip-2');
    expect(mockedVideoApi.discard).toHaveBeenCalledWith('clip-2');
  });
});

describe('ThrownOutPage data helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the server for thrown out clips', async () => {
    mockedVideoApi.list.mockResolvedValueOnce([]);
    expect(THROWN_OUT_QUERY).toEqual({ discarded: true });
    await loadThrownOutClips();
    expect(mockedVideoApi.list).toHaveBeenCalledWith({ discarded: true });
  });

  it('restores a thrown out clip', async () => {
    await restoreClip('clip-3');
    expect(mockedVideoApi.restore).toHaveBeenCalledWith('clip-3');
  });

  it('says files were never deleted', () => {
    expect(THROWN_OUT_NOTE).toMatch(/never deleted/i);
  });
});
