// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';

vi.mock('../api/client', () => ({
  videoApi: { markReviewed: vi.fn() },
}));

import { videoApi } from '../api/client';
import { BoxPlayerDialog } from './BoxPlayerDialog';

const mk = (n: number): Clip =>
  ({
    id: `clip-${n}`,
    file_name: `CLIP_000${n}.MP4`,
    file_path: `/v/CLIP_000${n}.MP4`,
    missing: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    local_date: '2026-12-19',
    time_of_day: '10:00',
    is_best: false,
    reviewed_at: null,
    discarded_at: null,
    hidden_override: false,
    is_short: false,
    boxes: [],
    events: [],
  }) as Clip;

const proto = HTMLMediaElement.prototype;
const original = { load: proto.load, play: proto.play, pause: proto.pause };

function renderDialog(clips: Clip[], onClose = vi.fn()) {
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <BoxPlayerDialog isOpen onClose={onClose} clips={clips} title="Sample Lake Trip" />
    </ChakraProvider>,
  );
  return { user, onClose };
}

const video = () => screen.getByLabelText(/^Clip CLIP_/) as HTMLVideoElement;

describe('BoxPlayerDialog', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // jsdom does not play media.
    proto.load = () => undefined;
    proto.play = () => Promise.resolve();
    proto.pause = () => undefined;
  });
  afterEach(() => {
    cleanup();
    proto.load = original.load;
    proto.play = original.play;
    proto.pause = original.pause;
  });

  it('starts at the first clip in the order given and shows the counter', () => {
    renderDialog([mk(3), mk(1), mk(2)]);
    expect(video().getAttribute('aria-label')).toBe('Clip CLIP_0003.MP4');
    expect(screen.getByText('1 of 3')).toBeTruthy();
    expect(screen.getByText('Sample Lake Trip')).toBeTruthy();
  });

  it('moves on to the next clip when one ends, and stops at the last', () => {
    renderDialog([mk(3), mk(1)]);
    fireEvent.ended(video());
    expect(video().getAttribute('aria-label')).toBe('Clip CLIP_0001.MP4');
    expect(screen.getByText('2 of 2')).toBeTruthy();
    fireEvent.ended(video());
    expect(screen.getByText('2 of 2')).toBeTruthy();
  });

  it('goes back and forward with Previous and Next', async () => {
    const { user } = renderDialog([mk(1), mk(2), mk(3)]);
    const previous = screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement;
    const next = screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);

    await user.click(next);
    await user.click(next);
    expect(screen.getByText('3 of 3')).toBeTruthy();
    expect(video().getAttribute('aria-label')).toBe('Clip CLIP_0003.MP4');
    expect(next.disabled).toBe(true);

    await user.click(previous);
    expect(screen.getByText('2 of 3')).toBeTruthy();
    expect(video().getAttribute('aria-label')).toBe('Clip CLIP_0002.MP4');
  });

  it('calls onClose from Close', async () => {
    const { user, onClose } = renderDialog([mk(1)]);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never marks a clip reviewed', async () => {
    const { user } = renderDialog([mk(1), mk(2)]);
    fireEvent.ended(video());
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(videoApi.markReviewed).not.toHaveBeenCalled();
  });
});
