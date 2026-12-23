import { Link as RouterLink } from 'react-router-dom';
import { Link } from '@chakra-ui/react';
import { shortClipLine } from './homeHelpers';

interface ShortClipLineProps {
  /** The short-clip limit from the settings, in seconds. */
  seconds: number;
}

/** The small line that says which short clips are hidden; links to /system. */
export default function ShortClipLine({ seconds }: ShortClipLineProps) {
  return (
    <Link
      as={RouterLink}
      to="/system"
      display="inline-flex"
      alignItems="center"
      minH="44px"
      fontSize="13px"
      color="text.muted"
      _hover={{ color: 'text.primary' }}
      _focusVisible={{
        outline: '3px solid var(--chakra-colors-focus-ring)',
        outlineOffset: '2px',
      }}
    >
      {shortClipLine(seconds)}
    </Link>
  );
}
