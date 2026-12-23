// @vitest-environment jsdom
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventSummary, StripDay } from '../../api/client';

const api = vi.hoisted(() => ({ summary: vi.fn() }));

vi.mock('../../api/client', () => ({
  eventSpanApi: { summary: api.summary },
}));

import { AroundThisDay } from './AroundThisDay';

const CAMP = { id: 'fake-camp-week', name: 'Fake Camp Week' };
const BIRTHDAY = { id: 'test-birthday', name: 'Test Birthday' };

// Fake days 2026-12-13 (Sun) to 2026-12-19 (Sat); Fake Camp Week covers
// the first four and Test Birthday the last.
const rows: [string, number, StripDay['events']][] = [
  ['2026-12-13', 62, [CAMP]],
  ['2026-12-14', 0, [CAMP]],
  ['2026-12-15', 1, [CAMP]],
  ['2026-12-16', 4, [CAMP]],
  ['2026-12-17', 0, []],
  ['2026-12-18', 2, []],
  ['2026-12-19', 9, [BIRTHDAY]],
];

function makeDays(): StripDay[] {
  return rows.map(([date, clip_count, events]) => ({
    date,
    clip_count,
    unreviewed_count: clip_count,
    best_count: 0,
    events: events.map((event) => ({ ...event })),
    is_around: false,
  }));
}

function makeSummary(over: Partial<EventSummary> = {}): EventSummary {
  return {
    event: { ...CAMP, first_day: '2026-12-13', last_day: '2026-12-16' },
    day_count: 4,
    days_with_clips: 3,
    clip_count: 67,
    unreviewed_count: 60,
    best_count: 3,
    thrown_out_count: 0,
    total_duration_ms: 1_000_000,
    boxes: [],
    ...over,
  };
}

interface Props {
  around?: string;
  refreshKey?: number;
}

function view({ around = '2026-12-15', refreshKey }: Props) {
  return (
    <ChakraProvider>
      <MemoryRouter>
        <AroundThisDay days={makeDays()} around={around} refreshKey={refreshKey} />
      </MemoryRouter>
    </ChakraProvider>
  );
}

beforeEach(() => {
  api.summary.mockReset();
  api.summary.mockResolvedValue(makeSummary());
});

afterEach(() => {
  cleanup();
});

describe('AroundThisDay Event summary', () => {
  it('shows the current Event totals on the right of the heading', async () => {
    render(view({}));

    expect(screen.getByRole('heading', { name: 'Around this day' })).toBeTruthy();
    expect(
      await screen.findByText('Fake Camp Week: 3 days · 67 clips · 3 best so far')
    ).toBeTruthy();
    expect(api.summary).toHaveBeenCalledWith(CAMP.id);
  });

  it('shows no summary when the day has no Event', () => {
    render(view({ around: '2026-12-18' }));

    expect(screen.getByRole('heading', { name: 'Around this day' })).toBeTruthy();
    expect(screen.queryByTestId('around-summary')).toBeNull();
    expect(api.summary).not.toHaveBeenCalled();
  });

  it('shows no summary when the request fails', async () => {
    api.summary.mockRejectedValue(new Error('offline'));
    render(view({}));

    await waitFor(() => expect(api.summary).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('around-summary')).toBeNull();
  });

  it('reloads the summary when the refresh key changes', async () => {
    const result = render(view({ refreshKey: 0 }));
    await screen.findByText('Fake Camp Week: 3 days · 67 clips · 3 best so far');

    api.summary.mockResolvedValue(makeSummary({ best_count: 4 }));
    result.rerender(view({ refreshKey: 1 }));

    expect(
      await screen.findByText('Fake Camp Week: 3 days · 67 clips · 4 best so far')
    ).toBeTruthy();
    expect(api.summary).toHaveBeenCalledTimes(2);
  });

  it('does not show an older Event summary after moving to another Event', async () => {
    const result = render(view({}));
    await screen.findByText('Fake Camp Week: 3 days · 67 clips · 3 best so far');

    api.summary.mockReturnValue(new Promise(() => {}));
    result.rerender(view({ around: '2026-12-19' }));

    expect(api.summary).toHaveBeenLastCalledWith(BIRTHDAY.id);
    expect(screen.queryByTestId('around-summary')).toBeNull();
  });

  it('gives every day with clips a link with its spoken label', () => {
    render(view({}));

    expect(
      screen.getByRole('link', { name: 'Saturday 19 December, 9 clips' }).getAttribute('href')
    ).toBe('/watch/2026-12-19');
    expect(
      screen.getByRole('link', { name: 'Tuesday 15 December, 1 clip' }).getAttribute('href')
    ).toBe('/watch/2026-12-15');
    expect(screen.getAllByRole('link')).toHaveLength(5);
  });
});
