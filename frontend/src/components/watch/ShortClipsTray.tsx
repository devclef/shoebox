import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  SimpleGrid,
  Text,
  useToast,
} from '@chakra-ui/react';
import { videoApi } from '../../api/client';
import type { Clip } from '../../api/client';

interface ShortClipsTrayProps {
  clips: Clip[];
  /** A clip was marked reviewed. */
  onKept: (clip: Clip) => void;
  /** One clip, or all of them, were thrown out. */
  onDiscarded: (clips: Clip[]) => void;
  /** The grid is empty, so the page can move on. */
  onDone: () => void;
}

export function ShortClipsTray({ clips, onKept, onDiscarded, onDone }: ShortClipsTrayProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    if (clips.length === 0) onDone();
    // onDone is deliberately not a dependency: only an empty grid should fire it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips.length]);

  const fail = (what: string, err: unknown) =>
    toast({
      status: 'error',
      title: `Could not ${what}`,
      description: err instanceof Error ? err.message : undefined,
      duration: 5000,
      isClosable: true,
    });

  const keep = async (clip: Clip) => {
    setBusy(true);
    try {
      await videoApi.markReviewed(clip.id);
      onKept(clip);
    } catch (err) {
      fail('keep the clip', err);
    } finally {
      setBusy(false);
    }
  };

  const throwOut = async (clip: Clip) => {
    setBusy(true);
    try {
      await videoApi.discard(clip.id);
      onDiscarded([clip]);
    } catch (err) {
      fail('throw out the clip', err);
    } finally {
      setBusy(false);
    }
  };

  const throwOutAll = async () => {
    const all = clips;
    setBusy(true);
    try {
      await videoApi.bulkDiscard(all.map((c) => c.id));
      setConfirmOpen(false);
      onDiscarded(all);
    } catch (err) {
      fail('throw out the short clips', err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box as="section" aria-label="Short clips">
      <Flex justify="space-between" align="center" mb={4} wrap="wrap" gap={2}>
        <Heading as="h2" size="md">
          Short clips
        </Heading>
        <Button
          colorScheme="red"
          variant="outline"
          isDisabled={busy || clips.length === 0}
          onClick={() => setConfirmOpen(true)}
        >
          Throw out all short clips
        </Button>
      </Flex>

      <SimpleGrid columns={{ base: 1, sm: 2, lg: 3 }} spacing={4}>
        {clips.map((clip) => (
          <Box key={clip.id} borderWidth="1px" borderRadius="lg" overflow="hidden">
            <Box
              bg="black"
              tabIndex={0}
              aria-label={`Preview ${clip.file_name}`}
              onMouseEnter={() => setPreviewId(clip.id)}
              onMouseLeave={() => setPreviewId(null)}
              onFocus={() => setPreviewId(clip.id)}
              onBlur={() => setPreviewId(null)}
            >
              {previewId === clip.id ? (
                <video
                  src={`/api/videos/${clip.id}/stream`}
                  poster={clip.thumbnail_path}
                  autoPlay
                  muted
                  loop
                  playsInline
                  style={{ width: '100%', display: 'block' }}
                />
              ) : (
                <img
                  src={clip.thumbnail_path}
                  alt={clip.file_name}
                  style={{ width: '100%', display: 'block' }}
                />
              )}
            </Box>
            <Box p={3}>
              <Text fontSize="sm" noOfLines={1} mb={2}>
                {clip.file_name}
              </Text>
              <HStack>
                <Button size="sm" colorScheme="green" isDisabled={busy} onClick={() => void keep(clip)}>
                  Keep
                </Button>
                <Button size="sm" variant="outline" isDisabled={busy} onClick={() => void throwOut(clip)}>
                  Throw out
                </Button>
              </HStack>
            </Box>
          </Box>
        ))}
      </SimpleGrid>

      <AlertDialog
        isOpen={confirmOpen}
        leastDestructiveRef={cancelRef}
        onClose={() => setConfirmOpen(false)}
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader>Throw out all short clips?</AlertDialogHeader>
            <AlertDialogBody>
              This throws out {clips.length} {clips.length === 1 ? 'clip' : 'clips'}. You can undo it
              later.
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button colorScheme="red" ml={3} isLoading={busy} onClick={() => void throwOutAll()}>
                Throw out all
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
}
