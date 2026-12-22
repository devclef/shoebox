import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Flex,
  Heading,
  Icon,
  Spinner,
  Text,
  useToast,
} from '@chakra-ui/react';
import { FaBan } from 'react-icons/fa';
import { Clip, videoApi } from '../api/client';
import ClipList from '../components/ClipList';

export const THROWN_OUT_QUERY = { discarded: true } as const;

export const THROWN_OUT_NOTE =
  'Files were never deleted. Restore a clip to bring it back into your Boxes.';

export const loadThrownOutClips = (): Promise<Clip[]> =>
  videoApi.list({ ...THROWN_OUT_QUERY });

export const restoreClip = (clipId: string): Promise<Clip> => videoApi.restore(clipId);

const errorText = (err: unknown, fallback: string): string => {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

const ThrownOutPage: React.FC = () => {
  const toast = useToast();
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setClips(await loadThrownOutClips());
    } catch (err) {
      setLoadError(errorText(err, 'Could not load Thrown out clips. Try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRestore = async (clip: Clip) => {
    setRestoringId(clip.id);
    try {
      await restoreClip(clip.id);
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      toast({
        title: 'Clip restored',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (err) {
      toast({
        title: errorText(err, 'Could not restore the clip. Try again.'),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <Box>
      <Flex align="center" gap={3} mb={2}>
        <Icon as={FaBan} boxSize={6} aria-hidden="true" />
        <Heading size="lg">Thrown out</Heading>
      </Flex>
      <Text color="text.muted" mb={6}>
        {THROWN_OUT_NOTE}
      </Text>

      {loading ? (
        <Flex align="center" gap={3} py={12}>
          <Spinner />
          <Text>Loading Thrown out clips…</Text>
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
          empty={<Text>No Thrown out clips.</Text>}
          actions={(clip) => (
            <Button
              size="xs"
              colorScheme="blue"
              onClick={() => void handleRestore(clip)}
              isLoading={restoringId === clip.id}
              isDisabled={restoringId !== null}
            >
              Restore
            </Button>
          )}
        />
      )}
    </Box>
  );
};

export default ThrownOutPage;
