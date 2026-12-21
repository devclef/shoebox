import { ChakraProvider } from '@chakra-ui/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StripDay } from '../../api/client';

const api = vi.hoisted(() => ({ strip: vi.fn() }));

vi.mock('../../api/client', () => ({
  dayApi: { strip: api.strip },
  videoApi: {},
  shoeboxApi: {},
}));

import {
  AroundThisDay,
  clipDotSize,
  dayNumber,
  dotSize,
  eventSpans,
  groupEventSpans,
  parseLocalDate,
  weekdayLetter,
} from './AroundThisDay';
import { loadAroundStrip } from '../../pages/WatchDayPage';

const AROUND = '2026-02-18';
const CAMP = { id: 'fake-camp-week', name: 'Fake Camp Week' };
const NIGHT_EDIT = { id: 'night-edit', name: 'Night Edit' };
type EventRef = StripDay['events'][number];

// Fourteen consecutive fake 2026 days. Fake Camp Week crosses an empty-clip
// day, and Night Edit overlaps it, so both need separate Event bar lanes.
const dayRows: [string, number, number, EventRef[]][] = [
  ['2026-02-11', 0, 0, []],
  ['2026-02-12', 1, 1, [CAMP]],
  ['2026-02-13', 2, 2, [CAMP]],
  ['2026-02-14', 0, 0, [CAMP]],
  ['2026-02-15', 3, 1, [CAMP, NIGHT_EDIT]],
  ['2026-02-16', 0, 0, [CAMP, NIGHT_EDIT]],
  ['2026-02-17', 4, 2, [NIGHT_EDIT]],
  ['2026-02-18', 5, 3, []],
  ['2026-02-19', 2, 2, []],
  ['2026-02-20', 0, 0, []],
  ['2026-02-21', 1, 1, []],
  ['2026-02-22', 8, 4, []],
  ['2026-02-23', 12, 6, []],
  ['2026-02-24', 1, 0, []],
];

function makeDays(): StripDay[] {
  return dayRows.map(([date, clip_count, unreviewed_count, events]) => ({
    date,
    clip_count,
    unreviewed_count,
    best_count: 0,
    events: events.map((event) => ({ ...event })),
    is_around: date === AROUND,
  }));
}

function renderStrip(days = makeDays()): string {
  return renderToStaticMarkup(
    <ChakraProvider>
      <MemoryRouter>
        <AroundThisDay days={days} around={AROUND} />
      </MemoryRouter>
    </ChakraProvider>
  );
}

interface RenderedCell {
  date: string;
  html: string;
}

function renderedCells(html: string): RenderedCell[] {
  return Array.from(
    html.matchAll(/<li\b[^>]*\bdata-date="([^"]+)"[^>]*>[\s\S]*?<\/li>/g),
    (match) => ({ date: match[1], html: match[0] })
  );
}

function textValues(html: string): string[] {
  return Array.from(
    html.matchAll(/<span\b[^>]*>([^<]+)<\/span>/g),
    (match) => match[1]
  );
}

function eventBars(html: string): RenderedCell[] {
  return Array.from(
    html.matchAll(
      /<div\b(?=[^>]*\bdata-event-id="([^"]+)")[^>]*>[\s\S]*?<\/div>/g
    ),
    (match) => ({ date: match[1], html: match[0] })
  );
}

