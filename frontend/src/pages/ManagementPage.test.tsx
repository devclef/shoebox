// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventSpan } from '../api/client';
import { formatLongDay } from '../review/format';

vi.mock('../api/client', () => ({
  tagApi: {
    getTagUsage: vi.fn(),
    createTag: vi.fn(),
    deleteTag: vi.fn(),
    deleteUnusedTags: vi.fn(),
  },
  locationApi: {
    getLocationUsage: vi.fn(),
    updateLocation: vi.fn(),
    deleteLocation: vi.fn(),
  },
  eventSpanApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  shoeboxApi: {
    getShoeboxUsage: vi.fn(),
    createShoebox: vi.fn(),
    deleteShoebox: vi.fn(),
  },
}));

import { eventSpanApi, locationApi, shoeboxApi, tagApi } from '../api/client';
import ManagementPage from './ManagementPage';

const fakeEvent: EventSpan = {
  id: 'event-1',
  name: 'Fake Camp Week',
  first_day: '2026-07-01',
  last_day: '2026-07-03',
  clip_count: 14,
};

const invalidSpanMessage = 'first day 2026-07-04 is after last day 2026-07-03';

async function renderEvents() {
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <MemoryRouter>
        <ManagementPage />
      </MemoryRouter>
    </ChakraProvider>,
  );

  await user.click(await screen.findByRole('tab', { name: 'Events' }));
  return user;
}

function fillEventForm(name: string, firstDay: string, lastDay: string) {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('First day'), { target: { value: firstDay } });
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: lastDay } });
}

async function renderManagementPage() {
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <MemoryRouter>
        <ManagementPage />
      </MemoryRouter>
    </ChakraProvider>,
  );

  await screen.findByRole('heading', { name: 'Manage Data' });
  return user;
}

describe('ManagementPage remaining data tabs', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(locationApi.getLocationUsage).mockResolvedValue([]);
    vi.mocked(shoeboxApi.getShoeboxUsage).mockResolvedValue([]);
    vi.mocked(eventSpanApi.list).mockResolvedValue([fakeEvent]);
  });

  afterEach(() => cleanup());

  it('does not render a People tab or people management controls', async () => {
    await renderManagementPage();

    expect(screen.queryByRole('tab', { name: 'People' })).toBeNull();
    expect(screen.queryByText('Add New Person')).toBeNull();
    expect(screen.queryByText('Existing People')).toBeNull();
    expect(screen.queryByText('No people found')).toBeNull();
  });

  it('keeps the Tags tab working', async () => {
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([
      { id: 'tag-1', name: 'Fake Existing Tag', video_count: 0 },
    ]);
    vi.mocked(tagApi.createTag).mockImplementation(async (name) => ({
      id: 'tag-2',
      name,
      created_at: '2026-01-01T00:00:00Z',
    }));
    const user = await renderManagementPage();

    await user.click(screen.getByRole('tab', { name: 'Tags' }));
    expect(screen.getByRole('heading', { name: 'Add New Tag' })).toBeTruthy();
    expect(screen.getByText('Fake Existing Tag')).toBeTruthy();

    await user.type(screen.getByPlaceholderText('Enter tag name'), 'Fake New Tag');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(tagApi.createTag).toHaveBeenCalledWith('Fake New Tag'));
    expect(await screen.findByText('Fake New Tag')).toBeTruthy();
  });

  it('keeps the Locations tab working', async () => {
    vi.mocked(locationApi.getLocationUsage)
      .mockResolvedValueOnce([{ name: 'Fake Field', video_count: 2 }])
      .mockResolvedValueOnce([{ name: 'Fake Meadow', video_count: 2 }]);
    vi.mocked(locationApi.updateLocation).mockResolvedValue(2);
    const user = await renderManagementPage();

    await user.click(screen.getByRole('tab', { name: 'Locations' }));
    expect(screen.getByRole('heading', { name: 'Manage Locations' })).toBeTruthy();

    const row = await screen.findByRole('row', { name: /Fake Field/ });
    await user.click(within(row).getByRole('button', { name: 'Edit location' }));
    const input = within(row).getByRole('textbox');
    await user.clear(input);
    await user.type(input, 'Fake Meadow');
    await user.click(within(row).getByRole('button', { name: 'Save location' }));

    await waitFor(() =>
      expect(locationApi.updateLocation).toHaveBeenCalledWith('Fake Field', 'Fake Meadow'),
    );
    expect(await screen.findByText('Fake Meadow')).toBeTruthy();
  });

  it('keeps the Shoeboxes tab working', async () => {
    vi.mocked(shoeboxApi.getShoeboxUsage).mockResolvedValue([
      {
        id: 'shoebox-1',
        name: 'Fake Field Box',
        description: 'Fake field clips',
        video_count: 2,
      },
    ]);
    vi.mocked(shoeboxApi.createShoebox).mockImplementation(async (name) => ({
      id: 'shoebox-2',
      name,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      clip_count: 0,
      best_count: 0,
      total_duration_ms: 0,
      newest_day: null,
    }));
    vi.mocked(shoeboxApi.deleteShoebox).mockResolvedValue(undefined);
    const user = await renderManagementPage();

    await user.click(screen.getByRole('tab', { name: 'Shoeboxes' }));
    expect(screen.getByRole('heading', { name: 'Add New Shoebox' })).toBeTruthy();
    expect(screen.getByText('Fake Field Box')).toBeTruthy();
    expect(screen.getByText('Fake field clips')).toBeTruthy();

    await user.type(screen.getByPlaceholderText('Enter shoebox name'), 'Fake New Shoebox');
    await user.click(screen.getByRole('button', { name: 'Add Shoebox' }));

    await waitFor(() =>
      expect(shoeboxApi.createShoebox).toHaveBeenCalledWith('Fake New Shoebox'),
    );
    expect(await screen.findByText('Fake New Shoebox')).toBeTruthy();

    const row = screen.getByRole('row', { name: /Fake New Shoebox/ });
    await user.click(within(row).getByRole('button', { name: 'Delete shoebox' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete Shoebox')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(shoeboxApi.deleteShoebox).toHaveBeenCalledWith('shoebox-2'));
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /Fake New Shoebox/ })).toBeNull();
    });
  });
});

