// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, NamedRef } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { list: vi.fn(), setBest: vi.fn(), updateVideo: vi.fn(), markReviewed: vi.fn() },
  shoeboxApi: { getShoebox: vi.fn(), removeVideoFromShoebox: vi.fn() },
  exportApi: { exportVideos: vi.fn() },
  eventSpanApi: { list: vi.fn() },
}));
vi.mock('../components/watch/VideoPlayer', () => ({
  VideoPlayer: ({ fileName }: { fileName: string }) => <p data-testid="player">{fileName}</p>,
}));

import { eventSpanApi, exportApi, shoeboxApi, videoApi } from '../api/client';
import BoxPage, { BOX_CLIPS_PAGE, fetchAllBoxClips } from './BoxPage';

const mockedList = vi.mocked(videoApi.list);
const mockedGetShoebox = vi.mocked(shoeboxApi.getShoebox);
const mockedExportVideos = vi.mocked(exportApi.exportVideos);
const mockedSpans = vi.mocked(eventSpanApi.list);

const CAMP: NamedRef = { id: 'ev-camp', name: 'Fake Camp Week' };

const mk = (
  id: string,
  localDate = '2026-01-01',
  originalFilePath: string | null = null,
  extra: Partial<Clip> = {},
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
    ...extra,
  }) as Clip;

const fullPage = (): Clip[] =>
  Array.from({ length: BOX_CLIPS_PAGE }, (_, i) => mk(`a${i}`));

// jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
const originalScrollTo = Element.prototype.scrollTo;

beforeEach(() => {
  vi.resetAllMocks();
  mockedSpans.mockResolvedValue([]);
  Element.prototype.scrollTo = () => undefined;
});

