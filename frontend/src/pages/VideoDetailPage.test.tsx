// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VideoWithMetadata } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { getVideo: vi.fn(), setBest: vi.fn() },
  tagApi: { getTags: vi.fn().mockResolvedValue([]) },
  locationApi: { getLocations: vi.fn().mockResolvedValue([]) },
  shoeboxApi: { getShoeboxes: vi.fn().mockResolvedValue([]) },
}));

import { videoApi } from '../api/client';
import { formatLongDay } from '../review/format';
import VideoDetailPage from './VideoDetailPage';

const fakeClip = (overrides: Partial<VideoWithMetadata> = {}): VideoWithMetadata => ({
  id: 'clip-1',
  file_path: '/fake/CLIP_0001.MP4',
  file_name: 'CLIP_0001.MP4',
  title: 'Fake clip 1',
  description: 'Jumped off the fake dock',
  created_date: '2026-12-19T09:01:00Z',
  local_date: '2026-12-19',
  is_best: false,
  missing: false,
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  tags: ['fake-tag'],
  shoeboxes: ['Sample Lake Trip'],
  ...overrides,
});

function renderPage() {
  return render(
    <ChakraProvider>
      <MemoryRouter initialEntries={['/videos/clip-1']}>
        <Routes>
          <Route path="/videos/:id" element={<VideoDetailPage />} />
        </Routes>
      </MemoryRouter>
    </ChakraProvider>,
  );
}

describe('VideoDetailPage', () => {
  beforeEach(() => {
    vi.mocked(videoApi.getVideo).mockReset();
    vi.mocked(videoApi.setBest).mockReset().mockResolvedValue({} as never);
  });
  afterEach(() => cleanup());

  it('shows the title, written-out day, Boxes and note', async () => {
    vi.mocked(videoApi.getVideo).mockResolvedValue(fakeClip());
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Fake clip 1' })).toBeTruthy();
    expect(screen.getByText(`Created: ${formatLongDay('2026-12-19')}`)).toBeTruthy();
    expect(screen.getByText('Sample Lake Trip')).toBeTruthy();
    expect(screen.getByText('Jumped off the fake dock')).toBeTruthy();
  });

  it('marks and unmarks the clip as one of the best', async () => {
    vi.mocked(videoApi.getVideo).mockResolvedValue(fakeClip());
    renderPage();
    const best = await screen.findByRole('button', { name: 'One of the best' });
    expect(best.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(best);
    expect(videoApi.setBest).toHaveBeenCalledWith('clip-1', true);
    const pressed = await screen.findByRole('button', { name: 'Marked as one of the best' });
    expect(pressed.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(pressed);
    expect(videoApi.setBest).toHaveBeenLastCalledWith('clip-1', false);
  });

  it('shows the Note and Boxes fields when editing', async () => {
    vi.mocked(videoApi.getVideo).mockResolvedValue(fakeClip({ shoeboxes: [], description: '' }));
    renderPage();
    expect(await screen.findByText('Not in a Box yet')).toBeTruthy();
    expect(screen.getByText('No note')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByPlaceholderText('Write a note')).toBeTruthy();
    expect(screen.getByText('Select or create Boxes...')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });
});
