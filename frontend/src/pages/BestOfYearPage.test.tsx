// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { list: vi.fn(), bestYears: vi.fn(), setBest: vi.fn(), markReviewed: vi.fn() },
  exportApi: { exportVideos: vi.fn() },
}));
vi.mock('../components/watch/VideoPlayer', () => ({
  VideoPlayer: ({ fileName }: { fileName: string }) => <p data-testid="player">{fileName}</p>,
}));

import { exportApi, videoApi } from '../api/client';
import BestOfYearPage, { formatBestCount } from './BestOfYearPage';

const mockedList = vi.mocked(videoApi.list);
const mockedBestYears = vi.mocked(videoApi.bestYears);
const mockedExportVideos = vi.mocked(exportApi.exportVideos);
const mockedSetBest = vi.mocked(videoApi.setBest);

const BIRTHDAY = { id: 'event-1', name: 'Test Birthday' };
const LAKE = { id: 'box-1', name: 'Sample Lake Trip' };
const SECOND_BOX = { id: 'box-2', name: 'Fake Second Box' };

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

// jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
const originalScrollTo = Element.prototype.scrollTo;

beforeEach(() => {
  vi.resetAllMocks();
  mockedBestYears.mockResolvedValue([]);
  Element.prototype.scrollTo = () => undefined;
});

afterEach(() => {
  cleanup();
  Element.prototype.scrollTo = originalScrollTo;
});

describe('formatBestCount', () => {
  it('says clip or clips, from every box', () => {
    expect(formatBestCount(1)).toBe('1 clip, from every box');
    expect(formatBestCount(3)).toBe('3 clips, from every box');
  });
});

