import { useCallback, useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  Flex,
  FormLabel,
  Heading,
  HStack,
  Image,
  Link,
  SimpleGrid,
  Spinner,
  Text,
  Textarea,
  useToast,
} from '@chakra-ui/react';
import { dayApi, videoApi, type Clip, type DayDetail } from '../../api/client';
import { localToday } from '../../review/format';
import { MAX_NOTE_LENGTH } from './NoteField';

export interface EndOfDayProps {
  /** The day from the /watch/:day route. */
  day: string;
  /** Called with the latest day when "Watch them" is chosen. */
  onWatchThem: (detail: DayDetail) => void;
}

const loadErrorMessage = 'Could not load the end of day summary.';

/**
 * End-of-day summary (R4). Loads its own copy of the day so the counts, the
 * thrown-out clips and the note are current when the watch flow reaches it.
 */
export function EndOfDay({ day, onWatchThem }: EndOfDayProps) {
  const toast = useToast();
  const [detail, setDetail] = useState<DayDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const alive = useRef(true);
  const noteFocused = useRef(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /**
   * Fetch the day. The first load shows a spinner and a request error; later
   * refreshes keep the summary on screen.
   */
  const fetchDay = useCallback(
    async (initial: boolean): Promise<DayDetail | null> => {
      const seq = ++requestSeq.current;
      if (initial) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const next = await dayApi.get(day, localToday());
        if (seq !== requestSeq.current) return null;
        setDetail(next);
        if (!noteFocused.current) setNote(next.note ?? '');
        setLoadError(null);
        setActionError(null);
        return next;
      } catch {
        if (seq !== requestSeq.current) return null;
        if (initial) setLoadError(loadErrorMessage);
        return null;
      } finally {
        if (seq === requestSeq.current && initial) setLoading(false);
      }
    },
    [day],
  );

  useEffect(() => {
    void fetchDay(true);
    return () => {
      // Ignore a response that arrives after the day or the screen changed.
      requestSeq.current += 1;
    };
  }, [fetchDay]);

  const reportError = (title: string) => {
    if (!alive.current) return;
    setActionError(title);
    toast({ title, status: 'error', duration: 5000, isClosable: true });
  };

  const restore = async (clip: Clip) => {
    setRestoringId(clip.id);
    setActionError(null);
    try {
      await videoApi.restore(clip.id);
    } catch {
      reportError('Could not undo the throw out.');
      if (alive.current) setRestoringId(null);
      return;
    }
    const next = await fetchDay(false);
    if (!next) reportError('Could not refresh the day.');
    if (alive.current) setRestoringId(null);
  };

  const saveNote = async () => {
    if (!detail || note === (detail.note ?? '')) return;
    setSavingNote(true);
    setActionError(null);
    try {
      await dayApi.setNote(day, note);
      const next = await fetchDay(false);
      if (!next) reportError('Could not refresh the day.');
    } catch {
      reportError('Could not save the day note.');
    } finally {
      if (alive.current) setSavingNote(false);
    }
  };

  if (loading) {
    return (
      <Box p={6}>
        <Spinner aria-label="Loading end of day" />
      </Box>
    );
  }

  if (loadError || !detail) {
    return (
      <Box p={6} role="alert">
        <Text>{loadError ?? loadErrorMessage}</Text>
      </Box>
    );
  }

  const { summary } = detail;

  return (
    <Box as="section" aria-label="End of day" p={6}>
      <Heading as="h2" size="md" mb={4}>
        End of {day}
      </Heading>

      {actionError && (
        <Text role="alert" color="error.fg" mb={4}>
          {actionError}
        </Text>
      )}

      <Box as="ul" listStyleType="none" m={0} p={0} mb={6} maxW="md">
        <Box as="li">
          <Flex justify="space-between" gap={4} py={1}>
            <Text>Reviewed</Text>
            <Text>{summary.reviewed}</Text>
          </Flex>
        </Box>
        {summary.boxed.map((box) => (
          <Box as="li" key={box.id}>
            <Flex justify="space-between" gap={4} py={1}>
              <Text>{box.name}</Text>
              <Text>{box.count}</Text>
            </Flex>
          </Box>
        ))}
        <Box as="li">
          <Flex justify="space-between" gap={4} py={1}>
            <Text>Best</Text>
            <Text>{summary.best}</Text>
          </Flex>
        </Box>
        <Box as="li">
          <Flex justify="space-between" gap={4} py={1}>
            <Text>With a Note</Text>
            <Text>{summary.with_note}</Text>
          </Flex>
        </Box>
        <Box as="li">
          <Flex justify="space-between" gap={4} py={1}>
            <Text>Thrown out</Text>
            <Text>{summary.thrown_out}</Text>
          </Flex>
        </Box>
      </Box>

      <Box as="section" aria-label="Thrown out clips" mb={6}>
        <Heading as="h3" size="sm" mb={2}>
          Thrown out clips
        </Heading>
        {detail.thrown_out.length === 0 ? (
          <Text color="text.muted">No clips thrown out.</Text>
        ) : (
          <SimpleGrid columns={{ base: 1, sm: 2, md: 3 }} spacing={3}>
            {detail.thrown_out.map((clip) => (
              <Box key={clip.id} borderWidth="1px" borderRadius="md" p={2}>
                <Image
                  src={clip.thumbnail_path}
                  alt={clip.file_name}
                  w="100%"
                  h="96px"
                  objectFit="cover"
                  borderRadius="sm"
                  bg="black"
                />
                <Text fontSize="sm" noOfLines={1} mt={1}>
                  {clip.file_name}
                </Text>
                <Button
                  size="sm"
                  mt={2}
                  variant="outline"
                  isDisabled={restoringId !== null}
                  onClick={() => void restore(clip)}
                >
                  Undo throw out
                </Button>
              </Box>
            ))}
          </SimpleGrid>
        )}
      </Box>

      <Box as="section" aria-label="Day note" mb={6} maxW="md">
        <FormLabel htmlFor="day-note">Day note</FormLabel>
        <Textarea
          id="day-note"
          aria-label="Day note"
          value={note}
          maxLength={MAX_NOTE_LENGTH}
          rows={3}
          fontFamily="note"
          fontSize="xl"
          aria-busy={savingNote}
          onChange={(e) => setNote(e.target.value)}
          onFocus={() => {
            noteFocused.current = true;
          }}
          onBlur={() => {
            noteFocused.current = false;
            void saveNote();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
        />
      </Box>

      <HStack align="center" gap={4} mb={6} wrap="wrap">
        <Text>Still unreviewed</Text>
        <Text>{summary.still_unreviewed}</Text>
        <Button onClick={() => onWatchThem(detail)}>Watch them</Button>
      </HStack>

      <Flex as="nav" aria-label="End of day navigation" gap={4} wrap="wrap">
        {detail.next_day && (
          <Link as={RouterLink} to={`/watch/${detail.next_day}`}>
            Next day
          </Link>
        )}
        <Link as={RouterLink} to="/">
          Back to Home
        </Link>
      </Flex>
    </Box>
  );
}

export default EndOfDay;
