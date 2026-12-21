// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventSpan } from '../api/client';

vi.mock('../api/client', () => ({
  tagApi: {
    getTagUsage: vi.fn(),
    createTag: vi.fn(),
    deleteTag: vi.fn(),
    deleteUnusedTags: vi.fn(),
  },
  personApi: {
    getPersonUsage: vi.fn(),
    createPerson: vi.fn(),
    deletePerson: vi.fn(),
    deleteUnusedPeople: vi.fn(),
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
}));

import { eventSpanApi, locationApi, personApi, tagApi } from '../api/client';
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

describe('ManagementPage event day spans', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(tagApi.getTagUsage).mockResolvedValue([]);
    vi.mocked(personApi.getPersonUsage).mockResolvedValue([]);
    vi.mocked(locationApi.getLocationUsage).mockResolvedValue([]);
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
    expect(within(row).getByText('2026-07-01')).toBeTruthy();
    expect(within(row).getByText('2026-07-03')).toBeTruthy();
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