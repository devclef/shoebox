import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import { Box, Button, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';

export type BoxCardSize = 'md' | 'sm';

export interface BoxCardProps {
  name: string;
  detail: string;
  /** When set, the card is a real link to this path. */
  to?: string;
  size?: BoxCardSize;
  /** A control (such as a menu button) on the card's top right, outside the link. */
  menu?: ReactNode;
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
export function BoxCard({ name, detail, to, size = 'md', menu }: BoxCardProps) {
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
          pr={menu ? '40px' : undefined}
        >
          {name}
        </Text>
        <Text fontSize="13px" color="text.muted">
          {detail}
        </Text>
      </Box>
    </>
  );

  const card = to ? (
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
  ) : (
    <Box data-size={size} borderRadius="8px">
      {content}
    </Box>
  );

  if (!menu) return card;
  // The menu sits beside the link, never inside it, so both stay real controls.
  return (
    <Box position="relative">
      {card}
      <Box data-part="menu" position="absolute" top={s.lidHeight} right="4px">
        {menu}
      </Box>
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
