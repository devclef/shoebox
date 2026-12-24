// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';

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
import HiddenClipsPage, {
  HIDDEN_EMPTY,
  HIDDEN_QUERY,
  loadHiddenClips,
  showClipAsNormal,
  throwOutClip,
} from './HiddenClipsPage';
import ThrownOutPage, {
  THROWN_OUT_EMPTY,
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

const STAMP = '2024-07-04T18:22:05Z';

const fakeClip = (n: number, overrides: Partial<Clip> = {}): Clip => {
  const fileName = `CLIP_${String(n).padStart(4, '0')}.MP4`;
  return {
    id: `clip-${n}`,
    file_path: `/media/fake/${fileName}`,
    file_name: fileName,
    created_date: STAMP,
    file_size: 1000,
    duration: 2000,
    missing: false,
    created_at: STAMP,
    updated_at: STAMP,
    local_date: '2024-07-04',
    time_of_day: '18:22',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: true,
    boxes: [],
    events: [],
    ...overrides,
  };
};

const renderPage = (page: React.ReactElement) =>
  render(
    <ChakraProvider>
      <MemoryRouter>{page}</MemoryRouter>
    </ChakraProvider>,
  );

describe('HiddenClipsPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows hidden clips under a written-out day with outline actions', async () => {
    mockedVideoApi.list.mockResolvedValue([fakeClip(1), fakeClip(2)]);
    renderPage(<HiddenClipsPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Hidden clips' }).querySelector('svg')).toBeNull();
    expect(await screen.findByRole('region', { name: 'Thursday 4 July 2024' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Show as normal' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Throw out' })).toHaveLength(2);
  });

  it('removes a clip once it is thrown out', async () => {
    const user = userEvent.setup();
    mockedVideoApi.list.mockResolvedValue([fakeClip(1)]);
    mockedVideoApi.discard.mockResolvedValue(fakeClip(1, { discarded_at: STAMP }));
    renderPage(<HiddenClipsPage />);

    await user.click(await screen.findByRole('button', { name: 'Throw out' }));
    await waitFor(() => expect(mockedVideoApi.discard).toHaveBeenCalledWith('clip-1'));
    expect(await screen.findByText(HIDDEN_EMPTY)).toBeTruthy();
  });

  it('says so in one friendly line when nothing is hidden', async () => {
    mockedVideoApi.list.mockResolvedValue([]);
    renderPage(<HiddenClipsPage />);
    expect(await screen.findByText(HIDDEN_EMPTY)).toBeTruthy();
  });
});

describe('ThrownOutPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('marks each clip Thrown out and restores it', async () => {
    const user = userEvent.setup();
    mockedVideoApi.list.mockResolvedValue([fakeClip(4, { discarded_at: STAMP })]);
    mockedVideoApi.restore.mockResolvedValue(fakeClip(4));
    renderPage(<ThrownOutPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Thrown out' })).toBeTruthy();
    expect(screen.getByText(THROWN_OUT_NOTE)).toBeTruthy();
    const region = await screen.findByRole('region', { name: 'Thursday 4 July 2024' });
    expect(region.textContent).toContain('Thrown out');

    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(mockedVideoApi.restore).toHaveBeenCalledWith('clip-4'));
    expect(await screen.findByText(THROWN_OUT_EMPTY)).toBeTruthy();
  });

  it('says so in one friendly line when nothing is thrown out', async () => {
    mockedVideoApi.list.mockResolvedValue([]);
    renderPage(<ThrownOutPage />);
    expect(await screen.findByText(THROWN_OUT_EMPTY)).toBeTruthy();
  });
});
