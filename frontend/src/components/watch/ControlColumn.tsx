import { forwardRef } from 'react';
import {
  Box,
  Button,
  Collapse,
  HStack,
  SimpleGrid,
  Stack,
  Text,
  Wrap,
  WrapItem,
} from '@chakra-ui/react';
import { FaCheck, FaRegStar, FaStar } from 'react-icons/fa';
import type { Shoebox } from '../../api/client';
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
  onFocusNote: () => void;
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

export const ControlColumn = forwardRef<HTMLTextAreaElement, ControlColumnProps>(
  function ControlColumn(p, noteRef) {
    const inBox = new Set(p.boxes.map((b) => b.id));

    return (
      <Stack spacing={4} aria-label="Clip controls" role="group">
        <Box>
          <Text fontWeight="bold">
            Clip {p.position} of {p.total}
          </Text>
          <Text>{p.fileName}</Text>
          <Text>
            {p.timeOfDay} · {p.duration}
          </Text>
          <Text>Events: {p.events.length > 0 ? p.events.join(', ') : 'none'}</Text>
          <Text>Boxes: {p.boxes.length > 0 ? p.boxes.map((b) => b.name).join(', ') : 'none'}</Text>
          <Text>Best: {p.best ? 'yes' : 'no'}</Text>
          <Text>Note: {p.note !== '' ? p.note : 'none'}</Text>
        </Box>

        <Button
          aria-pressed={p.best}
          isDisabled={p.saving}
          leftIcon={p.best ? <FaStar aria-hidden /> : <FaRegStar aria-hidden />}
          variant={p.best ? 'solid' : 'outline'}
          onClick={p.onToggleBest}
        >
          Best
        </Button>

        <Box>
          <Text fontWeight="bold" mb={1}>
            Boxes
          </Text>
          <SimpleGrid columns={1} spacing={1}>
            {p.slots.slice(0, 9).map((box, i) => {
              const on = inBox.has(box.id);
              return (
                <Button
                  key={box.id}
                  aria-pressed={on}
                  isDisabled={p.saving}
                  justifyContent="flex-start"
                  variant={on ? 'solid' : 'outline'}
                  leftIcon={on ? <FaCheck aria-hidden /> : undefined}
                  onClick={() => p.onToggleBox(i + 1)}
                >
                  {i + 1} {box.name}
                </Button>
              );
            })}
          </SimpleGrid>
          <Button mt={2} isDisabled={p.saving} onClick={p.onOpenPicker}>
            Box…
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
          <NoteField
            ref={noteRef}
            value={p.note}
            onSave={p.onSaveNote}
            onEditingChange={p.onEditingChange}
          />
          <Button mt={1} size="sm" onClick={p.onFocusNote}>
            Note
          </Button>
        </Box>

        <Wrap>
          <WrapItem>
            <Button isDisabled={p.saving || !p.canPrevious} onClick={p.onPrevious}>
              Previous
            </Button>
          </WrapItem>
          <WrapItem>
            <Button isDisabled={p.saving} colorScheme="red" variant="outline" onClick={p.onThrowOut}>
              Throw out
            </Button>
          </WrapItem>
          <WrapItem>
            <Button isDisabled={p.saving} colorScheme="blue" onClick={p.onNext}>
              Keep &amp; next
            </Button>
          </WrapItem>
          <WrapItem>
            <Button isDisabled={p.saving || !p.canUndo} onClick={p.onUndo}>
              Undo
            </Button>
          </WrapItem>
        </Wrap>

        <Box>
          <Button
            size="sm"
            variant="link"
            aria-expanded={p.helpOpen}
            aria-controls="watch-shortcuts"
            onClick={p.onToggleHelp}
          >
            Shortcuts (?)
          </Button>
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
