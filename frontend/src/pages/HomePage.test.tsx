// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import type { Clip, DayDetail, DaySummary, DaysResponse, Shoebox } from '../api/client';

vi.mock('../api/client', () => ({
  dayApi: { list: vi.fn(), get: vi.fn() },
  shoeboxApi: { getShoeboxes: vi.fn(), createShoebox: vi.fn() },
  videoApi: { list: vi.fn(), bestCount: vi.fn() },
  settingsApi: { get: vi.fn() },
}));

import { dayApi, settingsApi, shoeboxApi, videoApi } from '../api/client';
import { HOME_SIDE_PADDING } from '../components/home/homeHelpers';
import { formatLongDay } from '../review/format';
import theme from '../theme';
import HomePage from './HomePage';

const mockedDays = vi.mocked(dayApi.list);
const mockedDay = vi.mocked(dayApi.get);
const mockedBoxes = vi.mocked(shoeboxApi.getShoeboxes);
const mockedCreateBox = vi.mocked(shoeboxApi.createShoebox);
const mockedVideos = vi.mocked(videoApi.list);
const mockedBestCount = vi.mocked(videoApi.bestCount);
const mockedSettings = vi.mocked(settingsApi.get);

const STAMP = '2026-01-01T00:00:00Z';

const day = (date: string, overrides: Partial<DaySummary> = {}): DaySummary => ({
  date,
  clip_count: 4,
  unreviewed_count: 4,
  reviewed_count: 0,
  best_count: 0,
  short_count: 0,
  thrown_out_count: 0,
  total_duration_ms: 40_000,
  events: [],
  has_note: false,
  review_state: 'not_started',
  ...overrides,
});

const clip = (id: string): Clip =>
  ({
    id,
    file_name: `${id}.mp4`,
    file_path: `/v/${id}.mp4`,
    thumbnail_path: `/t/${id}.jpg`,
    duration: 12,
    boxes: [],
    events: [],
  }) as unknown as Clip;

const detail = (summary: DaySummary, clips: Clip[]): DayDetail =>
  ({ day: summary, note: null, clips, short_clips: [], thrown_out: [] }) as unknown as DayDetail;

const box = (id: string, name: string): Shoebox => ({
  id,
  name,
  created_at: STAMP,
  updated_at: STAMP,
  clip_count: 2,
  best_count: 1,
  total_duration_ms: 20_000,
  newest_day: null,
});

const emptyOlder = { day_count: 0, clip_count: 0, days: [] };

const response = (newDays: DaySummary[], older: DaysResponse['older'] = emptyOlder): DaysResponse => ({
  today: '2026-12-23',
  window_days: 14,
  new: newDays,
  older,
  boxes: [],
  best_years: [],
});

/** Gives every call a working answer; each test changes what it needs. */
function mockAll(days: DaysResponse) {
  mockedDays.mockResolvedValue(days);
  mockedDay.mockImplementation(async (date: string) => detail(day(date), [clip(`c-${date}`)]));
  mockedBoxes.mockResolvedValue([box('box-a', 'Fake Lake Box')]);
  mockedVideos.mockResolvedValue([clip('best-1'), clip('best-2')]);
  mockedBestCount.mockImplementation(async (y: number) => ({ year: y, count: 2 }));
  mockedSettings.mockResolvedValue({ short_clip_seconds: 3 });
}

function renderHome() {
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </ChakraProvider>,
  );
  return { user };
}

const year = new Date().getFullYear();
const olderPile = { day_count: 1, clip_count: 2, days: [day(`${year}-01-05`, { clip_count: 2 })] };

