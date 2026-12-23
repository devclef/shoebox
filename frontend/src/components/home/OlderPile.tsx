import { useState } from 'react';
import { Box, Button, Flex, Heading, Text } from '@chakra-ui/react';
import type { DaysResponse } from '../../api/client';
import DayRow from './DayRow';
import { olderPileSummary } from './homeHelpers';

interface OlderPileProps {
  older: DaysResponse['older'];
}

/** The older pile: a summary and a "Pick a day" button that opens the list. */
export default function OlderPile({ older }: OlderPileProps) {
  const [open, setOpen] = useState(false);
  const summary = olderPileSummary(older);
  if (summary === null) return null;

  const days = [...older.days].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <Box as="section" aria-labelledby="older-pile-title" borderTopWidth="1px" borderColor="border.subtle" pt="28px">
      <Flex align="center" justify="space-between" gap="16px" wrap="wrap">
        <Box minW={0}>
          <Heading id="older-pile-title" as="h2" fontSize="22px" fontWeight={700} color="text.primary">
            The older pile
          </Heading>
          <Text mt="4px" fontSize="15px" color="text.muted">
            {summary}
          </Text>
        </Box>
        <Button
          variant="outline"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="older-pile"
        >
          Pick a day
        </Button>
      </Flex>
      {open && (
        <Box as="ul" id="older-pile" m={0} mt="16px" p={0}>
          {days.map((d) => (
            <DayRow key={d.date} day={d} />
          ))}
        </Box>
      )}
    </Box>
  );
}
