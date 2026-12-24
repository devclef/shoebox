import { forwardRef, type ReactNode } from 'react';
import {
  Box,
  Button,
  Collapse,
  Flex,
  FormLabel,
  HStack,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { FaCheck, FaRegStar, FaStar } from 'react-icons/fa';
import type { Shoebox } from '../../api/client';
import { boxCountLabel } from '../../review/boxSlots';
import { BoxPicker } from './BoxPicker';
import { NoteField } from './NoteField';

export interface ControlColumnProps {
  /** 1-based position of the clip in the day. */
  position: number;
  total: number;
  fileName: string;
  /** Time of day, already formatted. */
  timeOfDay: string;
  /** Duration, already formatted. */
  duration: string;
  events: string[];
  /** Boxes the clip is in. */
  boxes: Shoebox[];
  /** Box slots 1-9; index 0 is slot 1. */
  slots: Shoebox[];
  /** All Boxes, for the picker. */
  allBoxes: Shoebox[];
  best: boolean;
  note: string;
  saving: boolean;
  canUndo: boolean;
  canPrevious: boolean;
  pickerOpen: boolean;
  helpOpen: boolean;
  onToggleBest: () => void;
  onToggleBox: (slot: number) => void;
  onOpenPicker: () => void;
  onClosePicker: () => void;
  onPickBox: (box: Shoebox) => void;
  onCreateBox: (name: string) => void;
  /** Kept for callers; the N shortcut focuses the note field through the ref. */
  onFocusNote?: () => void;
  onSaveNote: (value: string) => void;
  onEditingChange?: (editing: boolean) => void;
  onThrowOut: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onUndo: () => void;
  onToggleHelp: () => void;
}

export const SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['Space', 'Play or pause'],
  ['→ or L', 'Keep and go next'],
  ['← or H', 'Previous clip'],
  ['B or F', 'Best'],
  ['N', 'Write a note'],
  ['Esc', 'Leave the note'],
  ['X', 'Throw out'],
  ['1-9', 'Add to or remove from Box'],
  ['/', 'Find or create a Box'],
  ['U', 'Undo'],
  ['?', 'Show or hide shortcuts'],
];

export const BEST_LABEL = 'One of the best';
export const BEST_PRESSED_LABEL = 'Marked as one of the best';
export const NOTE_ID = 'watch-note';
export const BOX_CARRY_HINT =
  'A clip can go in several boxes. Boxes stay selected from the last clip.';

/** A small key cap; decorative, so screen readers skip it. */
function KeyCap({ children, fontSize = '13px' }: { children: ReactNode; fontSize?: string }) {
  return (
    <Box
      as="kbd"
      aria-hidden
      display="inline-flex"
      alignItems="center"
      justifyContent="center"
      minW="28px"
      h="28px"
      px={1}
      borderRadius="6px"
      border="1px solid"
      borderColor="border.control"
      bg="bg.raised"
      color="text.primary"
      fontFamily="mono"
      fontSize={fontSize}
      fontWeight="700"
      lineHeight="1"
    >
      {children}
    </Box>
  );
}