describe('BestOfYearPage', () => {
  it('loads the route year with the Best, oldest-first query', async () => {
    mockedList.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '2026' })).toBeTruthy();
    expect(screen.getByText('Best of')).toBeTruthy();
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

  it('shows the clip count from every box', async () => {
    mockedList.mockResolvedValueOnce([mk('a', '2026-02-01'), mk('b', '2026-03-01')]);

    renderPage();

    expect(await screen.findByText('2 clips, from every box')).toBeTruthy();
  });

  it('names the year buttons by year, steps to the nearest years and reloads', async () => {
    mockedBestYears.mockResolvedValue([2024, 2028, 2025]);
    mockedList.mockResolvedValue([]);

    const { user } = renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: '2026' })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2025' })).toHaveProperty('disabled', false),
    );
    expect(screen.getByRole('button', { name: '2028' })).toHaveProperty('disabled', false);

    await user.click(screen.getByRole('button', { name: '2028' }));

    expect(await screen.findByRole('heading', { level: 1, name: '2028' })).toBeTruthy();
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith({
        best: true,
        year: 2028,
        order: 'oldest',
        limit: 1000,
      }),
    );
    expect(mockedBestYears).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2025' })).toHaveProperty('disabled', false),
    );
    expect(screen.getByRole('button', { name: '2029' })).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('button', { name: '2025' }));

    expect(await screen.findByRole('heading', { level: 1, name: '2025' })).toBeTruthy();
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

    expect(await screen.findByText('No clips marked best in 2026 yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '2025' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '2027' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Play them all' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('groups clips into chronological months with 18px headings, oldest first', async () => {
    mockedList.mockResolvedValueOnce([
      mk('march', '2026-03-05'),
      mk('jan-late', '2026-01-20', { time_of_day: '18:30' }),
      mk('jan-early', '2026-01-02', { time_of_day: '08:15' }),
    ]);

    const { container } = renderPage();

    const january = await screen.findByRole('heading', { level: 2, name: 'January' });
    expect(getComputedStyle(january).fontSize).toBe('18px');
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

  it('shows each clip as a card with its note and box names, and no old labels or dashes', async () => {
    mockedList.mockResolvedValueOnce([
      mk('clip-1', '2026-07-04', {
        file_name: 'CLIP_0001.MP4',
        description: 'Jumped off the fake dock',
        events: [BIRTHDAY],
        boxes: [LAKE, SECOND_BOX],
      }),
      mk('clip-2', '2026-07-05', {
        file_name: 'CLIP_0002.MP4',
        description: undefined,
        boxes: [],
      }),
    ]);

    const { container } = renderPage();

    const link = await screen.findByRole('link', { name: 'CLIP_0001.MP4, 4 Jul, Best' });
    expect(link.getAttribute('href')).toBe('/videos/clip-1');
    expect(link.querySelector('img')).toBeTruthy();

    const note = screen.getByText('Jumped off the fake dock');
    const boxes = screen.getByText('Sample Lake Trip, Fake Second Box');
    expect(note.compareDocumentPosition(boxes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(getComputedStyle(boxes).fontSize).toBe('13px');

    const text = container.textContent ?? '';
    expect(text).not.toContain('Events:');
    expect(text).not.toContain('Boxes:');
    expect(text).not.toContain('Note:');
    expect(text).not.toContain('—');
  });

  it('opens the shared player with every clip when Play them all is pressed', async () => {
    mockedList.mockResolvedValueOnce([
      mk('second', '2026-05-01', { file_name: 'CLIP_0002.MP4' }),
      mk('first', '2026-02-01', { file_name: 'CLIP_0001.MP4' }),
    ]);

    const { user } = renderPage();

    await screen.findByText('2 clips, from every box');
    await user.click(screen.getByRole('button', { name: 'Play them all' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Best of 2026')).toBeTruthy();
    expect(within(dialog).getByTestId('player').textContent).toBe('CLIP_0001.MP4');
    expect(within(dialog).getByText('1 of 2')).toBeTruthy();
    expect(videoApi.markReviewed).not.toHaveBeenCalled();
  });

  it('shows loading, empty and error states', async () => {
    mockedList.mockReturnValueOnce(new Promise(() => undefined));
    const loading = renderPage();
    expect(screen.getByText('Loading Best clips…')).toBeTruthy();
    loading.unmount();

    mockedList.mockResolvedValueOnce([]);
    const empty = renderPage();
    expect(await screen.findByText('No clips marked best in 2026 yet.')).toBeTruthy();
    empty.unmount();

    mockedList.mockRejectedValueOnce(new Error('Server unavailable'));
    renderPage();
    expect(await screen.findByText('Server unavailable')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('sends the year with best_only true and the Best count, with no Best only row', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Best of 2026',
      video_count: 2,
    });
    mockedList.mockResolvedValueOnce([
      mk('clip-1', '2026-07-04', {
        file_name: 'CLIP_0001.MP4',
        original_file_path: '/originals/CLIP_0001.MOV',
        boxes: [LAKE],
      }),
      mk('clip-2', '2026-08-01'),
    ]);

    const { user } = renderPage();

    const folder = await screen.findByRole('textbox', { name: /^Folder/ });
    expect(folder).toHaveProperty('value', 'Best of 2026');
    expect(screen.getByText('Best of 2026 · 2 clips')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Only the clips marked best' })).toBeNull();
    expect(screen.queryByText('Only the clips marked best')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Use the original files' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Copy 2 clips' }));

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

  it('offers only Mark best in the card menu, and Unmark best lowers the Copy count', async () => {
    mockedList.mockResolvedValueOnce([
      mk('clip-1', '2026-07-04', { file_name: 'CLIP_0001.MP4', boxes: [LAKE] }),
      mk('clip-2', '2026-08-01', { file_name: 'CLIP_0002.MP4' }),
    ]);
    mockedSetBest.mockResolvedValueOnce(
      mk('clip-1', '2026-07-04', { file_name: 'CLIP_0001.MP4', is_best: false, boxes: [LAKE] }),
    );

    const { user } = renderPage();

    expect(await screen.findByRole('button', { name: 'Copy 2 clips' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    const unmark = await screen.findByRole('menuitem', { name: 'Unmark best' });
    expect(screen.queryByRole('menuitem', { name: 'Edit note' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Take out of this box' })).toBeNull();

    await user.click(unmark);

    await waitFor(() => expect(mockedSetBest).toHaveBeenCalledWith('clip-1', false));
    expect(await screen.findByRole('button', { name: 'Copy 1 clip' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CLIP_0001.MP4, 4 Jul' })).toBeTruthy();
  });
});
