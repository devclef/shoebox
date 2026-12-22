// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { list: vi.fn(), bestYears: vi.fn() },
  exportApi: { exportVideos: vi.fn() },
}));

import { exportApi, videoApi } from '../api/client';
import BestOfYearPage from './BestOfYearPage';

const mockedList = vi.mocked(videoApi.list);
const mockedBestYears = vi.mocked(videoApi.bestYears);
const mockedExportVideos = vi.mocked(exportApi.exportVideos);

const mk = (
  id: string,
  localDate: string,
  overrides: Partial<Clip> = {},
): Clip =>
  ({
    id,
    file_name: `${id}.mp4`,
    file_path: `/videos/${id}.mp4`,
    title: `Title ${id}`,
    description: 'A fake note',
    thumbnail_path: `/thumbnails/${id}.jpg`,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    missing: false,
    local_date: localDate,
    time_of_day: '10:00',
    is_best: true,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    original_file_path: null,
    boxes: [],
    events: [],
    ...overrides,
  }) as Clip;

function renderPage(path = '/best/2026') {
  const user = userEvent.setup();
  const view = render(
    <ChakraProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/best/:year" element={<BestOfYearPage />} />
        </Routes>
      </MemoryRouter>
    </ChakraProvider>,
  );
  return { user, ...view };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockedBestYears.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
});

describe('BestOfYearPage', () => {
  it('loads the route year with the Best, oldest-first query', async () => {
    mockedList.mockResolvedValueOnce([]);

    renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Best of 2026' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockedList).toHaveBeenCalledWith({
        best: true,
        year: 2026,
        order: 'oldest',
        limit: 1000,
      }),
    );
    expect(mockedList).toHaveBeenCalledTimes(1);
  });

  it('steps to the nearest available years and reloads when the route year changes', async () => {
    mockedBestYears.mockResolvedValue([2024, 2028, 2025]);
    mockedList.mockResolvedValue([]);

    const { user } = renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Best of 2026' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Previous year' }),
      ).toHaveProperty('disabled', false),
    );
    expect(
      screen.getByRole('button', { name: 'Next year' }),
    ).toHaveProperty('disabled', false);

    await user.click(screen.getByRole('button', { name: 'Next year' }));

    expect(
      await screen.findByRole('heading', { name: 'Best of 2028' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith({
        best: true,
        year: 2028,
        order: 'oldest',
        limit: 1000,
      }),
    );
    expect(mockedBestYears).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('button', { name: 'Next year' }),
    ).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('button', { name: 'Previous year' }));

    expect(
      await screen.findByRole('heading', { name: 'Best of 2025' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith({
        best: true,
        year: 2025,
        order: 'oldest',
        limit: 1000,
      }),
    );
  });

  it('disables previous and next when bestYears has no earlier or later year', async () => {
    mockedBestYears.mockResolvedValueOnce([2026]);
    mockedList.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText('No Best clips in 2026.')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Previous year' }),
    ).toHaveProperty('disabled', true);
    expect(
      screen.getByRole('button', { name: 'Next year' }),
    ).toHaveProperty('disabled', true);
  });

  it('groups clips into chronological months and keeps clips oldest first', async () => {
    mockedList.mockResolvedValueOnce([
      mk('march', '2026-03-05'),
      mk('jan-late', '2026-01-20', { time_of_day: '18:30' }),
      mk('jan-early', '2026-01-02', { time_of_day: '08:15' }),
    ]);

    const { container } = renderPage();

    await screen.findByRole('heading', { name: 'January' });
    expect(
      Array.from(container.querySelectorAll('section[aria-label]')).map((node) =>
        node.getAttribute('aria-label'),
      ),
    ).toEqual(['January', 'March']);
    expect(
      Array.from(container.querySelectorAll('[data-clip-id]')).map((node) =>
        node.getAttribute('data-clip-id'),
      ),
    ).toEqual(['jan-early', 'jan-late', 'march']);
  });

  it('shows the thumbnail, day, Events, Boxes and Note with a video link', async () => {
    mockedList.mockResolvedValueOnce([
      mk('clip-1', '2026-07-04', {
        file_name: 'CLIP_0001.MP4',
        title: 'Fake dock jump',
        description: 'Jumped off the fake dock',
        events: [{ id: 'event-1', name: 'Fake Camp Week' }],
        boxes: [{ id: 'box-1', name: 'Sample Lake Trip' }],
      }),
    ]);

    renderPage();

    expect(await screen.findByText('Fake dock jump')).toBeTruthy();
    expect(screen.getByText('2026-07-04')).toBeTruthy();
    expect(screen.getByText('Fake Camp Week')).toBeTruthy();
    expect(screen.getByText('Sample Lake Trip')).toBeTruthy();
    expect(screen.getByText('Jumped off the fake dock')).toBeTruthy();

    const thumbnail = screen.getByRole('img', { name: 'CLIP_0001.MP4' });
    expect(thumbnail).toBeTruthy();
    const link = screen.getByRole('link', { name: 'CLIP_0001.MP4' });
    expect(link.getAttribute('href')).toBe('/videos/clip-1');
    expect(link.contains(thumbnail)).toBe(true);
  });

  it('shows loading, empty and error states', async () => {
    mockedList.mockReturnValueOnce(new Promise(() => undefined));
    const loading = renderPage();
    expect(screen.getByText('Loading Best clips…')).toBeTruthy();
    loading.unmount();

    mockedList.mockResolvedValueOnce([]);
    const empty = renderPage();
    expect(await screen.findByText('No Best clips in 2026.')).toBeTruthy();
    empty.unmount();

    mockedList.mockRejectedValueOnce(new Error('Server unavailable'));
    renderPage();
    expect(await screen.findByText('Server unavailable')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('passes the year to Send to Resolve and sends best_only when selected', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Best of 2026',
      video_count: 1,
    });
    mockedList.mockResolvedValueOnce([
      mk('clip-1', '2026-07-04', {
        original_file_path: '/originals/CLIP_0001.MOV',
      }),
    ]);

    const { user } = renderPage();

    const projectName = await screen.findByRole('textbox', {
      name: /Project name/,
    });
    expect(projectName).toHaveProperty('value', 'Best of 2026');

    const bestOnly = screen.getByRole('checkbox', {
      name: 'Best clips only',
    }) as HTMLInputElement;
    expect(bestOnly.checked).toBe(false);
    expect(
      screen.getByRole('checkbox', { name: 'Use original files' }),
    ).toBeTruthy();

    await user.click(bestOnly);
    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { year: 2026 },
      project_name: 'Best of 2026',
      use_original_files: false,
      number_by_date: true,
      notes_file: true,
      best_only: true,
    });
  });
});
