import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Text,
  useToast,
} from '@chakra-ui/react';
import { Clip, Shoebox, shoeboxApi, videoApi } from '../api/client';
import ClipList, { ClipPageShell } from '../components/ClipList';
import { BoxPicker } from '../components/watch/BoxPicker';

export const LOOSE_QUERY = { box: 'none' } as const;

export const LOOSE_EMPTY = 'Nothing loose. Every clip is in a Box.';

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
  const [pickingFor, setPickingFor] = useState<Clip | null>(null);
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

  const putIn = async (clip: Clip, getBox: () => Promise<Shoebox>) => {
    setPickingFor(null);
    setSavingId(clip.id);
    try {
      const box = await getBox();
      await putClipInBox(box.id, clip.id);
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      toast({
        title: `Put in ${box.name}`,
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

  const handlePick = (box: Shoebox) => {
    if (pickingFor) void putIn(pickingFor, async () => box);
  };

  const handleCreate = (name: string) => {
    if (!pickingFor) return;
    void putIn(pickingFor, async () => {
      const created = await shoeboxApi.createShoebox(name);
      setBoxes((prev) => [...prev, created]);
      return created;
    });
  };

  return (
    <ClipPageShell
      title="Loose clips"
      intro="Clips in no Box. Put a clip in a Box to file it away."
      loading={loading}
      loadingText="Loading Loose clips…"
      error={loadError}
      onRetry={load}
    >
      <ClipList
        clips={clips}
        empty={<Text>{LOOSE_EMPTY}</Text>}
        actions={(clip) => (
          <Button
            variant="outline"
            minH="44px"
            onClick={() => setPickingFor(clip)}
            isLoading={savingId === clip.id}
            isDisabled={savingId !== null}
          >
            Put in a box
          </Button>
        )}
      />

      <Modal isOpen={pickingFor !== null} onClose={() => setPickingFor(null)} isCentered>
        <ModalOverlay />
        <ModalContent bg="bg.surface" borderColor="border.subtle" borderWidth="1px" borderRadius="12px">
          <ModalHeader fontSize="20px" fontWeight={700} pr={14}>
            Put {pickingFor?.file_name} in a box
          </ModalHeader>
          <ModalCloseButton minW="44px" minH="44px" />
          <ModalBody pb={6}>
            {pickingFor && (
              <BoxPicker
                boxes={boxes}
                onPick={handlePick}
                onCreate={handleCreate}
                onClose={() => setPickingFor(null)}
              />
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </ClipPageShell>
  );
};

export default LooseClipsPage;
