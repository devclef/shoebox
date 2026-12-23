// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Shoebox } from '../../api/client';
import theme from '../../theme';
import { applyClipCounts } from '../../review/boxSlots';
import { ControlColumn, type ControlColumnProps } from './ControlColumn';

const box = (id: string, name: string, clips: number, best: number): Shoebox => ({
  id,
  name,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  clip_count: clips,
  best_count: best,
  total_duration_ms: 0,
  newest_day: null,
});

const baseProps = (over: Partial<ControlColumnProps> = {}): ControlColumnProps => {
  const lake = box('lake', 'Sample Lake Trip', 4, 1);
  const birthday = box('birthday', 'Test Birthday', 2, 0);
  return {
    position: 1,
    total: 3,
    fileName: 'CLIP_0001.MP4',
    timeOfDay: '09:00',
    duration: '1:00',
    events: ['Fake Camp Week'],
    boxes: [],
    slots: [lake, birthday],
    allBoxes: [lake, birthday],
    best: false,
    note: '',
    saving: false,
    canUndo: true,
    canPrevious: true,
    pickerOpen: false,
    helpOpen: false,
    onToggleBest: vi.fn(),
    onToggleBox: vi.fn(),
    onOpenPicker: vi.fn(),
    onClosePicker: vi.fn(),
    onPickBox: vi.fn(),
    onCreateBox: vi.fn(),
    onSaveNote: vi.fn(),
    onThrowOut: vi.fn(),
    onNext: vi.fn(),
    onPrevious: vi.fn(),
    onUndo: vi.fn(),
    onToggleHelp: vi.fn(),
    ...over,
  };
};

const show = (props: ControlColumnProps) =>
  render(
    <ChakraProvider theme={theme}>
      <ControlColumn {...props} />
    </ChakraProvider>,
  );

/** A tiny host that toggles one clip in and out of Boxes, like the page does. */
function Host() {
  const [clip, setClip] = useState({
    boxes: [] as { id: string }[],
    is_best: true,
    discarded_at: null as string | null,
  });
  const [all, setAll] = useState([
    box('lake', 'Sample Lake Trip', 4, 1),
    box('birthday', 'Test Birthday', 2, 0),
  ]);
  const toggle = (slot: number) => {
    const id = all[slot - 1].id;
    const has = clip.boxes.some((b) => b.id === id);
    const next = {
      ...clip,
      boxes: has ? clip.boxes.filter((b) => b.id !== id) : [...clip.boxes, { id }],
    };
    setAll((prev) => applyClipCounts(prev, clip, next));
    setClip(next);
  };
  return (
    <ControlColumn
      {...baseProps({
        best: clip.is_best,
        slots: all,
        allBoxes: all,
        boxes: all.filter((b) => clip.boxes.some((x) => x.id === b.id)),
        onToggleBox: toggle,
      })}
    />
  );
}

describe('ControlColumn', () => {
  afterEach(() => cleanup());

  it('shows the unpressed Best button', () => {
    show(baseProps());
    const best = screen.getByRole('button', { name: /One of the best/ });
    expect(best.getAttribute('aria-pressed')).toBe('false');
    expect(best.textContent).not.toMatch(/Marked/);
  });

  it('shows the pressed Best button', () => {
    show(baseProps({ best: true }));
    const best = screen.getByRole('button', { name: /Marked as one of the best/ });
    expect(best.getAttribute('aria-pressed')).toBe('true');
  });

  it('calls onToggleBest when Best is clicked', async () => {
    const props = baseProps();
    show(props);
    await userEvent.click(screen.getByRole('button', { name: /One of the best/ }));
    expect(props.onToggleBest).toHaveBeenCalledTimes(1);
  });

  it('lists each slot with its number, name and counts', () => {
    show(baseProps());
    expect(screen.getByRole('heading', { name: 'Whose box?' })).toBeTruthy();
    const lake = screen.getByRole('button', { name: '1 Sample Lake Trip' });
    expect(lake.getAttribute('aria-pressed')).toBe('false');
    expect(lake.textContent).toContain('4 clips · 1 best');
    expect(screen.getByRole('button', { name: '2 Test Birthday' }).textContent).toContain(
      '2 clips · 0 best',
    );
  });

  it('updates the counts when the clip is put in and taken out', async () => {
    render(
      <ChakraProvider theme={theme}>
        <Host />
      </ChakraProvider>,
    );
    const lake = () => screen.getByRole('button', { name: '1 Sample Lake Trip' });
    await userEvent.click(lake());
    expect(lake().getAttribute('aria-pressed')).toBe('true');
    expect(lake().textContent).toContain('5 clips · 2 best');
    await userEvent.click(lake());
    expect(lake().getAttribute('aria-pressed')).toBe('false');
    expect(lake().textContent).toContain('4 clips · 1 best');
  });

  it('opens the Box picker from + New box', async () => {
    const props = baseProps();
    show(props);
    await userEvent.click(screen.getByRole('button', { name: '+ New box' }));
    expect(props.onOpenPicker).toHaveBeenCalledTimes(1);
  });

  it('labels the note field Write on the back, with no Note button', () => {
    show(baseProps());
    const note = screen.getByLabelText('Write on the back');
    expect(note.tagName).toBe('TEXTAREA');
    expect(note.getAttribute('placeholder')).toBe('A few words, if you want');
    expect(note.getAttribute('rows')).toBe('3');
    expect(screen.queryByRole('button', { name: 'Note' })).toBeNull();
  });

  it('runs onNext from Next clip and onThrowOut from Throw out', async () => {
    const props = baseProps();
    show(props);
    await userEvent.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(props.onNext).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Throw out' }));
    expect(props.onThrowOut).toHaveBeenCalledTimes(1);
  });

  it('shows Previous, Undo, Shortcuts and the file name, without the old text block', async () => {
    const props = baseProps();
    show(props);
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Shortcuts (?)' }));
    expect(props.onPrevious).toHaveBeenCalledTimes(1);
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    expect(props.onToggleHelp).toHaveBeenCalledTimes(1);
    expect(screen.getByText('CLIP_0001.MP4')).toBeTruthy();
    expect(screen.queryByText(/^Events:/)).toBeNull();
    expect(screen.queryByText(/^Boxes:/)).toBeNull();
    expect(screen.queryByText(/^Best:/)).toBeNull();
    expect(screen.queryByText(/^Note:/)).toBeNull();
  });

  it('turns off the actions while saving', () => {
    show(baseProps({ saving: true }));
    expect((screen.getByRole('button', { name: 'Next clip' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: /One of the best/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
