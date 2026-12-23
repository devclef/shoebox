import { Box, Flex, Link, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import type { DaySummary } from '../../api/client';
import { formatDay, formatDuration } from '../../review/format';

interface DayRowProps {
  day: DaySummary;
}

function progressText(day: DaySummary): string {
  return `${day.reviewed_count} of ${day.clip_count} done`;
}

export default function DayRow({ day }: DayRowProps) {
  const eventNames = day.events.map((e) => e.name).join(', ');
  const clips = `${day.clip_count} ${day.clip_count === 1 ? 'clip' : 'clips'}`;

  return (
    <Flex
      as="li"
      listStyleType="none"
      align="center"
      justify="space-between"
      gap={4}
      wrap="wrap"
      px={4}
      py={3}
      bg="bg.surface"
      color="text.primary"
      borderBottomWidth="1px"
      borderColor="border.subtle"
      _hover={{ bg: 'bg.raised' }}
    >
      <Box minW={0}>
        <Text fontWeight={600}>
          {formatDay(day.date)}
          {eventNames && (
            <Text as="span" fontWeight={400} color="text.muted">
              {' · '}
              {eventNames}
            </Text>
          )}
        </Text>
        <Text fontSize="sm" color="text.muted">
          {clips} · {formatDuration(day.total_duration_ms / 1000)} · {progressText(day)}
        </Text>
      </Box>
      <Link
        as={RouterLink}
        to={`/watch/${day.date}`}
        display="inline-flex"
        alignItems="center"
        minH="44px"
        px={4}
        py={2}
        borderRadius="md"
        fontWeight={600}
        bg="box.fg"
        color="box.onSolid"
        _hover={{ textDecoration: 'none', opacity: 0.9 }}
        _focusVisible={{ boxShadow: '0 0 0 3px var(--chakra-colors-focus-ring)' }}
      >
        Watch
      </Link>
    </Flex>
  );
}
