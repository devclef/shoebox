import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Box, Button, Flex, FormControl, FormLabel, Grid, Input, Text } from '@chakra-ui/react';
import axios from 'axios';
import { shoeboxApi } from '../../api/client';
import type { Shoebox } from '../../api/client';
import { BoxCard, NewBoxCard } from '../BoxCard';
import { formatBoxCounts } from '../../review/format';

interface HomeBoxesProps {
  boxes: Shoebox[];
  /** Called with the new box once the server made it. */
  onCreated: (box: Shoebox) => void;
}

const CREATE_FAILED = 'Could not create the box. Try again.';

/** The server's message for a name already used (409) or too long (400). */
function createErrorMessage(err: unknown): string {
  if (!axios.isAxiosError(err)) return CREATE_FAILED;
  const status = err.response?.status;
  if (status !== 409 && status !== 400) return CREATE_FAILED;
  const data: unknown = err.response?.data;
  if (data && typeof data === 'object') {
    const obj = data as { error?: unknown; message?: unknown };
    if (obj.error && typeof obj.error === 'object') {
      const inner = (obj.error as { message?: unknown }).message;
      if (typeof inner === 'string' && inner) return inner;
    }
    if (typeof obj.error === 'string' && obj.error) return obj.error;
    if (typeof obj.message === 'string' && obj.message) return obj.message;
  }
  return CREATE_FAILED;
}

/** The box cards and the dashed "+ New box" card, which asks for a name. */
export default function HomeBoxes({ boxes, onCreated }: HomeBoxesProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newBoxRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // When the form closes, the "+ New box" button comes back: focus it.
  useEffect(() => {
    if (!adding && returnFocus.current) {
      returnFocus.current = false;
      newBoxRef.current?.focus();
    }
  }, [adding]);

  const close = () => {
    returnFocus.current = true;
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
    } catch (err) {
      setError(createErrorMessage(err));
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
          <NewBoxCard ref={newBoxRef} onClick={() => setAdding(true)} />
        )}
      </Box>
    </Grid>
  );
}
