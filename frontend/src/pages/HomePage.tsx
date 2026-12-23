import { useEffect, useRef, useState } from 'react';
import { Box, Flex, Heading, Spinner, Stack, Text } from '@chakra-ui/react';
import { dayApi, settingsApi, shoeboxApi, videoApi } from '../api/client';
import type { DaysResponse, Shoebox } from '../api/client';
import BestOfYearPanel from '../components/home/BestOfYearPanel';
import HomeBoxes from '../components/home/HomeBoxes';
import NewDayGrid from '../components/home/NewDayGrid';
import NextDayCard from '../components/home/NextDayCard';
import OlderPile from '../components/home/OlderPile';
import ShortClipLine from '../components/home/ShortClipLine';
import { HOME_SIDE_PADDING, pickNextDay, sortOldestFirst } from '../components/home/homeHelpers';
import { localToday } from '../review/format';

/** Runs `load` once; the value stays null while loading and after a failure. */
function useOptional<T>(load: () => Promise<T>): [T | null, (value: T) => void] {
  const [value, setValue] = useState<T | null>(null);
  const loadRef = useRef(load);
  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((v) => {
        if (!cancelled) setValue(v);
      })
      .catch(() => {
        // A failed call hides only its own section.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return [value, setValue];
}

export default function HomePage() {
  const [data, setData] = useState<DaysResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();

  const [boxes, setBoxes] = useOptional<Shoebox[]>(() => shoeboxApi.getShoeboxes());
  const [bestCount] = useOptional<number>(() =>
    videoApi.list({ best: true, year, limit: 1000 }).then((clips) => clips.length),
  );
  const [shortSeconds] = useOptional<number>(() =>
    settingsApi.get().then((s) => s.short_clip_seconds),
  );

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

  const newDays = sortOldestFirst(data.new);
  const nextDay = pickNextDay(newDays);
  const otherDays = newDays.filter((d) => d.date !== nextDay?.date);

  // m={-4} cancels Layout's <main> p={4}, so the page has 40px on top
  // and 20px at the sides below lg, 48px at lg and wider.
  return (
    <Box m={-4}>
      <Stack
        data-part="home-page"
        w="100%"
        maxW="1100px"
        mx="auto"
        pt="40px"
        px={HOME_SIDE_PADDING}
        spacing="44px"
      >
        <Box as="section" aria-labelledby="home-title">
          <Heading id="home-title" as="h1" fontSize="34px" fontWeight={700} color="text.primary">
            {newDays.length > 0 ? 'New since last time' : "You're caught up."}
          </Heading>
          {newDays.length > 0 && (
            <Stack mt="20px" spacing="16px">
              {nextDay && <NextDayCard day={nextDay} newDays={newDays} />}
              <NewDayGrid days={otherDays} />
            </Stack>
          )}
        </Box>

        {boxes && (
          <Box as="section" aria-labelledby="home-boxes-title">
            <Heading
              id="home-boxes-title"
              as="h2"
              fontSize="22px"
              fontWeight={700}
              color="text.primary"
              mb="16px"
            >
              Your boxes
            </Heading>
            <HomeBoxes boxes={boxes} onCreated={(box) => setBoxes([...boxes, box])} />
          </Box>
        )}

        {bestCount !== null && <BestOfYearPanel year={year} count={bestCount} />}

        <OlderPile older={data.older} />

        {shortSeconds !== null && (
          <Box>
            <ShortClipLine seconds={shortSeconds} />
          </Box>
        )}
      </Stack>
    </Box>
  );
}