/** Wait for every optional section the mocks allow to load. */
async function waitForSections() {
  await screen.findByText('Fake Lake Box');
  await screen.findByText(`Best of ${year}`);
  await screen.findByText('Hiding clips shorter than 3 seconds · change');
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('HomePage', () => {
  it('shows new days oldest first: the large card, then the grid', async () => {
    const first = `${year}-03-01`;
    const second = `${year}-03-02`;
    const third = `${year}-03-03`;
    mockAll(response([day(third), day(first), day(second)]));
    renderHome();

    expect(await screen.findByRole('heading', { name: 'New since last time' })).toBeTruthy();
    const card = document.querySelector('[data-part="next-day"]') as HTMLElement;
    expect(within(card).getByRole('heading', { name: formatLongDay(first) })).toBeTruthy();

    const grid = document.querySelector('[data-part="new-days"]') as HTMLElement;
    const links = within(grid).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([`/watch/${second}`, `/watch/${third}`]);
    await waitForSections();
  });

  it('skips a finished day for the large card', async () => {
    const done = `${year}-04-01`;
    const next = `${year}-04-02`;
    mockAll(
      response([
        day(done, { unreviewed_count: 0, reviewed_count: 4, review_state: 'done' }),
        day(next, { reviewed_count: 1, unreviewed_count: 3 }),
      ]),
    );
    renderHome();

    const card = (await screen.findByText(formatLongDay(next))).closest(
      '[data-part="next-day"]',
    ) as HTMLElement;
    expect(card).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Keep watching' }).getAttribute('href')).toBe(
      `/watch/${next}`,
    );
    const grid = document.querySelector('[data-part="new-days"]') as HTMLElement;
    expect(within(grid).getByRole('link').getAttribute('href')).toBe(`/watch/${done}`);
    await waitForSections();
  });

  it('puts "+N" on the sixth thumbnail when a day has more clips', async () => {
    const date = `${year}-05-01`;
    mockAll(response([day(date, { clip_count: 8, unreviewed_count: 8 })]));
    const clips = Array.from({ length: 8 }, (_, i) => clip(`t${i}`));
    mockedDay.mockResolvedValue(detail(day(date), clips));
    renderHome();

    await waitFor(() =>
      expect(document.querySelectorAll('[data-part="thumbnail"]')).toHaveLength(6),
    );
    const more = document.querySelectorAll('[data-part="more"]');
    expect(more).toHaveLength(1);
    expect(more[0].textContent).toBe('+2');
    const narrow = document.querySelectorAll('[data-part="more-narrow"]');
    expect(narrow).toHaveLength(1);
    expect(narrow[0].textContent).toBe('+5');
    await waitForSections();
  });

  it('leaves hidden short clips out of "+N" and names them in the subtitle', async () => {
    const date = `${year}-05-02`;
    const summary = day(date, { clip_count: 11, unreviewed_count: 11, short_count: 3 });
    mockAll(response([summary]));
    const clips = Array.from({ length: 8 }, (_, i) => clip(`v${i}`));
    const shorts = Array.from({ length: 3 }, (_, i) => clip(`s${i}`));
    mockedDay.mockResolvedValue({ ...detail(summary, clips), short_clips: shorts } as DayDetail);
    renderHome();

    expect(await screen.findByText('8 clips · 3 short clips hidden')).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-part="thumbnail"]')).toHaveLength(6),
    );
    expect(document.querySelector('[data-part="more"]')?.textContent).toBe('+2');
    expect(document.querySelector('[data-part="more-narrow"]')?.textContent).toBe('+5');
    await waitForSections();
  });

  it('says only "26 clips" when there is one new day', async () => {
    mockAll(response([day(`${year}-06-01`, { clip_count: 26, unreviewed_count: 26 })]));
    renderHome();

    expect(await screen.findByText('26 clips')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start watching' })).toBeTruthy();
    expect(document.querySelector('[data-part="new-days"]')).toBeNull();
    await waitForSections();
  });

  it('says "You\'re caught up." with no new days and keeps the sections below', async () => {
    mockAll(response([], olderPile));
    renderHome();

    expect(await screen.findByRole('heading', { name: "You're caught up." })).toBeTruthy();
    expect(document.querySelector('[data-part="next-day"]')).toBeNull();
    await waitForSections();
    expect(screen.getByRole('heading', { name: 'Your boxes' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The older pile' })).toBeTruthy();
    expect(screen.getByText('2 clips on 1 day. Go through a day whenever you feel like it.')).toBeTruthy();
    expect(mockedDay).not.toHaveBeenCalled();
  });

  it('leaves out the older pile when it is empty', async () => {
    mockAll(response([day(`${year}-07-01`)]));
    renderHome();

    await waitForSections();
    expect(screen.queryByRole('heading', { name: 'The older pile' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pick a day' })).toBeNull();
  });

  it('opens and closes the older list with "Pick a day"', async () => {
    mockAll(response([], olderPile));
    const { user } = renderHome();

    const button = await screen.findByRole('button', { name: 'Pick a day' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('older-pile')).toBeNull();

    await user.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const list = document.getElementById('older-pile') as HTMLElement;
    expect(within(list).getByRole('link', { name: 'Watch' }).getAttribute('href')).toBe(
      `/watch/${year}-01-05`,
    );

    await user.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('older-pile')).toBeNull();
    await waitForSections();
  });

  it('shows the new box card after "+ New box" creates one', async () => {
    mockAll(response([]));
    // The real server sends no counts for a box it just made.
    mockedCreateBox.mockResolvedValue({
      id: 'box-new',
      name: 'Sample Lake Trip',
      created_at: STAMP,
      updated_at: STAMP,
    } as Shoebox);
    const { user } = renderHome();

    await waitForSections();
    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), '  Sample Lake Trip ');
    await user.click(screen.getByRole('button', { name: 'Create box' }));

    expect(await screen.findByText('Sample Lake Trip')).toBeTruthy();
    expect(mockedCreateBox).toHaveBeenCalledWith('Sample Lake Trip');
    expect(screen.getByText('no clips yet')).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
    expect(screen.getByText('Fake Lake Box')).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ New box' })),
    );
  });

  it('shows the server message when the box name is already used (409)', async () => {
    mockAll(response([]));
    mockedCreateBox.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
        data: { error: { message: 'A box named "Sample Lake Trip" already exists' } },
      }),
    );
    const { user } = renderHome();

    await waitForSections();
    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), 'Sample Lake Trip');
    await user.click(screen.getByRole('button', { name: 'Create box' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'A box named "Sample Lake Trip" already exists',
    );
    expect(screen.getByLabelText('Box name')).toBeTruthy();
  });

  it('shows the general message when the create fails for another reason', async () => {
    mockAll(response([]));
    mockedCreateBox.mockRejectedValue(new Error('fake network error'));
    const { user } = renderHome();

    await waitForSections();
    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), 'Sample Lake Trip');
    await user.click(screen.getByRole('button', { name: 'Create box' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not create the box. Try again.',
    );
  });

  it('closes the form with Cancel and focuses "+ New box"', async () => {
    mockAll(response([]));
    const { user } = renderHome();

    await waitForSections();
    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), 'Sample Lake Trip');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByLabelText('Box name')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ New box' }));
    expect(mockedCreateBox).not.toHaveBeenCalled();
  });

  it('closes the form with Escape and focuses "+ New box"', async () => {
    mockAll(response([]));
    const { user } = renderHome();

    await waitForSections();
    await user.click(screen.getByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), 'Sample Lake Trip');
    await user.keyboard('{Escape}');

    expect(screen.queryByLabelText('Box name')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ New box' }));
    expect(mockedCreateBox).not.toHaveBeenCalled();
  });

  it('keeps the large card without thumbnails when dayApi.get fails', async () => {
    const date = `${year}-08-01`;
    mockAll(response([day(date)]));
    mockedDay.mockRejectedValue(new Error('fake network error'));
    renderHome();

    expect(await screen.findByRole('heading', { name: formatLongDay(date) })).toBeTruthy();
    await waitFor(() => expect(mockedDay).toHaveBeenCalledWith(date));
    await waitForSections();
    expect(screen.getByRole('link', { name: 'Start watching' })).toBeTruthy();
    expect(document.querySelector('[data-part="thumbnails"]')).toBeNull();
  });

  it('hides only the boxes section when the boxes call fails', async () => {
    mockAll(response([], olderPile));
    mockedBoxes.mockRejectedValue(new Error('fake boxes error'));
    renderHome();

    expect(await screen.findByText(`Best of ${year}`)).toBeTruthy();
    expect(await screen.findByText('Hiding clips shorter than 3 seconds · change')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The older pile' })).toBeTruthy();
    await waitFor(() => expect(mockedBoxes).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Your boxes' })).toBeNull();
  });

  it('hides only Best of year when the best call fails', async () => {
    mockAll(response([], olderPile));
    mockedBestCount.mockRejectedValue(new Error('fake best error'));
    renderHome();

    expect(await screen.findByText('Fake Lake Box')).toBeTruthy();
    expect(await screen.findByText('Hiding clips shorter than 3 seconds · change')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The older pile' })).toBeTruthy();
    expect(mockedBestCount).toHaveBeenCalledWith(year);
    expect(screen.queryByText(`Best of ${year}`)).toBeNull();
  });

  it('shows the exact Best count from bestCount, even past 1000', async () => {
    mockAll(response([], olderPile));
    mockedBestCount.mockResolvedValue({ year, count: 1500 });
    renderHome();

    const panel = (await screen.findByText(`Best of ${year}`)).closest(
      '[data-part="best-of-year"]',
    ) as HTMLElement;
    expect(within(panel).getByText(/^1500 clips marked best so far/)).toBeTruthy();
    expect(mockedBestCount).toHaveBeenCalledWith(year);
    const bestListCalls = mockedVideos.mock.calls.filter(([params]) => params?.best === true);
    expect(bestListCalls).toEqual([]);
  });

  it('shows 1234 for a year with more than 1000 best clips, without listing them', async () => {
    mockAll(response([day(`${year}-09-02`)], olderPile));
    mockedBestCount.mockResolvedValue({ year, count: 1234 });
    renderHome();

    await waitForSections();
    const panel = screen
      .getByText(`Best of ${year}`)
      .closest('[data-part="best-of-year"]') as HTMLElement;
    expect(
      within(panel).getByText(
        '1234 clips marked best so far, from every box. This is the year-end film.',
      ),
    ).toBeTruthy();
    expect(mockedBestCount).toHaveBeenCalledWith(year);
    const bestListCalls = mockedVideos.mock.calls.filter(([params]) => params?.best === true);
    expect(bestListCalls).toEqual([]);
  });

  it('never lists clips with best: true to count them', async () => {
    mockAll(response([day(`${year}-09-01`)], olderPile));
    mockedBestCount.mockResolvedValue({ year, count: 7 });
    renderHome();

    await waitForSections();
    const bestListCalls = mockedVideos.mock.calls.filter(([params]) => params?.best === true);
    expect(bestListCalls).toEqual([]);
  });

  it('asks bestCount for the current year', async () => {
    mockAll(response([]));
    mockedBestCount.mockResolvedValue({ year, count: 3 });
    renderHome();

    await waitForSections();
    expect(mockedBestCount).toHaveBeenCalledTimes(1);
    expect(mockedBestCount).toHaveBeenCalledWith(year);
  });

  it('hides only the short-clip line when the settings call fails', async () => {
    mockAll(response([], olderPile));
    mockedSettings.mockRejectedValue(new Error('fake settings error'));
    renderHome();

    expect(await screen.findByText('Fake Lake Box')).toBeTruthy();
    expect(await screen.findByText(`Best of ${year}`)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'The older pile' })).toBeTruthy();
    await waitFor(() => expect(mockedSettings).toHaveBeenCalled());
    expect(screen.queryByText(/short clips|shorter than/)).toBeNull();
  });

  it('uses 20px side padding below lg and 48px at lg', () => {
    expect(HOME_SIDE_PADDING).toEqual({ base: 5, lg: 12 });
    expect(theme.space[HOME_SIDE_PADDING.base]).toBe('1.25rem');
    expect(theme.space[HOME_SIDE_PADDING.lg]).toBe('3rem');
  });

  it('keeps 40px top padding and 44px section spacing', async () => {
    mockAll(response([], olderPile));
    renderHome();

    await waitForSections();
    const page = document.querySelector('[data-part="home-page"]') as HTMLElement;
    const style = getComputedStyle(page);
    expect(style.paddingTop).toBe('40px');
    // Chakra's Stack puts its spacing in the flex gap.
    expect(style.getPropertyValue('gap')).toBe('44px');
  });

  it('says short clips are not hidden when the setting is 0', async () => {
    mockAll(response([]));
    mockedSettings.mockResolvedValue({ short_clip_seconds: 0 });
    renderHome();

    const line = await screen.findByRole('link', { name: 'Not hiding short clips · change' });
    expect(line.getAttribute('href')).toBe('/system');
  });
});