afterEach(() => {
  cleanup();
  Element.prototype.scrollTo = originalScrollTo;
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

  function LocationProbe() {
    const location = useLocation();
    return <p data-testid="location">{location.search}</p>;
  }

  function renderBox(boxId = 'box-3', search = '') {
    const user = userEvent.setup();
    render(
      <ChakraProvider>
        <MemoryRouter initialEntries={[`/boxes/${boxId}${search}`]}>
          <Routes>
            <Route
              path="/boxes/:id"
              element={
                <>
                  <BoxPage />
                  <LocationProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </ChakraProvider>
    );
    return { user };
  }

  const clipLinks = () =>
    screen
      .queryAllByRole('link')
      .map((link) => (link.getAttribute('aria-label') ?? '').split(',')[0]);

  const location = () => screen.getByTestId('location').textContent;

  it('shows a clip that only exists on the second page', async () => {
    mockedGetShoebox.mockResolvedValueOnce({ id: 'box-3', name: 'Big Box' } as never);
    mockedList
      .mockResolvedValueOnce(fullPage())
      .mockResolvedValueOnce([mk('late', '2026-03-05')]);

    renderBox();

    expect(await screen.findByRole('link', { name: /^late\.mp4, 5 Mar/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'March 2026 · 1 clip' })).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(BOX_CLIPS_PAGE + 1);
    expect(mockedList).toHaveBeenCalledTimes(2);
    // A full page of clip cards takes over 1s alone and passed 5s in a busy full run.
  }, 15_000);

  it('shows the header with the Box name as h1 and the count line', async () => {
    mockBox([mk('a0'), mk('a1', '2026-01-02', null, { is_best: true })]);
    renderBox();

    expect(await screen.findByRole('heading', { level: 1, name: 'Big Box' })).toBeTruthy();
    expect(screen.getByText('2 clips · 1 marked best')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Best only' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play the box' })).toBeTruthy();
  });

  it('passes the Box name to the Send to Resolve project name field', async () => {
    mockBox([mk('a0')]);
    renderBox();

    const project = await screen.findByRole('textbox', {
      name: /^Folder/,
    });
    expect(project).toHaveProperty('value', 'Big Box');
  });

  it('opens with the URL filter chosen, shows matching clips and exports that filter', async () => {
    mockedExportVideos.mockResolvedValueOnce({ export_path: '/exports/Big Box', video_count: 1 });
    mockBox([
      mk('camp-best', '2026-12-18', null, { is_best: true, events: [CAMP] }),
      mk('camp-plain', '2026-12-19', null, { events: [CAMP] }),
      mk('other-best', '2026-11-02', null, { is_best: true }),
    ]);
    const { user } = renderBox('box-3', '?event=ev-camp&best=1');

    const nav = await screen.findByRole('navigation', { name: 'Show' });
    const chosen = within(nav)
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(chosen.map((b) => b.textContent)).toEqual(['Fake Camp Week']);
    expect((screen.getByRole('checkbox', { name: 'Best only' }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(clipLinks()).toEqual(['camp-best.mp4']);

    expect(screen.getByText('Big Box · Fake Camp Week · 1 clip')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy 1 clip' }));
    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: { box: 'box-3', event: 'ev-camp' },
        project_name: 'Big Box Fake Camp Week',
        best_only: true,
      }),
    );
  });

  it('keeps one chip chosen and writes the choice to the URL', async () => {
    mockBox([
      mk('camp', '2026-12-18', null, { events: [CAMP] }),
      mk('old', '2025-06-01'),
    ]);
    const { user } = renderBox();

    const nav = await screen.findByRole('navigation', { name: 'Show' });
    expect(clipLinks().sort()).toEqual(['camp.mp4', 'old.mp4']);

    await user.click(within(nav).getByRole('button', { name: 'All of 2025' }));
    expect(location()).toBe('?year=2025');
    expect(clipLinks()).toEqual(['old.mp4']);
    const pressed = within(nav)
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.textContent)).toEqual(['All of 2025']);

    await user.click(screen.getByRole('checkbox', { name: 'Best only' }));
    expect(location()).toBe('?year=2025&best=1');
  });

  it('groups clips under an event heading with its day range', async () => {
    mockedSpans.mockResolvedValue([
      { ...CAMP, first_day: '2026-12-17', last_day: '2026-12-20' },
    ]);
    mockBox([mk('camp', '2026-12-18', null, { events: [CAMP] })]);
    renderBox();

    expect(
      await screen.findByRole('heading', { name: 'Fake Camp Week · 17 to 20 December · 1 clip' }),
    ).toBeTruthy();
  });

  it('says so when the box is empty', async () => {
    mockBox([]);
    renderBox();

    expect(await screen.findByText('Nothing in this box yet.')).toBeTruthy();
    expect(screen.queryByText('No clips here.')).toBeNull();
  });

  it('says so when the filter shows nothing and goes back to Everything', async () => {
    mockBox([mk('plain', '2026-03-05'), mk('other', '2026-03-06')]);
    const { user } = renderBox('box-3', '?best=1');

    expect(await screen.findByText('No clips here.')).toBeTruthy();
    expect(clipLinks()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Back to Everything' }));
    expect(location()).toBe('');
    expect(clipLinks().sort()).toEqual(['other.mp4', 'plain.mp4']);
  });

  it('marks a clip best from the card menu', async () => {
    const clip = mk('c1', '2026-03-05');
    vi.mocked(videoApi.setBest).mockResolvedValueOnce({ ...clip, is_best: true });
    mockBox([clip]);
    const { user } = renderBox();

    await user.click(await screen.findByRole('button', { name: 'More for c1.mp4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark best' }));

    await waitFor(() => expect(videoApi.setBest).toHaveBeenCalledWith('c1', true));
    expect(await screen.findByText('1 clip · 1 marked best')).toBeTruthy();
  });

  it('edits a note from the card menu', async () => {
    const clip = mk('c1', '2026-03-05', null, { description: 'Old fake note' });
    vi.mocked(videoApi.updateVideo).mockResolvedValueOnce({
      ...clip,
      description: 'New fake note',
    } as never);
    mockBox([clip]);
    const { user } = renderBox();

    await user.click(await screen.findByRole('button', { name: 'More for c1.mp4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit note' }));
    const field = screen.getByRole('textbox', { name: 'Note for c1.mp4' });
    await user.clear(field);
    await user.type(field, 'New fake note');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(videoApi.updateVideo).toHaveBeenCalledWith('c1', { description: 'New fake note' }),
    );
    expect(await screen.findByText('New fake note')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Note for c1.mp4' })).toBeNull();
  });

  it('takes a clip out of the box from the card menu', async () => {
    vi.mocked(shoeboxApi.removeVideoFromShoebox).mockResolvedValueOnce(undefined as never);
    mockBox([mk('c1', '2026-03-05'), mk('c2', '2026-03-06')]);
    const { user } = renderBox();

    await user.click(await screen.findByRole('button', { name: 'More for c1.mp4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take out of this box' }));

    await waitFor(() =>
      expect(shoeboxApi.removeVideoFromShoebox).toHaveBeenCalledWith('box-3', 'c1'),
    );
    await waitFor(() => expect(clipLinks()).toEqual(['c2.mp4']));
  });

  it('plays the clips showing, in the order shown, without marking them reviewed', async () => {
    mockBox([
      mk('camp', '2026-12-18', null, { events: [CAMP] }),
      mk('old', '2025-06-01'),
    ]);
    const { user } = renderBox('box-3', '?year=2025');

    await user.click(await screen.findByRole('button', { name: 'Play the box' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('player').textContent).toBe('old.mp4');
    expect(within(dialog).getByText('1 of 1')).toBeTruthy();
    expect(videoApi.markReviewed).not.toHaveBeenCalled();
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
      name: 'Use the original files',
    })) as HTMLInputElement;
    expect(useOriginals.checked).toBe(false);

    await user.click(useOriginals);
    await user.click(screen.getByRole('button', { name: /^Copy \d+ clips?$/ }));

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

    await screen.findByRole('textbox', { name: /^Folder/ });
    expect(
      screen.queryByRole('checkbox', { name: 'Use the original files' })
    ).toBeNull();
  });

  it('exports with filter.box and the Box name, then shows the count and path', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/2026-12-22_08-00-00_Big Box',
      video_count: 2,
    });
    mockBox([mk('a0'), mk('a1')]);
    const { user } = renderBox();

    await screen.findByRole('textbox', { name: /^Folder/ });
    await user.click(screen.getByRole('button', { name: /^Copy \d+ clips?$/ }));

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

    await screen.findByRole('textbox', { name: /^Folder/ });
    await user.click(screen.getByRole('button', { name: /^Copy \d+ clips?$/ }));

    expect(
      await screen.findByText('Export folder is not writable')
    ).toBeTruthy();
  });
});
