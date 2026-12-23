import { useEffect, useState } from 'react';
import { Box, Flex, Link, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import { eventSpanApi } from '../../api/client';
import type { EventSummary, StripDay } from '../../api/client';

export interface AroundThisDayProps {
  /** Strip days in the order returned by GET /api/days/strip. */
  days: StripDay[];
  /** The day the strip is centred on; falls back to StripDay.is_around. */
  around?: string;
  /**
   * Change this value to reload the Event summary in the heading, for
   * example after a Best or Throw out change on the page.
   */
  refreshKey?: number | string;
}

/** One Event bracket under the contiguous strip cells that share its event id. */
export interface AroundEventSpan {
  id: string;
  name: string;
  /** Index of the first cell in `days`, inclusive. */
  startIndex: number;
  /** Index of the last cell in `days`, inclusive. */
  endIndex: number;
  /** Row under the cells, assigned so overlapping brackets do not share a row. */
  lane: number;
}

/** How a day's bar is coloured. */
export type BarTone = 'current' | 'event' | 'other' | 'empty';

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_LONG = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
] as const;
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const CELL_MIN_WIDTH_PX = 40;
const BAR_MIN_PX = 6;
const BAR_MAX_PX = 52;
/** Height of the flat bar drawn for a day with no clips. */
export const EMPTY_BAR_PX = 3;

const BAR_COLORS: Record<BarTone, string> = {
  current: 'text.primary',
  event: 'action.bg',
  other: 'bar.other',
  empty: 'border.subtle',
};

/**
 * Parse a YYYY-MM-DD date as a local calendar day.
 *
 * `new Date('2026-12-19')` is parsed as UTC, which can move the weekday to
 * the previous day west of Greenwich. Splitting the parts keeps the weekday
 * and day number on the date the backend sent.
 */
