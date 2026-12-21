import { Box, Link, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import type { StripDay } from '../../api/client';

export interface AroundThisDayProps {
  /** Strip days in the order returned by GET /api/days/strip. */
  days: StripDay[];
  /** The day the strip is centred on; falls back to StripDay.is_around. */
  around?: string;
}

/** One Event bar above the contiguous strip cells that share its event id. */
export interface AroundEventSpan {
  id: string;
  name: string;
  /** Index of the first cell in `days`, inclusive. */
  startIndex: number;
  /** Index of the last cell in `days`, inclusive. */
  endIndex: number;
  /** Row above the cells, assigned so overlapping bars do not share a row. */
  lane: number;
}

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const CELL_MIN_WIDTH_PX = 48;
const DOT_MIN_PX = 6;
const DOT_STEP_PX = 2;
const DOT_MAX_PX = 24;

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

/** The single weekday letter for a strip date, parsed in local time. */
export function weekdayLetter(date: string): string {
  return WEEKDAY_LETTERS[parseLocalDate(date).getDay()] ?? '';
}

/** The day-of-month number for a strip date, parsed in local time. */
export function dayNumber(date: string): number {
  return parseLocalDate(date).getDate();
}

/**
 * Dot diameter in pixels for a clip count. Empty days get no dot; each
 * additional clip grows the dot until it reaches the cap.
 */
export function dotSize(clipCount: number): number {
  if (!Number.isFinite(clipCount) || clipCount <= 0) return 0;
  return Math.min(DOT_MIN_PX + (Math.floor(clipCount) - 1) * DOT_STEP_PX, DOT_MAX_PX);
}

/** Alias used by tests that name the helper after the clip count. */
export const clipDotSize = dotSize;

/**
 * Group contiguous cells that share an event id into labelled bars.
 *
 * The strip has no date gaps, so adjacent indexes are adjacent calendar
 * days. An event that appears again after a gap starts a new span. Lanes
 * are assigned greedily so bars on the same row never overlap.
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

function cellLabel(day: StripDay): string {
  const clips = `${day.clip_count} ${day.clip_count === 1 ? 'clip' : 'clips'}`;
  return `${day.date}: ${clips}, ${day.unreviewed_count} unreviewed`;
}

/**
 * AroundThisDay (D7.3.4): 14 day cells with Event bars above them.
 *
 * Cells with clips are links so the whole strip can be walked with Tab.
 * Empty cells stay plain text. The strip scrolls horizontally on narrow
 * screens while keeping the order returned by the API.
 */
export function AroundThisDay({ days, around }: AroundThisDayProps) {
  if (days.length === 0) return null;

  const spans = eventSpans(days);
  const laneCount = spans.reduce((max, span) => Math.max(max, span.lane + 1), 0);
  const aroundDate = around ?? days.find((day) => day.is_around)?.date;
  const columns = `repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <Box
      aria-label="Around this day"
      overflowX="auto"
      style={{ overflowX: 'auto' }}
      pb={2}
    >
      <Box minW={`${days.length * CELL_MIN_WIDTH_PX}px`} w="full">
        {laneCount > 0 && (
          <Box
            role="group"
            aria-label="Events"
            display="grid"
            gridTemplateColumns={columns}
            gridTemplateRows={`repeat(${laneCount}, auto)`}
            columnGap={1}
            mb={1}
          >
            {spans.map((span) => (
              <Box
                key={`${span.id}-${span.startIndex}`}
                gridColumn={`${span.startIndex + 1} / ${span.endIndex + 2}`}
                gridRow={span.lane + 1}
                minW={0}
                px={2}
                py={0.5}
                borderRadius="md"
                bg="brand.600"
                color="white"
                data-event-id={span.id}
                data-start-index={span.startIndex}
                data-end-index={span.endIndex}
                aria-label={span.name}
                title={span.name}
              >
                <Text as="span" display="block" fontSize="xs" fontWeight={600} noOfLines={1}>
                  {span.name}
                </Text>
              </Box>
            ))}
          </Box>
        )}

        <Box
          as="ul"
          role="list"
          aria-label="Days"
          display="grid"
          gridTemplateColumns={columns}
          columnGap={1}
          listStyleType="none"
          m={0}
          p={0}
        >
          {days.map((day) => {
            const isAround = day.date === aroundDate;
            const hasClips = day.clip_count > 0;
            const diameter = dotSize(day.clip_count);

            const content = (
              <>
                <Text as="span" fontSize="xs" color="text.muted">
                  {weekdayLetter(day.date)}
                </Text>
                <Text as="span" fontSize="md" fontWeight={isAround ? 700 : 500}>
                  {dayNumber(day.date)}
                </Text>
                <Box
                  as="span"
                  aria-hidden="true"
                  display="block"
                  flexShrink={0}
                  w={`${diameter}px`}
                  h={`${diameter}px`}
                  my={1}
                  borderRadius="full"
                  bg={hasClips ? 'brand.400' : 'transparent'}
                />
                <Text as="span" fontSize="xs" color="text.muted">
                  {day.unreviewed_count}
                </Text>
              </>
            );

            return (
              <Box
                as="li"
                key={day.date}
                display="flex"
                flexDirection="column"
                alignItems="stretch"
                minW={0}
                borderRadius="md"
                textAlign="center"
                bg={isAround ? 'bg.raised' : 'transparent'}
                data-date={day.date}
                data-around={isAround ? 'true' : undefined}
                aria-current={isAround ? 'date' : undefined}
                style={
                  isAround
                    ? { outline: '3px solid var(--chakra-colors-accent-500)' }
                    : undefined
                }
              >
                {hasClips ? (
                  <Link
                    as={RouterLink}
                    to={`/watch/${day.date}`}
                    display="flex"
                    flexDirection="column"
                    alignItems="center"
                    w="full"
                    px={1}
                    py={2}
                    borderRadius="md"
                    color="inherit"
                    textDecoration="none"
                    aria-label={cellLabel(day)}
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
                  <Box
                    display="flex"
                    flexDirection="column"
                    alignItems="center"
                    px={1}
                    py={2}
                  >
                    {content}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}

export default AroundThisDay;
