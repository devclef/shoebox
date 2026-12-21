import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Clip } from '../../api/client';
import { ThisDay, selectionFor, tileState } from './ThisDay';

const clip = (id: string, file_name: string) => ({ id, file_name }) as Clip;
const CLIPS = [clip('a', 'fake-a.mp4'), clip('b', 'fake-b.mp4'), clip('c', 'fake-c.mp4')];

describe('tileState', () => {
  it('marks only the current clip', () => {
    const flags = CLIPS.map((c) => tileState(c, 'b', new Set()).isCurrent);
    expect(flags).toEqual([false, true, false]);
  });

  it('marks nothing when the current id matches no clip', () => {
    expect(CLIPS.some((c) => tileState(c, undefined, new Set()).isCurrent)).toBe(false);
  });

  it('marks only reviewed clips', () => {
    const flags = CLIPS.map((c) => tileState(c, 'a', new Set(['a', 'c'])).isReviewed);
    expect(flags).toEqual([true, false, true]);
  });

  it('puts the file name in every label', () => {
    for (const c of CLIPS) {
      expect(tileState(c, 'a', new Set(['b'])).label).toContain(c.file_name);
    }
    expect(tileState(CLIPS[1], 'a', new Set(['b'])).label).toBe('fake-b.mp4, reviewed');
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

describe('ThisDay markup', () => {
  it('renders aria-current and the check icon on the right tiles', () => {
    const html = renderToStaticMarkup(
      <ChakraProvider>
        <ThisDay
          clips={CLIPS}
          currentClipId="b"
          reviewedIds={new Set(['a'])}
          onSelect={() => {}}
        />
      </ChakraProvider>,
    );
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html.match(/data-testid="reviewed-icon"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="fake-a.mp4, reviewed"');
    expect(html).toContain('aria-label="fake-c.mp4"');
  });
});
