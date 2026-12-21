import React from 'react';
import {
  Box,
  Flex,
  Heading,
  HStack,
  Icon,
  Image,
  Text,
  useColorModeValue,
} from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import { FaBan, FaClock } from 'react-icons/fa';
import { Clip } from '../api/client';

export interface ClipListProps {
  clips: Clip[];
  actions?: (clip: Clip) => React.ReactNode;
  empty?: React.ReactNode;
}

const formatDuration = (ms?: number): string => {
  if (ms == null || ms <= 0) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
};

// local_date is YYYY-MM-DD as written, so format it without a time zone shift.
const formatDay = (date: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (isNaN(day.getTime())) return date;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(day);
};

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

const ClipList: React.FC<ClipListProps> = ({ clips, actions, empty }) => {
  const cardBg = useColorModeValue('bg.surface', 'bg.surface');
  const borderColor = useColorModeValue('border.subtle', 'border.subtle');
  const textMuted = useColorModeValue('text.muted', 'text.muted');
  const discardColor = useColorModeValue('discard.fg', 'discard.fg');

  if (clips.length === 0) {
    return (
      <Box color={textMuted}>
        {empty ?? <Text>No clips.</Text>}
      </Box>
    );
  }

  const days = groupClipsByDay(clips);

  return (
    <Box>
      {days.map(({ date, clips: dayClips }) => (
        <Box key={date} as="section" aria-label={formatDay(date)} mb={8}>
          <Heading as="h2" size="md" mb={3}>
            {formatDay(date)}
            <Text as="span" fontSize="sm" fontWeight="normal" color={textMuted} ml={2}>
              {dayClips.length} clip{dayClips.length === 1 ? '' : 's'}
            </Text>
          </Heading>
          <Flex gap={4} flexWrap="wrap">
            {dayClips.map((clip) => {
              const thrownOut = Boolean(clip.discarded_at);
              return (
                <Box
                  key={clip.id}
                  data-clip-id={clip.id}
                  width="220px"
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  borderRadius="lg"
                  overflow="hidden"
                >
                  <Box as={RouterLink} to={`/videos/${clip.id}`} display="block" aria-label={clip.file_name}>
                    <Box position="relative">
                      <Image
                        src={clip.thumbnail_path || '/placeholder-thumbnail.jpg'}
                        alt={clip.title || clip.file_name}
                        width="100%"
                        height="124px"
                        objectFit="cover"
                        fallbackSrc="/placeholder-thumbnail.jpg"
                        opacity={thrownOut ? 0.5 : 1}
                      />
                      {thrownOut && (
                        <Box
                          position="absolute"
                          top={2}
                          left={2}
                          display="flex"
                          alignItems="center"
                          gap={1}
                          px={2}
                          py={1}
                          borderRadius="full"
                          bg="bg.canvas"
                          color={discardColor}
                        >
                          <Icon as={FaBan} boxSize={3} aria-hidden="true" />
                          <Text fontSize="xs" fontWeight="600">
                            Thrown out
                          </Text>
                        </Box>
                      )}
                      <Box
                        position="absolute"
                        bottom={0}
                        left={0}
                        right={0}
                        p={2}
                        display="flex"
                        alignItems="center"
                        gap={1}
                        bg="linear-gradient(transparent, rgba(0,0,0,0.7))"
                      >
                        <Icon as={FaClock} color="white" boxSize={3} aria-hidden="true" />
                        <Text fontSize="xs" color="white" fontWeight="500">
                          {formatDuration(clip.duration)}
                        </Text>
                      </Box>
                    </Box>
                    <Text px={3} pt={2} fontSize="sm" fontWeight="600" noOfLines={2}>
                      {clip.title || clip.file_name}
                    </Text>
                  </Box>
                  {actions && <HStack px={3} py={2} flexWrap="wrap" gap={2}>{actions(clip)}</HStack>}
                </Box>
              );
            })}
          </Flex>
        </Box>
      ))}
    </Box>
  );
};

export default ClipList;
