// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/client', () => ({
  exportApi: { exportVideos: vi.fn() },
}));

import { exportApi } from '../api/client';
import SendToResolvePanel, {
  defaultFolderName,
  type SendToResolvePanelProps,
} from './SendToResolvePanel';

const mockedExportVideos = vi.mocked(exportApi.exportVideos);

const defaultProps: SendToResolvePanelProps = {
  filter: { box: 'box-123' },
  boxName: 'Sample Lake Trip',
  filterLabel: null,
  clipCount: 11,
  bestClipCount: 3,
  bestOnly: false,
  hasOriginals: false,
};

function panel(props: SendToResolvePanelProps) {
  return (
    <ChakraProvider>
      <SendToResolvePanel {...props} />
    </ChakraProvider>
  );
}

function renderPanel(overrides: Partial<SendToResolvePanelProps> = {}) {
  const user = userEvent.setup();
  const props = { ...defaultProps, ...overrides };
  const view = render(panel(props));
  return { user, ...view };
}

const folderInput = () =>
  screen.getByRole('textbox', { name: /^Folder/ }) as HTMLInputElement;
const copyButton = () =>
  screen.getByRole('button', { name: /^Copy \d+ clips?$/ }) as HTMLButtonElement;

const clipboardDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  'clipboard',
);

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
  if (clipboardDescriptor) {
    Object.defineProperty(window.navigator, 'clipboard', clipboardDescriptor);
  } else {
    Reflect.deleteProperty(window.navigator, 'clipboard');
  }
});

describe('defaultFolderName', () => {
  it('joins the box name and the filter label', () => {
    expect(defaultFolderName('Sample Lake Trip', 'Fake Camp Week')).toBe(
      'Sample Lake Trip Fake Camp Week',
    );
    expect(defaultFolderName('Sample Lake Trip', null)).toBe('Sample Lake Trip');
  });
});

