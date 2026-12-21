// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VideoSearchParams } from '../api/client';

const { getEventUsage } = vi.hoisted(() => ({ getEventUsage: vi.fn() }));

vi.mock('../api/client', () => ({
  tagApi: { getTagUsage: vi.fn() },
  personApi: { getPersonUsage: vi.fn() },
  locationApi: { getLocationUsage: vi.fn() },
  eventApi: { getEventUsage },
}));

import { locationApi, personApi, tagApi } from '../api/client';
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
}

describe('SearchFilters Event filter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(personApi.getPersonUsage).mockResolvedValue([]);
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

  it('omits event from applied and reset filters', async () => {
    const { onFilterChange, user } = renderFilters();
    await openFilters(user);

    await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
    let calls = vi.mocked(onFilterChange).mock.calls;
    expect(calls[calls.length - 1][0]).not.toHaveProperty('event');

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    calls = vi.mocked(onFilterChange).mock.calls;
    expect(calls[calls.length - 1][0]).not.toHaveProperty('event');
  });
});
