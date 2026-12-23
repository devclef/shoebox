// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Shoebox } from '../api/client';

vi.mock('../api/client', () => ({
  shoeboxApi: {
    getShoeboxes: vi.fn(),
    createShoebox: vi.fn(),
    updateShoebox: vi.fn(),
    deleteShoebox: vi.fn(),
  },
}));

import { shoeboxApi } from '../api/client';
import BoxesPage from './BoxesPage';

const mockedList = vi.mocked(shoeboxApi.getShoeboxes);
const mockedCreate = vi.mocked(shoeboxApi.createShoebox);
const mockedUpdate = vi.mocked(shoeboxApi.updateShoebox);
const mockedDelete = vi.mocked(shoeboxApi.deleteShoebox);

const STAMP = '2026-01-01T00:00:00Z';

const box = (id: string, name: string, overrides: Partial<Shoebox> = {}): Shoebox => ({
  id,
  name,
  created_at: STAMP,
  updated_at: STAMP,
  clip_count: 0,
  best_count: 0,
  total_duration_ms: 0,
  newest_day: null,
  ...overrides,
});

const renderPage = () =>
  render(
    <ChakraProvider>
      <MemoryRouter>
        <BoxesPage />
      </MemoryRouter>
    </ChakraProvider>,
  );

describe('BoxesPage', () => {
  // jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
  const originalScrollTo = Element.prototype.scrollTo;
  beforeEach(() => {
    vi.resetAllMocks();
    Element.prototype.scrollTo = () => undefined;
  });

  afterEach(() => {
    cleanup();
    Element.prototype.scrollTo = originalScrollTo;
  });

  it('shows the Boxes heading and a linked card for each box', async () => {
    mockedList.mockResolvedValue([
      box('box-a', 'Sample Lake Trip', { clip_count: 38, best_count: 6 }),
      box('box-b', 'Fake Camp Week', { clip_count: 1 }),
    ]);
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Boxes' })).toBeTruthy();
    const lake = await screen.findByRole('link', { name: /Sample Lake Trip/ });
    expect(lake.getAttribute('href')).toBe('/boxes/box-a');
    expect(lake.textContent).toContain('38 clips · 6 best');
    const camp = screen.getByRole('link', { name: /Fake Camp Week/ });
    expect(camp.getAttribute('href')).toBe('/boxes/box-b');
    expect(camp.textContent).toContain('1 clip');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('ends the grid with the + New box tile', async () => {
    mockedList.mockResolvedValue([box('box-a', 'Sample Lake Trip')]);
    renderPage();
    await screen.findByRole('link', { name: /Sample Lake Trip/ });

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[1]).getByRole('button', { name: '+ New box' })).toBeTruthy();
  });

  it('says so when there are no boxes yet', async () => {
    mockedList.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No Boxes yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ New box' })).toBeTruthy();
  });

  it('creates a box from + New box and shows it', async () => {
    mockedList.mockResolvedValueOnce([]).mockResolvedValueOnce([box('box-n', 'Fake Camp Week')]);
    mockedCreate.mockResolvedValue(box('box-n', 'Fake Camp Week'));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '+ New box' }));
    await user.type(screen.getByLabelText('Box name'), '  Fake Camp Week  ');
    await user.click(screen.getByRole('button', { name: 'Create box' }));

    expect(mockedCreate).toHaveBeenCalledWith('Fake Camp Week');
    expect(await screen.findByRole('link', { name: /Fake Camp Week/ })).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ New box' })),
    );
  });

  it('gives each card a ... menu button with an accessible name and a 44px target', async () => {
    mockedList.mockResolvedValue([box('box-a', 'Sample Lake Trip')]);
    renderPage();

    const more = await screen.findByRole('button', { name: 'More for Sample Lake Trip' });
    expect(more.tagName).toBe('BUTTON');
    expect(screen.getByRole('link', { name: /Sample Lake Trip/ }).contains(more)).toBe(false);
    const style = window.getComputedStyle(more);
    expect(style.minWidth).toBe('44px');
    expect(style.minHeight).toBe('44px');
  });

  it('renames a box from the menu and keeps its description', async () => {
    const lake = box('box-a', 'Sample Lake Trip', { description: 'Fake summer notes' });
    mockedList.mockResolvedValueOnce([lake]).mockResolvedValueOnce([{ ...lake, name: 'Sample Lake Days' }]);
    mockedUpdate.mockResolvedValue({ ...lake, name: 'Sample Lake Days' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'More for Sample Lake Trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename Box' });
    const input = within(dialog).getByLabelText('Box name');
    expect((input as HTMLInputElement).value).toBe('Sample Lake Trip');
    await user.clear(input);
    await user.type(input, 'Sample Lake Days');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(mockedUpdate).toHaveBeenCalledWith('box-a', 'Sample Lake Days', 'Fake summer notes');
    expect(await screen.findByRole('link', { name: /Sample Lake Days/ })).toBeTruthy();
  });

  it('asks before deleting and says clips and files stay', async () => {
    mockedList.mockResolvedValueOnce([box('box-a', 'Sample Lake Trip')]).mockResolvedValueOnce([]);
    mockedDelete.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'More for Sample Lake Trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete "Sample Lake Trip"?');
    expect(dialog.textContent).toContain('Clips and files stay in Shoebox. Only the Box is removed.');
    expect(mockedDelete).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(mockedDelete).toHaveBeenCalledWith('box-a');
    await waitFor(() => expect(screen.queryByRole('link', { name: /Sample Lake Trip/ })).toBeNull());
  });

  it('keeps the box when the delete is cancelled', async () => {
    mockedList.mockResolvedValue([box('box-a', 'Sample Lake Trip')]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'More for Sample Lake Trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(mockedDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Sample Lake Trip/ })).toBeTruthy();
  });
});