export const ControlColumn = forwardRef<HTMLTextAreaElement, ControlColumnProps>(
  function ControlColumn(p, noteRef) {
    const inBox = new Set(p.boxes.map((b) => b.id));

    return (
      <Stack spacing="24px" minW="320px" aria-label="Clip controls" role="group">
        <Button
          aria-pressed={p.best}
          isDisabled={p.saving}
          variant="unstyled"
          display="flex"
          alignItems="center"
          w="full"
          minH="56px"
          h="auto"
          px={4}
          borderRadius="10px"
          border="2px solid"
          borderColor={p.best ? 'best.fg' : 'border.control'}
          bg={p.best ? 'best.bg' : 'transparent'}
          color="text.primary"
          _hover={{ bg: p.best ? 'best.bg' : 'bg.raised' }}
          onClick={p.onToggleBest}
        >
          <Box as="span" color="best.fg" fontSize="20px" mr={3} display="inline-flex">
            {p.best ? <FaStar aria-hidden /> : <FaRegStar aria-hidden />}
          </Box>
          <Text as="span" flex="1" textAlign="left" fontSize="17px" fontWeight="700">
            {p.best ? BEST_PRESSED_LABEL : BEST_LABEL}
          </Text>
          <KeyCap>F</KeyCap>
        </Button>

        <Box>
          <Heading as="h2" fontSize="20px" fontWeight="700" mb={3}>
            Whose box?
          </Heading>
          <Stack
            spacing="8px"
            maxH={{ base: '420px', lg: 'clamp(180px, calc(100vh - 560px), 420px)' }}
            overflowY="auto"
            data-testid="box-slot-list"
          >
            {p.slots.slice(0, 9).map((box, i) => {
              const on = inBox.has(box.id);
              const countId = `box-slot-count-${box.id}`;
              return (
                <Button
                  key={box.id}
                  aria-pressed={on}
                  aria-label={`${i + 1} ${box.name}`}
                  aria-describedby={countId}
                  isDisabled={p.saving}
                  variant="unstyled"
                  display="flex"
                  alignItems="center"
                  flexShrink={0}
                  w="full"
                  minH="52px"
                  h="auto"
                  px={3}
                  borderRadius="8px"
                  border="2px solid"
                  borderColor={on ? 'action.bg' : 'border.subtle'}
                  bg={on ? 'action.bg' : 'bg.surface'}
                  color={on ? 'action.fg' : 'text.primary'}
                  _hover={{ bg: on ? 'action.hover' : 'bg.raised' }}
                  onClick={() => p.onToggleBox(i + 1)}
                >
                  <KeyCap fontSize="22px">{i + 1}</KeyCap>
                  <Text
                    as="span"
                    flex="1"
                    textAlign="left"
                    ml={3}
                    fontFamily="note"
                    fontSize="27px"
                    fontWeight="600"
                    noOfLines={1}
                  >
                    {box.name}
                  </Text>
                  {on && (
                    <Box as="span" mr={2} display="inline-flex">
                      <FaCheck aria-hidden />
                    </Box>
                  )}
                  <Text
                    as="span"
                    id={countId}
                    fontSize="13px"
                    fontWeight="400"
                    color={on ? 'action.fg' : 'text.muted'}
                  >
                    {boxCountLabel(box.clip_count, box.best_count)}
                  </Text>
                </Button>
              );
            })}
          </Stack>
          <Text mt="8px" fontSize="13px" color="text.muted">
            {BOX_CARRY_HINT}
          </Text>
          <Button
            mt="8px"
            w="full"
            minH="48px"
            h="48px"
            variant="unstyled"
            borderRadius="8px"
            border="2px dashed"
            borderColor="border.control"
            color="text.secondary"
            _hover={{ bg: 'bg.raised' }}
            isDisabled={p.saving}
            onClick={p.onOpenPicker}
          >
            + New box
          </Button>
          {p.pickerOpen && (
            <Box mt={2}>
              <BoxPicker
                boxes={p.allBoxes}
                onPick={p.onPickBox}
                onCreate={p.onCreateBox}
                onClose={p.onClosePicker}
              />
            </Box>
          )}
        </Box>

        <Box>
          <FormLabel htmlFor={NOTE_ID} fontSize="20px" fontWeight="700" mb={2}>
            Write on the back
          </FormLabel>
          <NoteField
            ref={noteRef}
            id={NOTE_ID}
            value={p.note}
            onSave={p.onSaveNote}
            onEditingChange={p.onEditingChange}
          />
        </Box>

        <Flex gap="12px">
          <Button
            flex="1"
            minH="52px"
            variant="outline"
            isDisabled={p.saving}
            onClick={p.onThrowOut}
          >
            Throw out
          </Button>
          <Button
            flex="2"
            minH="52px"
            variant="primary"
            fontSize="17px"
            isDisabled={p.saving}
            onClick={p.onNext}
          >
            Next clip
          </Button>
        </Flex>

        <Box>
          <HStack spacing={1} flexWrap="wrap" color="text.muted">
            <Button
              size="sm"
              variant="ghost"
              color="text.muted"
              fontWeight="400"
              isDisabled={p.saving || !p.canPrevious}
              onClick={p.onPrevious}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="ghost"
              color="text.muted"
              fontWeight="400"
              isDisabled={p.saving || !p.canUndo}
              onClick={p.onUndo}
            >
              Undo
            </Button>
            <Button
              size="sm"
              variant="ghost"
              color="text.muted"
              fontWeight="400"
              aria-expanded={p.helpOpen}
              aria-controls="watch-shortcuts"
              onClick={p.onToggleHelp}
            >
              Shortcuts (?)
            </Button>
            <Text as="span" fontSize="sm" color="text.muted" px={2} wordBreak="break-all">
              {p.fileName}
            </Text>
          </HStack>
          <Collapse in={p.helpOpen}>
            <Box id="watch-shortcuts" mt={2}>
              {SHORTCUTS.map(([key, what]) => (
                <HStack key={key} justify="space-between">
                  <Text as="kbd">{key}</Text>
                  <Text>{what}</Text>
                </HStack>
              ))}
            </Box>
          </Collapse>
        </Box>
      </Stack>
    );
  },
);