export function parseLocalDate(date: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return new Date(date);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** The day-of-month number for a strip date, parsed in local time. */
export function dayNumber(date: string): number {
  return parseLocalDate(date).getDate();
}

/** The short label under a bar, such as 'Sat 19'. */
export function dayLabel(date: string): string {
  const d = parseLocalDate(date);
  return `${WEEKDAY_SHORT[d.getDay()] ?? ''} ${d.getDate()}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The link label for a day, such as 'Saturday 19 December, 9 clips'. */
export function dayAriaLabel(day: StripDay): string {
  const d = parseLocalDate(day.date);
  const name = `${WEEKDAY_LONG[d.getDay()] ?? ''} ${d.getDate()} ${MONTH_LONG[d.getMonth()] ?? ''}`;
  return `${name}, ${plural(day.clip_count, 'clip', 'clips')}`;
}

/**
 * Bar height in pixels: the largest day in the strip is 52px, others scale
 * to it, and no day with clips is shorter than 6px. A day with no clips
 * returns null and is drawn as the flat EMPTY_BAR_PX bar.
 */
export function barHeight(count: number, largestCount: number): number | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const largest = Math.max(largestCount, count);
  return Math.max(BAR_MIN_PX, Math.round((count / largest) * BAR_MAX_PX));
}

/**
 * The bar colour group: empty days first, then the current day, then days
 * in the current day's Event, then every other day with clips.
 */
export function barTone(
  day: StripDay,
  currentDate: string | undefined,
  eventDays: ReadonlySet<string>,
): BarTone {
  if (day.clip_count <= 0) return 'empty';
  if (day.date === currentDate) return 'current';
  if (eventDays.has(day.date)) return 'event';
  return 'other';
}

/**
 * The heading text on the right, such as
 * 'Fake Camp Week: 5 days · 62 clips · 4 best so far'.
 */
export function summaryText(summary: EventSummary): string {
  return [
    `${summary.event.name}: ${plural(summary.days_with_clips, 'day', 'days')}`,
    plural(summary.clip_count, 'clip', 'clips'),
    `${summary.best_count} best so far`,
  ].join(' · ');
}

/**
 * Group contiguous cells that share an event id into labelled brackets.
 *
 * The strip has no date gaps, so adjacent indexes are adjacent calendar
 * days. An event that appears again after a gap starts a new span. Lanes
 * are assigned greedily so brackets on the same row never overlap.
 */
export function eventSpans(days: StripDay[]): AroundEventSpan[] {
  const spans: AroundEventSpan[] = [];
  const open = new Map<string, AroundEventSpan>();

  days.forEach((day, index) => {
    const seenToday = new Set<string>();
    for (const event of day.events) {
      if (seenToday.has(event.id)) continue;
      seenToday.add(event.id);

      const current = open.get(event.id);
      if (current && current.endIndex === index - 1) {
        current.endIndex = index;
      } else {
        const span: AroundEventSpan = {
          id: event.id,
          name: event.name,
          startIndex: index,
          endIndex: index,
          lane: 0,
        };
        spans.push(span);
        open.set(event.id, span);
      }
    }

    // Only spans that reach this cell can continue into the next one.
    for (const [id, span] of open) {
      if (span.endIndex !== index) open.delete(id);
    }
  });

  spans.sort(
    (a, b) =>
      a.startIndex - b.startIndex ||
      a.endIndex - b.endIndex ||
      a.name.localeCompare(b.name),
  );

  const laneEnds: number[] = [];
  for (const span of spans) {
    let lane = laneEnds.findIndex((end) => end < span.startIndex);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(span.endIndex);
    } else {
      laneEnds[lane] = span.endIndex;
    }
    span.lane = lane;
  }

  return spans;
}

/** Alias that names the grouping operation for callers and tests. */
export const groupEventSpans = eventSpans;

/** Load the current Event's summary; reloads when the Event or refreshKey changes. */
function useEventSummary(
  eventId: string | undefined,
  refreshKey: AroundThisDayProps['refreshKey'],
): EventSummary | null {
  const [summary, setSummary] = useState<EventSummary | null>(null);

  useEffect(() => {
    if (!eventId) {
      setSummary(null);
      return undefined;
    }
    let cancelled = false;
    eventSpanApi
      .summary(eventId)
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, refreshKey]);

  // An older summary for another Event is never shown.
  return summary && summary.event.id === eventId ? summary : null;
}

/**
 * AroundThisDay: 14 day columns with clip-count bars and Event brackets
 * under them, and the current Event's totals in the heading.
 *
 * Columns with clips are links so the strip can be walked with Tab. Empty
 * columns stay plain. The strip scrolls sideways on narrow screens.
 */
export function AroundThisDay({ days, around, refreshKey }: AroundThisDayProps) {
  const aroundDate = around ?? days.find((day) => day.is_around)?.date;
  const currentDay = days.find((day) => day.date === aroundDate);
  const currentEvent = currentDay?.events[0];
  const summary = useEventSummary(currentEvent?.id, refreshKey);

  if (days.length === 0) return null;

  const spans = eventSpans(days);
  const laneCount = spans.reduce((max, span) => Math.max(max, span.lane + 1), 0);
  const largest = days.reduce((max, day) => Math.max(max, day.clip_count), 0);
  const eventDays = new Set(
    currentEvent
      ? days
          .filter((day) => day.events.some((event) => event.id === currentEvent.id))
          .map((day) => day.date)
      : [],
  );
  const columns = `repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <Box as="section" aria-label="Around this day" pb={2}>
      <Flex justify="space-between" align="baseline" wrap="wrap" columnGap={4} rowGap={1} mb={3}>
        <Text as="h2" fontSize="14px" fontWeight={700} color="text.primary" m={0}>
          Around this day
        </Text>
        {summary && (
          <Text fontSize="14px" color="text.secondary" data-testid="around-summary">
            {summaryText(summary)}
          </Text>
        )}
      </Flex>

      <Box overflowX="auto">
        <Box minW={`${days.length * CELL_MIN_WIDTH_PX}px`} w="full">
          <Box
            as="ul"
            role="list"
            aria-label="Days"
            display="grid"
            gridTemplateColumns={columns}
            columnGap="6px"
            listStyleType="none"
            m={0}
            p={0}
          >
            {days.map((day) => {
              const isAround = day.date === aroundDate;
              const tone = barTone(day, aroundDate, eventDays);
              const height = barHeight(day.clip_count, largest);

              const content = (
                <>
                  {height !== null && (
                    <Text as="span" fontSize="12px" color="text.secondary" lineHeight="16px">
                      {day.clip_count}
                    </Text>
                  )}
                  <Box
                    as="span"
                    aria-hidden="true"
                    display="block"
                    w="full"
                    h={`${height ?? EMPTY_BAR_PX}px`}
                    my={1}
                    borderRadius="3px"
                    bg={BAR_COLORS[tone]}
                    data-tone={tone}
                  />
                  <Text
                    as="span"
                    fontSize="12px"
                    lineHeight="16px"
                    whiteSpace="nowrap"
                    fontWeight={isAround ? 700 : 400}
                    color={isAround ? 'text.primary' : 'text.muted'}
                  >
                    {dayLabel(day.date)}
                  </Text>
                </>
              );

              const columnStyle = {
                display: 'flex',
                flexDirection: 'column' as const,
                justifyContent: 'flex-end',
                alignItems: 'center',
                h: '96px',
                w: 'full',
              };

              return (
                <Box
                  as="li"
                  key={day.date}
                  minW={0}
                  data-date={day.date}
                  data-around={isAround ? 'true' : undefined}
                  aria-current={isAround ? 'date' : undefined}
                >
                  {day.clip_count > 0 ? (
                    <Link
                      as={RouterLink}
                      to={`/watch/${day.date}`}
                      {...columnStyle}
                      borderRadius="3px"
                      color="inherit"
                      textDecoration="none"
                      aria-label={dayAriaLabel(day)}
                      _hover={{ textDecoration: 'none', bg: 'bg.raised' }}
                      _focusVisible={{
                        outline: '3px solid',
                        outlineColor: 'focus.ring',
                        outlineOffset: '2px',
                      }}
                    >
                      {content}
                    </Link>
                  ) : (
                    <Box {...columnStyle}>{content}</Box>
                  )}
                </Box>
              );
            })}
          </Box>

          {laneCount > 0 && (
            <Box
              role="group"
              aria-label="Events"
              display="grid"
              gridTemplateColumns={columns}
              gridTemplateRows={`repeat(${laneCount}, auto)`}
              columnGap="6px"
              rowGap={1}
              mt={2}
            >
              {spans.map((span) => (
                <Box
                  key={`${span.id}-${span.startIndex}`}
                  gridColumn={`${span.startIndex + 1} / ${span.endIndex + 2}`}
                  gridRow={span.lane + 1}
                  minW={0}
                  data-event-id={span.id}
                  data-start-index={span.startIndex}
                  data-end-index={span.endIndex}
                  aria-label={span.name}
                  title={span.name}
                >
                  <Box as="span" aria-hidden="true" display="block" h="2px" bg="accent.500" />
                  <Text
                    as="span"
                    display="block"
                    fontSize="12px"
                    color="accent.500"
                    textAlign="center"
                    noOfLines={1}
                  >
                    {span.name}
                  </Text>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}

export default AroundThisDay;
