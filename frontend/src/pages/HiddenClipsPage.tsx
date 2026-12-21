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
import { FaEyeSlash } from 'react-icons/fa';
import { Clip, videoApi } from '../api/client';
import ClipList from '../components/ClipList';

export const HIDDEN_QUERY = { hidden: true } as const;

export const loadHiddenClips = (): Promise<Clip[]> => videoApi.list({ ...HIDDEN_QUERY });

export const showClipAsNormal = (clipId: string): Promise<Clip> =>
  videoApi.setHiddenOverride(clipId, true);

export const throwOutClip = (clipId: string): Promise<Clip> => videoApi.discard(clipId);

const errorText = (err: unknown, fallback: string): string => {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

type Pending = { id: string; action: 'show' | 'discard' } | null;

const HiddenClipsPage: React.FC = () => {
  const toast = useToast();
  const [clips, setClips] = useState<Clip[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setClips(await loadHiddenClips());
    } catch (err) {
      setLoadError(errorText(err, 'Could not load Hidden clips. Try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (clip: Clip, action: 'show' | 'discard') => {
    setPending({ id: clip.id, action });
    try {
      if (action === 'show') {
        await showClipAsNormal(clip.id);
        setClips((prev) => prev.filter((c) => c.id !== clip.id));
        toast({
          title: 'Shown as normal',
          status: 'success',
          duration: 3000,
          isClosable: true,
        });
      } else {
        await throwOutClip(clip.id);
        setClips((prev) => prev.filter((c) => c.id !== clip.id));
        toast({
          title: 'Thrown out',
          status: 'success',
          duration: 3000,
          isClosable: true,
        });
      }
    } catch (err) {
      toast({
        title: errorText(err, 'Could not update the clip. Try again.'),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setPending(null);
    }
  };

  return (
    <Box>
      <Flex align="center" gap={3} mb={2}>
        <Icon as={FaEyeSlash} boxSize={6} aria-hidden="true" />
        <Heading size="lg">Hidden clips</Heading>
      </Flex>
      <Text color="text.muted" mb={6}>
        Clips the scan skipped. Show one as normal, or throw it out.
      </Text>

      {loading ? (
        <Flex align="center" gap={3} py={12}>
          <Spinner />
          <Text>Loading Hidden clips…</Text>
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
          empty={<Text>No Hidden clips.</Text>}
          actions={(clip) => (
            <>
              <Button
                size="xs"
                colorScheme="blue"
                onClick={() => void runAction(clip, 'show')}
                isLoading={pending?.id === clip.id && pending.action === 'show'}
                isDisabled={pending !== null}
              >
                Show as normal
              </Button>
              <Button
                size="xs"
                colorScheme="red"
                variant="outline"
                onClick={() => void runAction(clip, 'discard')}
                isLoading={pending?.id === clip.id && pending.action === 'discard'}
                isDisabled={pending !== null}
              >
                Throw out
              </Button>
            </>
          )}
        />
      )}
    </Box>
  );
};

export default HiddenClipsPage;
