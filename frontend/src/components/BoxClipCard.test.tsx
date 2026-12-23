// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Clip } from '../api/client';
import { BoxClipCard } from './BoxClipCard';

const mk = (overrides: Partial<Clip> = {}): Clip =>
  ({
    id: 'clip-1',
    file_name: 'CLIP_0001.MP4',
    file_path: '/v/CLIP_0001.MP4',
    description: 'Fake note by the lake',
    duration: 65000,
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
    ...overrides,
  }) as Clip;

const handlers = () => ({
  onToggleBest: vi.fn(),
  onEditNote: vi.fn(),
  onTakeOut: vi.fn(),
});

function renderCard(clip: Clip, h = handlers()) {
  const user = userEvent.setup();
  const utils = render(
    <ChakraProvider>
      <MemoryRouter>
        <BoxClipCard clip={clip} {...h} />
      </MemoryRouter>
    </ChakraProvider>,
  );
  return { user, h, ...utils };
}

describe('BoxClipCard', () => {
  // jsdom has no Element.scrollTo, which Chakra's menu calls when it opens.
  const originalScrollTo = Element.prototype.scrollTo;
  beforeEach(() => {
    Element.prototype.scrollTo = () => undefined;
  });
  afterEach(() => {
    cleanup();
    Element.prototype.scrollTo = originalScrollTo;
  });

  it('is a link to the clip whose name holds the file name, date and length', () => {
    renderCard(mk());
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/videos/clip-1');
    expect(link.getAttribute('aria-label')).toBe('CLIP_0001.MP4, 19 Dec, 1:05');
  });

  it('shows date, length and note, but not the file name as text', () => {
    renderCard(mk());
    expect(screen.getByText('19 Dec')).toBeTruthy();
    expect(screen.getByText('1:05')).toBeTruthy();
    expect(screen.getByText('Fake note by the lake')).toBeTruthy();
    expect(screen.queryByText('CLIP_0001.MP4')).toBeNull();
  });

  it('shows the star and says Best only when the clip is best', () => {
    const { container, unmount } = renderCard(mk());
    expect(container.querySelector('[data-part="best-star"]')).toBeNull();
    unmount();

    const best = renderCard(mk({ is_best: true }));
    expect(best.container.querySelector('[data-part="best-star"]')).not.toBeNull();
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('Best');
  });

  it('offers Mark best, Edit note and Take out of this box in its menu', async () => {
    const clip = mk();
    const { user, h } = renderCard(clip);

    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark best' }));
    expect(h.onToggleBest).toHaveBeenCalledWith(clip);

    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit note' }));
    expect(h.onEditNote).toHaveBeenCalledWith(clip);

    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take out of this box' }));
    expect(h.onTakeOut).toHaveBeenCalledWith(clip);
  });

  it('says Unmark best for a best clip', async () => {
    const { user } = renderCard(mk({ is_best: true }));
    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    expect(await screen.findByRole('menuitem', { name: 'Unmark best' })).toBeTruthy();
  });

  it('hides Edit note and Take out of this box when no handler is given', async () => {
    const user = userEvent.setup();
    render(
      <ChakraProvider>
        <MemoryRouter>
          <BoxClipCard clip={mk()} onToggleBest={vi.fn()} />
        </MemoryRouter>
      </ChakraProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'More for CLIP_0001.MP4' }));
    expect(await screen.findByRole('menuitem', { name: 'Mark best' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Edit note' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Take out of this box' })).toBeNull();
  });

  it('shows the belowNote content after the note', () => {
    render(
      <ChakraProvider>
        <MemoryRouter>
          <BoxClipCard clip={mk()} onToggleBest={vi.fn()} belowNote={<p>Sample Lake Trip</p>} />
        </MemoryRouter>
      </ChakraProvider>,
    );

    const note = screen.getByText('Fake note by the lake');
    const below = screen.getByText('Sample Lake Trip');
    expect(note.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
