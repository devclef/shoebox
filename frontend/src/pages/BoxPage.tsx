import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Checkbox,
  Flex,
  Grid,
  Heading,
  HStack,
  Spinner,
  Text,
  Textarea,
  VStack,
  useToast,
} from '@chakra-ui/react';
import axios from 'axios';
import { Clip, EventSpan, Shoebox, eventSpanApi, shoeboxApi, videoApi } from '../api/client';
import SendToResolvePanel from '../components/SendToResolvePanel';
import BoxClipCard from '../components/BoxClipCard';
import BoxPlayerDialog from '../components/BoxPlayerDialog';
import {
  BoxFilter,
  EVERYTHING,
  buildShowOptions,
  exportFilterFor,
  filterClips,
  formatClipCount,
  formatGroupHeading,
  groupClips,
  parseBoxFilter,
  serializeBoxFilter,
  showOptionKey,
} from './boxHelpers';

export const BOX_CLIPS_PAGE = 100;

/** Load every clip in a Box, oldest first, one page at a time. */
export async function fetchAllBoxClips(boxId: string): Promise<Clip[]> {
  const all: Clip[] = [];
  let offset = 0;
  for (;;) {
    const page = await videoApi.list({
      box: boxId,
      order: 'oldest',
      limit: BOX_CLIPS_PAGE,
      offset,
    });
    all.push(...page);
    if (page.length < BOX_CLIPS_PAGE) break;
    offset += BOX_CLIPS_PAGE;
  }
  return all;
}

/** Event spans give group headings their real day range. Missing spans are fine. */
async function fetchSpans(): Promise<EventSpan[]> {
  try {
    const spans = await eventSpanApi.list();
    return Array.isArray(spans) ? spans : [];
  } catch {
    return [];
  }
}

function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data: unknown = err.response?.data;
    if (data && typeof data === 'object') {
      const obj = data as { error?: unknown; message?: unknown };
      if (obj.error && typeof obj.error === 'object') {
        const inner = (obj.error as { message?: unknown }).message;
        if (typeof inner === 'string' && inner) return inner;
      }
      if (typeof obj.error === 'string' && obj.error) return obj.error;
      if (typeof obj.message === 'string' && obj.message) return obj.message;
    }
    if (err.message) return err.message;
  }
  return 'Something went wrong. Please try again.';
}

const BoxPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const boxId = id ?? '';
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = useMemo(() => parseBoxFilter(searchParams), [searchParams]);

  const [shoebox, setShoebox] = useState<Shoebox | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [spans, setSpans] = useState<EventSpan[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [playing, setPlaying] = useState(false);

  const load = useCallback(async () => {
    if (!boxId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const [box, boxClips, eventSpans] = await Promise.all([
        shoeboxApi.getShoebox(boxId),
        fetchAllBoxClips(boxId),
        fetchSpans(),
      ]);
      setShoebox(box);
      setClips(boxClips);
      setSpans(eventSpans);
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 404) {
        setNotFound(true);
      } else {
        const message = errorMessage(err);
        setError(message);
        toast({
          title: 'Could not load this Box',
          description: message,
          status: 'error',
          duration: 4000,
          isClosable: true,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [boxId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilter = (next: BoxFilter) => setSearchParams(serializeBoxFilter(next));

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
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(clip.id, false);
    }
  };

  const startEdit = (clip: Clip) => {
    setEditingId(clip.id);
    setNoteDraft(clip.description ?? '');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setNoteDraft('');
  };

  const handleSaveNote = async (clip: Clip) => {
    setBusy(clip.id, true);
    try {
      const updated = await videoApi.updateVideo(clip.id, { description: noteDraft });
      setClips((prev) =>
        prev.map((c) =>
          c.id === clip.id
            ? { ...c, description: updated.description, title: updated.title ?? c.title }
            : c,
        ),
      );
      setEditingId(null);
      setNoteDraft('');
    } catch (err) {
      toast({
        title: 'Could not save note',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(clip.id, false);
    }
  };

  const handleTakeOut = async (clip: Clip) => {
    setBusy(clip.id, true);
    try {
      await shoeboxApi.removeVideoFromShoebox(boxId, clip.id);
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
    } catch (err) {
      toast({
        title: 'Could not take clip out of box',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(clip.id, false);
    }
  };

  const showOptions = useMemo(() => buildShowOptions(clips, spans), [clips, spans]);
  const groups = useMemo(
    () => groupClips(filterClips(clips, filter), spans),
    [clips, filter, spans],
  );
  const showing = useMemo(() => groups.flatMap((group) => group.clips), [groups]);

  if (loading) {
    return (
      <Flex justify="center" py={12}>
        <Spinner size="lg" />
      </Flex>
    );
  }

  if (notFound) {
    return (
      <Alert status="warning" borderRadius="md">
        <AlertIcon />
        <AlertDescription>This Box could not be found.</AlertDescription>
      </Alert>
    );
  }

  if (error) {
    return (
      <Alert status="error" borderRadius="md">
        <AlertIcon />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  const boxName = shoebox?.name ?? 'Box';
  const chosenKey = showOptionKey(filter);

  const noteEditor = (clip: Clip) => {
    const busy = Boolean(busyIds[clip.id]);
    return (
      <VStack align="stretch" mt="6px" spacing={2}>
        <Textarea
          aria-label={`Note for ${clip.file_name}`}
          size="sm"
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          placeholder="Note"
          autoFocus
        />
        <HStack>
          <Button size="sm" variant="primary" isLoading={busy} onClick={() => void handleSaveNote(clip)}>
            Save
          </Button>
          <Button size="sm" variant="ghost" onClick={cancelEdit}>
            Cancel
          </Button>
        </HStack>
      </VStack>
    );
  };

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
              Box
            </Text>
            <Heading
              as="h1"
              fontFamily="note"
              fontSize="60px"
              fontWeight={600}
              lineHeight="1"
              color="action.bg"
            >
              {boxName}
            </Heading>
            <Text fontSize="15px" color="text.secondary">
              {formatClipCount(clips)}
            </Text>
          </Box>
          <HStack spacing={4}>
            <Checkbox
              isChecked={filter.best}
              onChange={(e) => setFilter({ ...filter, best: e.target.checked })}
            >
              Best only
            </Checkbox>
            <Button
              variant="outline"
              isDisabled={showing.length === 0}
              onClick={() => setPlaying(true)}
            >
              Play the box
            </Button>
          </HStack>
        </Flex>

        {clips.length > 0 && (
          <HStack as="nav" aria-label="Show" spacing={2} wrap="wrap" mb={6}>
            <Text as="span" fontSize="14px" color="text.muted" mr={1}>
              Show
            </Text>
            {showOptions.map((option) => (
              <Button
                key={option.key}
                size="sm"
                variant="chip"
                aria-pressed={option.key === chosenKey}
                onClick={() =>
                  setFilter({ event: option.event, year: option.year, best: filter.best })
                }
              >
                {option.label}
              </Button>
            ))}
          </HStack>
        )}

        {clips.length === 0 ? (
          <Text color="text.secondary">Nothing in this box yet.</Text>
        ) : groups.length === 0 ? (
          <VStack align="flex-start" spacing={3}>
            <Text color="text.secondary">No clips here.</Text>
            <Button onClick={() => setFilter(EVERYTHING)}>Back to Everything</Button>
          </VStack>
        ) : (
          <VStack align="stretch" spacing={8}>
            {groups.map((group) => (
              <Box as="section" key={group.key}>
                <Heading as="h2" fontSize="18px" fontWeight={700} mb={3} color="text.primary">
                  {formatGroupHeading(group)}
                </Heading>
                <Grid
                  templateColumns={{ base: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' }}
                  rowGap="18px"
                  columnGap="16px"
                >
                  {group.clips.map((clip) => (
                    <BoxClipCard
                      key={clip.id}
                      clip={clip}
                      busy={Boolean(busyIds[clip.id])}
                      onToggleBest={(c) => void handleToggleBest(c)}
                      onEditNote={startEdit}
                      onTakeOut={(c) => void handleTakeOut(c)}
                      noteSlot={editingId === clip.id ? noteEditor(clip) : undefined}
                    />
                  ))}
                </Grid>
              </Box>
            ))}
          </VStack>
        )}
      </Box>

      <Box
        as="aside"
        w={{ base: '100%', lg: '320px' }}
        minW={{ lg: '320px' }}
        flexShrink={0}
        position={{ base: 'static', lg: 'sticky' }}
        top={{ lg: '24px' }}
      >
        <SendToResolvePanel
          filter={exportFilterFor(boxId, filter)}
          boxName={boxName}
          filterLabel={
            chosenKey === 'everything'
              ? null
              : showOptions.find((option) => option.key === chosenKey)?.label ?? null
          }
          clipCount={filterClips(clips, { ...filter, best: false }).length}
          bestClipCount={filterClips(clips, { ...filter, best: true }).length}
          bestOnly={filter.best}
          hasOriginals={clips.some((clip) => Boolean(clip.original_file_path))}
        />
      </Box>

      <BoxPlayerDialog
        isOpen={playing}
        onClose={() => setPlaying(false)}
        clips={showing}
        title={boxName}
      />
    </Flex>
  );
};

export default BoxPage;
