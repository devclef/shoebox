import { Box, Image } from '@chakra-ui/react';
import { FaCheck } from 'react-icons/fa';
import type { Clip } from '../../api/client';

export interface ThisDayProps {
  /** The day's clips, in watch order. */
  clips: Clip[];
  /** Id of the clip on screen; no clip is marked when it matches none. */
  currentClipId: string | undefined;
  /** Ids of clips that have been reviewed. */
  reviewedIds: ReadonlySet<string>;
  /** Called with the chosen clip id on click or Enter. */
  onSelect: (clipId: string) => void;
}

export interface TileState {
  isCurrent: boolean;
  isReviewed: boolean;
  label: string;
}

/** What one thumbnail shows: current marker, check icon and aria-label. */
export function tileState(
  clip: Pick<Clip, 'id' | 'file_name'>,
  currentClipId: string | undefined,
  reviewedIds: ReadonlySet<string>,
): TileState {
  const isReviewed = reviewedIds.has(clip.id);
  return {
    isCurrent: clip.id === currentClipId,
    isReviewed,
    label: isReviewed ? `${clip.file_name}, reviewed` : clip.file_name,
  };
}

/** Clip id to select for a click or key press; only click and Enter select. */
export function selectionFor(clipId: string, key?: string): string | undefined {
  return key === undefined || key === 'Enter' ? clipId : undefined;
}

/** Horizontal, scrollable strip of the day's clip thumbnails (R3.3). */
export function ThisDay({ clips, currentClipId, reviewedIds, onSelect }: ThisDayProps) {
  return (
    <Box
      as="ul"
      listStyleType="none"
      display="flex"
      gap={2}
      overflowX="auto"
      p={1}
      m={0}
      aria-label="Clips this day"
    >
      {clips.map((clip) => {
        const { isCurrent, isReviewed, label } = tileState(clip, currentClipId, reviewedIds);
        return (
          <Box as="li" key={clip.id} flexShrink={0}>
            <Box
              as="button"
              type="button"
              position="relative"
              display="block"
              minW="44px"
              minH="44px"
              w="96px"
              h="64px"
              p={0}
              borderRadius="md"
              overflow="hidden"
              bg="gray.200"
              _dark={{ bg: 'gray.700' }}
              outline={isCurrent ? '3px solid' : undefined}
              outlineColor={isCurrent ? 'accent.500' : undefined}
              outlineOffset="1px"
              _focusVisible={{ boxShadow: 'outline' }}
              aria-label={label}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => onSelect(clip.id)}
              onKeyDown={(e: React.KeyboardEvent) => {
                const id = selectionFor(clip.id, e.key);
                if (id !== undefined) {
                  e.preventDefault();
                  onSelect(id);
                }
              }}
            >
              {clip.thumbnail_path && (
                <Image src={clip.thumbnail_path} alt="" w="100%" h="100%" objectFit="cover" />
              )}
              {isReviewed && (
                <Box
                  as="span"
                  position="absolute"
                  top={1}
                  right={1}
                  display="flex"
                  alignItems="center"
                  justifyContent="center"
                  w="18px"
                  h="18px"
                  borderRadius="full"
                  bg="green.700"
                  color="white"
                  data-testid="reviewed-icon"
                >
                  <FaCheck size={10} aria-hidden="true" />
                </Box>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