describe('SendToResolvePanel', () => {
  it('shows the heading, description and folder help text', () => {
    renderPanel();

    expect(screen.getByRole('heading', { name: 'Send to Resolve' })).toBeTruthy();
    expect(screen.getByText(/Nothing is moved or deleted/)).toBeTruthy();
    expect(screen.getByText('The date and time are added in front.')).toBeTruthy();
  });

  it('shows the default controls and only the conditional checkboxes enabled by props', () => {
    const { rerender } = renderPanel();

    expect(folderInput().value).toBe('Sample Lake Trip');

    const numberByDate = screen.getByRole('checkbox', {
      name: 'Number the files in date order',
    }) as HTMLInputElement;
    const notesFile = screen.getByRole('checkbox', {
      name: 'Add the notes as a text file',
    }) as HTMLInputElement;
    const bestOnly = screen.getByRole('checkbox', {
      name: 'Only the clips marked best',
    }) as HTMLInputElement;
    expect(numberByDate.checked).toBe(true);
    expect(notesFile.checked).toBe(true);
    expect(bestOnly.checked).toBe(false);
    expect(
      screen.queryByRole('checkbox', { name: 'Use the original files' }),
    ).toBeNull();

    rerender(panel({ ...defaultProps, hideBestOnly: true, hasOriginals: true }));

    expect(
      screen.queryByRole('checkbox', { name: 'Only the clips marked best' }),
    ).toBeNull();
    const useOriginals = screen.getByRole('checkbox', {
      name: 'Use the original files',
    }) as HTMLInputElement;
    expect(useOriginals.checked).toBe(false);
  });

  it('builds the summary line and button count for each filter', () => {
    const { rerender } = renderPanel();
    expect(screen.getByText('Sample Lake Trip · 11 clips')).toBeTruthy();
    expect(copyButton().textContent).toBe('Copy 11 clips');

    rerender(
      panel({
        ...defaultProps,
        filter: { box: 'box-123', event: 'event-1' },
        filterLabel: 'Fake Camp Week',
        clipCount: 5,
        bestClipCount: 2,
      }),
    );
    expect(screen.getByText('Sample Lake Trip · Fake Camp Week · 5 clips')).toBeTruthy();
    expect(copyButton().textContent).toBe('Copy 5 clips');
    expect(folderInput().value).toBe('Sample Lake Trip Fake Camp Week');

    rerender(
      panel({
        ...defaultProps,
        filter: { box: 'box-123', year: 2026 },
        filterLabel: 'All of 2026',
        clipCount: 1,
        bestClipCount: 1,
      }),
    );
    expect(screen.getByText('Sample Lake Trip · All of 2026 · 1 clip')).toBeTruthy();
    expect(copyButton().textContent).toBe('Copy 1 clip');
  });

  it('follows the page Best only prop and counts only best clips', async () => {
    const { rerender, user } = renderPanel({ filterLabel: 'Fake Camp Week' });
    const bestOnly = () =>
      screen.getByRole('checkbox', {
        name: 'Only the clips marked best',
      }) as HTMLInputElement;

    rerender(panel({ ...defaultProps, filterLabel: 'Fake Camp Week', bestOnly: true }));
    expect(bestOnly().checked).toBe(true);
    expect(screen.getByText('Sample Lake Trip · Fake Camp Week · 3 clips')).toBeTruthy();
    expect(copyButton().textContent).toBe('Copy 3 clips');

    await user.click(bestOnly());
    expect(bestOnly().checked).toBe(false);
    expect(copyButton().textContent).toBe('Copy 11 clips');

    rerender(panel({ ...defaultProps, filterLabel: 'Fake Camp Week', bestOnly: false }));
    rerender(panel({ ...defaultProps, filterLabel: 'Fake Camp Week', bestOnly: true }));
    expect(bestOnly().checked).toBe(true);
  });

  it('keeps a typed folder name when the filter changes', async () => {
    const { rerender, user } = renderPanel();

    await user.clear(folderInput());
    await user.type(folderInput(), 'Test Birthday');
    expect(folderInput().value).toBe('Test Birthday');

    rerender(
      panel({
        ...defaultProps,
        filter: { box: 'box-123', event: 'event-1' },
        filterLabel: 'Fake Camp Week',
      }),
    );
    expect(folderInput().value).toBe('Test Birthday');
  });

  it('disables the button when the folder name is blank', async () => {
    const { user } = renderPanel();

    await user.clear(folderInput());
    await user.type(folderInput(), 'Test Birthday');
    expect(copyButton().disabled).toBe(false);

    await user.clear(folderInput());
    expect(copyButton().disabled).toBe(true);
    await user.type(folderInput(), '   ');
    expect(copyButton().disabled).toBe(true);
    expect(mockedExportVideos).not.toHaveBeenCalled();
  });

  it('disables the button at 0 clips', async () => {
    const { user } = renderPanel({ clipCount: 0, bestClipCount: 0 });

    expect(copyButton().textContent).toBe('Copy 0 clips');
    expect(copyButton().disabled).toBe(true);
    await user.click(copyButton());
    expect(mockedExportVideos).not.toHaveBeenCalled();
  });

  it('disables the button when Best only leaves 0 clips', () => {
    renderPanel({ bestOnly: true, bestClipCount: 0 });

    expect(copyButton().disabled).toBe(true);
  });

  it('posts the exact filter and selected options with a trimmed folder name', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Test Birthday',
      video_count: 4,
    });
    const { user } = renderPanel({ hasOriginals: true });

    await user.clear(folderInput());
    await user.type(folderInput(), '  Test Birthday  ');
    await user.click(
      screen.getByRole('checkbox', { name: 'Number the files in date order' }),
    );
    await user.click(
      screen.getByRole('checkbox', { name: 'Only the clips marked best' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Use the original files' }));
    await user.click(copyButton());

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { box: 'box-123' },
      project_name: 'Test Birthday',
      use_original_files: true,
      number_by_date: false,
      notes_file: true,
      best_only: true,
    });
  });

  it('sends best_only and the filter the page shows', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Sample Lake Trip Fake Camp Week',
      video_count: 3,
    });
    const { user } = renderPanel({
      filter: { box: 'box-123', event: 'event-1' },
      filterLabel: 'Fake Camp Week',
      bestOnly: true,
      hideBestOnly: true,
    });

    await user.click(copyButton());

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { box: 'box-123', event: 'event-1' },
      project_name: 'Sample Lake Trip Fake Camp Week',
      use_original_files: false,
      number_by_date: true,
      notes_file: true,
      best_only: true,
    });
  });

  it('shows the copied clip count and folder path', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Sample Lake Trip',
      video_count: 9,
    });
    const { user } = renderPanel();

    await user.click(copyButton());

    expect(await screen.findByText('Copied 9 clips to')).toBeTruthy();
    expect(screen.getByText('/exports/Sample Lake Trip')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Copy export path' }),
    ).toBeTruthy();
  });

  it('copies the export path to the clipboard', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/CLIP_0001.MP4 Box',
      video_count: 2,
    });
    const { user } = renderPanel();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    await user.click(copyButton());
    await screen.findByText('/exports/CLIP_0001.MP4 Box');
    await user.click(screen.getByRole('button', { name: 'Copy export path' }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('/exports/CLIP_0001.MP4 Box'),
    );
  });

  it('toggles checkboxes and starts the export from the keyboard', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Test Birthday',
      video_count: 1,
    });
    const { user } = renderPanel({ boxName: 'Test Birthday' });

    const numberByDate = screen.getByRole('checkbox', {
      name: 'Number the files in date order',
    }) as HTMLInputElement;
    numberByDate.focus();
    await user.keyboard('[Space]');
    expect(numberByDate.checked).toBe(false);

    copyButton().focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { box: 'box-123' },
      project_name: 'Test Birthday',
      use_original_files: false,
      number_by_date: false,
      notes_file: true,
      best_only: false,
    });
  });

  it("shows the server's error text when the export fails", async () => {
    mockedExportVideos.mockRejectedValueOnce({
      response: { data: { error: 'Export folder is not writable' } },
    });
    const { user } = renderPanel();

    await user.click(copyButton());

    expect(
      await screen.findByText('Export folder is not writable'),
    ).toBeTruthy();
  });
});
