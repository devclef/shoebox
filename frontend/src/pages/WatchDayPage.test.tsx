// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, DayDetail, DaysResponse, EventSummary, Shoebox } from '../api/client';
import type { ControlColumnProps } from '../components/watch/ControlColumn';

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
  dayApi: { get: vi.fn(), list: vi.fn(), strip: vi.fn(), setNote: vi.fn(), setEvents: vi.fn() },
  eventSpanApi: { list: vi.fn(), create: vi.fn(), summary: vi.fn() },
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
vi.mock('../components/watch/AroundThisDay', () => ({
  AroundThisDay: () => <div data-testid="around-this-day" />,
}));
// Most tests use a small stand-in; `controls.real` switches to the real column.
const controls = vi.hoisted(() => ({ real: false }));
vi.mock('../components/watch/ControlColumn', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/watch/ControlColumn')>();
  const { forwardRef } = await import('react');
  const ControlColumn = forwardRef<HTMLTextAreaElement, ControlColumnProps>((props, ref) =>
    controls.real ? (
      <actual.ControlColumn ref={ref} {...props} />
    ) : (
      <div data-testid="controls">
        <span>{`Clip ${props.position} of ${props.total}`}</span>
        <button onClick={props.onNext}>Next clip</button>
      </div>
    ),
  );
  return { ...actual, ControlColumn };
});

import { dayApi, eventSpanApi, shoeboxApi, videoApi } from '../api/client';
import { formatLongDay, localToday } from '../review/format';
import WatchDayPage, { SHORTCUT_LINE } from './WatchDayPage';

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

/** The end of day screen's own heading. */
const END_HEADING = { level: 1, name: `That's ${formatLongDay('2026-01-02')}` };

/** The requests the end of day screen makes; call after vi.resetAllMocks(). */
const mockEndOfDay = () => {
  vi.mocked(dayApi.list).mockResolvedValue({
    new: [],
    older: { day_count: 0, clip_count: 0, days: [] },
  } as unknown as DaysResponse);
  const size = { day_count: 3, clip_count: 9 } as EventSummary;
  vi.mocked(eventSpanApi.summary).mockResolvedValue(size);
};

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
    mockEndOfDay();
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
    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(screen.queryByText('Short clips')).toBeNull();
  });

  it('shows the Short clips phase after the last long clip', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('long1')], [mk('tiny1')]));
    const user = renderPage();
    await screen.findByText('long1.mp4');
    expect(screen.queryByText('Short clips')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    expect(screen.queryByRole('heading', END_HEADING)).toBeNull();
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

    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(dayApi.get).toHaveBeenCalledWith('2026-01-02', localToday());
  });

  it('refetches the day after the short clips tray completes', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('long1')], [mk('tiny1', true)]));
    const user = renderPage();

    await screen.findByText('long1.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep' }));

    // The tray is empty, so the page moves on to the end screen.
    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Short clips' })).toBeNull();
    expect(dayApi.get).toHaveBeenCalledWith('2026-01-02', localToday());
  });

  it('U in the short clips phase undoes the last clip', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('long1')], [mk('tiny1', true)]));
    vi.mocked(videoApi.setState).mockResolvedValue(mk('long1'));
    const user = renderPage();

    await screen.findByText('long1.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(undo.getAttribute('aria-keyshortcuts')).toBe('U');
    await user.keyboard('u');

    await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('long1.mp4'));
    expect(videoApi.setState).toHaveBeenCalledTimes(1);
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

const CAMP = { id: 'ev-camp', name: 'Fake Camp Week' };
const BIRTHDAY = { id: 'ev-birthday', name: 'Test Birthday' };
const span = (ref: { id: string; name: string }) => ({
  ...ref,
  first_day: '2026-01-01',
  last_day: '2026-01-03',
});

const withEvents = (d: DayDetail, events: { id: string; name: string }[]): DayDetail => ({
  ...d,
  day: { ...d.day, events },
});

const pageHeader = () => document.querySelector('header') as HTMLElement;

