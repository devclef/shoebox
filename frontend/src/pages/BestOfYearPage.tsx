import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  Grid,
  Heading,
  HStack,
  Spinner,
  Text,
  VStack,
  useToast,
} from '@chakra-ui/react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { Clip, videoApi } from '../api/client';
import SendToResolvePanel from '../components/SendToResolvePanel';
import BoxClipCard from '../components/BoxClipCard';
import BoxPlayerDialog from '../components/BoxPlayerDialog';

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

/** '1 clip, from every box' or '12 clips, from every box'. */
export function formatBestCount(count: number): string {
  return `${count === 1 ? '1 clip' : `${count} clips`}, from every box`;
}

function nearest(years: number[], year: number, direction: -1 | 1): number | null {
  return years
    .filter((candidate) => (direction < 0 ? candidate < year : candidate > year))
    .reduce<number | null>(
      (found, candidate) =>
        found === null || (direction < 0 ? candidate > found : candidate < found)
          ? candidate
          : found,
      null,
    );
}

const BestOfYearPage: React.FC = () => {
  const { year: yearParam } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const year = Number(yearParam);
  const validYear = yearParam !== undefined && Number.isInteger(year);

  const [clips, setClips] = useState<Clip[]>([]);
  const [bestYears, setBestYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [playing, setPlaying] = useState(false);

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

  const setBusy = (clipId: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = { ...prev };
      if (busy) next[clipId] = true;
      else delete next[clipId];
      return next;
    });
  };

  const handleToggleBest = async (clip: Clip) => {
    setBusy(clip.id, true);
    try {
      const updated = await videoApi.setBest(clip.id, !clip.is_best);
      setClips((prev) => prev.map((c) => (c.id === clip.id ? { ...c, ...updated } : c)));
    } catch (err) {
      toast({
        title: 'Could not update Best',
        description: err instanceof Error && err.message ? err.message : undefined,
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(clip.id, false);
    }
  };

  const previousYear = nearest(bestYears, year, -1);
  const nextYear = nearest(bestYears, year, 1);
  const months = groupClipsByMonth(clips);
  const ordered = months.flatMap((month) => month.clips);
  const ready = !loading && !error;
  const title = `Best of ${yearParam ?? ''}`;

  return (
    <Flex
      maxW="1180px"
      mx="auto"
      w="100%"
      gap="40px"
      direction={{ base: 'column', lg: 'row' }}
      align={{ base: 'stretch', lg: 'flex-start' }}
    >
      <Box flex="1" minW={0}>
        <Flex justify="space-between" align="flex-end" gap={4} wrap="wrap" mb={5}>
          <Box>
            <Text fontSize="14px" color="text.muted">
              Best of
            </Text>
            <Heading
              as="h1"
              fontFamily="note"
              fontSize="60px"
              fontWeight={600}
              lineHeight="1"
              color="action.bg"
            >
              {yearParam}
            </Heading>
            {ready && (
              <Text fontSize="15px" color="text.secondary">
                {formatBestCount(clips.length)}
              </Text>
            )}
          </Box>
          <HStack spacing={3} wrap="wrap">
            <Button
              variant="outline"
              leftIcon={<FaChevronLeft aria-hidden="true" />}
              onClick={() => previousYear !== null && navigate(`/best/${previousYear}`)}
              isDisabled={previousYear === null}
            >
              {previousYear ?? (validYear ? year - 1 : 'Previous year')}
            </Button>
            <Button
              variant="outline"
              rightIcon={<FaChevronRight aria-hidden="true" />}
              onClick={() => nextYear !== null && navigate(`/best/${nextYear}`)}
              isDisabled={nextYear === null}
            >
              {nextYear ?? (validYear ? year + 1 : 'Next year')}
            </Button>
            <Button
              variant="outline"
              isDisabled={!ready || ordered.length === 0}
              onClick={() => setPlaying(true)}
            >
              Play them all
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
        ) : months.length === 0 ? (
          <Text color="text.secondary">No clips marked best in {year} yet.</Text>
        ) : (
          <VStack align="stretch" spacing={8}>
            {months.map((month) => (
              <Box as="section" key={month.key} aria-label={month.label}>
                <Heading as="h2" fontSize="18px" fontWeight={700} mb={3} color="text.primary">
                  {month.label}
                </Heading>
                <Grid
                  templateColumns={{ base: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' }}
                  rowGap="18px"
                  columnGap="16px"
                >
                  {month.clips.map((clip) => (
                    <Box key={clip.id} data-clip-id={clip.id}>
                      <BoxClipCard
                        clip={clip}
                        busy={Boolean(busyIds[clip.id])}
                        onToggleBest={(c) => void handleToggleBest(c)}
                        belowNote={
                          clip.boxes.length > 0 ? (
                            <Text mt="4px" fontSize="13px" color="text.muted">
                              {clip.boxes.map((box) => box.name).join(', ')}
                            </Text>
                          ) : null
                        }
                      />
                    </Box>
                  ))}
                </Grid>
              </Box>
            ))}
          </VStack>
        )}
      </Box>

      {ready && (
        <Box
          as="aside"
          w={{ base: '100%', lg: '320px' }}
          minW={{ lg: '320px' }}
          flexShrink={0}
          position={{ base: 'static', lg: 'sticky' }}
          top={{ lg: '24px' }}
        >
          <SendToResolvePanel
            filter={{ year }}
            boxName={title}
            clipCount={clips.length}
            bestClipCount={clips.filter((clip) => clip.is_best).length}
            bestOnly
            hideBestOnly
            hasOriginals={clips.some((clip) => Boolean(clip.original_file_path))}
          />
        </Box>
      )}

      <BoxPlayerDialog
        isOpen={playing}
        onClose={() => setPlaying(false)}
        clips={ordered}
        title={title}
      />
    </Flex>
  );
};

export default BestOfYearPage;
