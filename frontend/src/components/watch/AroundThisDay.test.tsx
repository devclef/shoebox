import { ChakraProvider } from '@chakra-ui/react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventSummary, StripDay } from '../../api/client';

const api = vi.hoisted(() => ({ strip: vi.fn(), summary: vi.fn() }));

vi.mock('../../api/client', () => ({
  dayApi: { strip: api.strip },
  eventSpanApi: { summary: api.summary },
  videoApi: {},
  shoeboxApi: {},
}));

import {
  AroundThisDay,
  barHeight,
  barTone,
  dayAriaLabel,
  dayLabel,
  dayNumber,
  EMPTY_BAR_PX,
  eventSpans,
  groupEventSpans,
  parseLocalDate,
  summaryText,
} from './AroundThisDay';
import { loadAroundStrip } from '../../pages/WatchDayPage';
import theme from '../../theme';

const AROUND = '2026-12-17';
const CAMP = { id: 'fake-camp-week', name: 'Fake Camp Week' };
const LAKE = { id: 'sample-lake-trip', name: 'Sample Lake Trip' };
type EventRef = StripDay['events'][number];

// Fourteen consecutive fake days, 2026-12-11 (Fri) to 2026-12-24 (Thu).
// Fake Camp Week crosses an empty day, and Sample Lake Trip overlaps it,
// so both need their own bracket rows.
const dayRows: [string, number, EventRef[]][] = [
  ['2026-12-11', 0, []],
  ['2026-12-12', 1, [CAMP]],
  ['2026-12-13', 62, [CAMP]],
  ['2026-12-14', 0, [CAMP]],
  ['2026-12-15', 3, [CAMP, LAKE]],
  ['2026-12-16', 0, [CAMP, LAKE]],
  ['2026-12-17', 9, [CAMP, LAKE]],
  ['2026-12-18', 5, [LAKE]],
  ['2026-12-19', 9, []],
  ['2026-12-20', 0, []],
  ['2026-12-21', 1, []],
  ['2026-12-22', 8, []],
  ['2026-12-23', 12, []],
  ['2026-12-24', 1, []],
];

function makeDays(around = AROUND): StripDay[] {
  return dayRows.map(([date, clip_count, events]) => ({
    date,
    clip_count,
    unreviewed_count: clip_count,
    best_count: 0,
    events: events.map((event) => ({ ...event })),
    is_around: date === around,
  }));
}

function makeSummary(over: Partial<EventSummary> = {}): EventSummary {
  return {
    event: { ...CAMP, first_day: '2026-12-12', last_day: '2026-12-17' },
    day_count: 6,
    days_with_clips: 4,
    clip_count: 75,
    unreviewed_count: 70,
    best_count: 3,
    thrown_out_count: 0,
    total_duration_ms: 1_000_000,
    boxes: [],
    ...over,
  };
}

