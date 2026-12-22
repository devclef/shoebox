// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { list: vi.fn(), setBest: vi.fn(), updateVideo: vi.fn() },
  shoeboxApi: { getShoebox: vi.fn(), removeVideoFromShoebox: vi.fn() },
  exportApi: { exportVideos: vi.fn() },
}));

import { exportApi, shoeboxApi, videoApi } from '../api/client';
import BoxPage, { BOX_CLIPS_PAGE, fetchAllBoxClips } from './BoxPage';

const mockedList = vi.mocked(videoApi.list);
const mockedGetShoebox = vi.mocked(shoeboxApi.getShoebox);
const mockedExportVideos = vi.mocked(exportApi.exportVideos);

const mk = (
  id: string,
  localDate = '2026-01-01',
  originalFilePath: string | null = null,
): Clip =>
  ({
    id,
    file_name: `${id}.mp4`,
    file_path: `/v/${id}.mp4`,
    title: `Title ${id}`,
    missing: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    local_date: localDate,
    time_of_day: '10:00',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    original_file_path: originalFilePath,
    boxes: [],
    events: [],
  }) as Clip;

const fullPage = (): Clip[] =>
  Array.from({ length: BOX_CLIPS_PAGE }, (_, i) => mk(`a${i}`));

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('fetchAllBoxClips', () => {
  it('returns clips from both pages and never asks for a third', async () => {
    const first = fullPage();
    const second = [mk('b0', '2026-02-01'), mk('b1', '2026-02-01')];
    mockedList.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

    const result = await fetchAllBoxClips('box-1');

    expect(result).toHaveLength(BOX_CLIPS_PAGE + 2);
    expect(result.slice(0, BOX_CLIPS_PAGE)).toEqual(first);
    expect(result.slice(BOX_CLIPS_PAGE)).toEqual(second);
    expect(mockedList).toHaveBeenCalledTimes(2);
  });

  it('passes box, order, limit and a growing offset', async () => {
    mockedList.mockResolvedValueOnce(fullPage()).mockResolvedValueOnce([mk('b0')]);

    await fetchAllBoxClips('box-9');

    expect(mockedList).toHaveBeenNthCalledWith(1, {
      box: 'box-9',
      order: 'oldest',
      limit: BOX_CLIPS_PAGE,
      offset: 0,
    });
    expect(mockedList).toHaveBeenNthCalledWith(2, {
      box: 'box-9',
      order: 'oldest',
      limit: BOX_CLIPS_PAGE,
      offset: BOX_CLIPS_PAGE,
    });
  });

  it('makes exactly one call for a Box smaller than one page', async () => {
    mockedList.mockResolvedValueOnce([mk('c0'), mk('c1')]);

    const result = await fetchAllBoxClips('box-2');

    expect(result).toHaveLength(2);
    expect(mockedList).toHaveBeenCalledTimes(1);
  });
});

describe('BoxPage', () => {
  const box = { id: 'box-3', name: 'Big Box' };

  function mockBox(clips: Clip[]) {
    mockedGetShoebox.mockResolvedValueOnce(box as never);
    mockedList.mockResolvedValueOnce(clips);
  }

  function renderBox(boxId = 'box-3') {
    const user = userEvent.setup();
    render(
      <ChakraProvider>
        <MemoryRouter initialEntries={[`/boxes/${boxId}`]}>
          <Routes>
            <Route path="/boxes/:id" element={<BoxPage />} />
          </Routes>
        </MemoryRouter>
      </ChakraProvider>
    );
    return { user };
  }

  it('shows a clip that only exists on the second page', async () => {
    mockedGetShoebox.mockResolvedValueOnce({ id: 'box-3', name: 'Big Box' } as never);
    mockedList
      .mockResolvedValueOnce(fullPage())
      .mockResolvedValueOnce([mk('late', '2026-03-05')]);

    render(
      <ChakraProvider>
        <MemoryRouter initialEntries={['/boxes/box-3']}>
          <Routes>
            <Route path="/boxes/:id" element={<BoxPage />} />
          </Routes>
        </MemoryRouter>
      </ChakraProvider>
    );

    expect(await screen.findByText('Title late')).toBeTruthy();
    expect(screen.getByText('2026-03-05')).toBeTruthy();
    expect(mockedList).toHaveBeenCalledTimes(2);
  });

  it('passes the Box name to the Send to Resolve project name field', async () => {
    mockBox([mk('a0')]);
    renderBox();

    const project = await screen.findByRole('textbox', {
      name: /Project name/,
    });
    expect(project).toHaveProperty('value', 'Big Box');
  });

  it('offers Use original files when any clip has an original path', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Big Box',
      video_count: 2,
    });
    mockBox([
      mk('plain', '2026-03-05'),
      mk('original', '2026-03-06', '/originals/original.mov'),
    ]);
    const { user } = renderBox();

    const useOriginals = (await screen.findByRole('checkbox', {
      name: 'Use original files',
    })) as HTMLInputElement;
    expect(useOriginals.checked).toBe(false);

    await user.click(useOriginals);
    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { box: 'box-3' },
      project_name: 'Big Box',
      use_original_files: true,
      number_by_date: true,
      notes_file: true,
      best_only: false,
    });
  });

  it('hides Use original files when no clip has an original path', async () => {
    mockBox([mk('plain', '2026-03-05'), mk('other', '2026-03-06')]);
    renderBox();

    await screen.findByRole('textbox', { name: /Project name/ });
    expect(
      screen.queryByRole('checkbox', { name: 'Use original files' })
    ).toBeNull();
  });

  it('exports with filter.box and the Box name, then shows the count and path', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/2026-12-22_08-00-00_Big Box',
      video_count: 2,
    });
    mockBox([mk('a0'), mk('a1')]);
    const { user } = renderBox();

    await screen.findByRole('textbox', { name: /Project name/ });
    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    await waitFor(() =>
      expect(mockedExportVideos).toHaveBeenCalledWith({
        filter: { box: 'box-3' },
        project_name: 'Big Box',
        use_original_files: false,
        number_by_date: true,
        notes_file: true,
        best_only: false,
      })
    );
    expect(await screen.findByText('Copied 2 clips to')).toBeTruthy();
    expect(
      screen.getByText('/exports/2026-12-22_08-00-00_Big Box')
    ).toBeTruthy();
  });

  it("shows the server's error text when the Box export fails", async () => {
    mockedExportVideos.mockRejectedValueOnce({
      response: { data: { error: 'Export folder is not writable' } },
    });
    mockBox([mk('a0')]);
    const { user } = renderBox();

    await screen.findByRole('textbox', { name: /Project name/ });
    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    expect(
      await screen.findByText('Export folder is not writable')
    ).toBeTruthy();
  });
});