describe('WatchDayPage header', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(eventSpanApi.list).mockResolvedValue([span(CAMP), span(BIRTHDAY)]);
  });
  afterEach(() => cleanup());

  it('shows the close link, the long day, + Event and the clip line', async () => {
    const clip = { ...mk('CLIP_0001'), time_of_day: '14:05:30' } as Clip;
    vi.mocked(dayApi.get).mockResolvedValue(detail([clip, mk('CLIP_0002')], []));
    renderPage();
    await screen.findByText('CLIP_0001.mp4');

    const close = screen.getByRole('link', { name: 'Stop watching' });
    expect(close.getAttribute('href')).toBe('/');
    expect(pageHeader().contains(close)).toBe(true);
    expect(screen.getByRole('heading', { level: 1, name: formatLongDay('2026-01-02') })).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add Event' });
    expect(add.textContent).toBe('+ Event');
    expect(add.getAttribute('aria-haspopup')).toBe('menu');
    expect(screen.getByText('Clip 1 of 2 · filmed 14:05')).toBeTruthy();
  });

  it('shows one pill per Event and no + Event when the day has Events', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(withEvents(detail([mk('CLIP_0001')], []), [CAMP, BIRTHDAY]));
    renderPage();
    await screen.findByText('CLIP_0001.mp4');

    expect(screen.getByRole('button', { name: 'Fake Camp Week' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Test Birthday' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Event' })).toBeNull();
  });

  it('shows the header while loading', async () => {
    vi.mocked(dayApi.get).mockReturnValue(new Promise(() => undefined));
    renderPage();
    expect(await screen.findByLabelText('Loading clips')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Stop watching' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: formatLongDay('2026-01-02') })).toBeTruthy();
  });

  it('shows the header when the day fails to load', async () => {
    vi.mocked(dayApi.get).mockRejectedValue(new Error('offline'));
    renderPage();
    expect(await screen.findByText('Could not load the clips for 2026-01-02.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Stop watching' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Event' })).toBeTruthy();
  });

  it('shows the header in the short clips phase', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(withEvents(detail([], [mk('CLIP_0003', true)]), [CAMP]));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Short clips' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Stop watching' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fake Camp Week' })).toBeTruthy();
    expect(screen.queryByText(/^Clip \d+ of \d+ · filmed/)).toBeNull();
    // As at the end of the day: the day is text, with one h1 and no strip.
    expect(within(pageHeader()).getByText(formatLongDay('2026-01-02'))).toBeTruthy();
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Short clips']);
    expect(screen.queryByTestId('around-this-day')).toBeNull();
  });

  it('shows the header at the end of the day', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([], []));
    renderPage();
    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Stop watching' })).toBeTruthy();
    // The header keeps the day as text, so the page has one h1 and no strip.
    expect(within(pageHeader()).getByText(formatLongDay('2026-01-02'))).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByTestId('around-this-day')).toBeNull();
  });
});

describe('WatchDayPage end of day', () => {
  const originalScrollTo = Element.prototype.scrollTo;
  beforeEach(() => {
    // jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
    Element.prototype.scrollTo = () => undefined;
    vi.resetAllMocks();
    mockEndOfDay();
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(eventSpanApi.list).mockResolvedValue([span(CAMP)]);
  });
  afterEach(() => {
    Element.prototype.scrollTo = originalScrollTo;
    cleanup();
  });

  it('keeps the header pills and the chips in step both ways', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(withEvents(detail([], []), [CAMP]));
    vi.mocked(eventSpanApi.create).mockResolvedValue(span(BIRTHDAY));
    const user = renderPage();
    const chips = within(
      (await screen.findByRole('heading', { name: 'What was this day?' }))
        .parentElement as HTMLElement,
    );
    const pills = within(pageHeader());
    expect(chips.getByRole('button', { name: CAMP.name })).toBeTruthy();

    // A new Event from the chips shows in the header.
    await user.click(chips.getByRole('button', { name: 'A new event' }));
    await user.type(chips.getByLabelText('Name of the event'), `${BIRTHDAY.name}{Enter}`);
    const pill = await pills.findByRole('button', { name: BIRTHDAY.name });
    expect(chips.getByRole('button', { name: BIRTHDAY.name })).toBeTruthy();

    // Taking it off in the header takes the chip away.
    vi.mocked(dayApi.setEvents).mockResolvedValue([span(CAMP)]);
    await user.click(pill);
    await user.click(
      (await screen.findAllByRole('menuitemcheckbox', { name: BIRTHDAY.name }))[0],
    );
    expect(dayApi.setEvents).toHaveBeenCalledWith('2026-01-02', [CAMP.id]);
    await waitFor(() =>
      expect(chips.queryByRole('button', { name: BIRTHDAY.name, hidden: true })).toBeNull(),
    );
    expect(pills.queryByRole('button', { name: BIRTHDAY.name, hidden: true })).toBeNull();
  });

  it('plays the keepers again, without thrown-out or unreviewed clips or a tray', async () => {
    const at = (id: string, created_date: string, over: Partial<Clip> = {}): Clip => ({
      ...mk(id),
      created_date,
      created_at: created_date,
      reviewed_at: '2026-01-02T20:00:00Z',
      ...over,
    });
    const end = detail(
      [
        at('KEEP_LATE', '2026-01-02T12:00:00Z'),
        at('LEFT', '2026-01-02T08:00:00Z', { reviewed_at: null }),
      ],
      [at('KEEP_SHORT', '2026-01-02T09:00:00Z', { is_short: true })],
    );
    end.thrown_out = [at('GONE', '2026-01-02T07:00:00Z', { discarded_at: '2026-01-02T20:00:00Z' })];
    vi.mocked(dayApi.get).mockResolvedValueOnce(detail([], [])).mockResolvedValue(end);
    const user = renderPage();

    await user.click(await screen.findByRole('button', { name: "Play the day's keepers again" }));

    await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('KEEP_SHORT.mp4'));
    expect(screen.getByText('Clip 1 of 2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('KEEP_LATE.mp4'));
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    // Straight back to the end: no short clips tray, and nothing was saved.
    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(videoApi.markReviewed).not.toHaveBeenCalled();
  });

  it.each(['key', 'button'])('undoes the last clip with the U %s', async (how) => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('only')], []));
    vi.mocked(videoApi.markReviewed).mockResolvedValue({
      ...mk('only'),
      reviewed_at: '2026-01-02T10:00:00Z',
    });
    vi.mocked(videoApi.setState).mockResolvedValue(mk('only'));
    const user = renderPage();
    await screen.findByText('only.mp4');
    await user.click(screen.getByRole('button', { name: 'Next clip' }));

    const undo = await screen.findByRole('button', { name: 'Undo' });
    await waitFor(() => expect(undo).toHaveProperty('disabled', false));
    if (how === 'key') await user.keyboard('u');
    else await user.click(undo);

    await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('only.mp4'));
    expect(videoApi.setState).toHaveBeenCalledWith(
      'only',
      expect.objectContaining({ reviewed_at: null }),
    );
  });
});

