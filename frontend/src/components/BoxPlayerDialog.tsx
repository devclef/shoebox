import { useEffect, useState } from 'react';
import {
  Button,
  HStack,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
} from '@chakra-ui/react';
import type { Clip } from '../api/client';
import { VideoPlayer } from './watch/VideoPlayer';

export interface BoxPlayerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The clips to play, in the order shown on the page. */
  clips: Clip[];
  title: string;
}

/**
 * Plays a Box's showing clips one after another. Watching here is not a
 * review, so it never marks a clip reviewed.
 */
export function BoxPlayerDialog({ isOpen, onClose, clips, title }: BoxPlayerDialogProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (isOpen) setIndex(0);
  }, [isOpen]);

  const count = clips.length;
  const current = clips[Math.min(index, count - 1)];
  const position = Math.min(index, count - 1) + 1;
  const hasPrevious = index > 0;
  const hasNext = index < count - 1;

  const next = () => setIndex((i) => Math.min(i + 1, count - 1));
  const previous = () => setIndex((i) => Math.max(i - 1, 0));

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="5xl" isCentered>
      <ModalOverlay />
      <ModalContent bg="bg.surface" color="text.primary">
        <ModalHeader>{title}</ModalHeader>
        <ModalBody>
          {current ? (
            <VideoPlayer
              videoId={current.id}
              fileName={current.file_name}
              poster={current.thumbnail_path}
              onEnded={() => {
                if (hasNext) next();
              }}
            />
          ) : (
            <Text color="text.secondary">No clips to play.</Text>
          )}
        </ModalBody>
        <ModalFooter justifyContent="space-between" gap={3} flexWrap="wrap">
          <HStack spacing={3}>
            <Button onClick={previous} isDisabled={!hasPrevious}>
              Previous
            </Button>
            <Text color="text.secondary" aria-live="polite">
              {count > 0 ? `${position} of ${count}` : '0 of 0'}
            </Text>
            <Button onClick={next} isDisabled={!hasNext}>
              Next
            </Button>
          </HStack>
          <Button onClick={onClose}>Close</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export default BoxPlayerDialog;
