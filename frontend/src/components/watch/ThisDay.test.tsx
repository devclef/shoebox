import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Clip } from '../../api/client';
import theme from '../../theme';
import {
  ThisDay,
  clipState,
  dayClips,
  daySummaryText,
  selectionFor,
  type ClipStateContext,
} from './ThisDay';

const clip = (id: string, file_name: string, time_of_day = '09:00:00') =>
  ({ id, file_name, local_date: '2026-01-02', time_of_day }) as Clip;
const CLIPS = [
  clip('a', 'CLIP_0001.MP4', '09:00:00'),
  clip('b', 'CLIP_0002.MP4', '09:10:00'),
  clip('c', 'CLIP_0003.MP4', '09:20:00'),
];

const none = new Set<string>();
const ctx = (over: Partial<ClipStateContext> = {}): ClipStateContext => ({
  currentId: undefined,
  bestIds: none,
  thrownOutIds: none,
  reviewedIds: none,
  thrownOutBeforeVisit: none,
  ...over,
});

describe('clipState', () => {
  it('marks only the current clip', () => {
    const flags = CLIPS.map((c) => clipState(c, ctx({ currentId: 'b' })).current);
    expect(flags).toEqual([false, true, false]);
  });

  it('marks nothing current when the current id matches no clip', () => {
    expect(CLIPS.some((c) => clipState(c, ctx()).current)).toBe(false);
  });

  it('combines best and thrown out', () => {
    const s = clipState(CLIPS[0], ctx({ bestIds: new Set(['a']), thrownOutIds: new Set(['a']) }));
    expect(s).toMatchObject({ best: true, thrownOut: true, toWatch: false, openable: true });
    expect(s.opacity).toBe(0.25);
    expect(s.label).toBe('CLIP_0001.MP4, best, thrown out');
  });

  it('combines current and best', () => {
    const s = clipState(
      CLIPS[2],
      ctx({ currentId: 'c', bestIds: new Set(['c']), reviewedIds: new Set(['c']) }),
    );
    expect(s).toMatchObject({ current: true, best: true, thrownOut: false, toWatch: false });
    expect(s.opacity).toBe(1);
    expect(s.label).toBe('CLIP_0003.MP4, best, reviewed');
  });

  it('dims a clip still to watch', () => {
    const s = clipState(CLIPS[1], ctx());
    expect(s).toMatchObject({ toWatch: true, openable: true, best: false });
    expect(s.opacity).toBe(0.5);
    expect(s.label).toBe('CLIP_0002.MP4, still to watch');
  });

  it('shows a reviewed clip at full strength', () => {
    const s = clipState(CLIPS[1], ctx({ reviewedIds: new Set(['b']) }));
    expect(s.opacity).toBe(1);
    expect(s.label).toBe('CLIP_0002.MP4, reviewed');
  });

  it("can't open a clip thrown out before the visit", () => {
    const s = clipState(CLIPS[0], ctx({ thrownOutBeforeVisit: new Set(['a']) }));
    expect(s).toMatchObject({ thrownOut: true, openable: false, toWatch: false });
    expect(s.opacity).toBe(0.25);
    expect(s.label).toBe("CLIP_0001.MP4, thrown out, can't be opened");
  });

  it('keeps a clip thrown out during the visit openable', () => {
    expect(clipState(CLIPS[0], ctx({ thrownOutIds: new Set(['a']) })).openable).toBe(true);
  });
});

describe('daySummaryText', () => {
  it('lists all three parts', () => {
    expect(daySummaryText({ best: 2, thrownOut: 1, toWatch: 5 })).toBe(
      '2 marked best · 1 thrown out · 5 still to watch',
    );
  });

  it('leaves out the parts that are zero', () => {
    expect(daySummaryText({ best: 0, thrownOut: 3, toWatch: 0 })).toBe('3 thrown out');
    expect(daySummaryText({ best: 1, thrownOut: 0, toWatch: 4 })).toBe(
      '1 marked best · 4 still to watch',
    );
    expect(daySummaryText({ best: 0, thrownOut: 0, toWatch: 0 })).toBe('');
  });
});

describe('dayClips', () => {
  it('puts the thrown-out clips in filmed order with the queue', () => {
    const gone = clip('x', 'CLIP_0009.MP4', '09:05:00');
    expect(dayClips(CLIPS, [gone]).map((c) => c.id)).toEqual(['a', 'x', 'b', 'c']);
  });

  it('lists a clip once when it is in both lists', () => {
    expect(dayClips(CLIPS, [CLIPS[1]]).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('selectionFor', () => {
  it('selects the clip on click', () => {
    expect(selectionFor('b')).toBe('b');
  });

  it('selects the clip on Enter', () => {
    expect(selectionFor('b', 'Enter')).toBe('b');
  });

  it('ignores other keys', () => {
    expect(selectionFor('b', 'x')).toBeUndefined();
  });
});

const render = (props: Partial<React.ComponentProps<typeof ThisDay>> = {}) =>
  renderToStaticMarkup(
    <ChakraProvider theme={theme}>
      <ThisDay
        clips={CLIPS}
        thrownOut={[]}
        currentClipId="b"
        bestIds={none}
        thrownOutIds={none}
        reviewedIds={none}
        onSelect={() => {}}
        {...props}
      />
    </ChakraProvider>,
  );

describe('ThisDay markup', () => {
  it('marks the current clip and the best star, with no ticks', () => {
    const html = render({ bestIds: new Set(['a']), reviewedIds: new Set(['a']) });
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html.match(/data-testid="best-star"/g)).toHaveLength(1);
    expect(html).not.toContain('reviewed-icon');
    expect(html).toContain('aria-label="CLIP_0001.MP4, best, reviewed"');
    expect(html).toContain('aria-label="CLIP_0003.MP4, still to watch"');
  });

  it('shows the heading and the summary', () => {
    const html = render({
      thrownOut: [clip('x', 'CLIP_0009.MP4', '09:05:00')],
      bestIds: new Set(['a']),
      reviewedIds: new Set(['a']),
    });
    expect(html).toContain('This day: 4 clips');
    expect(html).toContain('1 marked best · 1 thrown out · 2 still to watch');
  });

  it('renders a clip thrown out before the visit as a disabled button in filmed order', () => {
    const html = render({ thrownOut: [clip('x', 'CLIP_0009.MP4', '09:05:00')] });
    const buttons = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    expect(buttons).toHaveLength(4);
    expect(buttons[1]).toContain('aria-label="CLIP_0009.MP4, thrown out, can&#x27;t be opened"');
    expect(buttons[1]).toContain('disabled');
    expect(buttons.filter((b) => / disabled/.test(b))).toHaveLength(1);
  });

  it('wraps 62 clips in a grid with no sideways scrolling', () => {
    const many = Array.from({ length: 62 }, (_, i) =>
      clip(`id-${i}`, `CLIP_${String(i + 1).padStart(4, '0')}.MP4`, `10:${String(i).padStart(2, '0')}:00`),
    );
    const html = render({ clips: many, currentClipId: 'id-0' });
    expect(html).toContain('This day: 62 clips');
    expect(html.match(/<li/g)).toHaveLength(62);
    expect(html).toContain('display:grid');
    expect(html).toMatch(/grid-template-columns:repeat\(auto-fill, ?minmax\(max\(59px/);
    expect(html).toContain('gap:6px');
    expect(html).not.toMatch(/overflow-x/);
    expect(html).not.toMatch(/flex-wrap:nowrap/);
  });
});
