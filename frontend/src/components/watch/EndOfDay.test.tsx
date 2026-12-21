// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, DayDetail } from '../../api/client';

vi.mock('../../api/client', () => ({
  dayApi: { get: vi.fn(), setNote: vi.fn() },
  videoApi: { restore: vi.fn() },
}));

import { dayApi, videoApi } from '../../api/client';
import { localToday } from '../../review/format';
import { EndOfDay } from './EndOfDay';

const DAY = '2026-01-02';

const clip = (n: number, over: Partial<Clip> = {}): Clip => {
  const name = `CLIP_${String(n).padStart(4, '0')}.MP4`;
  return {
    id: `clip-${n}`,
    file_path: `/videos/${name}`,
    file_name: name,
    missing: false,
    created_at: '2026-01-02T09:00:00Z',
    updated_at: '2026-01-02T09:00:00Z',
    thumbnail_path: `/thumbnails/${name}.jpg`,
    duration: 60000,
    local_date: DAY,
    time_of_day: '09:00',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    boxes: [],
    events: [],
    ...over,
  };
};

const mkDetail = (over: Partial<DayDetail> = {}): DayDetail => ({
  day: {
    date: DAY,
    clip_count: 0,
    unreviewed_count: 0,
    reviewed_count: 0,
    best_count: 0,
    short_count: 0,
    thrown_out_count: 0,
    total_duration_ms: 0,
    events: [],
    has_note: false,
    review_state: 'not_started',
  },
  note: null,
  clips: [],
  short_clips: [],
  thrown_out: [],
  summary: {
    reviewed: 0,
    boxed: [],
    best: 0,
    with_note: 0,
    thrown_out: 0,
    still_unreviewed: 0,
  },
  next_day: null,
  previous_day: null,
  ...over,
});

const renderEnd = () => {
  const onWatchThem = vi.fn();
  render(
    <ChakraProvider>
      <MemoryRouter>
        <EndOfDay day={DAY} onWatchThem={onWatchThem} />
      </MemoryRouter>
    </ChakraProvider>,
  );
  return { onWatchThem, user: userEvent.setup() };
};

const summaryRow = (label: string): HTMLElement =>
  screen.getByText(label).closest('li') as HTMLElement;

describe('EndOfDay', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(dayApi.setNote).mockResolvedValue({ date: DAY, note: null });
    vi.mocked(videoApi.restore).mockResolvedValue(clip(1));
  });
  afterEach(() => cleanup());

  it('loads the day and shows every summary count and Box name', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(
      mkDetail({
        summary: {
          reviewed: 7,
          boxed: [
            { id: 'box-lake', name: 'Sample Lake Trip', count: 4 },
            { id: 'box-bday', name: 'Test Birthday', count: 2 },
          ],
          best: 3,
          with_note: 2,
          thrown_out: 1,
          still_unreviewed: 5,
        },
      }),
    );
    renderEnd();

    expect(await screen.findByRole('heading', { name: `End of ${DAY}` })).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledWith(DAY, localToday());
    expect(within(summaryRow('Reviewed')).getByText('7')).toBeTruthy();
    expect(within(summaryRow('Sample Lake Trip')).getByText('4')).toBeTruthy();
    expect(within(summaryRow('Test Birthday')).getByText('2')).toBeTruthy();
    expect(within(summaryRow('Best')).getByText('3')).toBeTruthy();
    expect(within(summaryRow('With a Note')).getByText('2')).toBeTruthy();
    expect(within(summaryRow('Thrown out')).getByText('1')).toBeTruthy();
    expect(
      within(screen.getByText('Still unreviewed').parentElement as HTMLElement).getByText('5'),
    ).toBeTruthy();
  });

  it('restores a thrown-out clip and shows the refreshed thumbnails', async () => {
    vi.mocked(dayApi.get)
      .mockResolvedValueOnce(
        mkDetail({
          thrown_out: [
            clip(1, { discarded_at: '2026-01-02T11:00:00Z' }),
            clip(2, { discarded_at: '2026-01-02T11:01:00Z' }),
          ],
          summary: {
            reviewed: 0,
            boxed: [],
            best: 0,
            with_note: 0,
            thrown_out: 2,
            still_unreviewed: 0,
          },
        }),
      )
      .mockResolvedValueOnce(
        mkDetail({
          thrown_out: [clip(2, { discarded_at: '2026-01-02T11:01:00Z' })],
          summary: {
            reviewed: 0,
            boxed: [],
            best: 0,
            with_note: 0,
            thrown_out: 1,
            still_unreviewed: 0,
          },
        }),
      );
    const { user } = renderEnd();

    const first = await screen.findByAltText('CLIP_0001.MP4');
    expect(first.getAttribute('src')).toBe('/thumbnails/CLIP_0001.MP4.jpg');
    expect(screen.getByAltText('CLIP_0002.MP4')).toBeTruthy();

    await user.click(screen.getAllByRole('button', { name: 'Undo throw out' })[0]);

    await waitFor(() => expect(videoApi.restore).toHaveBeenCalledWith('clip-1'));
    await waitFor(() => expect(screen.queryByAltText('CLIP_0001.MP4')).toBeNull());
    expect(screen.getByAltText('CLIP_0002.MP4')).toBeTruthy();
    expect(within(summaryRow('Thrown out')).getByText('1')).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledTimes(2);
  });

  it('saves the day note through dayApi.setNote on blur', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(
      mkDetail({ note: 'Rainy morning at Sample Lake' }),
    );
    const { user } = renderEnd();

    const field = await screen.findByRole('textbox', { name: 'Day note' });
    expect((field as HTMLTextAreaElement).value).toBe('Rainy morning at Sample Lake');
    await user.clear(field);
    await user.type(field, 'Sunny afternoon');
    await user.tab();

    await waitFor(() =>
      expect(dayApi.setNote).toHaveBeenCalledWith(DAY, 'Sunny afternoon'),
    );
  });

  it('passes the latest day to Watch them', async () => {
    const detail = mkDetail({
      clips: [clip(1), clip(2, { reviewed_at: '2026-01-02T10:00:00Z' })],
      summary: {
        reviewed: 1,
        boxed: [],
        best: 0,
        with_note: 0,
        thrown_out: 0,
        still_unreviewed: 1,
      },
    });
    vi.mocked(dayApi.get).mockResolvedValue(detail);
    const { onWatchThem, user } = renderEnd();

    await user.click(await screen.findByRole('button', { name: 'Watch them' }));
    expect(onWatchThem).toHaveBeenCalledWith(detail);
  });

  it('links Next day and Back to Home', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(mkDetail({ next_day: '2026-01-03' }));
    renderEnd();

    expect(
      (await screen.findByRole('link', { name: 'Next day' })).getAttribute('href'),
    ).toBe('/watch/2026-01-03');
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/');
  });

  it('hides Next day when next_day is null', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(mkDetail({ next_day: null }));
    renderEnd();

    expect(await screen.findByRole('link', { name: 'Back to Home' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Next day' })).toBeNull();
  });
});