function renderStrip(days = makeDays(), around = AROUND): string {
  return renderToStaticMarkup(
    <ChakraProvider theme={theme}>
      <MemoryRouter>
        <AroundThisDay days={days} around={around} />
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

function eventBrackets(html: string): RenderedCell[] {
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

function barOf(cellHtml: string): { className: string; tone: string } {
  const tag = /<span\b(?=[^>]*\bdata-tone="([^"]+)")[^>]*\bclass="([^"]+)"[^>]*>/.exec(cellHtml)
    ?? /<span\b(?=[^>]*\bclass="([^"]+)")[^>]*\bdata-tone="([^"]+)"[^>]*>/.exec(cellHtml);
  if (!tag) return { className: '', tone: '' };
  // Attribute order can differ; pick the group that holds the tone name.
  const [a, b] = [tag[1], tag[2]];
  return /^(current|event|other|empty)$/.test(a)
    ? { tone: a, className: b }
    : { tone: b, className: a };
}

function openingTag(cellHtml: string): string {
  return /^<li\b[^>]*>/.exec(cellHtml)?.[0] ?? '';
}

beforeEach(() => {
  api.strip.mockReset();
  api.summary.mockReset();
  api.summary.mockResolvedValue(makeSummary());
});

describe('AroundThisDay pure helpers', () => {
  it('uses the local calendar day for the labels', () => {
    const days = makeDays();

    expect(days.map((day) => dayLabel(day.date))).toEqual([
      'Fri 11', 'Sat 12', 'Sun 13', 'Mon 14', 'Tue 15', 'Wed 16', 'Thu 17',
      'Fri 18', 'Sat 19', 'Sun 20', 'Mon 21', 'Tue 22', 'Wed 23', 'Thu 24',
    ]);
    expect(days.map((day) => dayNumber(day.date))).toEqual([
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
    ]);
    expect(parseLocalDate('2026-12-14').getDay()).toBe(1);
  });

  it('gives an empty day no bar height', () => {
    expect(barHeight(0, 62)).toBeNull();
    expect(barHeight(-1, 62)).toBeNull();
    expect(barHeight(0, 0)).toBeNull();
  });

  it('makes the largest day 52px', () => {
    expect(barHeight(62, 62)).toBe(52);
    expect(barHeight(1, 1)).toBe(52);
  });

  it('keeps a one-clip day beside a 62-clip day at 6px', () => {
    expect(barHeight(1, 62)).toBe(6);
    expect(barHeight(9, 62)).toBe(Math.max(6, Math.round((9 / 62) * 52)));
    expect(barHeight(31, 62)).toBe(26);
  });

  it('sorts days into current, event, other and empty tones', () => {
    const days = makeDays();
    const eventDays = new Set(['2026-12-12', '2026-12-13', '2026-12-17']);
    const byDate = (date: string) => days.find((day) => day.date === date)!;

    expect(barTone(byDate('2026-12-17'), AROUND, eventDays)).toBe('current');
    expect(barTone(byDate('2026-12-13'), AROUND, eventDays)).toBe('event');
    expect(barTone(byDate('2026-12-19'), AROUND, eventDays)).toBe('other');
    expect(barTone(byDate('2026-12-14'), AROUND, eventDays)).toBe('empty');
    expect(barTone(byDate('2026-12-11'), '2026-12-11', eventDays)).toBe('empty');
  });

  it('writes the summary heading and the day link labels', () => {
    expect(summaryText(makeSummary())).toBe(
      'Fake Camp Week: 4 days · 75 clips · 3 best so far'
    );
    expect(
      summaryText(makeSummary({ days_with_clips: 1, clip_count: 1, best_count: 0 }))
    ).toBe('Fake Camp Week: 1 day · 1 clip · 0 best so far');
    const [, saturday] = makeDays();
    expect(dayAriaLabel({ ...saturday, date: '2026-12-19', clip_count: 9 })).toBe(
      'Saturday 19 December, 9 clips'
    );
    expect(dayAriaLabel(saturday)).toBe('Saturday 12 December, 1 clip');
  });

  it('groups a contiguous Event across days with no clips', () => {
    const days = makeDays();
    const camp = eventSpans(days).find((span) => span.id === CAMP.id);

    expect(camp).toMatchObject({
      id: CAMP.id,
      name: 'Fake Camp Week',
      startIndex: 1,
      endIndex: 6,
      lane: 0,
    });
    expect(days[3]).toMatchObject({ clip_count: 0 });
    expect(days[5]).toMatchObject({ clip_count: 0 });
    expect(groupEventSpans).toBe(eventSpans);
  });

  it('puts an overlapping Event on another row', () => {
    expect(eventSpans(makeDays())).toEqual([
      { id: CAMP.id, name: 'Fake Camp Week', startIndex: 1, endIndex: 6, lane: 0 },
      { id: LAKE.id, name: 'Sample Lake Trip', startIndex: 4, endIndex: 7, lane: 1 },
    ]);
  });

  it('starts a new span when an Event comes back after a gap', () => {
    const days = makeDays().map((day, index) => ({
      ...day,
      events: index === 0 || index === 2 ? [{ id: 'test-birthday', name: 'Test Birthday' }] : [],
    }));
    expect(eventSpans(days)).toEqual([
      { id: 'test-birthday', name: 'Test Birthday', startIndex: 0, endIndex: 0, lane: 0 },
      { id: 'test-birthday', name: 'Test Birthday', startIndex: 2, endIndex: 2, lane: 0 },
    ]);
  });
});

describe('AroundThisDay server rendering', () => {
  it('renders 14 columns with a count for days with clips and a label for every day', () => {
    const days = makeDays();
    const cells = renderedCells(renderStrip(days));

    expect(cells).toHaveLength(14);
    expect(cells.map((cell) => cell.date)).toEqual(days.map((day) => day.date));
    expect(cells.map((cell) => textValues(cell.html))).toEqual(
      days.map((day) =>
        day.clip_count > 0
          ? [String(day.clip_count), dayLabel(day.date)]
          : [dayLabel(day.date)]
      )
    );
  });

  it('sizes each bar from the largest day and gives empty days a 3px border.subtle bar', () => {
    const days = makeDays();
    const html = renderStrip(days);

    renderedCells(html).forEach((cell, index) => {
      const day = days[index];
      const bar = barOf(cell.html);
      const rule = cssRule(html, bar.className);
      const expected = barHeight(day.clip_count, 62) ?? EMPTY_BAR_PX;
      expect(rule).toContain(`height:${expected}px`);
      expect(rule).toContain('border-radius:3px');
      expect(rule).toContain('width:var(--chakra-sizes-full)');
      if (day.clip_count === 0) {
        expect(bar.tone).toBe('empty');
        expect(rule).toContain('var(--chakra-colors-border-subtle)');
      }
    });
    expect(cssRule(html, barOf(renderedCells(html)[2].html).className)).toContain('height:52px');
    expect(cssRule(html, barOf(renderedCells(html)[1].html).className)).toContain('height:6px');
  });

  it('colours the current day, its Event days and other days with theme tokens', () => {
    const html = renderStrip();
    const cells = renderedCells(html);
    const tones = cells.map((cell) => barOf(cell.html).tone);

    expect(tones).toEqual([
      'empty', 'event', 'event', 'empty', 'event', 'empty', 'current',
      'other', 'other', 'empty', 'other', 'other', 'other', 'other',
    ]);
    const colorOf = (i: number) => cssRule(html, barOf(cells[i].html).className);
    expect(colorOf(6)).toContain('var(--chakra-colors-text-primary)');
    expect(colorOf(1)).toContain('var(--chakra-colors-action-bg)');
    expect(colorOf(8)).toContain('var(--chakra-colors-bar-other)');
  });

  it('uses only Sample Lake Trip days as Event days when the day is outside Fake Camp Week', () => {
    const tones = renderedCells(renderStrip(makeDays('2026-12-18'), '2026-12-18')).map(
      (cell) => barOf(cell.html).tone
    );
    expect(tones.slice(0, 9)).toEqual([
      'empty', 'other', 'other', 'empty', 'event', 'empty', 'event', 'current', 'other',
    ]);
  });

  it('links only days with clips, to their watch date, with a spoken label', () => {
    const days = makeDays();
    const cells = renderedCells(renderStrip(days));

    cells.forEach((cell, index) => {
      if (days[index].clip_count > 0) {
        expect(cell.html).toContain(`href="/watch/${days[index].date}"`);
        expect(cell.html).toContain(`aria-label="${dayAriaLabel(days[index])}"`);
        expect(cell.html.match(/<a\b/g)).toHaveLength(1);
      } else {
        expect(cell.html).not.toMatch(/<a\b/);
      }
    });
    expect(cells[8].html).toContain('aria-label="Saturday 19 December, 9 clips"');
  });

  it('marks exactly one aria-current=date column', () => {
    const cells = renderedCells(renderStrip());
    const current = cells.filter((cell) =>
      openingTag(cell.html).includes('aria-current="date"')
    );

    expect(current).toHaveLength(1);
    expect(current[0].date).toBe(AROUND);
    expect(openingTag(current[0].html)).toContain('data-around="true"');
  });

  it('draws Event brackets as 2px accent lines with the name under them', () => {
    const html = renderStrip();
    const brackets = eventBrackets(html);

    expect(brackets.map((b) => b.date)).toEqual([CAMP.id, LAKE.id]);
    expect(brackets[0].html).toContain('data-start-index="1"');
    expect(brackets[0].html).toContain('data-end-index="6"');
    expect(brackets[0].html).toContain('aria-label="Fake Camp Week"');
    expect(textValues(brackets[0].html)).toContain('Fake Camp Week');
    expect(brackets[1].html).toContain('data-start-index="4"');
    expect(brackets[1].html).toContain('data-end-index="7"');
    expect(textValues(brackets[1].html)).toContain('Sample Lake Trip');

    const line = /<span\b[^>]*aria-hidden="true"[^>]*class="([^"]+)"/.exec(brackets[0].html)
      ?? /<span\b[^>]*class="([^"]+)"[^>]*aria-hidden="true"/.exec(brackets[0].html);
    const lineRule = cssRule(html, line?.[1] ?? '');
    expect(lineRule).toContain('height:2px');
    expect(lineRule).toContain('var(--chakra-colors-accent-500)');
  });

  it('renders nothing for an empty strip', () => {
    const html = renderStrip([]);
    expect(html).not.toContain('Around this day');
    expect(html).not.toMatch(/<section\b/);
  });

  it('uses no hex colours, gray, blue, brand or gradients in the component', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./AroundThisDay.tsx', import.meta.url)),
      'utf8'
    );
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/gray\.|'blue|brand\.|linear-gradient/);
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