describe('WatchDayPage Event menu', () => {
  // jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
  const originalScrollTo = Element.prototype.scrollTo;
  beforeEach(() => {
    Element.prototype.scrollTo = () => undefined;
  });
  afterEach(() => {
    Element.prototype.scrollTo = originalScrollTo;
  });

  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(eventSpanApi.list).mockResolvedValue([span(CAMP), span(BIRTHDAY)]);
  });
  afterEach(() => cleanup());

  it('lists the existing Events and saves the picked one', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001')], []));
    vi.mocked(dayApi.setEvents).mockResolvedValue([span(CAMP)]);
    const user = renderPage();
    await screen.findByText('CLIP_0001.mp4');

    await user.click(screen.getByRole('button', { name: 'Add Event' }));
    const camp = await screen.findByRole('menuitemcheckbox', { name: 'Fake Camp Week' });
    expect(screen.getByRole('menuitemcheckbox', { name: 'Test Birthday' })).toBeTruthy();
    expect(camp.getAttribute('aria-checked')).toBe('false');
    await user.click(camp);

    expect(dayApi.setEvents).toHaveBeenCalledWith('2026-01-02', ['ev-camp']);
    expect(await screen.findByRole('button', { name: 'Fake Camp Week' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Event' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('removes a chosen Event when it is picked again', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(withEvents(detail([mk('CLIP_0001')], []), [CAMP, BIRTHDAY]));
    vi.mocked(dayApi.setEvents).mockResolvedValue([span(BIRTHDAY)]);
    const user = renderPage();
    await screen.findByText('CLIP_0001.mp4');

    await user.click(screen.getByRole('button', { name: 'Fake Camp Week' }));
    const camp = (await screen.findAllByRole('menuitemcheckbox', { name: 'Fake Camp Week' }))[0];
    expect(camp.getAttribute('aria-checked')).toBe('true');
    await user.click(camp);

    expect(dayApi.setEvents).toHaveBeenCalledWith('2026-01-02', ['ev-birthday']);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Fake Camp Week' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Test Birthday' })).toBeTruthy();
  });

  it("shows the server's text when the save is refused with 409", async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001')], []));
    const conflict = Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: {
        status: 409,
        data: { error: { message: 'Fake Camp Week does not cover 2026-01-02', code: 409 } },
      },
    });
    vi.mocked(dayApi.setEvents).mockRejectedValue(conflict);
    const user = renderPage();
    await screen.findByText('CLIP_0001.mp4');

    await user.click(screen.getByRole('button', { name: 'Add Event' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Fake Camp Week' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Fake Camp Week does not cover 2026-01-02');
    expect(screen.getByRole('button', { name: 'Add Event' })).toBeTruthy();
  });
});

const LAKE = {
  id: 'box-lake',
  name: 'Sample Lake Trip',
  clip_count: 0,
  best_count: 0,
} as unknown as Shoebox;

const follows = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** The page's own live region; a failure toast adds a later status of its own. */
const liveRegion = () => screen.getAllByRole('status')[0];
const statusText = () => liveRegion().textContent;

/** Wait until the player shows this file (the real column also shows the name). */
const onClip = (fileName: string) =>
  waitFor(() => expect(screen.getByTestId('player').textContent).toBe(fileName));

