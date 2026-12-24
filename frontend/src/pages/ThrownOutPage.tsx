import React, { useCallback, useEffect, useState } from 'react';
import { Button, Text, useToast } from '@chakra-ui/react';
import { Clip, videoApi } from '../api/client';
import ClipList, { ClipPageShell } from '../components/ClipList';

export const THROWN_OUT_QUERY = { discarded: true } as const;

export const THROWN_OUT_NOTE =
  'Files were never deleted. Restore a clip to bring it back into your Boxes.';

export const THROWN_OUT_EMPTY = 'Nothing thrown out. Every clip is still in play.';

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
    <ClipPageShell
      title="Thrown out"
      intro={THROWN_OUT_NOTE}
      loading={loading}
      loadingText="Loading Thrown out clips…"
      error={loadError}
      onRetry={load}
    >
      <ClipList
        clips={clips}
        empty={<Text>{THROWN_OUT_EMPTY}</Text>}
        actions={(clip) => (
          <Button
            variant="outline"
            minH="44px"
            onClick={() => void handleRestore(clip)}
            isLoading={restoringId === clip.id}
            isDisabled={restoringId !== null}
          >
            Restore
          </Button>
        )}
      />
    </ClipPageShell>
  );
};

export default ThrownOutPage;
