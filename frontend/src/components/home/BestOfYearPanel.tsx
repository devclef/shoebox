import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Flex, Heading, Text } from '@chakra-ui/react';

interface BestOfYearPanelProps {
  year: number;
  /** How many clips are marked Best this year. */
  count: number;
}

/** The Best of <year> panel with a link to the year-end film. */
export default function BestOfYearPanel({ year, count }: BestOfYearPanelProps) {
  const clips = `${count} ${count === 1 ? 'clip' : 'clips'}`;
  return (
    <Flex
      data-part="best-of-year"
      align="center"
      justify="space-between"
      gap="16px"
      wrap="wrap"
      bg="best.bg"
      borderRadius="14px"
      p="24px"
    >
      <Flex align="flex-start" gap="12px" minW={0}>
        <Text as="span" aria-hidden="true" fontSize="22px" lineHeight="1" color="best.fg">
          ★
        </Text>
        <Box minW={0}>
          <Heading as="h2" fontSize="17px" fontWeight={700} color="text.primary">
            Best of {year}
          </Heading>
          <Text mt="4px" fontSize="15px" color="text.secondary">
            {clips} marked best so far, from every box. This is the year-end film.
          </Text>
        </Box>
      </Flex>
      <Button as={RouterLink} to={`/best/${year}`} variant="outline" aria-label={`Open Best of ${year}`}>
        Open
      </Button>
    </Flex>
  );
}
