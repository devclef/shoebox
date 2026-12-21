import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Flex, Heading, Link, Spinner, Text } from '@chakra-ui/react';
import { dayApi } from '../api/client';
import type { DaysResponse } from '../api/client';
import DayRow from '../components/home/DayRow';
import { localToday } from '../review/format';

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function HomePage() {
  const [data, setData] = useState<DaysResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showOlder, setShowOlder] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    dayApi
      .list(localToday())
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your days.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <Flex justify="center" align="center" h="200px">
        <Spinner size="xl" />
      </Flex>
    );
  }

  if (error || !data) {
    return (
      <Box role="alert" py={10} textAlign="center">
        <Text fontSize="lg">{error ?? 'Could not load your days.'}</Text>
      </Box>
    );
  }

  const newDays = [...data.new].sort((a, b) => b.date.localeCompare(a.date));
  const olderDays = [...data.older.days].sort((a, b) => b.date.localeCompare(a.date));
  const year = new Date().getFullYear();
  const nothing = newDays.length === 0 && data.older.day_count === 0 && olderDays.length === 0;

  return (
    <Box>
      {nothing ? (
        <Text fontSize="lg" mb={8}>
          <Link as={RouterLink} to="/boxes">
            Nothing new to watch.
          </Link>
        </Text>
      ) : (
        <>
          {newDays.length > 0 && (
            <Box as="section" mb={8}>
              <Heading as="h2" size="lg" mb={3}>
                New since last time
              </Heading>
              <Box as="ul" m={0} p={0}>
                {newDays.map((d) => (
                  <DayRow key={d.date} day={d} />
                ))}
              </Box>
            </Box>
          )}
          {(olderDays.length > 0 || data.older.day_count > 0) && (
            <Box as="section" mb={8}>
              <Flex align="center" justify="space-between" gap={4} mb={3}>
                <Heading as="h2" size="md">
                  The older pile
                  <Text as="span" fontWeight={400} color="text.muted" fontSize="md">
                    {' · '}
                    {plural(data.older.clip_count, 'clip')} · {plural(data.older.day_count, 'day')}
                  </Text>
                </Heading>
                <Button
                  size="sm"
                  onClick={() => setShowOlder((v) => !v)}
                  aria-expanded={showOlder}
                  aria-controls="older-pile"
                >
                  {showOlder ? 'Hide' : 'Show'}
                </Button>
              </Flex>
              {showOlder && (
                <Box as="ul" id="older-pile" m={0} p={0}>
                  {olderDays.map((d) => (
                    <DayRow key={d.date} day={d} />
                  ))}
                </Box>
              )}
            </Box>
          )}
        </>
      )}

      <Box as="nav" aria-label="Boxes and best of">
        <Flex wrap="wrap" gap={4}>
          {data.boxes.map((b) => (
            <Link key={b.id} as={RouterLink} to={`/boxes/${b.id}`}>
              {b.name} ({b.clip_count})
            </Link>
          ))}
          <Link as={RouterLink} to={`/best/${year}`}>
            Best of {year}
          </Link>
        </Flex>
      </Box>
    </Box>
  );
}