describe('WatchDayPage main area', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    controls.real = false;
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(videoApi.markReviewed).mockImplementation(async (id: string) => ({
      ...mk(id),
      reviewed_at: '2026-01-02T10:00:00Z',
    }));
  });
  afterEach(() => {
    controls.real = false;
    cleanup();
  });

  it('puts the player first, then the controls, then the day panel and the shortcut line', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    renderPage();
    await screen.findByText('CLIP_0001.mp4');

    const player = screen.getByRole('region', { name: 'Player' });
    const column = screen.getByTestId('controls');
    const panel = screen.getByRole('region', { name: 'This day' });
    const line = screen.getByText(SHORTCUT_LINE);

    expect(player.contains(screen.getByTestId('player'))).toBe(true);
    expect(follows(player, column)).toBe(true);
    expect(follows(column, panel)).toBe(true);
    expect(follows(panel, line)).toBe(true);
    expect(follows(pageHeader(), player)).toBe(true);
  });

  it('holds the day strip and then the thumbnails in the panel, not above the player', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    renderPage();
    await screen.findByText('CLIP_0001.mp4');

    const panel = screen.getByRole('region', { name: 'This day' });
    const strip = screen.getByTestId('around-this-day');
    const thumbs = screen.getByRole('list', { name: 'Clips this day' });
    expect(panel.contains(strip)).toBe(true);
    expect(panel.contains(thumbs)).toBe(true);
    expect(follows(strip, thumbs)).toBe(true);
    expect(screen.getAllByTestId('around-this-day')).toHaveLength(1);
    expect(follows(screen.getByTestId('player'), strip)).toBe(true);
  });

  it('passes best, reviewed and the thrown-out list to This day', async () => {
    const best = { ...mk('CLIP_0001'), is_best: true, reviewed_at: '2026-01-02T09:00:00Z' };
    const gone = { ...mk('CLIP_0003'), discarded_at: '2026-01-01T09:00:00Z' };
    vi.mocked(dayApi.get).mockResolvedValue({
      ...detail([best, mk('CLIP_0002')], []),
      thrown_out: [gone],
    });
    renderPage();
    await screen.findByText('CLIP_0001.mp4');

    const panel = screen.getByRole('region', { name: 'This day' });
    expect(within(panel).getByText('This day: 3 clips')).toBeTruthy();
    expect(
      within(panel).getByText('1 marked best · 1 thrown out · 1 still to watch'),
    ).toBeTruthy();
    const current = within(panel).getByRole('button', { name: 'CLIP_0001.mp4, best, reviewed' });
    expect(current.getAttribute('aria-current')).toBe('true');
    const thrown = within(panel).getByRole('button', {
      name: "CLIP_0003.mp4, thrown out, can't be opened",
    });
    expect((thrown as HTMLButtonElement).disabled).toBe(true);
  });

  it('jumps to a clip from This day', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    const user = renderPage();
    await onClip('CLIP_0001.mp4');
    await user.click(screen.getByRole('button', { name: 'CLIP_0002.mp4, still to watch' }));
    await onClip('CLIP_0002.mp4');
  });

  it('shows the shortcut line word for word', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001')], []));
    renderPage();
    await screen.findByText('CLIP_0001.mp4');
    expect(
      screen.getByText(
        'Space to pause · arrow keys for previous and next · F for best · 1 to 9 to put in a box · N to write a note · X to throw out · U to undo · ? for all',
      ),
    ).toBeTruthy();
  });

  it('shows no debug block of clip facts with the real controls', async () => {
    controls.real = true;
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001')], []));
    renderPage();
    await onClip('CLIP_0001.mp4');

    expect(screen.getByRole('button', { name: 'Next clip' })).toBeTruthy();
    for (const old of [/^Events: /, /^Boxes: /, /^Best: (yes|no)$/, /^Note: /, /^10:00 · /]) {
      expect(screen.queryByText(old)).toBeNull();
    }
  });

  it('has no sticky bar when the screen is lg or wider', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001')], []));
    renderPage();
    await onClip('CLIP_0001.mp4');
    expect(screen.queryByRole('toolbar', { name: 'Quick actions' })).toBeNull();
  });
});

describe('WatchDayPage sticky bar below lg', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    controls.real = false;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(videoApi.markReviewed).mockImplementation(async (id: string) => ({
      ...mk(id),
      reviewed_at: '2026-01-02T10:00:00Z',
    }));
  });
  afterEach(() => {
    if (original) Object.defineProperty(window, 'matchMedia', original);
    else delete (window as { matchMedia?: unknown }).matchMedia;
    cleanup();
  });

  it('shows Best, Throw out and Next clip in a bar that works', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    vi.mocked(videoApi.setBest).mockImplementation(async (id: string, best: boolean) => ({
      ...mk(id),
      is_best: best,
    }));
    const user = renderPage();
    await onClip('CLIP_0001.mp4');

    const bar = within(screen.getByRole('toolbar', { name: 'Quick actions' }));
    expect(bar.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Best',
      'Throw out',
      'Next clip',
    ]);

    await user.click(bar.getByRole('button', { name: 'Best' }));
    expect(videoApi.setBest).toHaveBeenCalledWith('CLIP_0001', true);
    await waitFor(() =>
      expect(bar.getByRole('button', { name: 'Best' }).getAttribute('aria-pressed')).toBe('true'),
    );

    await user.click(bar.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    expect(videoApi.markReviewed).toHaveBeenCalledWith('CLIP_0001');
  });
});

