// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip, Shoebox } from '../api/client';

vi.mock('../api/client', () => {
  return {
    videoApi: { list: vi.fn() },
    shoeboxApi: { getShoeboxes: vi.fn(), addVideoToShoebox: vi.fn(), createShoebox: vi.fn() },
  };
});

import { shoeboxApi, videoApi } from '../api/client';
import LooseClipsPage, {
  LOOSE_EMPTY,
  LOOSE_QUERY,
  boxChoiceLabel,
  loadBoxes,
  loadLooseClips,
  putClipInBox,
} from './LooseClipsPage';

const mockedVideoList = vi.mocked(videoApi.list);
const mockedGetShoeboxes = vi.mocked(shoeboxApi.getShoeboxes);
const mockedAddToShoebox = vi.mocked(shoeboxApi.addVideoToShoebox);

describe('LooseClipsPage data helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the server for clips in no Box', async () => {
    mockedVideoList.mockResolvedValueOnce([]);
    await loadLooseClips();
    expect(LOOSE_QUERY).toEqual({ box: 'none' });
    expect(mockedVideoList).toHaveBeenCalledWith({ box: 'none' });
  });

  it('loads the Boxes from the shoebox endpoint', async () => {
    mockedGetShoeboxes.mockResolvedValueOnce([]);
    await loadBoxes();
    expect(mockedGetShoeboxes).toHaveBeenCalledTimes(1);
  });

  it('adds the clip to the chosen Box', async () => {
    mockedAddToShoebox.mockResolvedValueOnce(undefined);
    await putClipInBox('box-1', 'clip-1');
    expect(mockedAddToShoebox).toHaveBeenCalledWith('box-1', 'clip-1');
  });

  it('refuses to add a clip without a Box', async () => {
    await expect(putClipInBox('', 'clip-1')).rejects.toThrow('Pick a Box first.');
    expect(mockedAddToShoebox).not.toHaveBeenCalled();
  });

  it('labels a Box with its name and, when present, its description', () => {
    const base = {
      id: 'box-1',
      name: 'Sample Lake Trip',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      clip_count: 0,
      best_count: 0,
      total_duration_ms: 0,
      newest_day: null,
    };
    expect(boxChoiceLabel(base)).toBe('Sample Lake Trip');
    expect(boxChoiceLabel({ ...base, description: 'Summer 2026' })).toBe(
      'Sample Lake Trip — Summer 2026'
    );
  });
});

const mockedCreate = vi.mocked(shoeboxApi.createShoebox);

const STAMP = '2024-07-04T18:22:05Z';

const fakeClip = (n: number, localDate: string): Clip => {
  const fileName = `CLIP_${String(n).padStart(4, '0')}.MP4`;
  return {
    id: `clip-${n}`,
    file_path: `/media/fake/${fileName}`,
    file_name: fileName,
    created_date: STAMP,
    file_size: 1000,
    duration: 12000,
    missing: false,
    created_at: STAMP,
    updated_at: STAMP,
    local_date: localDate,
    time_of_day: '18:22',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    boxes: [],
    events: [],
  };
};

const fakeBox = (id: string, name: string): Shoebox => ({
  id,
  name,
  created_at: STAMP,
  updated_at: STAMP,
  clip_count: 0,
  best_count: 0,
  total_duration_ms: 0,
  newest_day: null,
});

const renderPage = () =>
  render(
    <ChakraProvider>
      <MemoryRouter>
        <LooseClipsPage />
      </MemoryRouter>
    </ChakraProvider>,
  );

const cardOf = (fileName: string) => {
  const link = screen.getByRole('link', { name: new RegExp(`^${fileName.replace('.', '\\.')},`) });
  return link.closest('[data-clip-id]') as HTMLElement;
};

describe('LooseClipsPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows a 34px title with no icon and groups clips under written-out days', async () => {
    mockedVideoList.mockResolvedValue([
      fakeClip(1, '2024-07-01'),
      fakeClip(2, '2024-07-04'),
      fakeClip(3, '2024-07-01'),
    ]);
    mockedGetShoeboxes.mockResolvedValue([]);
    renderPage();

    const title = screen.getByRole('heading', { level: 1, name: 'Loose clips' });
    expect(title.querySelector('svg')).toBeNull();

    await screen.findByRole('heading', { level: 2, name: /Thursday 4 July 2024/ });
    const days = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(days).toEqual(['Thursday 4 July 2024 1 clip', 'Monday 1 July 2024 2 clips']);
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);

    const july1 = screen.getByRole('region', { name: 'Monday 1 July 2024' });
    expect(within(july1).getAllByRole('link')).toHaveLength(2);
    expect(within(july1).getAllByRole('button', { name: 'Put in a box' })).toHaveLength(2);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('says so in one friendly line when no clip is loose', async () => {
    mockedVideoList.mockResolvedValue([]);
    mockedGetShoeboxes.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText(LOOSE_EMPTY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Put in a box' })).toBeNull();
  });

  it('puts a clip in the Box picked in the box picker', async () => {
    const user = userEvent.setup();
    mockedVideoList.mockResolvedValue([fakeClip(1, '2024-07-04'), fakeClip(2, '2024-07-04')]);
    mockedGetShoeboxes.mockResolvedValue([
      fakeBox('box-lake', 'Sample Lake Trip'),
      fakeBox('box-bday', 'Test Birthday'),
    ]);
    mockedAddToShoebox.mockResolvedValue(undefined);
    renderPage();

    await screen.findByRole('heading', { level: 2, name: /Thursday 4 July 2024/ });
    await user.click(within(cardOf('CLIP_0001.MP4')).getByRole('button', { name: 'Put in a box' }));

    const dialog = await screen.findByRole('dialog', { name: 'Put CLIP_0001.MP4 in a box' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Search Boxes' }), 'lake');
    await user.click(within(dialog).getByRole('button', { name: 'Sample Lake Trip' }));

    await waitFor(() => expect(mockedAddToShoebox).toHaveBeenCalledWith('box-lake', 'clip-1'));
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /^CLIP_0001\.MP4,/ })).toBeNull(),
    );
    expect(screen.getByRole('link', { name: /^CLIP_0002\.MP4,/ })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('creates a new Box from the picker and puts the clip in it', async () => {
    const user = userEvent.setup();
    mockedVideoList.mockResolvedValue([fakeClip(1, '2024-07-04')]);
    mockedGetShoeboxes.mockResolvedValue([fakeBox('box-lake', 'Sample Lake Trip')]);
    mockedCreate.mockResolvedValue(fakeBox('box-new', 'Test Birthday'));
    mockedAddToShoebox.mockResolvedValue(undefined);
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Put in a box' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('combobox'), 'Test Birthday{Enter}');

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith('Test Birthday'));
    await waitFor(() => expect(mockedAddToShoebox).toHaveBeenCalledWith('box-new', 'clip-1'));
    expect(await screen.findByText(LOOSE_EMPTY)).toBeTruthy();
  });

  it('closes the picker on Escape without filing the clip', async () => {
    const user = userEvent.setup();
    mockedVideoList.mockResolvedValue([fakeClip(1, '2024-07-04')]);
    mockedGetShoeboxes.mockResolvedValue([fakeBox('box-lake', 'Sample Lake Trip')]);
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Put in a box' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('combobox'), '{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mockedAddToShoebox).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /^CLIP_0001\.MP4,/ })).toBeTruthy();
  });
});
