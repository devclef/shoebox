import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  Heading,
  IconButton,
  Input,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Portal,
  Spinner,
  Text,
  useToast,
} from '@chakra-ui/react';
import axios from 'axios';
import { FaEllipsisH } from 'react-icons/fa';
import { shoeboxApi, Shoebox } from '../api/client';
import { BoxCard, NewBoxCard } from '../components/BoxCard';
import { formatBoxCounts } from '../review/format';
import { renameBox } from './renameBox';

function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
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
    if (err.message) return err.message;
  }
  return 'Something went wrong. Please try again.';
}

const focusRing = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
};

const BoxesPage: React.FC = () => {
  const toast = useToast();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const newBoxRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  const [boxes, setBoxes] = useState<Shoebox[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [boxToRename, setBoxToRename] = useState<Shoebox | null>(null);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [boxToDelete, setBoxToDelete] = useState<Shoebox | null>(null);
  const [deleting, setDeleting] = useState(false);

  const failed = useCallback(
    (title: string, err: unknown) =>
      toast({ title, description: errorMessage(err), status: 'error', duration: 4000, isClosable: true }),
    [toast],
  );
  const done = (title: string) => toast({ title, status: 'success', duration: 2000, isClosable: true });

  const load = useCallback(async () => {
    try {
      setBoxes(await shoeboxApi.getShoeboxes());
    } catch (err) {
      failed('Could not load Boxes', err);
    } finally {
      setLoading(false);
    }
  }, [failed]);

  useEffect(() => {
    void load();
  }, [load]);

  // When the new box form closes, the "+ New box" button comes back: focus it.
  useEffect(() => {
    if (!adding && returnFocus.current) {
      returnFocus.current = false;
      newBoxRef.current?.focus();
    }
  }, [adding]);

  const closeAdd = () => {
    returnFocus.current = true;
    setAdding(false);
    setNewName('');
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      await shoeboxApi.createShoebox(name);
      closeAdd();
      await load();
      done('Box created');
    } catch (err) {
      failed('Could not create Box', err);
    } finally {
      setCreating(false);
    }
  };

  const startRename = (box: Shoebox) => {
    setBoxToRename(box);
    setEditName(box.name);
  };

  const closeRename = () => {
    if (saving) return;
    setBoxToRename(null);
    setEditName('');
  };

  const handleSaveRename = async (e: FormEvent) => {
    e.preventDefault();
    const name = editName.trim();
    if (!boxToRename || !name || saving) return;
    setSaving(true);
    try {
      await renameBox(boxToRename, name);
      setBoxToRename(null);
      setEditName('');
      await load();
      done('Box renamed');
    } catch (err) {
      failed('Could not rename Box', err);
    } finally {
      setSaving(false);
    }
  };

  const closeDelete = () => {
    if (deleting) return;
    setBoxToDelete(null);
  };

  const handleDelete = async () => {
    if (!boxToDelete) return;
    setDeleting(true);
    try {
      await shoeboxApi.deleteShoebox(boxToDelete.id);
      setBoxToDelete(null);
      await load();
      done('Box deleted');
    } catch (err) {
      failed('Could not delete Box', err);
    } finally {
      setDeleting(false);
    }
  };

  const boxMenu = (box: Shoebox) => (
    <Menu isLazy placement="bottom-end">
      <MenuButton
        as={IconButton}
        aria-label={`More for ${box.name}`}
        icon={<FaEllipsisH aria-hidden="true" />}
        variant="ghost"
        minW="44px"
        minH="44px"
        color="text.secondary"
        _hover={{ bg: 'bg.canvas', color: 'text.primary' }}
        _focusVisible={focusRing}
      />
      {/* Portal keeps the closed menu's hidden positioner out of the page's layout width. */}
      <Portal>
        <MenuList bg="bg.surface" borderColor="border.subtle" minW="160px">
          <MenuItem minH="44px" bg="bg.surface" color="text.primary" onClick={() => startRename(box)}>
            Rename
          </MenuItem>
          <MenuItem minH="44px" bg="bg.surface" color="discard.fg" onClick={() => setBoxToDelete(box)}>
            Delete
          </MenuItem>
        </MenuList>
      </Portal>
    </Menu>
  );

  return (
    <Box>
      <Heading as="h1" size="xl" mb={6} color="text.primary">
        Boxes
      </Heading>

      {loading ? (
        <Flex justify="center" align="center" h="200px">
          <Spinner size="xl" color="text.muted" />
        </Flex>
      ) : (
        <Grid
          as="ul"
          data-part="boxes"
          listStyleType="none"
          m={0}
          p={0}
          gap="16px"
          templateColumns={{ base: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }}
        >
          {boxes.map((box) => (
            <Box as="li" key={box.id}>
              <BoxCard
                name={box.name}
                detail={formatBoxCounts(box.clip_count, box.best_count)}
                to={`/boxes/${box.id}`}
                menu={boxMenu(box)}
              />
            </Box>
          ))}
          <Box as="li" display="flex">
            {adding ? (
              <Box
                as="form"
                onSubmit={handleCreate}
                w="100%"
                p="16px"
                borderWidth="2px"
                borderStyle="dashed"
                borderColor="border.control"
                borderRadius="8px"
              >
                <FormControl>
                  <FormLabel htmlFor="boxes-new-box-name" fontSize="14px" color="text.secondary">
                    Box name
                  </FormLabel>
                  <Input
                    id="boxes-new-box-name"
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') closeAdd();
                    }}
                    isDisabled={creating}
                    minH="44px"
                    bg="bg.raised"
                    color="text.primary"
                    borderColor="border.control"
                  />
                </FormControl>
                <Flex mt="12px" gap="8px" wrap="wrap">
                  <Button type="submit" variant="primary" isDisabled={!newName.trim()} isLoading={creating}>
                    Create box
                  </Button>
                  <Button type="button" variant="outline" onClick={closeAdd} isDisabled={creating}>
                    Cancel
                  </Button>
                </Flex>
              </Box>
            ) : (
              <NewBoxCard ref={newBoxRef} onClick={() => setAdding(true)} />
            )}
          </Box>
        </Grid>
      )}

      {!loading && boxes.length === 0 && (
        <Text mt="16px" color="text.muted">
          No Boxes yet
        </Text>
      )}

      <Modal isOpen={boxToRename !== null} onClose={closeRename}>
        <ModalOverlay />
        <ModalContent as="form" onSubmit={handleSaveRename} bg="bg.surface" color="text.primary">
          <ModalHeader>Rename Box</ModalHeader>
          <ModalBody>
            <FormControl>
              <FormLabel htmlFor="boxes-rename-name" fontSize="14px" color="text.secondary">
                Box name
              </FormLabel>
              <Input
                id="boxes-rename-name"
                autoFocus
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                isDisabled={saving}
                minH="44px"
                bg="bg.raised"
                color="text.primary"
                borderColor="border.control"
              />
            </FormControl>
          </ModalBody>
          <ModalFooter gap="8px">
            <Button type="button" variant="outline" onClick={closeRename} isDisabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={saving} isDisabled={!editName.trim()}>
              Save
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <AlertDialog isOpen={boxToDelete !== null} leastDestructiveRef={cancelRef} onClose={closeDelete}>
        <AlertDialogOverlay>
          <AlertDialogContent bg="bg.surface" color="text.primary">
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              Delete Box
            </AlertDialogHeader>

            <AlertDialogBody>
              Delete &quot;{boxToDelete?.name}&quot;? Clips and files stay in Shoebox. Only the
              Box is removed.
            </AlertDialogBody>

            <AlertDialogFooter gap="8px">
              <Button ref={cancelRef} variant="outline" onClick={closeDelete} isDisabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="outline"
                color="discard.fg"
                borderColor="discard.fg"
                onClick={() => void handleDelete()}
                isLoading={deleting}
              >
                Delete
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
};

export default BoxesPage;
