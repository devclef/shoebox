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
  type SendToResolvePanelProps,
} from './SendToResolvePanel';

const mockedExportVideos = vi.mocked(exportApi.exportVideos);

const defaultProps: SendToResolvePanelProps = {
  filter: { box: 'box-123' },
  projectName: 'Sample Lake Trip',
  showBestOnly: false,
  hasOriginals: false,
};

function renderPanel(overrides: Partial<SendToResolvePanelProps> = {}) {
  const user = userEvent.setup();
  const props = { ...defaultProps, ...overrides };
  const view = render(
    <ChakraProvider>
      <SendToResolvePanel {...props} />
    </ChakraProvider>,
  );
  return { user, ...view };
}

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

describe('SendToResolvePanel', () => {
  it('shows the default controls and only the conditional checkboxes enabled by props', () => {
    const { rerender } = renderPanel();

    const project = screen.getByRole('textbox', { name: /Project name/ });
    expect(project).toHaveProperty('value', 'Sample Lake Trip');

    const numberByDate = screen.getByRole('checkbox', {
      name: 'Number files by date',
    }) as HTMLInputElement;
    const notesFile = screen.getByRole('checkbox', {
      name: 'Write notes.txt',
    }) as HTMLInputElement;
    expect(numberByDate.checked).toBe(true);
    expect(notesFile.checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Best clips only' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Use original files' })).toBeNull();

    rerender(
      <ChakraProvider>
        <SendToResolvePanel {...defaultProps} showBestOnly hasOriginals />
      </ChakraProvider>,
    );

    const bestOnly = screen.getByRole('checkbox', {
      name: 'Best clips only',
    }) as HTMLInputElement;
    const useOriginals = screen.getByRole('checkbox', {
      name: 'Use original files',
    }) as HTMLInputElement;
    expect(bestOnly.checked).toBe(false);
    expect(useOriginals.checked).toBe(false);
  });

  it('starts Best clips only checked when defaultBestOnly is true', () => {
    renderPanel({ showBestOnly: true, defaultBestOnly: true });

    const bestOnly = screen.getByRole('checkbox', {
      name: 'Best clips only',
    }) as HTMLInputElement;
    expect(bestOnly.checked).toBe(true);
  });

  it('edits the project name and disables export when it is blank', async () => {
    const { user } = renderPanel();
    const project = screen.getByRole('textbox', { name: /Project name/ });
    const send = screen.getByRole('button', { name: 'Send to Resolve' });

    await user.clear(project);
    await user.type(project, 'Test Birthday');
    expect(project).toHaveProperty('value', 'Test Birthday');
    expect(send).toHaveProperty('disabled', false);

    await user.clear(project);
    await user.type(project, '   ');
    expect(send).toHaveProperty('disabled', true);
    expect(mockedExportVideos).not.toHaveBeenCalled();
  });

  it('posts the exact filter and selected options with a trimmed project name', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Test Birthday',
      video_count: 4,
    });
    const { user } = renderPanel({ showBestOnly: true, hasOriginals: true });

    const project = screen.getByRole('textbox', { name: /Project name/ });
    await user.clear(project);
    await user.type(project, '  Test Birthday  ');
    await user.click(
      screen.getByRole('checkbox', { name: 'Number files by date' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Best clips only' }));
    await user.click(screen.getByRole('checkbox', { name: 'Use original files' }));
    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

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

  it('shows the exported clip count and folder path', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Sample Lake Trip',
      video_count: 9,
    });
    const { user } = renderPanel();

    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    expect(await screen.findByText('Copied 9 clips to')).toBeTruthy();
    expect(screen.getByText('/exports/Sample Lake Trip')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Copy export path' }),
    ).toBeTruthy();
  });

  it('copies the export path to the clipboard', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Clipboard Box',
      video_count: 2,
    });
    const { user } = renderPanel();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));
    await screen.findByText('/exports/Clipboard Box');
    await user.click(screen.getByRole('button', { name: 'Copy export path' }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('/exports/Clipboard Box'),
    );
  });

  it('toggles checkboxes and starts the export from the keyboard', async () => {
    mockedExportVideos.mockResolvedValueOnce({
      export_path: '/exports/Keyboard Box',
      video_count: 1,
    });
    const { user } = renderPanel({ projectName: 'Keyboard Box' });

    const numberByDate = screen.getByRole('checkbox', {
      name: 'Number files by date',
    }) as HTMLInputElement;
    numberByDate.focus();
    await user.keyboard('[Space]');
    expect(numberByDate.checked).toBe(false);

    const send = screen.getByRole('button', { name: 'Send to Resolve' });
    send.focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(mockedExportVideos).toHaveBeenCalledTimes(1));
    expect(mockedExportVideos).toHaveBeenCalledWith({
      filter: { box: 'box-123' },
      project_name: 'Keyboard Box',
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

    await user.click(screen.getByRole('button', { name: 'Send to Resolve' }));

    expect(
      await screen.findByText('Export folder is not writable'),
    ).toBeTruthy();
  });
});
