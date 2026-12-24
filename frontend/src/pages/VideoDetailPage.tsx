import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Flex,
  Heading,
  Text,
  Button,
  VStack,
  HStack,
  useToast,
  Spinner,
  useDisclosure,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Code,
} from '@chakra-ui/react';
import { FaEdit, FaSave, FaTrash, FaArrowLeft, FaBug, FaStar, FaRegStar } from 'react-icons/fa';
import { videoApi, VideoWithMetadata, UpdateVideoDto } from '../api/client';
import VideoForm from '../components/VideoForm';
import { BEST_LABEL, BEST_PRESSED_LABEL } from '../components/watch/ControlColumn';
import { clipDayLabel } from '../review/format';

/** Panels on the clip page: surface, subtle border, 12px corners. */
const panel = { bg: 'bg.surface', borderWidth: '1px', borderColor: 'border.subtle', borderRadius: '12px' };

/** A 20px section heading, as on the watch page's controls. */
const SectionHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Heading as="h2" fontSize="20px" fontWeight="700" mb={3}>
    {children}
  </Heading>
);

interface SelectOption {
  value: string;
  label: string;
}

const VideoDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: isDebugOpen, onOpen: onDebugOpen, onClose: onDebugClose } = useDisclosure();

  const [video, setVideo] = useState<VideoWithMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savingBest, setSavingBest] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [rawDatabaseValues, setRawDatabaseValues] = useState<string>('');

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [event, setEvent] = useState('');
  const [selectedTags, setSelectedTags] = useState<SelectOption[]>([]);
  const [selectedShoeboxes, setSelectedShoeboxes] = useState<SelectOption[]>([]);

  // Load video data
  useEffect(() => {
    const fetchVideo = async () => {
      if (!id) return;

      setLoading(true);
      try {
        const videoData = await videoApi.getVideo(id);
        setVideo(videoData);

        // Initialize form state
        setTitle(videoData.title || '');
        setDescription(videoData.description || '');
        setLocation(videoData.location || '');
        setEvent(videoData.event || '');
        setSelectedTags(videoData.tags.map(tag => ({ value: tag, label: tag })));
        setSelectedShoeboxes(videoData.shoeboxes.map(shoebox => ({ value: shoebox, label: shoebox })));
      } catch (error) {
        console.error('Error fetching video:', error);
        toast({
          title: 'Error fetching video',
          status: 'error',
          duration: 3000,
          isClosable: true,
        });
        navigate('/');
      } finally {
        setLoading(false);
      }
    };

    fetchVideo();
  }, [id, navigate, toast]);


  // Handle save
  const handleSave = async () => {
    if (!id || !video) return;

    setSaving(true);
    try {
      const updateData: UpdateVideoDto = {
        title: title || undefined,
        description: description || undefined,
        location: location || undefined,
        event: event || undefined,
        tags: selectedTags.map(tag => tag.value),
        shoeboxes: selectedShoeboxes.map(shoebox => shoebox.value),
      };

      const updatedVideo = await videoApi.updateVideo(id, updateData);
      setVideo(updatedVideo);
      setIsEditing(false);

      toast({
        title: 'Video updated',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });

      // Navigate back to the video detail page to ensure proper rendering
      navigate(`/videos/${id}`);
    } catch (error) {
      console.error('Error updating video:', error);
      toast({
        title: 'Error updating video',
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setSaving(false);
    }
  };

  // Handle delete
  const handleDelete = async () => {
    if (!id) return;

    setDeleting(true);
    try {
      await videoApi.deleteVideo(id);
      toast({
        title: 'Video deleted',
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
      navigate('/');
    } catch (error) {
      console.error('Error deleting video:', error);
      toast({
        title: 'Error deleting video',
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
      setDeleting(false);
    }
  };

  // Mark or unmark the clip as one of the best
  const toggleBest = async () => {
    if (!video) return;
    const next = !video.is_best;
    setSavingBest(true);
    try {
      await videoApi.setBest(video.id, next);
      setVideo({ ...video, is_best: next });
    } catch (error) {
      console.error('Error saving Best:', error);
      toast({ title: 'Error saving Best', status: 'error', duration: 3000, isClosable: true });
    } finally {
      setSavingBest(false);
    }
  };

  // Toggle edit mode
  const toggleEditMode = () => {
    if (isEditing) {
      // Reset form state when canceling edit
      if (video) {
        setTitle(video.title || '');
        setDescription(video.description || '');
        setLocation(video.location || '');
        setEvent(video.event || '');
        setSelectedTags(video.tags.map(tag => ({ value: tag, label: tag })));
        setSelectedShoeboxes(video.shoeboxes.map(shoebox => ({ value: shoebox, label: shoebox })));
      }
    }
    setIsEditing(!isEditing);
  };

  // Handle showing debug information
  const handleShowDebug = async () => {
    if (!id) return;

    try {
      // Fetch the latest data from the server
      const videoData = await videoApi.getVideo(id);
      setRawDatabaseValues(JSON.stringify(videoData, null, 2));
      onDebugOpen();
    } catch (error) {
      console.error('Error fetching video data:', error);
      toast({
        title: 'Error fetching video data',
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
    }
  };



  if (loading) {
    return (
      <Flex justify="center" align="center" h="400px">
        <Spinner size="xl" />
      </Flex>
    );
  }

  if (!video) {
    return (
      <Box textAlign="center" py={10}>
        <Heading>Video not found</Heading>
        <Button mt={4} minH="44px" variant="outline" leftIcon={<FaArrowLeft />} onClick={() => navigate('/')}>
          Back to Videos
        </Button>
      </Box>
    );
  }

  return (
    <Box maxW="1180px" mx="auto" w="full">
      <Flex mb={6} justify="space-between" align="center" wrap="wrap" gap={3}>
        <Button minH="44px" variant="outline" leftIcon={<FaArrowLeft />} onClick={() => navigate('/')}>
          Back to Videos
        </Button>
        <HStack>
          <Button
            leftIcon={isEditing ? <FaSave /> : <FaEdit />}
            variant="primary"
            minH="44px"
            onClick={isEditing ? handleSave : toggleEditMode}
            isLoading={saving}
          >
            {isEditing ? 'Save' : 'Edit'}
          </Button>
          {isEditing && (
            <Button variant="outline" minH="44px" onClick={toggleEditMode}>
              Cancel
            </Button>
          )}
          <Button
            leftIcon={<FaTrash />}
            variant="outline"
            colorScheme="red"
            minH="44px"
            onClick={onOpen}
          >
            Delete
          </Button>
        </HStack>
      </Flex>

      <Heading as="h1" fontSize="34px" fontWeight="700" mb={6} wordBreak="break-word">
        {video.title || video.file_name}
      </Heading>

      <Flex direction={{ base: 'column', lg: 'row' }} gap={8} align={{ lg: 'flex-start' }}>
        <Box flex="2" minW={0}>
          <Box {...panel} overflow="hidden">
            <video
              src={`/api/videos/${video.id}/stream`}
              controls
              width="100%"
              style={{ aspectRatio: '16/9', objectFit: 'contain', display: 'block' }}
            />
          </Box>

          <Box mt={4} color="text.muted" fontSize="sm">
            <Text wordBreak="break-all">File: {video.file_path}</Text>
            <Text>
              Size: {video.file_size ? `${(video.file_size / (1024 * 1024)).toFixed(2)} MB` : 'Unknown'}
            </Text>
            <Text>Created: {clipDayLabel(video)}</Text>
            <Button
              leftIcon={<FaBug />}
              size="sm"
              minH="44px"
              mt={2}
              variant="outline"
              onClick={handleShowDebug}
            >
              Debug
            </Button>
          </Box>
        </Box>

        <VStack align="stretch" flex="1" minW={{ lg: '320px' }} spacing="24px" p={5} {...panel}>
          <Button
            aria-pressed={!!video.is_best}
            isDisabled={savingBest}
            variant="unstyled"
            display="flex"
            alignItems="center"
            w="full"
            minH="56px"
            h="auto"
            px={4}
            borderRadius="10px"
            border="2px solid"
            borderColor={video.is_best ? 'best.fg' : 'border.control'}
            bg={video.is_best ? 'best.bg' : 'transparent'}
            color="text.primary"
            _hover={{ bg: video.is_best ? 'best.bg' : 'bg.raised' }}
            onClick={toggleBest}
          >
            <Box as="span" color="best.fg" fontSize="20px" mr={3} display="inline-flex">
              {video.is_best ? <FaStar aria-hidden /> : <FaRegStar aria-hidden />}
            </Box>
            <Text as="span" flex="1" textAlign="left" fontSize="17px" fontWeight="700">
              {video.is_best ? BEST_PRESSED_LABEL : BEST_LABEL}
            </Text>
          </Button>
          {isEditing ? (
            <VideoForm
              video={video}
              formData={{
                title,
                description,
                location: location,
                event,
                selectedTags,
                selectedShoeboxes
              }}
              onChange={(formData) => {
                if (formData.title !== undefined) setTitle(formData.title);
                if (formData.description !== undefined) setDescription(formData.description);
                if (formData.location !== undefined) setLocation(formData.location);
                if (formData.event !== undefined) setEvent(formData.event);
                if (formData.tags !== undefined) {
                  setSelectedTags(formData.tags.map(tag => ({ value: tag, label: tag })));
                }
                if (formData.shoeboxes !== undefined) {
                  setSelectedShoeboxes(formData.shoeboxes.map(shoebox => ({ value: shoebox, label: shoebox })));
                }
              }}
            />
          ) : (
            <>
              <Box as="section" aria-label="Boxes">
                <SectionHeading>Boxes</SectionHeading>
                <VStack align="stretch" spacing="8px">
                  {video.shoeboxes.length > 0 ? (
                    video.shoeboxes.map((shoebox) => (
                      <Text
                        key={shoebox}
                        px={3}
                        py={2}
                        borderRadius="8px"
                        border="2px solid"
                        borderColor="action.bg"
                        bg="action.bg"
                        color="action.fg"
                        fontFamily="note"
                        fontSize="22px"
                        fontWeight="600"
                      >
                        {shoebox}
                      </Text>
                    ))
                  ) : (
                    <Text color="text.muted">Not in a Box yet</Text>
                  )}
                </VStack>
              </Box>

              <Box as="section" aria-label="Note">
                <SectionHeading>Note</SectionHeading>
                {video.description ? (
                  <Text fontFamily="note" fontSize="22px" whiteSpace="pre-wrap">
                    {video.description}
                  </Text>
                ) : (
                  <Text color="text.muted">No note</Text>
                )}
              </Box>

              <Box>
                <SectionHeading>Location</SectionHeading>
                <Text color={video.location ? undefined : 'text.muted'}>{video.location || 'No location'}</Text>
              </Box>

              <Box>
                <SectionHeading>Event</SectionHeading>
                <Text color={video.event ? undefined : 'text.muted'}>{video.event || 'No event'}</Text>
              </Box>

              <Box>
                <SectionHeading>Tags</SectionHeading>
                <Flex wrap="wrap" gap={2}>
                  {video.tags.length > 0 ? (
                    video.tags.map((tag) => (
                      <Text
                        key={tag}
                        as="span"
                        px={3}
                        py={1}
                        fontSize="14px"
                        borderRadius="full"
                        border="1px solid"
                        borderColor="border.control"
                      >
                        {tag}
                      </Text>
                    ))
                  ) : (
                    <Text color="text.muted">No tags</Text>
                  )}
                </Flex>
              </Box>
            </>
          )}
        </VStack>
      </Flex>

      {/* Delete confirmation modal */}
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent {...panel}>
          <ModalHeader>Delete Video</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            Are you sure you want to delete this video? This action cannot be undone.
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" minH="44px" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button
              colorScheme="red"
              minH="44px"
              onClick={handleDelete}
              isLoading={deleting}
            >
              Delete
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Debug Modal */}
      <Modal isOpen={isDebugOpen} onClose={() => {
        setRawDatabaseValues('');
        onDebugClose();
      }} size="xl">
        <ModalOverlay />
        <ModalContent {...panel}>
          <ModalHeader>Raw Database Values</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Box overflowX="auto">
              <Code display="block" whiteSpace="pre" p={4} borderRadius="8px" bg="bg.raised" color="text.primary">
                {rawDatabaseValues}
              </Code>
            </Box>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" minH="44px" mr={3} onClick={() => {
              setRawDatabaseValues('');
              onDebugClose();
            }}>
              Close
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
};

export default VideoDetailPage;
