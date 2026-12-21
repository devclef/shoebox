// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../../api/client';

vi.mock('../../api/client', () => ({
  videoApi: {
    markReviewed: vi.fn(),
    discard: vi.fn(),
    bulkDiscard: vi.fn(),
  },
}));

import { videoApi } from '../../api/client';
import { ShortClipsTray } from './ShortClipsTray';

const mk = (id: string): Clip =>
  ({
    id,
    file_name: `${id}.mp4`,
    file_path: `/v/${id}.mp4`,
    thumbnail_path: `/t/${id}.jpg`,
    is_short: true,
    boxes: [],
    events: [],
  }) as unknown as Clip;

const setup = (clips: Clip[]) => {
  const onKept = vi.fn();
  const onDiscarded = vi.fn();
  const onDone = vi.fn();
  render(
    <ChakraProvider>
      <ShortClipsTray clips={clips} onKept={onKept} onDiscarded={onDiscarded} onDone={onDone} />
    </ChakraProvider>,
  );
  return { onKept, onDiscarded, onDone, user: userEvent.setup() };
};

describe('ShortClipsTray', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(videoApi.markReviewed).mockResolvedValue({} as Clip);
    vi.mocked(videoApi.discard).mockResolvedValue({} as Clip);
    vi.mocked(videoApi.bulkDiscard).mockResolvedValue({ discarded_count: 2 });
  });
  afterEach(() => cleanup());

  it('Keep calls markReviewed for that clip', async () => {
    const clips = [mk('k1'), mk('k2')];
    const { user, onKept } = setup(clips);
    await user.click(screen.getAllByRole('button', { name: 'Keep' })[1]);
    await waitFor(() => expect(onKept).toHaveBeenCalledWith(clips[1]));
    expect(videoApi.markReviewed).toHaveBeenCalledWith('k2');
    expect(videoApi.discard).not.toHaveBeenCalled();
  });

  it('Throw out calls discard for that clip', async () => {
    const clips = [mk('d1'), mk('d2')];
    const { user, onDiscarded } = setup(clips);
    await user.click(screen.getAllByRole('button', { name: 'Throw out' })[0]);
    await waitFor(() => expect(onDiscarded).toHaveBeenCalledWith([clips[0]]));
    expect(videoApi.discard).toHaveBeenCalledWith('d1');
    expect(videoApi.markReviewed).not.toHaveBeenCalled();
  });

  it('Throw out all asks to confirm, then calls bulkDiscard with the ids', async () => {
    const clips = [mk('a1'), mk('a2')];
    const { user, onDiscarded } = setup(clips);
    await user.click(screen.getByRole('button', { name: 'Throw out all short clips' }));
    expect(videoApi.bulkDiscard).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Throw out all' }));
    await waitFor(() => expect(videoApi.bulkDiscard).toHaveBeenCalledWith(['a1', 'a2']));
    await waitFor(() => expect(onDiscarded).toHaveBeenCalledWith(clips));
  });

  it('Cancel in the confirm dialog does not discard', async () => {
    const { user } = setup([mk('c1')]);
    await user.click(screen.getByRole('button', { name: 'Throw out all short clips' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(videoApi.bulkDiscard).not.toHaveBeenCalled();
  });

  it('calls onDone when the grid is empty', () => {
    const { onDone } = setup([]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
