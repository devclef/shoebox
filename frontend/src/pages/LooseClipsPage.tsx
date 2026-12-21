import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Icon,
  Select,
  Spinner,
  Text,
  useToast,
} from '@chakra-ui/react';
import { FaBoxOpen } from 'react-icons/fa';
import { Clip, Shoebox, shoeboxApi, videoApi } from '../api/client';
import ClipList from '../components/ClipList';

export const LOOSE_QUERY = { box: 'none' } as const;

export const loadLooseClips = (): Promise<Clip[]> => videoApi.list({ ...LOOSE_QUERY });

export const loadBoxes = (): Promise<Shoebox[]> => shoeboxApi.getShoeboxes();

export const putClipInBox = async (boxId: string, clipId: string): Promise<void> => {
  if (!boxId) throw new Error('Pick a Box first.');
  await shoeboxApi.addVideoToShoebox(boxId, clipId);
};

export const boxChoiceLabel = (box: Shoebox): string =>
  `${box.name}${box.description ? ` — ${box.description}` : ''}`;

const errorText = (err: unknown, fallback: string): string => {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

const LooseClipsPage: React.FC = () => {
  const toast = useToast();
  const [clips, setClips] = useState<Clip[]>([]);
  const [boxes, setBoxes] = useState<Shoebox[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosenBox, setChosenBox] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [loose, allBoxes] = await Promise.all([loadLooseClips(), loadBoxes()]);
      setClips(loose);
      setBoxes(allBoxes);
    } catch (err) {
      setLoadError(errorText(err, 'Could not load Loose clips. Try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePutInBox = async (clip: Clip) => {
    const boxId = chosenBox[clip.id] ?? '';
    if (!boxId) {
      toast({
        title: 'Pick a Box first.',
        status: 'warning',
        duration: 3000,
        isClosable: true,
      });
      return;
    }
    setSavingId(clip.id);
    try {
      await putClipInBox(boxId, clip.id);
      const box = boxes.find((b) => b.id === boxId);
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      setChosenBox((prev) => {
        const next = { ...prev };
        delete next[clip.id];
        return next;
      });
      toast({
        title: `Put in ${box?.name ?? 'Box'}`,
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (err) {
      toast({
        title: errorText(err, 'Could not put the clip in the Box. Try again.'),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Box>
      <Flex align="center" gap={3} mb={2}>
        <Icon as={FaBoxOpen} boxSize={6} aria-hidden="true" />
        <Heading size="lg">Loose clips</Heading>
      </Flex>
      <Text color="text.muted" mb={6}>
        Clips in no Box. Put a clip in a Box to file it away.
      </Text>

      {loading ? (
        <Flex align="center" gap={3} py={12}>
          <Spinner />
          <Text>Loading Loose clips…</Text>
        </Flex>
      ) : loadError ? (
        <Alert status="error" borderRadius="md" mb={6}>
          <AlertIcon />
          <Text flex="1">{loadError}</Text>
          <Button size="sm" ml={4} onClick={load}>
            Try again
          </Button>
        </Alert>
      ) : (
        <ClipList
          clips={clips}
          empty={<Text>No Loose clips. Every clip is in a Box.</Text>}
          actions={(clip) => (
            <Flex gap={2} width="100%" align="center" flexWrap="wrap">
              {boxes.length > 0 ? (
                <Select
                  size="sm"
                  aria-label={`Pick a Box for ${clip.file_name}`}
                  value={chosenBox[clip.id] ?? ''}
                  onChange={(e) =>
                    setChosenBox((prev) => ({ ...prev, [clip.id]: e.target.value }))
                  }
                  flex="1"
                  minW="140px"
                >
                  <option value="">Pick a Box…</option>
                  {boxes.map((box) => (
                    <option key={box.id} value={box.id}>
                      {boxChoiceLabel(box)}
                    </option>
                  ))}
                </Select>
              ) : (
                <Text fontSize="xs" color="text.muted">
                  No Boxes yet.
                </Text>
              )}
              <HStack>
                <Button
                  size="xs"
                  colorScheme="blue"
                  onClick={() => handlePutInBox(clip)}
                  isLoading={savingId === clip.id}
                  isDisabled={!chosenBox[clip.id] || savingId === clip.id}
                >
                  Put in Box
                </Button>
              </HStack>
            </Flex>
          )}
        />
      )}
    </Box>
  );
};

export default LooseClipsPage;
