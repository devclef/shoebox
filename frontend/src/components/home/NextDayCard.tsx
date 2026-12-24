import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { AspectRatio, Box, Grid, Heading, Image, Link, Text } from '@chakra-ui/react';
import { dayApi } from '../../api/client';
import type { DaySummary } from '../../api/client';
import { formatDuration } from '../../pages/boxHelpers';
import { formatLongDay } from '../../review/format';
import { hiddenCount, nextDaySubtitle, pickThumbnails, watchLabel } from './homeHelpers';
import type { Thumb } from './homeHelpers';

/** Thumbnails shown below `lg`; the rest wait for a wider screen. */
const NARROW_THUMBNAILS = 3;

interface NextDayCardProps {
  day: DaySummary;
  /** Every new day, so the subtitle can say "the first of N". */
  newDays: DaySummary[];
}

/** The large card for the oldest new day that still has clips to watch. */
export default function NextDayCard({ day, newDays }: NextDayCardProps) {
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [clipCount, setClipCount] = useState(0);
  const narrowMore = hiddenCount(clipCount, NARROW_THUMBNAILS);

  useEffect(() => {
    let cancelled = false;
    setThumbs([]);
    setClipCount(0);
    dayApi
      .get(day.date)
      .then((detail) => {
        if (cancelled) return;
        setThumbs(pickThumbnails(detail.clips));
        // Visible clips only: detail.short_clips is left out. The subtitle
        // uses the same visible count, so the two numbers agree.
        setClipCount(detail.clips.length);
      })
      .catch(() => {
        // The card still works without thumbnails.
        if (!cancelled) setThumbs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [day.date]);

  return (
    <Box
      data-part="next-day"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="14px"
      p="28px"
    >
      <Heading as="h2" fontSize="24px" fontWeight={700} color="text.primary">
        {formatLongDay(day.date)}
      </Heading>
      <Text mt="6px" fontSize="15px" color="text.muted">
        {nextDaySubtitle(day, newDays)}
      </Text>

      {thumbs.length > 0 && (
        <Grid
          as="ul"
          data-part="thumbnails"
          aria-hidden="true"
          listStyleType="none"
          m={0}
          mt="20px"
          p={0}
          gap="10px"
          templateColumns={{
            base: `repeat(${NARROW_THUMBNAILS}, minmax(0, 1fr))`,
            lg: `repeat(${thumbs.length}, minmax(0, 1fr))`,
          }}
        >
          {thumbs.map((t, i) => (
            <Box
              as="li"
              key={t.clip.id}
              data-part="thumbnail"
              display={{ base: i < NARROW_THUMBNAILS ? 'block' : 'none', lg: 'block' }}
            >
              <AspectRatio ratio={16 / 9}>
                <Box position="relative" borderRadius="6px" overflow="hidden" bg="bg.raised">
                  {t.clip.thumbnail_path && (
                    <Image
                      src={t.clip.thumbnail_path}
                      alt=""
                      w="100%"
                      h="100%"
                      objectFit="cover"
                    />
                  )}
                  {t.clip.duration ? (
                    <Text
                      position="absolute"
                      left="6px"
                      bottom="4px"
                      px="4px"
                      borderRadius="4px"
                      fontSize="12px"
                      bg="bg.canvas"
                      color="text.primary"
                    >
                      {formatDuration(t.clip.duration)}
                    </Text>
                  ) : null}
                  {t.more !== undefined && (
                    <>
                      <Box position="absolute" inset={0} bg="bg.canvas" opacity={0.75} />
                      <Text
                        data-part="more"
                        position="absolute"
                        inset={0}
                        display="flex"
                        alignItems="center"
                        justifyContent="center"
                        fontSize="20px"
                        fontWeight={700}
                        color="text.primary"
                      >
                        +{t.more}
                      </Text>
                    </>
                  )}
                  {i === NARROW_THUMBNAILS - 1 && narrowMore !== undefined && (
                    <Box display={{ base: 'block', lg: 'none' }}>
                      <Box position="absolute" inset={0} bg="bg.canvas" opacity={0.75} />
                      <Text
                        data-part="more-narrow"
                        position="absolute"
                        inset={0}
                        display="flex"
                        alignItems="center"
                        justifyContent="center"
                        fontSize="20px"
                        fontWeight={700}
                        color="text.primary"
                      >
                        +{narrowMore}
                      </Text>
                    </Box>
                  )}
                </Box>
              </AspectRatio>
            </Box>
          ))}
        </Grid>
      )}

      <Link
        as={RouterLink}
        to={`/watch/${day.date}`}
        mt="24px"
        display="inline-flex"
        alignItems="center"
        minH="44px"
        p="15px 28px"
        borderRadius="10px"
        fontSize="17px"
        fontWeight={700}
        bg="action.bg"
        color="action.fg"
        _hover={{ bg: 'action.hover', textDecoration: 'none' }}
        _focusVisible={{
          outline: '3px solid var(--chakra-colors-focus-ring)',
          outlineOffset: '2px',
        }}
      >
        {watchLabel(day)}
      </Link>
    </Box>
  );
}
