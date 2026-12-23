import React, { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  IconButton,
  Image,
  Link,
  Spinner,
  Text,
  Textarea,
  VStack,
  useToast,
} from '@chakra-ui/react';
import axios from 'axios';
import { FaEdit, FaRegStar, FaStar, FaTimes } from 'react-icons/fa';
import { Clip, Shoebox, shoeboxApi, videoApi } from '../api/client';
import SendToResolvePanel from '../components/SendToResolvePanel';
import { formatDuration, groupByDayOldest } from './boxHelpers';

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

  const [shoebox, setShoebox] = useState<Shoebox | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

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
      const [box, boxClips] = await Promise.all([
        shoeboxApi.getShoebox(boxId),
        fetchAllBoxClips(boxId),
      ]);
      setShoebox(box);
      setClips(boxClips);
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
      setClips((prev) =>
        prev.map((c) => (c.id === clip.id ? { ...c, ...updated } : c))
      );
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
            : c
        )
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

  const days = groupByDayOldest(clips);

  return (
    <VStack align="stretch" spacing={6}>
      <Heading size="lg">{shoebox?.name ?? 'Box'}</Heading>

      <SendToResolvePanel
        filter={{ box: boxId }}
        boxName={shoebox?.name ?? 'Box'}
        filterLabel={null}
        clipCount={clips.length}
        bestClipCount={clips.filter((clip) => clip.is_best).length}
        bestOnly={false}
        hasOriginals={clips.some((clip) => Boolean(clip.original_file_path))}
      />

      {days.length === 0 ? (
        <Text color="gray.500">No clips in this Box yet.</Text>
      ) : (
        days.map(({ day, clips: dayClips }) => (
          <Box key={day}>
            <Heading size="md" mb={3}>
              {day}
            </Heading>
            <VStack align="stretch" spacing={3}>
              {dayClips.map((clip) => {
                const busy = Boolean(busyIds[clip.id]);
                const isEditing = editingId === clip.id;
                return (
                  <Flex
                    key={clip.id}
                    borderWidth="1px"
                    borderRadius="md"
                    p={3}
                    gap={4}
                    align="center"
                    wrap="wrap"
                  >
                    <Link
                      as={RouterLink}
                      to={`/videos/${clip.id}`}
                      flexShrink={0}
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

                    <Box minW="120px" flex="1">
                      <Text fontWeight="semibold" noOfLines={1}>
                        {clip.title || clip.file_name}
                      </Text>
                      <Text fontSize="sm" color="gray.500">
                        {formatDuration(clip.duration)}
                      </Text>
                    </Box>

                    <Button
                      size="sm"
                      variant={clip.is_best ? 'solid' : 'outline'}
                      colorScheme="yellow"
                      leftIcon={clip.is_best ? <FaStar /> : <FaRegStar />}
                      aria-pressed={clip.is_best}
                      isDisabled={busy}
                      onClick={() => void handleToggleBest(clip)}
                    >
                      {clip.is_best ? 'Best' : 'Not best'}
                    </Button>

                    <Box minW="220px" flex="2">
                      {isEditing ? (
                        <HStack align="flex-start">
                          <Textarea
                            size="sm"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Note"
                          />
                          <Button
                            size="sm"
                            colorScheme="blue"
                            isLoading={busy}
                            onClick={() => void handleSaveNote(clip)}
                          >
                            Save
                          </Button>
                          <Button size="sm" variant="ghost" onClick={cancelEdit}>
                            Cancel
                          </Button>
                        </HStack>
                      ) : (
                        <HStack align="center">
                          <Text fontSize="sm" flex="1" noOfLines={3}>
                            {clip.description || ''}
                          </Text>
                          <IconButton
                            aria-label="Edit note"
                            icon={<FaEdit />}
                            size="xs"
                            variant="ghost"
                            onClick={() => startEdit(clip)}
                          />
                        </HStack>
                      )}
                    </Box>

                    <IconButton
                      aria-label="Take out of box"
                      icon={<FaTimes />}
                      size="sm"
                      variant="ghost"
                      colorScheme="red"
                      isDisabled={busy}
                      onClick={() => void handleTakeOut(clip)}
                    />
                  </Flex>
                );
              })}
            </VStack>
          </Box>
        ))
      )}
    </VStack>
  );
};

export default BoxPage;
