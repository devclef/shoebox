import React from 'react';
import { Box, Button, Flex, Grid, Heading, Icon, Spinner, Text, VStack } from '@chakra-ui/react';
import { FaBan } from 'react-icons/fa';
import { Clip } from '../api/client';
import { formatLongDay } from '../review/format';
import BoxClipCard from './BoxClipCard';

export interface ClipListProps {
  clips: Clip[];
  actions?: (clip: Clip) => React.ReactNode;
  empty?: React.ReactNode;
  /** The day headings leave out the year when it is `now`'s year. */
  now?: Date;
}

/** A panel: surface background, subtle border and a 12px radius. */
export const panelStyle = {
  bg: 'bg.surface',
  borderWidth: '1px',
  borderColor: 'border.subtle',
  borderRadius: '12px',
} as const;

export const groupClipsByDay = (clips: Clip[]): { date: string; clips: Clip[] }[] => {
  const byDay = new Map<string, Clip[]>();
  for (const clip of clips) {
    const list = byDay.get(clip.local_date);
    if (list) list.push(clip);
    else byDay.set(clip.local_date, [clip]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, dayClips]) => ({ date, clips: dayClips }));
};

const ClipList: React.FC<ClipListProps> = ({ clips, actions, empty, now }) => {
  if (clips.length === 0) {
    return (
      <Box {...panelStyle} px={5} py={4} color="text.muted" data-part="empty">
        {empty ?? <Text>No clips.</Text>}
      </Box>
    );
  }

  return (
    <VStack align="stretch" spacing={6}>
      {groupClipsByDay(clips).map(({ date, clips: dayClips }) => {
        const heading = formatLongDay(date, now);
        return (
          <Box key={date} as="section" aria-label={heading} {...panelStyle} p={5}>
            <Heading as="h2" fontSize="18px" fontWeight={700} mb={3} color="text.primary">
              {heading}{' '}
              <Text as="span" fontSize="14px" fontWeight="normal" color="text.muted" ml={1}>
                {dayClips.length} clip{dayClips.length === 1 ? '' : 's'}
              </Text>
            </Heading>
            <Grid
              templateColumns={{
                base: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                md: 'repeat(3, minmax(0, 1fr))',
                xl: 'repeat(4, minmax(0, 1fr))',
              }}
              rowGap="18px"
              columnGap="16px"
            >
              {dayClips.map((clip) => (
                <Box key={clip.id} data-clip-id={clip.id} minW={0}>
                  <BoxClipCard
                    clip={clip}
                    belowNote={
                      <Box mt="6px">
                        <Text fontSize="14px" fontWeight={600} color="text.primary" noOfLines={1}>
                          {clip.title || clip.file_name}
                        </Text>
                        {clip.discarded_at && (
                          <Flex align="center" gap={1} mt={1} color="discard.fg">
                            <Icon as={FaBan} boxSize={3} aria-hidden="true" />
                            <Text fontSize="13px" fontWeight={600}>
                              Thrown out
                            </Text>
                          </Flex>
                        )}
                        {actions && (
                          <Flex mt={2} gap={2} flexWrap="wrap">
                            {actions(clip)}
                          </Flex>
                        )}
                      </Box>
                    }
                  />
                </Box>
              ))}
            </Grid>
          </Box>
        );
      })}
    </VStack>
  );
};

export interface ClipPageShellProps {
  title: string;
  intro: React.ReactNode;
  loading: boolean;
  loadingText: string;
  error: string | null;
  onRetry: () => void;
  children: React.ReactNode;
}

/** Title, intro line, and the loading or error state of a clip list page. */
export const ClipPageShell: React.FC<ClipPageShellProps> = ({
  title,
  intro,
  loading,
  loadingText,
  error,
  onRetry,
  children,
}) => (
  <Box maxW="1180px" mx="auto" w="100%">
    <Heading as="h1" fontSize="34px" fontWeight={700} color="text.primary" mb={2}>
      {title}
    </Heading>
    <Text color="text.muted" fontSize="15px" mb={6}>
      {intro}
    </Text>
    {loading ? (
      <Flex align="center" gap={3} py={12} color="text.muted">
        <Spinner />
        <Text>{loadingText}</Text>
      </Flex>
    ) : error ? (
      <Flex
        role="alert"
        {...panelStyle}
        align="center"
        gap={4}
        px={5}
        py={4}
        flexWrap="wrap"
      >
        <Text flex="1" color="discard.fg">
          {error}
        </Text>
        <Button variant="primary" minH="44px" onClick={onRetry}>
          Try again
        </Button>
      </Flex>
    ) : (
      children
    )}
  </Box>
);

export default ClipList;
