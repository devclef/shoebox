import type { ReactNode } from 'react';
import {
  Box,
  IconButton,
  Image,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Text,
} from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import { FaEllipsisH, FaStar } from 'react-icons/fa';
import type { Clip } from '../api/client';
import { formatCardDate, formatDuration } from '../pages/boxHelpers';

export interface BoxClipCardProps {
  clip: Clip;
  busy?: boolean;
  /** Leave out, with the other two, to hide the menu, for a list page. */
  onToggleBest?: (clip: Clip) => void;
  /** Leave out to hide 'Edit note' from the menu. */
  onEditNote?: (clip: Clip) => void;
  /** Leave out to hide 'Take out of this box', for a page that is not a Box. */
  onTakeOut?: (clip: Clip) => void;
  /** Shown in place of the note, such as the note editor. */
  noteSlot?: ReactNode;
  /** Shown under the note, such as the clip's box names. */
  belowNote?: ReactNode;
}

const focusRing = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
};

const backing = {
  bg: 'bg.canvas',
  color: 'text.primary',
  fontSize: '13px',
  fontWeight: 600,
  lineHeight: '1.2',
  px: '6px',
  py: '2px',
  borderRadius: '4px',
} as const;

/** The link's name: file name, date, length and Best. */
export function clipCardLabel(clip: Clip): string {
  const parts = [clip.file_name, formatCardDate(clip.local_date)];
  const length = formatDuration(clip.duration);
  if (length) parts.push(length);
  if (clip.is_best) parts.push('Best');
  return parts.join(', ');
}

/** A clip in a Box: a 16:9 thumbnail link with date, length, Best and Note. */
export function BoxClipCard({
  clip,
  busy = false,
  onToggleBest,
  onEditNote,
  onTakeOut,
  noteSlot,
  belowNote,
}: BoxClipCardProps) {
  const length = formatDuration(clip.duration);
  const hasMenu = Boolean(onToggleBest || onEditNote || onTakeOut);
  return (
    <Box data-group="" position="relative">
      <Box
        as={RouterLink}
        to={`/videos/${clip.id}`}
        aria-label={clipCardLabel(clip)}
        display="block"
        position="relative"
        borderRadius="6px"
        overflow="hidden"
        bg="bg.raised"
        sx={{ aspectRatio: '16 / 9' }}
        _focusVisible={focusRing}
      >
        <Image
          src={clip.thumbnail_path || '/placeholder-thumbnail.jpg'}
          fallbackSrc="/placeholder-thumbnail.jpg"
          alt=""
          w="100%"
          h="100%"
          objectFit="cover"
        />
        <Text as="span" position="absolute" left="6px" bottom="6px" {...backing}>
          {formatCardDate(clip.local_date)}
        </Text>
        {length && (
          <Text as="span" position="absolute" right="6px" bottom="6px" {...backing}>
            {length}
          </Text>
        )}
        {clip.is_best && (
          <Box
            data-part="best-star"
            aria-hidden="true"
            position="absolute"
            top="6px"
            right="6px"
            display="inline-flex"
            p="4px"
            borderRadius="4px"
            bg="bg.canvas"
            color="best.fg"
            fontSize="16px"
          >
            <FaStar />
          </Box>
        )}
      </Box>

      {hasMenu && (
        <Box
          position="absolute"
          top="6px"
          left="6px"
          opacity={0}
          sx={{
            '[data-group]:hover &, [data-group]:focus-within &': { opacity: 1 },
            '@media (hover: none)': { opacity: 1 },
          }}
        >
          <Menu isLazy placement="bottom-start">
            <MenuButton
              as={IconButton}
              aria-label={`More for ${clip.file_name}`}
              icon={<FaEllipsisH aria-hidden="true" />}
              size="sm"
              minW="44px"
              minH="44px"
              bg="bg.canvas"
              color="text.primary"
              borderColor="border.control"
              isDisabled={busy}
              _hover={{ bg: 'bg.raised' }}
              _focusVisible={focusRing}
            />
            <MenuList bg="bg.surface" borderColor="border.subtle" minW="180px">
              {onToggleBest && (
                <MenuItem minH="44px" onClick={() => onToggleBest(clip)}>
                  {clip.is_best ? 'Unmark best' : 'Mark best'}
                </MenuItem>
              )}
              {onEditNote && (
                <MenuItem minH="44px" onClick={() => onEditNote(clip)}>
                  Edit note
                </MenuItem>
              )}
              {onTakeOut && (
                <MenuItem minH="44px" color="discard.fg" onClick={() => onTakeOut(clip)}>
                  Take out of this box
                </MenuItem>
              )}
            </MenuList>
          </Menu>
        </Box>
      )}

      {noteSlot ??
        (clip.description ? (
          <Text
            mt="6px"
            fontFamily="note"
            fontSize="22px"
            lineHeight="1.2"
            color="text.secondary"
            noOfLines={3}
          >
            {clip.description}
          </Text>
        ) : null)}
      {belowNote}
    </Box>
  );
}

export default BoxClipCard;
