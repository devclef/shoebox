import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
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
  Heading,
  HStack,
  IconButton,
  Input,
  Link,
  Spinner,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import axios from 'axios';
import { FaEdit, FaPlus, FaTrash } from 'react-icons/fa';
import { shoeboxApi, Shoebox } from '../api/client';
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

const BoxesPage: React.FC = () => {
  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const [boxes, setBoxes] = useState<Shoebox[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [boxToDelete, setBoxToDelete] = useState<Shoebox | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await shoeboxApi.getShoeboxes();
      setBoxes(data);
    } catch (err) {
      toast({
        title: 'Could not load Boxes',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      await shoeboxApi.createShoebox(name);
      setNewName('');
      await load();
      toast({ title: 'Box created', status: 'success', duration: 2000, isClosable: true });
    } catch (err) {
      toast({
        title: 'Could not create Box',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setCreating(false);
    }
  };

  const startRename = (box: Shoebox) => {
    setEditingId(box.id);
    setEditName(box.name);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditName('');
  };

  const handleSaveRename = async (box: Shoebox) => {
    const name = editName.trim();
    if (!name) return;
    setSavingId(box.id);
    try {
      await renameBox(box, name);
      setEditingId(null);
      setEditName('');
      await load();
      toast({ title: 'Box renamed', status: 'success', duration: 2000, isClosable: true });
    } catch (err) {
      toast({
        title: 'Could not rename Box',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setSavingId(null);
    }
  };

  const openDeleteDialog = (box: Shoebox) => {
    setBoxToDelete(box);
    onOpen();
  };

  const closeDeleteDialog = () => {
    if (deleting) return;
    setBoxToDelete(null);
    onClose();
  };

  const handleDelete = async () => {
    if (!boxToDelete) return;
    setDeleting(true);
    try {
      await shoeboxApi.deleteShoebox(boxToDelete.id);
      setBoxToDelete(null);
      onClose();
      await load();
      toast({ title: 'Box deleted', status: 'success', duration: 2000, isClosable: true });
    } catch (err) {
      toast({
        title: 'Could not delete Box',
        description: errorMessage(err),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Box>
      <Heading size="xl" mb={6}>
        Boxes
      </Heading>

      <HStack mb={6} spacing={3} maxW="520px">
        <Input
          aria-label="New Box name"
          placeholder="New Box name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !creating) void handleCreate();
          }}
          isDisabled={creating}
        />
        <Button
          leftIcon={<FaPlus />}
          colorScheme="blue"
          onClick={() => void handleCreate()}
          isLoading={creating}
          isDisabled={creating || newName.trim() === ''}
          minW="44px"
        >
          Create
        </Button>
      </HStack>

      {loading ? (
        <Flex justify="center" align="center" h="200px">
          <Spinner size="xl" />
        </Flex>
      ) : (
        <Table variant="simple">
          <Thead>
            <Tr>
              <Th>Name</Th>
              <Th isNumeric>Clips</Th>
              <Th>Newest day</Th>
              <Th width="180px">Actions</Th>
            </Tr>
          </Thead>
          <Tbody>
            {boxes.length > 0 ? (
              boxes.map((box) => {
                const isEditing = editingId === box.id;
                const isSaving = savingId === box.id;
                return (
                  <Tr key={box.id}>
                    <Td>
                      {isEditing ? (
                        <HStack spacing={2}>
                          <Input
                            size="sm"
                            aria-label="Box name"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !isSaving) void handleSaveRename(box);
                              if (e.key === 'Escape') cancelRename();
                            }}
                            isDisabled={isSaving}
                            autoFocus
                          />
                          <Button
                            size="sm"
                            colorScheme="blue"
                            onClick={() => void handleSaveRename(box)}
                            isLoading={isSaving}
                            isDisabled={isSaving || editName.trim() === ''}
                          >
                            Save
                          </Button>
                          <Button size="sm" variant="ghost" onClick={cancelRename} isDisabled={isSaving}>
                            Cancel
                          </Button>
                        </HStack>
                      ) : (
                        <Link as={RouterLink} to={`/boxes/${box.id}`} fontWeight="medium">
                          {box.name}
                        </Link>
                      )}
                    </Td>
                    <Td isNumeric>{box.clip_count}</Td>
                    <Td>{box.newest_day ?? '—'}</Td>
                    <Td>
                      <HStack spacing={1}>
                        <IconButton
                          aria-label={`Rename ${box.name}`}
                          icon={<FaEdit />}
                          size="sm"
                          variant="ghost"
                          minW="44px"
                          minH="44px"
                          onClick={() => startRename(box)}
                          isDisabled={isEditing}
                        />
                        <IconButton
                          aria-label={`Delete ${box.name}`}
                          icon={<FaTrash />}
                          size="sm"
                          colorScheme="red"
                          variant="ghost"
                          minW="44px"
                          minH="44px"
                          onClick={() => openDeleteDialog(box)}
                        />
                      </HStack>
                    </Td>
                  </Tr>
                );
              })
            ) : (
              <Tr>
                <Td colSpan={4} textAlign="center">
                  No Boxes yet
                </Td>
              </Tr>
            )}
          </Tbody>
        </Table>
      )}

      <AlertDialog isOpen={isOpen} leastDestructiveRef={cancelRef} onClose={closeDeleteDialog}>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              Delete Box
            </AlertDialogHeader>

            <AlertDialogBody>
              Delete &quot;{boxToDelete?.name}&quot;? Clips and files stay in Shoebox. Only the
              Box is removed.
            </AlertDialogBody>

            <AlertDialogFooter>
              <Button ref={cancelRef} onClick={closeDeleteDialog} isDisabled={deleting}>
                Cancel
              </Button>
              <Button
                colorScheme="red"
                onClick={() => void handleDelete()}
                ml={3}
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