describe('WatchDayPage keyboard-only review', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    controls.real = true;
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([LAKE]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(videoApi.markReviewed).mockImplementation(async (id: string) => ({
      ...mk(id),
      reviewed_at: '2026-01-02T10:00:00Z',
    }));
    vi.mocked(videoApi.setBest).mockImplementation(async (id: string, best: boolean) => ({
      ...mk(id),
      is_best: best,
    }));
    vi.mocked(videoApi.discard).mockImplementation(async (id: string) => ({
      ...mk(id),
      discarded_at: '2026-01-02T10:00:00Z',
    }));
    vi.mocked(videoApi.setState).mockImplementation(async (id: string, state) => ({
      ...mk(id),
      note: state.note,
    }) as unknown as Clip);
    vi.mocked(shoeboxApi.addVideoToShoebox).mockResolvedValue(undefined as never);
    vi.mocked(videoApi.list).mockResolvedValue([
      { ...mk('CLIP_0001'), boxes: [{ id: LAKE.id, name: LAKE.name }] } as unknown as Clip,
    ]);
  });
  afterEach(() => {
    controls.real = false;
    cleanup();
  });

  it('reviews a whole day with keys only and announces each step', async () => {
    const day = detail([mk('CLIP_0001'), mk('CLIP_0002'), mk('CLIP_0003')], []);
    vi.mocked(dayApi.get).mockResolvedValue(day);
    const user = renderPage();
    await onClip('CLIP_0001.mp4');

    // F marks Best.
    await user.keyboard('f');
    expect(videoApi.setBest).toHaveBeenCalledWith('CLIP_0001', true);
    await waitFor(() => expect(statusText()).toBe('Saved'));

    // 1 puts the clip in the first Box.
    await user.keyboard('1');
    expect(shoeboxApi.addVideoToShoebox).toHaveBeenCalledWith(LAKE.id, 'CLIP_0001');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: `1 ${LAKE.name}` }).getAttribute('aria-pressed'),
      ).toBe('true'),
    );

    // Right arrow keeps it and moves on.
    await user.keyboard('{ArrowRight}');
    await onClip('CLIP_0002.mp4');
    expect(videoApi.markReviewed).toHaveBeenCalledWith('CLIP_0001');

    // N opens the note; Esc saves it and gives the keys back.
    await user.keyboard('n');
    const note = screen.getByLabelText('Write on the back');
    expect(document.activeElement).toBe(note);
    await user.keyboard('Fake note{Escape}');
    expect(document.activeElement).not.toBe(note);
    await waitFor(() =>
      expect(videoApi.setState).toHaveBeenCalledWith(
        'CLIP_0002',
        expect.objectContaining({ note: 'Fake note' }),
      ),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next clip' })).toHaveProperty('disabled', false));

    // X throws it out and moves on.
    await user.keyboard('x');
    await onClip('CLIP_0003.mp4');
    expect(videoApi.discard).toHaveBeenCalledWith('CLIP_0002');
    await waitFor(() => expect(statusText()).toBe('Thrown out'));

    // The last key ends the day. Clip 3 carries clip 1's Box (Throw out keeps
    // the carry), so it is saved with that Box and reviewed in one request.
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByRole('heading', END_HEADING)).toBeTruthy();
    expect(videoApi.setState).toHaveBeenCalledWith(
      'CLIP_0003',
      expect.objectContaining({ box_ids: [LAKE.id], reviewed_at: expect.any(String) }),
    );
  });

  it('counts the clip in a Box made from "+ New box"', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    // The real server sends no counts for a Box it just made.
    vi.mocked(shoeboxApi.createShoebox).mockResolvedValue({
      id: 'box-new',
      name: 'Test Winter Box',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as Shoebox);
    const boxed = {
      ...mk('CLIP_0001'),
      boxes: [{ id: 'box-new', name: 'Test Winter Box' }],
    } as unknown as Clip;
    vi.mocked(videoApi.list).mockResolvedValue([boxed]);
    vi.mocked(videoApi.markReviewed).mockResolvedValue({
      ...boxed,
      reviewed_at: '2026-01-02T10:00:00Z',
    });
    const user = renderPage();
    await onClip('CLIP_0001.mp4');

    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Search Boxes'), 'Test Winter Box{Enter}');
    await waitFor(() =>
      expect(shoeboxApi.addVideoToShoebox).toHaveBeenCalledWith('box-new', 'CLIP_0001'),
    );

    // The next clip offers the new Box as a slot, with its count.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next clip' })).toHaveProperty('disabled', false));
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    expect(await screen.findByText('1 clip · 0 best')).toBeTruthy();
    expect(screen.queryByText(/NaN|undefined/)).toBeNull();
  });

  it('announces a failed save in the live region and keeps the clip', async () => {
    vi.mocked(dayApi.get).mockResolvedValue(detail([mk('CLIP_0001'), mk('CLIP_0002')], []));
    vi.mocked(videoApi.discard).mockRejectedValue(new Error('offline'));
    const user = renderPage();
    await onClip('CLIP_0001.mp4');

    const live = liveRegion();
    expect(live.getAttribute('aria-live')).toBe('polite');
    await user.keyboard('x');
    await waitFor(() =>
      expect(statusText()).toBe('Could not throw out the clip. The clip is still here.'),
    );
    expect(screen.getByTestId('player').textContent).toBe('CLIP_0001.mp4');
  });
});

const BEACH = {
  id: 'box-beach',
  name: 'Fake Beach Day',
  clip_count: 0,
  best_count: 0,
} as unknown as Shoebox;

