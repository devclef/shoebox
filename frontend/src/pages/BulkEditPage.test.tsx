// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VideoWithMetadata } from '../api/client';

const { getEvents } = vi.hoisted(() => ({ getEvents: vi.fn() }));

vi.mock('../api/client', () => ({
  videoApi: {
    searchVideos: vi.fn(),
    bulkUpdateVideos: vi.fn(),
  },
  tagApi: { getTagUsage: vi.fn() },
  personApi: { getPersonUsage: vi.fn() },
  locationApi: { getLocations: vi.fn(), getLocationUsage: vi.fn() },
  eventApi: { getEvents },
}));

import { locationApi, personApi, tagApi, videoApi } from '../api/client';
import BulkEditPage from './BulkEditPage';

const fakeVideo: VideoWithMetadata = {
  id: 'video-1',
  file_path: '/fake/CLIP_0001.MP4',
  file_name: 'CLIP_0001.MP4',
  title: 'Fake clip',
  missing: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  tags: [],
  people: [],
  shoeboxes: [],
};

async function renderPage() {
  const user = userEvent.setup();
  const utils = render(
    <ChakraProvider>
      <BulkEditPage />
    </ChakraProvider>,
  );
  const row = (await screen.findByText('Fake clip')).closest('tr') as HTMLElement;
  return { user, row, ...utils };
}

describe('BulkEditPage Event editor', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(videoApi.searchVideos).mockResolvedValue([fakeVideo]);
    vi.mocked(videoApi.bulkUpdateVideos).mockResolvedValue([]);
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(personApi.getPersonUsage).mockResolvedValue([]);
    vi.mocked(locationApi.getLocations).mockResolvedValue([]);
    vi.mocked(locationApi.getLocationUsage).mockResolvedValue([]);
    vi.mocked(getEvents).mockResolvedValue([]);
  });

  afterEach(() => cleanup());

  it('renders no Event editor and never requests events', async () => {
    const { container } = await renderPage();

    expect(getEvents).not.toHaveBeenCalled();
    expect(screen.queryByText('Event')).toBeNull();
    expect(screen.queryByPlaceholderText('Set event')).toBeNull();
    expect(screen.queryByText('Set event')).toBeNull();
    expect(container.querySelector('#available-events')).toBeNull();
  });

  it('submits only supported fields in the bulk-update payload', async () => {
    const { user } = await renderPage();

    expect(screen.queryByLabelText('Rating')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Rating' })).toBeNull();

    await user.click(screen.getByText('Fake clip'));

    const tagsControl = screen.getByText('Tags', { selector: 'label' }).parentElement as HTMLElement;
    await user.type(within(tagsControl).getByPlaceholderText('Add a tag'), 'Fake Tag');
    await user.click(within(tagsControl).getByRole('button', { name: 'Add' }));

    await user.click(screen.getByRole('button', { name: 'Update Selected Videos' }));

    await waitFor(() => expect(videoApi.bulkUpdateVideos).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(videoApi.bulkUpdateVideos).mock.calls[0][0];
    expect(payload.video_ids).toEqual(['video-1']);
    expect(payload.update).toEqual({ tags: ['Fake Tag'] });
    expect(payload.update).not.toHaveProperty('event');
    expect(payload.update).not.toHaveProperty('rating');
  });
});