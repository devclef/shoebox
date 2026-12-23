import { Box, Flex, Image, Text } from '@chakra-ui/react';
import { FaStar } from 'react-icons/fa';
import type { Clip } from '../../api/client';

export interface ClipStateContext {
  /** Id of the clip on screen. */
  currentId: string | undefined;
  /** Ids of clips marked Best. */
  bestIds: ReadonlySet<string>;
  /** Ids of clips thrown out, before or during this visit. */
  thrownOutIds: ReadonlySet<string>;
  /** Ids of clips that have been reviewed. */
  reviewedIds: ReadonlySet<string>;
  /** Ids of clips that were already thrown out when the page loaded. */
  thrownOutBeforeVisit: ReadonlySet<string>;
}

export interface ClipState {
  current: boolean;
  best: boolean;
  thrownOut: boolean;
  toWatch: boolean;
  /** False for clips thrown out before this visit: they are not in the queue. */
  openable: boolean;
  /** 0.25 thrown out, 0.5 still to watch, else 1. */
  opacity: number;
  label: string;
}

/** What one thumbnail shows. The flags combine; the label says them in words. */
export function clipState(
  clip: Pick<Clip, 'id' | 'file_name'>,
  ctx: ClipStateContext,
): ClipState {
  const current = clip.id === ctx.currentId;
  const best = ctx.bestIds.has(clip.id);
  const thrownOut = ctx.thrownOutIds.has(clip.id) || ctx.thrownOutBeforeVisit.has(clip.id);
  const reviewed = ctx.reviewedIds.has(clip.id);
  const toWatch = !reviewed && !thrownOut;
  const openable = !ctx.thrownOutBeforeVisit.has(clip.id);
  const parts = [clip.file_name];
  if (best) parts.push('best');
  if (thrownOut) parts.push('thrown out');
  if (reviewed) parts.push('reviewed');
  if (toWatch) parts.push('still to watch');
  if (!openable) parts.push("can't be opened");
  return {
    current,
    best,
    thrownOut,
    toWatch,
    openable,
    opacity: thrownOut ? 0.25 : toWatch ? 0.5 : 1,
    label: parts.join(', '),
  };
}

export interface DayCounts {
  best: number;
  thrownOut: number;
  toWatch: number;
}

/** `N marked best · N thrown out · N still to watch`, leaving out zero parts. */
export function daySummaryText(counts: DayCounts): string {
  return [
    counts.best > 0 ? `${counts.best} marked best` : null,
    counts.thrownOut > 0 ? `${counts.thrownOut} thrown out` : null,
    counts.toWatch > 0 ? `${counts.toWatch} still to watch` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/** The queue's clips and the earlier thrown-out clips together, in filmed order. */
export function dayClips(clips: Clip[], thrownOut: Clip[]): Clip[] {
  const ids = new Set(clips.map((c) => c.id));
  const all = [...clips, ...thrownOut.filter((c) => !ids.has(c.id))];
  // Array.prototype.sort is stable, so clips filmed at the same time keep their order.
  return all.sort((a, b) =>
    `${a.local_date} ${a.time_of_day}`.localeCompare(`${b.local_date} ${b.time_of_day}`),
  );
}

/** Clip id to select for a click or key press; only click and Enter select. */
export function selectionFor(clipId: string, key?: string): string | undefined {
  return key === undefined || key === 'Enter' ? clipId : undefined;
}

/** Thumbnail columns: up to 18 per row, each at least 59px so a 4:3 tile is 44px tall. */
export const GRID_COLUMNS =
  'repeat(auto-fill, minmax(max(59px, calc((100% - 102px) / 18)), 1fr))';

export interface ThisDayProps {
  /** The day's clips in the watch queue. */
  clips: Clip[];
  /** Clips the day response listed as already thrown out; shown but not openable. */
  thrownOut: Clip[];
  currentClipId: string | undefined;
  bestIds: ReadonlySet<string>;
  thrownOutIds: ReadonlySet<string>;
  reviewedIds: ReadonlySet<string>;
  /** Called with the chosen clip id on click or Enter. */
  onSelect: (clipId: string) => void;
}

/** "This day": heading, summary and a wrapping grid of the day's thumbnails. */
export function ThisDay({
  clips,
  thrownOut,
  currentClipId,
  bestIds,
  thrownOutIds,
  reviewedIds,
  onSelect,
}: ThisDayProps) {
  const all = dayClips(clips, thrownOut);
  const ctx: ClipStateContext = {
    currentId: currentClipId,
    bestIds,
    thrownOutIds,
    reviewedIds,
    thrownOutBeforeVisit: new Set(thrownOut.map((c) => c.id)),
  };
  const states = all.map((clip) => clipState(clip, ctx));
  const summary = daySummaryText({
    best: states.filter((s) => s.best).length,
    thrownOut: states.filter((s) => s.thrownOut).length,
    toWatch: states.filter((s) => s.toWatch).length,
  });

  return (
    <Box pt={2}>
      <Flex align="baseline" justify="space-between" gap={3} wrap="wrap" mb={2}>
        <Text as="h2" fontSize="14px" fontWeight={700} color="text.primary" m={0}>
          This day: {all.length} {all.length === 1 ? 'clip' : 'clips'}
        </Text>
        {summary && (
          <Text fontSize="14px" color="text.secondary" data-testid="this-day-summary">
            {summary}
          </Text>
        )}
      </Flex>
      <Box
        as="ul"
        listStyleType="none"
        display="grid"
        gridTemplateColumns={GRID_COLUMNS}
        gap="6px"
        p={0}
        m={0}
        aria-label="Clips this day"
      >
        {all.map((clip, i) => {
          const s = states[i];
          return (
            <Box as="li" key={clip.id} minW={0}>
              <Box
                as="button"
                type="button"
                position="relative"
                display="block"
                w="100%"
                minW="44px"
                minH="44px"
                aspectRatio="4 / 3"
                p={0}
                border="none"
                borderRadius="4px"
                overflow="hidden"
                bg="transparent"
                cursor={s.openable ? 'pointer' : 'not-allowed'}
                outline={s.current ? '2px solid' : undefined}
                outlineColor={s.current ? 'text.primary' : undefined}
                outlineOffset="1px"
                _focusVisible={{
                  outline: '3px solid',
                  outlineColor: 'focus.ring',
                  outlineOffset: '2px',
                }}
                disabled={!s.openable}
                aria-label={s.label}
                aria-current={s.current ? 'true' : undefined}
                onClick={s.openable ? () => onSelect(clip.id) : undefined}
                onKeyDown={
                  s.openable
                    ? (e: React.KeyboardEvent) => {
                        const id = selectionFor(clip.id, e.key);
                        if (id !== undefined) {
                          e.preventDefault();
                          onSelect(id);
                        }
                      }
                    : undefined
                }
              >
                <Box
                  as="span"
                  position="absolute"
                  inset={0}
                  display="block"
                  bg="bg.raised"
                  opacity={s.opacity}
                >
                  {clip.thumbnail_path && (
                    <Image src={clip.thumbnail_path} alt="" w="100%" h="100%" objectFit="cover" />
                  )}
                </Box>
                {s.best && (
                  <Box
                    as="span"
                    position="absolute"
                    inset={0}
                    display="flex"
                    alignItems="center"
                    justifyContent="center"
                    color="best.fg"
                    data-testid="best-star"
                  >
                    <FaStar size={16} aria-hidden="true" />
                  </Box>
                )}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
