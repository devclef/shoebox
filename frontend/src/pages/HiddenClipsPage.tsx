import React, { useCallback, useEffect, useState } from 'react';
import { Button, Text, useToast } from '@chakra-ui/react';
import { Clip, videoApi } from '../api/client';
import ClipList, { ClipPageShell } from '../components/ClipList';

export const HIDDEN_QUERY = { hidden: true } as const;

export const HIDDEN_EMPTY = 'Nothing hidden. The scan kept every clip.';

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
      } else {
        await throwOutClip(clip.id);
      }
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      toast({
        title: action === 'show' ? 'Shown as normal' : 'Thrown out',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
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
    <ClipPageShell
      title="Hidden clips"
      intro="Clips the scan skipped. Show one as normal, or throw it out."
      loading={loading}
      loadingText="Loading Hidden clips…"
      error={loadError}
      onRetry={load}
    >
      <ClipList
        clips={clips}
        empty={<Text>{HIDDEN_EMPTY}</Text>}
        actions={(clip) => (
          <>
            <Button
              variant="outline"
              minH="44px"
              onClick={() => void runAction(clip, 'show')}
              isLoading={pending?.id === clip.id && pending.action === 'show'}
              isDisabled={pending !== null}
            >
              Show as normal
            </Button>
            <Button
              variant="outline"
              minH="44px"
              color="discard.fg"
              borderColor="discard.fg"
              onClick={() => void runAction(clip, 'discard')}
              isLoading={pending?.id === clip.id && pending.action === 'discard'}
              isDisabled={pending !== null}
            >
              Throw out
            </Button>
          </>
        )}
      />
    </ClipPageShell>
  );
};

export default HiddenClipsPage;