const FOREST = {
  id: 'box-forest',
  name: 'Test Forest Walk',
  clip_count: 0,
  best_count: 0,
} as unknown as Shoebox;

describe('WatchDayPage Box carry-over', () => {
  // A tiny fake server: every request reads and writes this map.
  let server: Map<string, Clip>;
  const put = (c: Clip) => {
    server.set(c.id, c);
    return c;
  };
  const get = (id: string) => server.get(id) as Clip;
  const boxRef = (id: string) => ({
    id,
    name: [LAKE, BEACH, FOREST].find((b) => b.id === id)?.name ?? id,
  });

  const boxButton = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`^\\d ${name}$`) });
  const pressed = (name: string) => boxButton(name).getAttribute('aria-pressed');
  const idle = () =>
    waitFor(() =>
      expect(screen.getByRole('button', { name: 'Next clip' })).toHaveProperty('disabled', false),
    );
  const setStateCalls = (id: string) =>
    vi.mocked(videoApi.setState).mock.calls.filter(([videoId]) => videoId === id);
  const markReviewedFor = (id: string) =>
    vi.mocked(videoApi.markReviewed).mock.calls.filter(([videoId]) => videoId === id);

  /** Open the day, put clip 1 in both Boxes and press Next once. */
  const startOnClip2 = async () => {
    const user = renderPage();
    await onClip('CLIP_0001.mp4');
    await user.click(boxButton(LAKE.name));
    await waitFor(() => expect(pressed(LAKE.name)).toBe('true'));
    await idle();
    await user.click(boxButton(BEACH.name));
    await waitFor(() => expect(pressed(BEACH.name)).toBe('true'));
    await idle();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    await idle();
    return user;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mockEndOfDay();
    controls.real = true;
    server = new Map();
    const clips = [mk('CLIP_0001'), mk('CLIP_0002'), mk('CLIP_0003')];
    clips.forEach(put);
    vi.mocked(dayApi.get).mockResolvedValue(detail(clips, []));
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([LAKE, BEACH]);
    vi.mocked(dayApi.strip).mockResolvedValue({ around: '2026-01-02', days: [] });
    vi.mocked(shoeboxApi.addVideoToShoebox).mockImplementation(async (boxId, videoId) => {
      const c = get(videoId);
      put({ ...c, boxes: [...c.boxes, boxRef(boxId)] } as Clip);
      return undefined as never;
    });
    vi.mocked(shoeboxApi.removeVideoFromShoebox).mockImplementation(async (boxId, videoId) => {
      const c = get(videoId);
      put({ ...c, boxes: c.boxes.filter((b) => b.id !== boxId) } as Clip);
      return undefined as never;
    });
    vi.mocked(videoApi.list).mockImplementation(async () => [...server.values()] as never);
    vi.mocked(videoApi.markReviewed).mockImplementation(async (id: string) =>
      put({ ...get(id), reviewed_at: '2026-01-02T10:00:00Z' }),
    );
    vi.mocked(videoApi.discard).mockImplementation(async (id: string) =>
      put({ ...get(id), discarded_at: '2026-01-02T10:00:00Z' }),
    );
    // Like SET_BEST_SQL: Best also marks the clip reviewed if it was not.
    vi.mocked(videoApi.setBest).mockImplementation(async (id: string, best: boolean) => {
      const c = get(id);
      return put({ ...c, is_best: best, reviewed_at: c.reviewed_at ?? '2026-01-02T10:05:00Z' });
    });
    vi.mocked(videoApi.setState).mockImplementation(async (id, state) =>
      put({
        ...get(id),
        boxes: state.box_ids.map(boxRef),
        is_best: state.is_best,
        description: state.note ?? undefined,
        discarded_at: state.discarded ? '2026-01-02T10:00:00Z' : null,
        reviewed_at: state.reviewed_at,
      } as unknown as Clip),
    );
  });
  afterEach(() => {
    controls.real = false;
    cleanup();
  });

  it('saves the next clip with both carried Boxes in one setState call', async () => {
    const user = await startOnClip2();
    expect(
      screen.getByText('A clip can go in several boxes. Boxes stay selected from the last clip.'),
    ).toBeTruthy();
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('true');
    // Showing the carry sends nothing.
    expect(setStateCalls('CLIP_0002')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');

    const calls = setStateCalls('CLIP_0002');
    expect(calls).toHaveLength(1);
    const state = calls[0][1];
    expect([...state.box_ids].sort()).toEqual([BEACH.id, LAKE.id]);
    expect(state).toMatchObject({ is_best: false, note: '', discarded: false });
    expect(typeof state.reviewed_at).toBe('string');
    expect(shoeboxApi.addVideoToShoebox).not.toHaveBeenCalledWith(expect.anything(), 'CLIP_0002');
  });

  it('Undo after Next puts clip 2 back with no carried Boxes and not reviewed', async () => {
    const user = await startOnClip2();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');
    await idle();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await onClip('CLIP_0002.mp4');

    const calls = setStateCalls('CLIP_0002');
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toMatchObject({ box_ids: [], reviewed_at: null, discarded: false });
    await waitFor(() => expect(pressed(LAKE.name)).toBe('false'));
    expect(pressed(BEACH.name)).toBe('false');
  });

  it('keeps clip 2 and its selection when the save fails', async () => {
    const user = await startOnClip2();
    vi.mocked(videoApi.setState).mockRejectedValue(new Error('offline'));

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await waitFor(() => expect(statusText()).toBe('Could not save. The clip is still here.'));

    expect(screen.getByTestId('player').textContent).toBe('CLIP_0002.mp4');
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('true');
  });

  it('Throw out saves no Box and carries the last kept clip\'s Boxes on', async () => {
    const user = await startOnClip2();

    await user.click(screen.getByRole('button', { name: 'Throw out' }));
    await onClip('CLIP_0003.mp4');

    expect(videoApi.discard).toHaveBeenCalledWith('CLIP_0002');
    expect(setStateCalls('CLIP_0002')).toHaveLength(0);
    expect(get('CLIP_0002').boxes).toEqual([]);
    await waitFor(() => expect(pressed(LAKE.name)).toBe('true'));
    expect(pressed(BEACH.name)).toBe('true');
  });

  it('turns a carried Box off and shows the saved Boxes after going back', async () => {
    const user = await startOnClip2();

    // A carried Box turns off on screen only.
    await user.click(boxButton(BEACH.name));
    expect(pressed(BEACH.name)).toBe('false');
    expect(shoeboxApi.removeVideoFromShoebox).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');
    expect(setStateCalls('CLIP_0002')[0][1].box_ids).toEqual([LAKE.id]);
    await idle();

    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await onClip('CLIP_0002.mp4');
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('false');
  });

  /** Press Next on clip 2 and check its one save and clip 3's selection. */
  const nextSavesBoxes = async (
    user: ReturnType<typeof userEvent.setup>,
    boxIds: string[],
    names: string[],
  ) => {
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');
    const calls = setStateCalls('CLIP_0002').filter(([, s]) => s.reviewed_at !== null);
    expect(calls).toHaveLength(1);
    const state = calls[0][1];
    expect([...state.box_ids].sort()).toEqual([...boxIds].sort());
    expect(typeof state.reviewed_at).toBe('string');
    for (const name of names) await waitFor(() => expect(pressed(name)).toBe('true'));
    return state;
  };

  it('keeps both carried Boxes after Best and saves them with Best', async () => {
    const user = await startOnClip2();

    await user.keyboard('f');
    await waitFor(() => expect(videoApi.setBest).toHaveBeenCalledWith('CLIP_0002', true));
    await idle();
    expect(get('CLIP_0002').reviewed_at).not.toBeNull();
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');
    const calls = setStateCalls('CLIP_0002');
    expect(calls).toHaveLength(1);
    const state = calls[0][1];
    expect([...state.box_ids].sort()).toEqual([BEACH.id, LAKE.id]);
    expect(state.is_best).toBe(true);
    // The review time Best set is kept.
    expect(state.reviewed_at).toBe('2026-01-02T10:05:00Z');
    expect(markReviewedFor('CLIP_0002')).toHaveLength(0);
    await waitFor(() => expect(pressed(LAKE.name)).toBe('true'));
    expect(pressed(BEACH.name)).toBe('true');
  });

  it('keeps both carried Boxes after a note and saves them with it', async () => {
    const user = await startOnClip2();

    await user.keyboard('n');
    await user.keyboard('Fake lake note{Escape}');
    await waitFor(() =>
      expect(setStateCalls('CLIP_0002')).toEqual([
        ['CLIP_0002', expect.objectContaining({ note: 'Fake lake note', reviewed_at: null })],
      ]),
    );
    await idle();
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('true');

    const state = await nextSavesBoxes(user, [LAKE.id, BEACH.id], [LAKE.name, BEACH.name]);
    expect(state.note).toBe('Fake lake note');
    expect(setStateCalls('CLIP_0002')).toHaveLength(2);
  });

  it('keeps both carried Boxes after turning on another Box', async () => {
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([LAKE, BEACH, FOREST]);
    const user = await startOnClip2();
    expect(pressed(FOREST.name)).toBe('false');

    await user.click(boxButton(FOREST.name));
    await waitFor(() =>
      expect(shoeboxApi.addVideoToShoebox).toHaveBeenCalledWith(FOREST.id, 'CLIP_0002'),
    );
    await idle();
    await waitFor(() => expect(pressed(FOREST.name)).toBe('true'));
    expect(pressed(LAKE.name)).toBe('true');
    expect(pressed(BEACH.name)).toBe('true');

    await nextSavesBoxes(
      user,
      [LAKE.id, BEACH.id, FOREST.id],
      [LAKE.name, BEACH.name, FOREST.name],
    );
    expect(setStateCalls('CLIP_0002')).toHaveLength(1);
  });

  it("turns a carried Box off with its number key on the first press", async () => {
    const user = await startOnClip2();
    const digit = /^\d/.exec(boxButton(LAKE.name).textContent ?? '')?.[0];
    expect(digit).toBeDefined();

    await user.keyboard(digit as string);
    expect(pressed(LAKE.name)).toBe('false');
    expect(pressed(BEACH.name)).toBe('true');
    await waitFor(() => expect(statusText()).toBe(`${LAKE.name} off`));
    expect(shoeboxApi.addVideoToShoebox).not.toHaveBeenCalledWith(expect.anything(), 'CLIP_0002');
    expect(shoeboxApi.removeVideoFromShoebox).not.toHaveBeenCalled();

    await nextSavesBoxes(user, [BEACH.id], [BEACH.name]);
  });

  /** Put these clips on the fake server and serve them as the day. */
  const serveDay = (clips: Clip[]) => {
    server.clear();
    clips.forEach(put);
    vi.mocked(dayApi.get).mockResolvedValue(detail(clips, []));
  };
  const savedIn = (box: Shoebox) => [{ id: box.id, name: box.name }];
  const reviewed = (id: string, boxes: Shoebox[]): Clip =>
    ({
      ...mk(id),
      reviewed_at: '2026-01-02T09:00:00Z',
      boxes: boxes.flatMap(savedIn),
    }) as Clip;

  it('gives a carried tenth Box a slot so it can be turned off', async () => {
    const names = [
      'Sample Lake Trip',
      'Test Birthday',
      'Fake Camp Week',
      'Demo Picnic',
      'Mock Garden Party',
      'Dummy Ski Day',
      'Placeholder Fair',
      'Sample River Walk',
      'Fake Zoo Visit',
      'Test Wedding',
    ].sort();
    const boxes = names.map(
      (name, i) =>
        ({ id: `box-ten-${i + 1}`, name, clip_count: 0, best_count: 0 }) as unknown as Shoebox,
    );
    const tenth = boxes[9];
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue(boxes);
    serveDay([reviewed('CLIP_0001', [tenth]), mk('CLIP_0002'), mk('CLIP_0003')]);
    const user = renderPage();
    await onClip('CLIP_0001.mp4');

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    await waitFor(() => expect(pressed(tenth.name)).toBe('true'));

    await user.click(boxButton(tenth.name));
    expect(pressed(tenth.name)).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0003.mp4');
    const sent = setStateCalls('CLIP_0002').flatMap(([, s]) => s.box_ids);
    expect(sent).not.toContain(tenth.id);
    expect(markReviewedFor('CLIP_0002')).toHaveLength(1);
    expect(shoeboxApi.addVideoToShoebox).not.toHaveBeenCalledWith(tenth.id, 'CLIP_0002');
    expect(get('CLIP_0002').boxes).toEqual([]);
  });

  it('shows only the saved Boxes after a jump to a reviewed clip', async () => {
    serveDay([mk('CLIP_0001'), mk('CLIP_0002'), reviewed('CLIP_0003', [BEACH])]);
    const user = renderPage();
    await onClip('CLIP_0001.mp4');
    await user.click(boxButton(LAKE.name));
    await waitFor(() => expect(pressed(LAKE.name)).toBe('true'));
    await idle();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    await idle();
    expect(pressed(LAKE.name)).toBe('true');

    await user.click(screen.getByRole('button', { name: /^CLIP_0003\.mp4, reviewed/ }));
    await onClip('CLIP_0003.mp4');
    expect(pressed(BEACH.name)).toBe('true');
    expect(pressed(LAKE.name)).toBe('false');
  });

  it('shows only the saved Boxes after the route moves to another day', async () => {
    const nextDay = [{ ...mk('CLIP_0101'), boxes: savedIn(BEACH) } as Clip, mk('CLIP_0102')];
    nextDay.forEach(put);
    vi.mocked(dayApi.get).mockImplementation(async (day: string) =>
      day === '2026-01-03'
        ? detail(nextDay, [])
        : detail([get('CLIP_0001'), get('CLIP_0002'), get('CLIP_0003')], []),
    );
    render(
      <ChakraProvider>
        <MemoryRouter initialEntries={['/watch/2026-01-02']}>
          <Link to="/watch/2026-01-03">Fake next day</Link>
          <Routes>
            <Route path="/watch/:day" element={<WatchDayPage />} />
          </Routes>
        </MemoryRouter>
      </ChakraProvider>,
    );
    const user = userEvent.setup();
    await onClip('CLIP_0001.mp4');
    await user.click(boxButton(LAKE.name));
    await waitFor(() => expect(pressed(LAKE.name)).toBe('true'));
    await idle();
    await user.click(screen.getByRole('button', { name: 'Next clip' }));
    await onClip('CLIP_0002.mp4');
    await idle();
    expect(pressed(LAKE.name)).toBe('true');

    await user.click(screen.getByRole('link', { name: 'Fake next day' }));
    await onClip('CLIP_0101.mp4');
    await idle();
    expect(dayApi.get).toHaveBeenCalledWith('2026-01-03');
    expect(pressed(BEACH.name)).toBe('true');
    expect(pressed(LAKE.name)).toBe('false');
  });
});
