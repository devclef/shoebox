// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VideoSearchParams } from '../api/client';

const { getEventUsage } = vi.hoisted(() => ({ getEventUsage: vi.fn() }));

vi.mock('../api/client', () => ({
  tagApi: { getTagUsage: vi.fn() },
  locationApi: { getLocationUsage: vi.fn() },
  eventApi: { getEventUsage },
}));

import { locationApi, tagApi } from '../api/client';
import SearchFilters from './SearchFilters';

function renderFilters(initialFilters?: Partial<VideoSearchParams>) {
  const onFilterChange = vi.fn();
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <SearchFilters onFilterChange={onFilterChange} initialFilters={initialFilters} />
    </ChakraProvider>,
  );
  return { onFilterChange, user };
}

async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('heading', { name: 'Filters' }));
  await waitFor(() => expect(locationApi.getLocationUsage).toHaveBeenCalledTimes(1));
  // The panel opens with an animation; wait until its buttons are there.
  await screen.findByRole('button', { name: 'Apply Filters' });
  await screen.findByRole('button', { name: 'Reset' });
}

describe('SearchFilters Event filter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(locationApi.getLocationUsage).mockResolvedValue([
      { name: 'Fake Field', video_count: 2 },
    ]);
    vi.mocked(getEventUsage).mockResolvedValue([
      { name: 'Legacy Event', video_count: 3 },
    ]);
  });

  afterEach(() => cleanup());

  it('does not request event usage or render an Event filter', async () => {
    const { user } = renderFilters({ event: 'Legacy Event', location: 'Fake Field' });
    await openFilters(user);

    expect(getEventUsage).not.toHaveBeenCalled();
    expect(screen.queryByText('Event')).toBeNull();
    expect(screen.queryByText('Select event...')).toBeNull();
    expect(screen.queryByText(/Legacy Event/)).toBeNull();
  });

  it('renders no People filter', async () => {
    const { user } = renderFilters();
    await openFilters(user);

    expect(screen.queryByText('People')).toBeNull();
    expect(screen.queryByText('Select people...')).toBeNull();
  });

  it('renders no Rating filter or sort choice', async () => {
    const { user } = renderFilters();
    await openFilters(user);

    expect(screen.queryByText('Rating')).toBeNull();
    expect(screen.queryByRole('option', { name: 'Rating' })).toBeNull();
  });

  it('applies only supported filters', async () => {
    const { onFilterChange, user } = renderFilters();
    await openFilters(user);

    await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
    const calls = vi.mocked(onFilterChange).mock.calls;
    expect(calls[calls.length - 1][0]).toEqual({
      tags: [],
      location: undefined,
      unreviewed: undefined,
      sort_by: 'created_date',
      sort_order: 'DESC',
      start_date: undefined,
      end_date: undefined,
      min_duration: undefined,
      max_duration: undefined,
    });
  });

  it('resets only supported filters', async () => {
    const { onFilterChange, user } = renderFilters();
    await openFilters(user);

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    const calls = vi.mocked(onFilterChange).mock.calls;
    expect(calls[calls.length - 1][0]).toEqual({
      tags: undefined,
      location: undefined,
      unreviewed: undefined,
      sort_by: 'created_date',
      sort_order: 'DESC',
      start_date: undefined,
      end_date: undefined,
      min_duration: undefined,
      max_duration: undefined,
    });
  });
});
