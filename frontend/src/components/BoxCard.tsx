import { forwardRef } from 'react';
import { Box, Button, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';

export type BoxCardSize = 'md' | 'sm';

export interface BoxCardProps {
  name: string;
  detail: string;
  /** When set, the card is a real link to this path. */
  to?: string;
  size?: BoxCardSize;
}

const SIZES: Record<BoxCardSize, { lidHeight: string; lidOut: string; nameSize: string }> = {
  md: { lidHeight: '16px', lidOut: '-4px', nameSize: '30px' },
  sm: { lidHeight: '12px', lidOut: '-3px', nameSize: '27px' },
};

const focusRing = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
};

/** A shoebox drawn as a lid over a body, with the box name and a detail line. */
export function BoxCard({ name, detail, to, size = 'md' }: BoxCardProps) {
  const s = SIZES[size];
  const content = (
    <>
      <Box
        data-part="lid"
        h={s.lidHeight}
        mx={s.lidOut}
        bg="box.lid"
        borderRadius="6px 6px 0 0"
      />
      <Box data-part="body" bg="bg.raised" borderRadius="0 0 8px 8px" px="16px" py="18px" minH="86px">
        <Text
          data-part="name"
          fontFamily="note"
          fontSize={s.nameSize}
          fontWeight={600}
          lineHeight="1.1"
          color="text.primary"
          noOfLines={1}
        >
          {name}
        </Text>
        <Text fontSize="13px" color="text.muted">
          {detail}
        </Text>
      </Box>
    </>
  );

  if (to) {
    return (
      <Box
        as={RouterLink}
        to={to}
        display="block"
        data-size={size}
        borderRadius="8px"
        _hover={{ textDecoration: 'none' }}
        _focusVisible={focusRing}
      >
        {content}
      </Box>
    );
  }
  return (
    <Box data-size={size} borderRadius="8px">
      {content}
    </Box>
  );
}

export interface NewBoxCardProps {
  onClick: () => void;
  label?: string;
}

/** The dashed "+ New box" card. It is a real button. */
export const NewBoxCard = forwardRef<HTMLButtonElement, NewBoxCardProps>(function NewBoxCard(
  { onClick, label = '+ New box' },
  ref,
) {
  return (
    <Button
      ref={ref}
      type="button"
      variant="unstyled"
      onClick={onClick}
      display="flex"
      alignItems="center"
      justifyContent="center"
      w="100%"
      h="auto"
      minH="44px"
      border="2px dashed"
      borderColor="border.control"
      borderRadius="8px"
      color="text.secondary"
      fontWeight={500}
      _hover={{ color: 'text.primary', borderColor: 'text.muted' }}
      _focusVisible={focusRing}
    >
      {label}
    </Button>
  );
});

export default BoxCard;
