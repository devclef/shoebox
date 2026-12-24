// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, DayDetail, DaysResponse, EventSummary, NamedRef, StripDay } from '../../api/client';

vi.mock('../../api/client', () => ({
  dayApi: { get: vi.fn(), setNote: vi.fn(), setEvents: vi.fn(), strip: vi.fn(), list: vi.fn() },
  eventSpanApi: { create: vi.fn(), summary: vi.fn() },
  videoApi: { restore: vi.fn() },
}));

import { dayApi, eventSpanApi, videoApi } from '../../api/client';
import { formatLongDay, localToday } from '../../review/format';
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

const CAMP = { id: 'ev-camp', name: 'Fake Camp Week' };
const BIRTHDAY = { id: 'ev-birthday', name: 'Test Birthday' };
const span = (ref: NamedRef) => ({ ...ref, first_day: '2026-01-01', last_day: DAY });

const stripDay = (date: string, events: NamedRef[], clip_count = 5): StripDay => ({
  date,
  clip_count,
  unreviewed_count: 0,
  best_count: 0,
  events,
  is_around: date === DAY,
});

const mkDays = (newDates: string[], olderDays = 0): DaysResponse => ({
  today: DAY,
  window_days: 30,
  new: newDates.map((date) => ({ ...mkDetail().day, date, unreviewed_count: 2 })),
  older: { day_count: olderDays, clip_count: olderDays * 3, days: [] },
  boxes: [],
  best_years: [],
});

const conflict = (message: string) =>
  Object.assign(new Error('Request failed with status code 409'), {
    isAxiosError: true,
    response: { status: 409, data: { error: { message, code: 409 } } },
  });

const summaryOf = (over: Partial<DayDetail['summary']>) => ({ ...mkDetail().summary, ...over });

/** Holds the day's Events the way the page does. */
const renderEnd = (initial: NamedRef[] = []) => {
  const spies = {
    onEventsChange: vi.fn(),
    onWatchThem: vi.fn(),
    onPlayKeepers: vi.fn(),
    onUndo: vi.fn(),
  };
  const Harness = () => {
    const [events, setEvents] = useState(initial);
    return (
      <EndOfDay
        day={DAY}
        {...spies}
        events={events}
        onEventsChange={(saved) => {
          spies.onEventsChange(saved);
          setEvents(saved);
        }}
        canUndo
        saving={false}
      />
    );
  };
  const view = render(
    <ChakraProvider>
      <MemoryRouter>
        <Harness />
      </MemoryRouter>
    </ChakraProvider>,
  );
  return { ...spies, view, user: userEvent.setup() };
};

const button = (name: string | RegExp) => screen.findByRole('button', { name });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(dayApi.get).mockResolvedValue(mkDetail());
  vi.mocked(dayApi.setNote).mockResolvedValue({ date: DAY, note: null });
  vi.mocked(dayApi.strip).mockResolvedValue({ around: DAY, days: [] });
  vi.mocked(dayApi.list).mockResolvedValue(mkDays([]));
  vi.mocked(eventSpanApi.summary).mockResolvedValue({
    day_count: 4,
    clip_count: 119,
  } as EventSummary);
  vi.mocked(videoApi.restore).mockResolvedValue(clip(1));
});
afterEach(() => cleanup());

