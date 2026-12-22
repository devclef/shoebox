// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { VideoWithMetadata } from '../api/client';

const { getEvents } = vi.hoisted(() => ({ getEvents: vi.fn() }));

vi.mock('../api/client', () => ({
  tagApi: { getTags: vi.fn() },
  personApi: { getPeople: vi.fn() },
  locationApi: { getLocations: vi.fn() },
  shoeboxApi: { getShoeboxes: vi.fn() },
  eventApi: { getEvents },
}));

import { locationApi, personApi, shoeboxApi, tagApi } from '../api/client';
import VideoForm from './VideoForm';

const fakeVideo: VideoWithMetadata = {
  id: 'video-1',
  file_path: '/fake/clip.mp4',
  file_name: 'clip.mp4',
  missing: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  tags: [],
  people: [],
  shoeboxes: [],
};

const formData = {
  title: 'Fake clip',
  description: 'Fake description',
  location: 'Fake Field',
  event: 'Legacy Event',
  selectedTags: [],
  selectedPeople: [],
  selectedShoeboxes: [],
};

function renderForm(readOnly = false) {
  return render(
    <ChakraProvider>
      <VideoForm
        video={fakeVideo}
        formData={formData}
        onChange={vi.fn()}
        readOnly={readOnly}
      />
    </ChakraProvider>,
  );
}

describe('VideoForm Event field', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTags).mockResolvedValue([]);
    vi.mocked(personApi.getPeople).mockResolvedValue([]);
    vi.mocked(locationApi.getLocations).mockResolvedValue([]);
    vi.mocked(shoeboxApi.getShoeboxes).mockResolvedValue([]);
    vi.mocked(getEvents).mockResolvedValue([]);
  });

  afterEach(() => cleanup());

  it.each([false, true])(
    'renders no Event picker and requests no events when readOnly=%s',
    async (readOnly) => {
      renderForm(readOnly);

      await waitFor(() => expect(shoeboxApi.getShoeboxes).toHaveBeenCalledTimes(1));
      expect(getEvents).not.toHaveBeenCalled();
      expect(screen.queryByText('Event')).toBeNull();
      expect(screen.queryByText('Select or create event...')).toBeNull();
      expect(screen.queryByDisplayValue('Legacy Event')).toBeNull();
    },
  );

  it.each([false, true])(
    'renders no Rating control when readOnly=%s',
    async (readOnly) => {
      renderForm(readOnly);

      await waitFor(() => expect(shoeboxApi.getShoeboxes).toHaveBeenCalledTimes(1));
      expect(screen.queryByText('Rating')).toBeNull();
      expect(screen.queryByRole('button', { name: '1 star' })).toBeNull();
    },
  );
});
