import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Input, List, ListItem, Text } from '@chakra-ui/react';
import type { Shoebox } from '../../api/client';

interface BoxPickerProps {
  boxes: Shoebox[];
  onPick: (box: Shoebox) => void;
  /** Create a Box with this name; the caller adds the clip to it. */
  onCreate: (name: string) => void;
  onClose: () => void;
}

export function BoxPicker({ boxes, onPick, onCreate, onClose }: BoxPickerProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const name = query.trim();
  const matches = useMemo(
    () => boxes.filter((b) => b.name.toLowerCase().includes(name.toLowerCase())),
    [boxes, name],
  );
  const exact = boxes.some((b) => b.name.toLowerCase() === name.toLowerCase());
  const canCreate = name !== '' && !exact;
  const count = matches.length + (canCreate ? 1 : 0);

  const choose = (index: number) => {
    if (index < matches.length) onPick(matches[index]);
    else if (canCreate) onCreate(name);
  };

  return (
    <Box role="group" aria-label="Pick a Box">
      <Input
        ref={inputRef}
        role="combobox"
        aria-label="Search Boxes"
        aria-expanded
        aria-controls="box-picker-list"
        aria-activedescendant={count > 0 ? `box-picker-option-${active}` : undefined}
        placeholder="Search or create a Box"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, Math.max(count - 1, 0)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && count > 0) {
            e.preventDefault();
            choose(active);
          }
        }}
      />
      <List id="box-picker-list" role="listbox" aria-label="Boxes" mt={2}>
        {matches.map((b, i) => (
          <ListItem
            key={b.id}
            id={`box-picker-option-${i}`}
            role="option"
            aria-selected={i === active}
          >
            <Button
              variant={i === active ? 'solid' : 'ghost'}
              justifyContent="flex-start"
              w="full"
              tabIndex={-1}
              onClick={() => onPick(b)}
            >
              {b.name}
            </Button>
          </ListItem>
        ))}
        {canCreate && (
          <ListItem
            id={`box-picker-option-${matches.length}`}
            role="option"
            aria-selected={active === matches.length}
          >
            <Button
              variant={active === matches.length ? 'solid' : 'ghost'}
              justifyContent="flex-start"
              w="full"
              tabIndex={-1}
              onClick={() => onCreate(name)}
            >
              Create “{name}”
            </Button>
          </ListItem>
        )}
      </List>
      {count === 0 && <Text mt={2}>No Boxes yet. Type a name to create one.</Text>}
    </Box>
  );
}
