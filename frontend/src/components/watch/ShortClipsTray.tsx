import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  Image,
  SimpleGrid,
  Text,
  useToast,
} from '@chakra-ui/react';
import { videoApi } from '../../api/client';
import type { Clip } from '../../api/client';
import { big, DayColumn, DayTitle } from './EndOfDay';

interface ShortClipsTrayProps {
  clips: Clip[];
  /** A clip was marked reviewed. */
  onKept: (clip: Clip) => void;
  /** One clip, or all of them, were thrown out. */
  onDiscarded: (clips: Clip[]) => void;
  /** The grid is empty, so the page can move on. */
  onDone: () => void;
  /** The page's own actions, shown under the grid. */
  children?: ReactNode;
}

/** The picture and the playing preview fill the same frame, so nothing jumps. */
const frame = { w: '100%', h: '100%', objectFit: 'contain' } as const;

export function ShortClipsTray({ clips, onKept, onDiscarded, onDone, children }: ShortClipsTrayProps) {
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
    <DayColumn label="Short clips">
      <Flex justify="space-between" align="center" wrap="wrap" gap="14px">
        <DayTitle>Short clips</DayTitle>
        <Button
          {...big}
          variant="outline"
          isDisabled={busy || clips.length === 0}
          onClick={() => setConfirmOpen(true)}
        >
          Throw out all short clips
        </Button>
      </Flex>

      <SimpleGrid columns={{ base: 1, sm: 2, md: 3 }} spacing="14px">
        {clips.map((clip) => (
          <Box key={clip.id} bg="bg.surface" borderRadius="8px" p="10px">
            <Box
              as="button"
              type="button"
              aria-label={`Preview ${clip.file_name}`}
              display="block"
              w="100%"
              minH="44px"
              sx={{ aspectRatio: '16 / 9' }}
              bg="bg.raised"
              borderRadius="4px"
              overflow="hidden"
              onMouseEnter={() => setPreviewId(clip.id)}
              onMouseLeave={() => setPreviewId(null)}
              onFocus={() => setPreviewId(clip.id)}
              onBlur={() => setPreviewId(null)}
              onClick={() => setPreviewId(clip.id)}
            >
              {previewId === clip.id ? (
                <Box
                  as="video"
                  {...frame}
                  src={`/api/videos/${clip.id}/stream`}
                  poster={clip.thumbnail_path}
                  autoPlay
                  muted
                  loop
                  playsInline
                />
              ) : (
                <Image {...frame} src={clip.thumbnail_path} alt={clip.file_name} />
              )}
            </Box>
            <Text fontSize="13px" noOfLines={1} my="8px">
              {clip.file_name}
            </Text>
            <Flex gap="8px" wrap="wrap">
              <Button
                {...big}
                px="16px"
                flex="1"
                variant="primary"
                isDisabled={busy}
                onClick={() => void keep(clip)}
              >
                Keep
              </Button>
              <Button
                {...big}
                px="16px"
                flex="1 0 auto"
                variant="outline"
                isDisabled={busy}
                onClick={() => void throwOut(clip)}
              >
                Throw out
              </Button>
            </Flex>
          </Box>
        ))}
      </SimpleGrid>

      {children}

      <AlertDialog
        isOpen={confirmOpen}
        leastDestructiveRef={cancelRef}
        onClose={() => setConfirmOpen(false)}
      >
        <AlertDialogOverlay>
          <AlertDialogContent bg="bg.surface">
            <AlertDialogHeader>Throw out all short clips?</AlertDialogHeader>
            <AlertDialogBody>
              This throws out {clips.length} {clips.length === 1 ? 'clip' : 'clips'}. You can undo it
              later.
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" ml={3} isLoading={busy} onClick={() => void throwOutAll()}>
                Throw out all
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </DayColumn>
  );
}