describe('EndOfDay', () => {
  it('shows the day, its counts and all six groups in order', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(
      mkDetail({
        clips: [clip(3, { reviewed_at: '2026-01-02T10:00:00Z' })],
        thrown_out: [clip(1), clip(2)],
        summary: summaryOf({
          reviewed: 16,
          best: 4,
          thrown_out: 2,
          boxed: [
            { id: 'box-bday', name: 'Test Birthday Box', count: 2 },
            { id: 'box-lake', name: 'Sample Lake Trip', count: 11 },
          ],
        }),
      }),
    );
    const { onPlayKeepers, onUndo, user } = renderEnd();

    const parts = [
      await screen.findByText("You've watched it all"),
      screen.getByRole('heading', { level: 1, name: `That's ${formatLongDay(DAY)}` }),
      screen.getByText('18 clips watched · 16 kept, 4 of them marked best · 2 thrown out'),
      screen.getByRole('heading', { level: 2, name: 'What was this day?' }),
      screen.getByRole('link', { name: /Sample Lake Trip\s*11 added/ }),
      screen.getByLabelText('Write on the back of the day'),
      screen.getByText('Optional. It stays with every clip from this day.'),
      await screen.findByRole('link', { name: "You're caught up. Done for today" }),
      screen.getByRole('button', { name: "Play the day's keepers again" }),
      screen.getByRole('link', { name: 'Open Sample Lake Trip' }),
      screen.getByRole('button', { name: 'See the 2 thrown out' }),
      screen.getByRole('button', { name: 'Undo' }),
    ];
    parts.slice(1).forEach((part, i) => {
      const order = parts[i].compareDocumentPosition(part);
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING, part.textContent ?? '').toBeTruthy();
    });
    expect(dayApi.get).toHaveBeenCalledWith(DAY, localToday());
    expect(parts[4].getAttribute('href')).toBe('/boxes/box-lake');
    expect(parts[9].getAttribute('href')).toBe('/boxes/box-lake');
    expect(screen.getByRole('link', { name: /Test Birthday Box\s*2 added/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Watch them' })).toBeNull();

    await user.click(parts[8]);
    expect(onPlayKeepers).toHaveBeenCalledTimes(1);
    expect(parts[11].getAttribute('aria-keyshortcuts')).toBe('U');
    await user.click(parts[11]);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('leaves out the Boxes and the actions that have nothing to act on', async () => {
    renderEnd();
    await button('A new event');
    expect(screen.queryByRole('region', { name: 'Boxes from this day' })).toBeNull();
    expect(screen.queryByRole('button', { name: /keepers again/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Open / })).toBeNull();
    expect(screen.queryByRole('button', { name: /thrown out/ })).toBeNull();
  });

  it('restores a thrown-out clip and shows the refreshed thumbnails', async () => {
    vi.mocked(dayApi.get)
      .mockResolvedValueOnce(
        mkDetail({ thrown_out: [clip(1), clip(2)], summary: summaryOf({ thrown_out: 2 }) }),
      )
      .mockResolvedValue(
        mkDetail({ thrown_out: [clip(2)], summary: summaryOf({ reviewed: 1, thrown_out: 1 }) }),
      );
    const { user } = renderEnd();

    const see = await button('See the 2 thrown out');
    expect(see.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByAltText('CLIP_0001.MP4')).toBeNull();
    await user.click(see);
    expect(see.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByAltText('CLIP_0001.MP4').getAttribute('src')).toBe(
      '/thumbnails/CLIP_0001.MP4.jpg',
    );

    await user.click(screen.getAllByRole('button', { name: 'Undo throw out' })[0]);

    await waitFor(() => expect(videoApi.restore).toHaveBeenCalledWith('clip-1'));
    await waitFor(() => expect(screen.queryByAltText('CLIP_0001.MP4')).toBeNull());
    expect(screen.getByAltText('CLIP_0002.MP4')).toBeTruthy();
    expect(screen.getByText('2 clips watched · 1 kept · 1 thrown out')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See the 1 thrown out' })).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledTimes(2);
  });

  it('saves the day note on blur, and Escape leaves the field', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(mkDetail({ note: 'Rainy morning at Sample Lake' }));
    const { user } = renderEnd();

    const field = (await screen.findByRole('textbox', {
      name: 'Write on the back of the day',
    })) as HTMLTextAreaElement;
    expect(field.value).toBe('Rainy morning at Sample Lake');
    await user.clear(field);
    await user.type(field, 'Sunny afternoon');
    expect(dayApi.setNote).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');

    expect(document.activeElement).not.toBe(field);
    await waitFor(() => expect(dayApi.setNote).toHaveBeenCalledWith(DAY, 'Sunny afternoon'));
    expect(dayApi.setNote).toHaveBeenCalledTimes(1);
  });

  it('counts the clips still to watch and passes the latest day to Watch them', async () => {
    const detail = mkDetail({ summary: summaryOf({ reviewed: 1, still_unreviewed: 3 }) });
    vi.mocked(dayApi.get).mockResolvedValue(detail);
    const { onWatchThem, user } = renderEnd();

    expect(await screen.findByText('3 clips still to watch')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Watch them' }));
    expect(onWatchThem).toHaveBeenCalledWith(detail);
  });

  it('keeps the heading and the way on when the day fails to load', async () => {
    vi.mocked(dayApi.get).mockRejectedValue(new Error('offline'));
    renderEnd();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not load the end of day summary.',
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(await screen.findByRole('link', { name: /caught up/ })).toBeTruthy();
  });
});

describe('EndOfDay way on', () => {
  it('links the next new day from the days list, not next_day', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(mkDetail({ next_day: '2026-01-09' }));
    vi.mocked(dayApi.list).mockResolvedValue(mkDays(['2026-01-05', '2026-01-03', DAY], 2));
    renderEnd();

    const next = await screen.findByRole('link', { name: `Next: ${formatLongDay('2026-01-03')}` });
    expect(next.getAttribute('href')).toBe('/watch/2026-01-03');
    expect(dayApi.list).toHaveBeenCalledWith(localToday());
    expect(screen.queryByRole('link', { name: /caught up|older pile/ })).toBeNull();
  });

  it.each([0, 2])('is caught up with %i days in the older pile', async (olderDays) => {
    vi.mocked(dayApi.list).mockResolvedValue(mkDays([DAY], olderDays));
    renderEnd();

    const done = await screen.findByRole('link', { name: "You're caught up. Done for today" });
    expect(done.getAttribute('href')).toBe('/');
    const older = screen.queryByRole('link', { name: 'A day from the older pile' });
    expect(older?.getAttribute('href')).toBe(olderDays > 0 ? '/' : undefined);
  });

  it('does not say caught up while the list loads or after it fails', async () => {
    let fail: (err: Error) => void = () => undefined;
    vi.mocked(dayApi.list).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    renderEnd();
    await button('A new event');
    expect(screen.queryByText(/caught up/)).toBeNull();

    fail(new Error('offline'));
    expect((await screen.findByRole('link', { name: 'Go to Home' })).getAttribute('href')).toBe('/');
    expect(screen.queryByText(/caught up/)).toBeNull();
  });
});

describe('EndOfDay "What was this day?"', () => {
  const campYesterday = { around: DAY, days: [stripDay('2026-01-01', [CAMP]), stripDay(DAY, [])] };

  it('sends nothing before a click', async () => {
    vi.mocked(dayApi.strip).mockResolvedValue(campYesterday);
    renderEnd([BIRTHDAY]);
    await button('Still Fake Camp Week');
    expect(await screen.findByText('The event is now 4 days and 119 clips.')).toBeTruthy();
    // 60 days, because the server puts only half of them before the day.
    expect(dayApi.strip).toHaveBeenCalledWith(DAY, 60);
    expect(dayApi.setEvents).not.toHaveBeenCalled();
    expect(eventSpanApi.create).not.toHaveBeenCalled();
  });

  it("Still adds the Event, keeps the day's others and says where it came from", async () => {
    vi.mocked(dayApi.strip).mockResolvedValue(campYesterday);
    vi.mocked(dayApi.setEvents).mockResolvedValue([span(BIRTHDAY), span(CAMP)]);
    const { onEventsChange, user } = renderEnd([BIRTHDAY]);

    await user.click(await button('Still Fake Camp Week'));

    expect(dayApi.setEvents).toHaveBeenCalledWith(DAY, [BIRTHDAY.id, CAMP.id]);
    expect((await button('Fake Camp Week')).getAttribute('aria-pressed')).toBe('true');
    expect((await button('Test Birthday')).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Still Fake Camp Week' })).toBeNull();
    expect(onEventsChange).toHaveBeenCalledWith([BIRTHDAY, CAMP]);
    expect(
      await screen.findByText(
        `Carried over from ${formatLongDay('2026-01-01')}. The event is now 4 days and 119 clips.`,
      ),
    ).toBeTruthy();
    expect(eventSpanApi.summary).toHaveBeenLastCalledWith(CAMP.id);
  });

  it('takes only the pressed Event off', async () => {
    vi.mocked(dayApi.setEvents).mockResolvedValue([span(BIRTHDAY)]);
    const { user } = renderEnd([CAMP, BIRTHDAY]);
    await user.click(await button('Fake Camp Week'));
    expect(dayApi.setEvents).toHaveBeenCalledWith(DAY, [BIRTHDAY.id]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Fake Camp Week' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Test Birthday' })).toBeTruthy();
  });

  it('an ordinary day has no Events', async () => {
    vi.mocked(dayApi.setEvents).mockResolvedValue([]);
    const { user } = renderEnd([CAMP]);
    await user.click(await button('Just an ordinary day'));
    expect(dayApi.setEvents).toHaveBeenCalledWith(DAY, []);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Fake Camp Week' })).toBeNull());
    expect(screen.queryByText(/The event is now/)).toBeNull();
  });

  it.each([
    ['a first', []],
    ['a second', [CAMP]],
  ])('makes %s Event once, for this day only', async (_which, before) => {
    let finish: () => void = () => undefined;
    vi.mocked(eventSpanApi.create).mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve(span(BIRTHDAY));
      }),
    );
    const { onEventsChange, user } = renderEnd(before);

    await user.click(await button('A new event'));
    const field = screen.getByLabelText('Name of the event');
    await user.type(field, '   {Enter}');
    expect(eventSpanApi.create).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, ' Test Birthday {Enter}{Enter}');
    finish();

    expect((await button('Test Birthday')).getAttribute('aria-pressed')).toBe('true');
    expect(eventSpanApi.create).toHaveBeenCalledTimes(1);
    expect(eventSpanApi.create).toHaveBeenCalledWith({
      name: 'Test Birthday',
      first_day: DAY,
      last_day: DAY,
    });
    expect(onEventsChange.mock.calls[0][0]).toEqual([...before, BIRTHDAY]);
    expect(dayApi.setEvents).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Name of the event')).toBeNull();
    expect(await screen.findByText('The event is now 4 days and 119 clips.')).toBeTruthy();
  });

  it("shows the server's text on a 409 and keeps the chips", async () => {
    vi.mocked(dayApi.setEvents).mockRejectedValue(conflict('Fake Camp Week is only this day'));
    const { onEventsChange, user } = renderEnd([CAMP]);
    await user.click(await button('Fake Camp Week'));

    expect((await screen.findByRole('alert')).textContent).toBe('Fake Camp Week is only this day');
    expect((await button('Fake Camp Week')).getAttribute('aria-pressed')).toBe('true');
    expect(onEventsChange).not.toHaveBeenCalled();
  });

  it('still works when the strip and the summary fail', async () => {
    vi.mocked(dayApi.strip).mockRejectedValue(new Error('offline'));
    vi.mocked(eventSpanApi.summary).mockRejectedValue(new Error('offline'));
    renderEnd([CAMP]);
    expect(await button('Fake Camp Week')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/The event is now/)).toBeNull();
  });
});
