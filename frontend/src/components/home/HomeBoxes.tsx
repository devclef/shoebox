import { useState } from 'react';
import type { FormEvent } from 'react';
import { Box, Button, Flex, FormControl, FormLabel, Grid, Input, Text } from '@chakra-ui/react';
import { shoeboxApi } from '../../api/client';
import type { Shoebox } from '../../api/client';
import { BoxCard, NewBoxCard } from '../BoxCard';
import { formatBoxCounts } from '../../review/format';

interface HomeBoxesProps {
  boxes: Shoebox[];
  /** Called with the new box once the server made it. */
  onCreated: (box: Shoebox) => void;
}

/** The box cards and the dashed "+ New box" card, which asks for a name. */
export default function HomeBoxes({ boxes, onCreated }: HomeBoxesProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setAdding(false);
    setName('');
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setError(null);
    try {
      const box = await shoeboxApi.createShoebox(trimmed);
      // The server's reply to a create has no counts, and a new box is empty.
      onCreated({ ...box, clip_count: 0, best_count: 0, total_duration_ms: 0, newest_day: null });
      close();
    } catch {
      setError('Could not create the box. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Grid
      as="ul"
      data-part="boxes"
      listStyleType="none"
      m={0}
      p={0}
      gap="16px"
      templateColumns={{ base: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }}
    >
      {boxes.map((b) => (
        <Box as="li" key={b.id}>
          <BoxCard name={b.name} detail={formatBoxCounts(b.clip_count, b.best_count)} to={`/boxes/${b.id}`} />
        </Box>
      ))}
      <Box as="li" display="flex">
        {adding ? (
          <Box
            as="form"
            onSubmit={submit}
            w="100%"
            p="16px"
            borderWidth="2px"
            borderStyle="dashed"
            borderColor="border.control"
            borderRadius="8px"
          >
            <FormControl>
              <FormLabel htmlFor="home-new-box-name" fontSize="14px" color="text.secondary">
                Box name
              </FormLabel>
              <Input
                id="home-new-box-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') close();
                }}
                minH="44px"
                bg="bg.raised"
                color="text.primary"
                borderColor="border.control"
              />
            </FormControl>
            {error && (
              <Text role="alert" mt="8px" fontSize="14px" color="discard.fg">
                {error}
              </Text>
            )}
            <Flex mt="12px" gap="8px" wrap="wrap">
              <Button type="submit" variant="primary" isDisabled={!name.trim()} isLoading={saving}>
                Create box
              </Button>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
            </Flex>
          </Box>
        ) : (
          <NewBoxCard onClick={() => setAdding(true)} />
        )}
      </Box>
    </Grid>
  );
}
