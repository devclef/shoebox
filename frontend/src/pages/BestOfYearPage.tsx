import React, { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Image,
  Link,
  Spinner,
  Text,
  VStack,
} from '@chakra-ui/react';
import { Clip, videoApi } from '../api/client';
import SendToResolvePanel from '../components/SendToResolvePanel';

interface MonthGroup {
  key: string;
  label: string;
  clips: Clip[];
}

/** Group by the YYYY-MM part of local_date, with no time zone conversion. */
export function groupClipsByMonth(clips: Clip[]): MonthGroup[] {
  const groups = new Map<string, Clip[]>();

  for (const clip of clips) {
    const key = clip.local_date.slice(0, 7);
    const group = groups.get(key);
    if (group) group.push(clip);
    else groups.set(key, [clip]);
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, monthClips]) => {
      const [year, month] = key.split('-').map(Number);
      const label = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(
        new Date(year, month - 1, 1),
      );
      const oldestFirst = [...monthClips].sort(
        (a, b) =>
          a.local_date.localeCompare(b.local_date) ||
          (a.time_of_day ?? '').localeCompare(b.time_of_day ?? ''),
      );
      return { key, label, clips: oldestFirst };
    });
}

const BestOfYearPage: React.FC = () => {
  const { year: yearParam } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const year = Number(yearParam);
  const validYear = yearParam !== undefined && Number.isInteger(year);

  const [clips, setClips] = useState<Clip[]>([]);
  const [bestYears, setBestYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!validYear) {
      setClips([]);
      setBestYears([]);
      setError('Enter a valid year.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [bestClips, years] = await Promise.all([
        videoApi.list({
          best: true,
          year,
          order: 'oldest',
          limit: 1000,
        }),
        videoApi.bestYears(),
      ]);
      setClips(bestClips);
      setBestYears(years);
    } catch (err) {
      setClips([]);
      setBestYears([]);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not load Best clips. Try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [validYear, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const previousYear = bestYears
    .filter((candidate) => candidate < year)
    .reduce<number | null>(
      (nearest, candidate) =>
        nearest === null || candidate > nearest ? candidate : nearest,
      null,
    );
  const nextYear = bestYears
    .filter((candidate) => candidate > year)
    .reduce<number | null>(
      (nearest, candidate) =>
        nearest === null || candidate < nearest ? candidate : nearest,
      null,
    );

  const months = groupClipsByMonth(clips);
  const hasOriginals = clips.some((clip) => Boolean(clip.original_file_path));

  return (
    <VStack align="stretch" spacing={6}>
      <Flex align="center" justify="space-between" wrap="wrap" gap={3}>
        <Heading as="h1" size="lg">Best of {yearParam}</Heading>
        <HStack>
          <Button
            onClick={() =>
              previousYear !== null && navigate(`/best/${previousYear}`)
            }
            isDisabled={previousYear === null}
          >
            Previous year
          </Button>
          <Button
            onClick={() =>
              nextYear !== null && navigate(`/best/${nextYear}`)
            }
            isDisabled={nextYear === null}
          >
            Next year
          </Button>
        </HStack>
      </Flex>

      {loading ? (
        <Flex align="center" gap={3} py={12}>
          <Spinner />
          <Text>Loading Best clips…</Text>
        </Flex>
      ) : error ? (
        <Alert status="error" borderRadius="md">
          <AlertIcon />
          <AlertDescription flex="1">{error}</AlertDescription>
          <Button size="sm" ml={4} onClick={() => void load()}>
            Try again
          </Button>
        </Alert>
      ) : (
        <>
          <SendToResolvePanel
            filter={{ year }}
            boxName={`Best of ${year}`}
            clipCount={clips.length}
            bestClipCount={clips.filter((clip) => clip.is_best).length}
            bestOnly
            hasOriginals={hasOriginals}
          />

          {months.length === 0 ? (
            <Text color="text.muted">No Best clips in {year}.</Text>
          ) : (
            months.map((month) => (
              <Box as="section" key={month.key} aria-label={month.label}>
                <Heading as="h2" size="md" mb={3}>
                  {month.label}
                </Heading>
                <VStack align="stretch" spacing={3}>
                  {month.clips.map((clip) => (
                    <Flex
                      key={clip.id}
                      data-clip-id={clip.id}
                      borderWidth="1px"
                      borderColor="border.subtle"
                      borderRadius="lg"
                      bg="bg.surface"
                      p={3}
                      gap={4}
                      align="flex-start"
                      wrap="wrap"
                    >
                      <Link
                        as={RouterLink}
                        to={`/videos/${clip.id}`}
                        flexShrink={0}
                        minW="96px"
                        minH="96px"
                      >
                        <Image
                          src={clip.thumbnail_path || '/placeholder-thumbnail.jpg'}
                          alt={clip.file_name}
                          boxSize="96px"
                          objectFit="cover"
                          borderRadius="md"
                          fallbackSrc="/placeholder-thumbnail.jpg"
                        />
                      </Link>

                      <VStack align="stretch" spacing={1} flex="1" minW="220px">
                        <Text
                          display="flex"
                          alignItems="center"
                          minH="44px"
                          fontWeight="semibold"
                        >
                          {clip.title || clip.file_name}
                        </Text>
                        <Text>{clip.local_date}</Text>

                        <HStack align="baseline" spacing={2} wrap="wrap">
                          <Text fontWeight="semibold">Events:</Text>
                          {clip.events.length > 0 ? (
                            clip.events.map((event) => (
                              <Text key={event.id}>{event.name}</Text>
                            ))
                          ) : (
                            <Text color="text.muted">—</Text>
                          )}
                        </HStack>

                        <HStack align="baseline" spacing={2} wrap="wrap">
                          <Text fontWeight="semibold">Boxes:</Text>
                          {clip.boxes.length > 0 ? (
                            clip.boxes.map((box) => (
                              <Text key={box.id}>{box.name}</Text>
                            ))
                          ) : (
                            <Text color="text.muted">—</Text>
                          )}
                        </HStack>

                        <Box>
                          <Text fontWeight="semibold">Note:</Text>
                          <Text
                            fontFamily="note"
                            fontSize="xl"
                            whiteSpace="pre-wrap"
                          >
                            {clip.description || '—'}
                          </Text>
                        </Box>
                      </VStack>
                    </Flex>
                  ))}
                </VStack>
              </Box>
            ))
          )}
        </>
      )}
    </VStack>
  );
};

export default BestOfYearPage;