describe('ManagementPage event day spans', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(locationApi.getLocationUsage).mockResolvedValue([]);
    vi.mocked(shoeboxApi.getShoeboxUsage).mockResolvedValue([]);
    vi.mocked(eventSpanApi.list).mockResolvedValue([fakeEvent]);
    vi.mocked(eventSpanApi.create).mockResolvedValue(fakeEvent);
    vi.mocked(eventSpanApi.update).mockImplementation(async (_id, input) => ({
      ...fakeEvent,
      ...input,
    }));
    vi.mocked(eventSpanApi.delete).mockResolvedValue(undefined);
  });

  afterEach(() => cleanup());

  it('loads event spans and renders name, days and clip count', async () => {
    await renderEvents();

    const row = await screen.findByRole('row', { name: /Fake Camp Week/ });
    expect(within(row).getByText(formatLongDay('2026-07-01'))).toBeTruthy();
    expect(within(row).getByText(formatLongDay('2026-07-03'))).toBeTruthy();
    expect(within(row).getByText('14')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'First day' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Last day' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Clip count' })).toBeTruthy();
    expect(eventSpanApi.list).toHaveBeenCalledTimes(1);
  });

  it('creates an event with the name and both days', async () => {
    const created = {
      ...fakeEvent,
      id: 'event-2',
      name: 'Fake Science Fair',
      first_day: '2026-08-01',
      last_day: '2026-08-02',
      clip_count: 0,
    };
    vi.mocked(eventSpanApi.create).mockResolvedValue(created);
    vi.mocked(eventSpanApi.list)
      .mockResolvedValueOnce([fakeEvent])
      .mockResolvedValueOnce([fakeEvent, created]);
    const user = await renderEvents();

    fillEventForm('Fake Science Fair', '2026-08-01', '2026-08-02');
    await user.click(screen.getByRole('button', { name: 'Create Event' }));

    await waitFor(() => expect(eventSpanApi.create).toHaveBeenCalledWith({
      name: 'Fake Science Fair',
      first_day: '2026-08-01',
      last_day: '2026-08-02',
    }));
    expect(await screen.findByText('Fake Science Fair')).toBeTruthy();
  });

  it('loads an event into the form and saves its changed span', async () => {
    const updated = {
      ...fakeEvent,
      name: 'Fake Camp Week Extended',
      first_day: '2026-07-02',
      last_day: '2026-07-04',
    };
    vi.mocked(eventSpanApi.update).mockResolvedValue(updated);
    vi.mocked(eventSpanApi.list)
      .mockResolvedValueOnce([fakeEvent])
      .mockResolvedValueOnce([updated]);
    const user = await renderEvents();

    await user.click(screen.getByRole('button', { name: 'Edit event' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Fake Camp Week');
    expect((screen.getByLabelText('First day') as HTMLInputElement).value).toBe('2026-07-01');
    expect((screen.getByLabelText('Last day') as HTMLInputElement).value).toBe('2026-07-03');

    fillEventForm('Fake Camp Week Extended', '2026-07-02', '2026-07-04');
    await user.click(screen.getByRole('button', { name: 'Save Event' }));

    await waitFor(() => expect(eventSpanApi.update).toHaveBeenCalledWith('event-1', {
      name: 'Fake Camp Week Extended',
      first_day: '2026-07-02',
      last_day: '2026-07-04',
    }));
    expect(await screen.findByText('Fake Camp Week Extended')).toBeTruthy();
  });

  it('asks for confirmation and deletes the event by id', async () => {
    const user = await renderEvents();

    await user.click(screen.getByRole('button', { name: 'Delete event' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Fake Camp Week/)).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(eventSpanApi.delete).toHaveBeenCalledWith('event-1'));
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /Fake Camp Week/ })).toBeNull();
    });
  });

  it('shows the server message for an invalid day span', async () => {
    vi.mocked(eventSpanApi.create).mockRejectedValue({
      response: {
        data: {
          error: { message: invalidSpanMessage, code: 400 },
        },
      },
    });
    const user = await renderEvents();

    fillEventForm('Fake Camp Week', '2026-07-04', '2026-07-03');
    await user.click(screen.getByRole('button', { name: 'Create Event' }));

    expect(await screen.findByText(invalidSpanMessage)).toBeTruthy();
    expect(eventSpanApi.create).toHaveBeenCalledWith({
      name: 'Fake Camp Week',
      first_day: '2026-07-04',
      last_day: '2026-07-03',
    });
  });
});