import { Link as RouterLink } from 'react-router-dom';
import { Box, Grid, Link, Text } from '@chakra-ui/react';
import type { DaySummary } from '../../api/client';
import { formatLongDay } from '../../review/format';

interface NewDayGridProps {
  days: DaySummary[];
}

/** The other new days, each a link card to its watch page. */
export default function NewDayGrid({ days }: NewDayGridProps) {
  if (days.length === 0) return null;
  return (
    <Grid
      as="ul"
      data-part="new-days"
      listStyleType="none"
      m={0}
      p={0}
      gap="16px"
      templateColumns={{ base: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }}
    >
      {days.map((d) => (
        <Box as="li" key={d.date}>
          <Link
            as={RouterLink}
            to={`/watch/${d.date}`}
            display="block"
            minH="44px"
            p="18px 20px"
            bg="bg.surface"
            borderWidth="1px"
            borderColor="border.subtle"
            borderRadius="12px"
            _hover={{ bg: 'bg.raised', textDecoration: 'none' }}
            _focusVisible={{
              outline: '3px solid var(--chakra-colors-focus-ring)',
              outlineOffset: '2px',
            }}
          >
            <Text as="span" display="block" fontSize="17px" fontWeight={700} color="text.primary">
              {formatLongDay(d.date)}
            </Text>
            <Text as="span" display="block" fontSize="14px" color="text.muted">
              {d.clip_count} {d.clip_count === 1 ? 'clip' : 'clips'}
            </Text>
          </Link>
        </Box>
      ))}
    </Grid>
  );
}
