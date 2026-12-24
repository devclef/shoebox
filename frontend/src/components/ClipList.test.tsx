import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ChakraProvider } from '@chakra-ui/react';
import { describe, expect, it } from 'vitest';
import ClipList, { groupClipsByDay } from './ClipList';
import type { Clip } from '../api/client';

const clip = (overrides: Partial<Clip>): Clip => ({
  id: '00000000-0000-4000-8000-000000000001',
  file_path: '/media/fake/CLIP_0001.MP4',
  file_name: 'CLIP_0001.MP4',
  title: undefined,
  created_date: '2026-07-04T18:22:05.000000Z',
  file_size: 1000,
  thumbnail_path: '/app/thumbnails/fake-1.jpg',
  duration: 12400,
  missing: false,
  created_at: '2026-07-04T18:22:05Z',
  updated_at: '2026-07-04T18:22:05Z',
  local_date: '2026-07-04',
  time_of_day: '18:22',
  is_best: false,
  reviewed_at: null,
  discarded_at: null,
  hidden_override: false,
  is_short: false,
  boxes: [],
  events: [],
  ...overrides,
});

const clips: Clip[] = [
  clip({ id: 'old-1', file_name: 'CLIP_0001.MP4', local_date: '2026-07-01', created_date: '2026-07-01T09:00:00Z' }),
  clip({ id: 'new-1', file_name: 'CLIP_0002.MP4', local_date: '2026-07-04', created_date: '2026-07-04T18:22:05Z' }),
  clip({ id: 'old-2', file_name: 'CLIP_0003.MP4', local_date: '2026-07-01', created_date: '2026-07-01T11:00:00Z' }),
  clip({
    id: 'thrown-1',
    file_name: 'CLIP_0004.MP4',
    local_date: '2026-07-04',
    discarded_at: '2026-12-20T10:00:00Z',
  }),
];

const render = (element: React.ReactElement) =>
  renderToStaticMarkup(
    <ChakraProvider>
      <MemoryRouter>{element}</MemoryRouter>
    </ChakraProvider>
  );

// A fixed today, so the headings do not change when the year does.
const NOW = new Date(2026, 11, 24);

const sections = (clipsToRender: Clip[], now: Date = NOW) => {
  const html = render(<ClipList clips={clipsToRender} now={now} />);
  return [...html.matchAll(/<section[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
};

describe('ClipList', () => {
  it('groups clips by day, newest day first', () => {
    const days = groupClipsByDay(clips);
    expect(days.map((d) => d.date)).toEqual(['2026-07-04', '2026-07-01']);
    expect(days[0].clips.map((c) => c.id)).toEqual(['new-1', 'thrown-1']);
    expect(days[1].clips.map((c) => c.id)).toEqual(['old-1', 'old-2']);
    expect(sections(clips)).toEqual(['Saturday 4 July', 'Wednesday 1 July']);
  });

  it('writes out the year for a day in another year, and never shows ISO dates', () => {
    expect(sections(clips, new Date(2027, 0, 2))).toEqual([
      'Saturday 4 July 2026',
      'Wednesday 1 July 2026',
    ]);
    const html = render(<ClipList clips={clips} now={NOW} />);
    expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('shows each day as a grid of Box page clip cards with the clip name', () => {
    const html = render(<ClipList clips={clips} now={NOW} />);
    expect(html).toContain('aria-label="CLIP_0002.MP4, 4 Jul');
    expect(html.match(/data-clip-id=/g)).toHaveLength(4);
    expect(html).toContain('2 clips');
    expect(html).toContain('<h2');
  });

  it('keeps the clips of one day together under their day heading', () => {
    const html = render(<ClipList clips={clips} now={NOW} />);
    const day1 = html.indexOf('Saturday 4 July');
    const day2 = html.indexOf('Wednesday 1 July');
    expect(day1).toBeGreaterThanOrEqual(0);
    expect(day1).toBeLessThan(html.indexOf('CLIP_0002.MP4'));
    expect(html.indexOf('CLIP_0002.MP4')).toBeLessThan(day2);
    expect(html.indexOf('CLIP_0002.MP4')).toBeLessThan(html.indexOf('CLIP_0004.MP4'));
    expect(html.indexOf('CLIP_0004.MP4')).toBeLessThan(html.indexOf('CLIP_0001.MP4'));
  });

  it('marks thrown out clips with an icon and the words Thrown out', () => {
    const html = render(<ClipList clips={clips} />);
    expect(html).toContain('Thrown out');
    const marker = html.indexOf('Thrown out');
    expect(html.slice(marker - 300, marker)).toContain('svg');
    expect(html.match(/Thrown out/g)).toHaveLength(1);
  });

  it('renders the per-clip actions slot', () => {
    const html = render(
      <ClipList clips={clips} actions={(c) => <button type="button">Act on {c.id}</button>} />
    );
    expect(html).toContain('Act on old-1');
    expect(html).toContain('Act on old-2');
    expect(html).toContain('Act on new-1');
    expect(html).toContain('Act on thrown-1');
  });

  it('renders no action row and no card menu when there is no actions slot', () => {
    const html = render(<ClipList clips={[clips[0]]} />);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('More for');
  });

  it('shows the empty text when there are no clips', () => {
    expect(render(<ClipList clips={[]} empty={<p>Nothing here.</p>} />)).toContain('Nothing here.');
    expect(render(<ClipList clips={[]} />)).toContain('No clips.');
  });
});
