// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import type { Clip } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { list: vi.fn(), setBest: vi.fn(), updateVideo: vi.fn() },
  shoeboxApi: { getShoebox: vi.fn(), removeVideoFromShoebox: vi.fn() },
  exportApi: { exportVideos: vi.fn() },
}));

import { shoeboxApi, videoApi } from '../api/client';
import BoxPage, { BOX_CLIPS_PAGE, fetchAllBoxClips } from './BoxPage';

const mockedList = vi.mocked(videoApi.list);
const mockedGetShoebox = vi.mocked(shoeboxApi.getShoebox);

const mk = (id: string, localDate = '2026-01-01'): Clip =>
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
});
