// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, DayDetail } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: {
    list: vi.fn(),
    markReviewed: vi.fn(),
    discard: vi.fn(),
    bulkDiscard: vi.fn(),
    setBest: vi.fn(),
    setState: vi.fn(),
    restore: vi.fn(),
  },
  dayApi: { get: vi.fn(), strip: vi.fn(), setNote: vi.fn() },
  shoeboxApi: {
    getShoeboxes: vi.fn(),
    addVideoToShoebox: vi.fn(),
    removeVideoFromShoebox: vi.fn(),
    createShoebox: vi.fn(),
  },
}));

// Heavy children are replaced with small markers.
vi.mock('../components/watch/VideoPlayer', () => ({
  VideoPlayer: ({ fileName }: { fileName: string }) => <p data-testid="player">{fileName}</p>,
}));
vi.mock('../components/watch/AroundThisDay', () => ({ AroundThisDay: () => null }));
vi.mock('../components/watch/ControlColumn', () => ({
  ControlColumn: ({ onNext, position, total }: { onNext: () => void; position: number; total: number }) => (
    <div>
      <span>{`Clip ${position} of ${total}`}</span>
      <button onClick={onNext}>Next clip</button>
    </div>
  ),
}));

import { dayApi, shoeboxApi, videoApi } from '../api/client';
import { localToday } from '../review/format';
import WatchDayPage from './WatchDayPage';

const mk = (id: string, short = false): Clip =>
  ({
    id,
    file_name: `${id}.mp4`,
    file_path: `/v/${id}.mp4`,
    thumbnail_path: `/t/${id}.jpg`,
    time_of_day: '10:00',
    duration: 60000,
    is_short: short,
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    boxes: [],
    events: [],
  }) as unknown as Clip;

const detail = (clips: Clip[], short_clips: Clip[]): DayDetail => ({
  day: {
    date: '2026-01-02',
    clip_count: clips.length,
    unreviewed_count: clips.filter((c) => c.reviewed_at === null).length,
    reviewed_count: clips.filter((c) => c.reviewed_at !== null).length,
    best_count: clips.filter((c) => c.is_best).length,
    short_count: short_clips.length,
    thrown_out_count: 0,
    total_duration_ms: 0,
    events: [],
    has_note: false,
    review_state: 'not_started',
  },
  note: null,
  clips,
  short_clips,
  thrown_out: [],
  summary: {
    reviewed: clips.filter((c) => c.reviewed_at !== null).length,
    boxed: [],
    best: clips.filter((c) => c.is_best).length,
    with_note: 0,
    thrown_out: 0,
    still_unreviewed: clips.filter((c) => c.reviewed_at === null).length,
  },
  next_day: null,
  previous_day: null,
});

const renderPage = () => {
  render(
    <ChakraProvider>
      <MemoryRouter initialEntries={['/watch/2026-01-02']}>
        <Routes>
          <Route path="/watch/:day" element={<WatchDayPage />} />
        </Routes>
      </MemoryRouter>
    </ChakraProvider>,
  );
  return userEvent.setup();
};

describe('WatchDayPage short clips phase', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(videoApi.markReviewed).mockImplementation(async (id: string) => ({
      ...mk(id),
      reviewed_at: '2026-01-02T10:00:00Z',
    }));
  });
  afterEach(() => cleanup());

  it('goes straight to the end phase when there are no short clips', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('only')], []));
    const user = renderPage();
    await screen.findByText('only.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByText('End of 2026-01-02')).toBeTruthy();
    expect(screen.queryByText('Short clips')).toBeNull();
  });

  it('shows the Short clips phase after the last long clip', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('long1')], [mk('tiny1')]));
    const user = renderPage();
    await screen.findByText('long1.mp4');
    expect(screen.queryByText('Short clips')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    expect(screen.queryByText(/^End of/)).toBeNull();
  });

  it('never queues a short clip one by one; it appears only in the tray', async () => {
    const longs = [mk('longA'), mk('longB')];
    const shorts = [mk('tinyA')];
    vi.mocked(dayApi.get).mockResolvedValue(detail(longs, shorts));
    // An unfiltered list would hold both kinds; the page must not use it for the queue.
    vi.mocked(videoApi.list).mockResolvedValue({ videos: [...longs, ...shorts] } as never);
    const user = renderPage();

    await screen.findByText('longA.mp4');
    expect(screen.getByText('Clip 1 of 2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await screen.findByText('longB.mp4');
    expect(screen.getByText('Clip 2 of 2')).toBeTruthy();
    expect(screen.queryByText('tinyA.mp4')).toBeNull();
    expect(videoApi.list).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await screen.findByRole('heading', { name: 'Short clips' });
    expect(screen.queryByTestId('player')).toBeNull();
    await waitFor(() => expect(screen.getByAltText('tinyA.mp4')).toBeTruthy());
  });

  it('refetches the day when the last long clip reaches the end', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('only')], []));
    const user = renderPage();

    await screen.findByText('only.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));

    expect(await screen.findByText('End of 2026-01-02')).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledWith('2026-01-02', localToday());
  });

  it('refetches the day after the short clips tray completes', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('long1')], [mk('tiny1', true)]));
    const user = renderPage();

    await screen.findByText('long1.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep' }));

    expect(await screen.findByText('End of 2026-01-02')).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledWith('2026-01-02', localToday());
  });

  it('Watch them restarts the flow with only unreviewed clips', async () => {
    const done = { ...mk('done'), reviewed_at: '2026-01-02T10:00:00Z' };
    const left = mk('left');
    const shortDone = { ...mk('tinyDone', true), reviewed_at: '2026-01-02T10:00:00Z' };
    const shortLeft = mk('tinyLeft', true);
    const end = detail([done, left], [shortDone, shortLeft]);
    end.summary.still_unreviewed = 2;
    vi.mocked(dayApi.get)
      .mockResolvedValueOnce(detail([done, left], []))
      .mockResolvedValueOnce(end);
    const user = renderPage();

    await screen.findByText('done.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await screen.findByText('left.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));

    await user.click(await screen.findByRole('button', { name: 'Watch them' }));

    expect(await screen.findByText('Clip 1 of 1')).toBeTruthy();
    expect(screen.getByTestId('player').textContent).toBe('left.mp4');
    expect(screen.queryByRole('button', { name: /done\.mp4/ })).toBeNull();
    expect(videoApi.markReviewed).toHaveBeenCalledWith('left');
    expect(videoApi.markReviewed).not.toHaveBeenCalledWith('done');

    // The restarted queue then reaches the tray with only its unreviewed clip.
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    expect(screen.getByAltText('tinyLeft.mp4')).toBeTruthy();
    expect(screen.queryByAltText('tinyDone.mp4')).toBeNull();
  });
});