function cssRule(html: string, className: string): string {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\.${escaped}\\{([^}]*)\\}`).exec(html)?.[1] ?? '';
}

function dotStyle(html: string, cellHtml: string): string {
  const className = /<span\b(?=[^>]*\baria-hidden="true")[^>]*\bclass="([^"]+)"[^>]*><\/span>/.exec(
    cellHtml
  )?.[1];
  return className ? cssRule(html, className) : '';
}

function openingTag(cellHtml: string): string {
  return /^<li\b[^>]*>/.exec(cellHtml)?.[0] ?? '';
}

beforeEach(() => {
  api.strip.mockReset();
});

describe('AroundThisDay pure helpers', () => {
  it('uses the local 2026 calendar day for weekday and day labels', () => {
    const days = makeDays();

    expect(days.map((day) => weekdayLetter(day.date))).toEqual([
      'W', 'T', 'F', 'S', 'S', 'M', 'T', 'W', 'T', 'F', 'S', 'S', 'M', 'T',
    ]);
    expect(days.map((day) => dayNumber(day.date))).toEqual([
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
    ]);
    expect(parseLocalDate('2026-02-16').getDay()).toBe(1);
  });

  it('starts dots at 6px, grows them by 2px, and caps them at 24px', () => {
    expect([0, -1, 1, 2, 5, 9, 10, 20].map(dotSize)).toEqual([
      0, 0, 6, 8, 14, 22, 24, 24,
    ]);
    expect(clipDotSize).toBe(dotSize);
  });

  it('groups a contiguous Event across days with no clips', () => {
    const days = makeDays();
    const spans = eventSpans(days);
    const camp = spans.find((span) => span.id === CAMP.id);

    expect(camp).toMatchObject({
      id: CAMP.id,
      name: 'Fake Camp Week',
      startIndex: 1,
      endIndex: 5,
      lane: 0,
    });
    expect(days[3]).toMatchObject({ clip_count: 0 });
    expect(days[5]).toMatchObject({ clip_count: 0 });
    expect(groupEventSpans).toBe(eventSpans);
  });

  it('puts an overlapping Event on another lane', () => {
    const spans = eventSpans(makeDays());

    expect(spans).toEqual([
      {
        id: CAMP.id,
        name: 'Fake Camp Week',
        startIndex: 1,
        endIndex: 5,
        lane: 0,
      },
      {
        id: NIGHT_EDIT.id,
        name: 'Night Edit',
        startIndex: 4,
        endIndex: 6,
        lane: 1,
      },
    ]);
  });
});

describe('AroundThisDay server rendering', () => {
  it('renders all 14 cells with weekday, day and unreviewed labels', () => {
    const days = makeDays();
    const cells = renderedCells(renderStrip(days));
    const weekdayLabels = ['W', 'T', 'F', 'S', 'S', 'M', 'T', 'W', 'T', 'F', 'S', 'S', 'M', 'T'];

    expect(cells).toHaveLength(14);
    expect(cells.map((cell) => cell.date)).toEqual(days.map((day) => day.date));
    expect(cells.map((cell) => textValues(cell.html))).toEqual(
      days.map((day, index) => [
        weekdayLabels[index],
        String(index + 11),
        String(day.unreviewed_count),
      ])
    );
  });

  it('sizes each clip dot and leaves empty days with a zero-size dot', () => {
    const days = makeDays();
    const html = renderStrip(days);
    const cells = renderedCells(html);

    cells.forEach((cell, index) => {
      const diameter = dotSize(days[index].clip_count);
      expect(dotStyle(html, cell.html)).toContain(`width:${diameter}px`);
      expect(dotStyle(html, cell.html)).toContain(`height:${diameter}px`);
    });
  });

  it('links only days with clips, and only to their watch date', () => {
    const days = makeDays();
    const cells = renderedCells(renderStrip(days));

    cells.forEach((cell, index) => {
      if (days[index].clip_count > 0) {
        expect(cell.html).toContain(`href="/watch/${days[index].date}"`);
        expect(cell.html.match(/<a\b/g)).toHaveLength(1);
      } else {
        expect(cell.html).not.toMatch(/<a\b/);
      }
    });
    expect(cells.filter((cell) => /<a\b/.test(cell.html))).toHaveLength(
      days.filter((day) => day.clip_count > 0).length
    );
  });

  it('outlines exactly one aria-current=date cell', () => {
    const cells = renderedCells(renderStrip(makeDays()));
    const current = cells.filter((cell) =>
      openingTag(cell.html).includes('aria-current="date"')
    );

    expect(current).toHaveLength(1);
    expect(current[0].date).toBe(AROUND);
    expect(openingTag(current[0].html)).toContain('data-around="true"');
    expect(openingTag(current[0].html)).toContain(
      'outline:3px solid var(--chakra-colors-accent-500)'
    );
    expect(
      cells.filter((cell) => openingTag(cell.html).includes('outline:3px'))
    ).toHaveLength(1);
  });

  it('renders labelled Event bars for contiguous and overlapping spans', () => {
    const bars = eventBars(renderStrip(makeDays()));

    expect(bars.map((bar) => bar.date)).toEqual([CAMP.id, NIGHT_EDIT.id]);
    expect(bars[0].html).toContain('data-start-index="1"');
    expect(bars[0].html).toContain('data-end-index="5"');
    expect(bars[0].html).toContain('aria-label="Fake Camp Week"');
    expect(textValues(bars[0].html)).toContain('Fake Camp Week');
    expect(bars[1].html).toContain('data-start-index="4"');
    expect(bars[1].html).toContain('data-end-index="6"');
    expect(bars[1].html).toContain('aria-label="Night Edit"');
    expect(textValues(bars[1].html)).toContain('Night Edit');
  });
});

describe('AroundThisDay loader', () => {
  it('requests the route day and 14 strip days from dayApi.strip', async () => {
    const response = { around: AROUND, days: makeDays() };
    api.strip.mockResolvedValue(response);

    await expect(loadAroundStrip(AROUND)).resolves.toBe(response);
    expect(api.strip).toHaveBeenCalledTimes(1);
    expect(api.strip).toHaveBeenCalledWith(AROUND, 14);
  });
});