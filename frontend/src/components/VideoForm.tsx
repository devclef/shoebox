import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  FormControl,
  FormLabel,
  Input,
  Stack,
  Textarea,
  useToast,
} from '@chakra-ui/react';
import CreatableSelect from 'react-select/creatable';
import { tagApi, locationApi, shoeboxApi, VideoWithMetadata, UpdateVideoDto } from '../api/client';
import { getSelectStyles } from '../styles/selectStyles';

/** Inputs: surface background, control border, 44px tall (issue #253). */
const fieldProps = { bg: 'bg.surface', borderColor: 'border.control', borderRadius: '8px', minH: '44px' };

/** A theme token as a CSS variable, for react-select's plain style objects. */
const token = (name: string) => `var(--chakra-colors-${name.replace('.', '-')})`;

const baseSelectStyles = getSelectStyles({
  bgColor: token('bg.surface'),
  borderColor: token('border.control'),
  textColor: token('text.primary'),
  placeholderColor: token('text.muted'),
  mutedIconColor: token('text.muted'),
  separatorColor: token('border.subtle'),
  optionFocusedBg: token('bg.raised'),
  optionDefaultBg: token('bg.surface'),
  multiValueBg: token('bg.raised'),
  multiValueLabelColor: token('text.primary'),
  multiValueRemoveColor: token('text.muted'),
  multiValueRemoveHoverBg: token('border.subtle'),
  borderRadius: '8px',
});

export const tokenSelectStyles: typeof baseSelectStyles = {
  ...baseSelectStyles,
  control: (base, state) => ({ ...baseSelectStyles.control!(base, state), minHeight: 44 }),
};

interface SelectOption {
  value: string;
  label: string;
}

interface VideoFormProps {
  video: VideoWithMetadata;
  onChange: (formData: Partial<UpdateVideoDto>) => void;
  formData: {
    title: string;
    description: string;
    location: string;
    event: string;
    selectedTags: SelectOption[];
    selectedShoeboxes: SelectOption[];
  };
  readOnly?: boolean;
}

const VideoForm: React.FC<VideoFormProps> = ({
  video: _video, // Renamed to _video to indicate it's intentionally unused
  onChange,
  formData,
  readOnly = false
}) => {
  const toast = useToast();

  // Options for select inputs
  const [tagOptions, setTagOptions] = useState<SelectOption[]>([]);
  const [locationOptions, setLocationOptions] = useState<SelectOption[]>([]);
  const [shoeboxOptions, setShoeboxOptions] = useState<SelectOption[]>([]);

  // Load tags, locations, and shoeboxes options
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        // Fetch tags
        const tags = await tagApi.getTags();
        setTagOptions(tags.map(tag => ({ value: tag.name, label: tag.name })));

        // Fetch locations
        const locations = await locationApi.getLocations();
        setLocationOptions(locations.map(location => ({ value: location, label: location })));

        // Fetch shoeboxes
        const shoeboxes = await shoeboxApi.getShoeboxes();
        setShoeboxOptions(shoeboxes.map(shoebox => ({ value: shoebox.name, label: shoebox.name })));
      } catch (error) {
        console.error('Error fetching options:', error);
      }
    };

    fetchOptions();
  }, []);

  const selectStyles = tokenSelectStyles;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <Stack spacing={4}>
      <FormControl>
        <FormLabel fontWeight="500">Title</FormLabel>
        {readOnly ? (
          <Input
            value={formData.title}
            isReadOnly={true}
            {...fieldProps}
          />
        ) : (
          <Input
            value={formData.title}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="Enter title"
            {...fieldProps}
          />
        )}
      </FormControl>

      <FormControl>
        <FormLabel>Note</FormLabel>
        {readOnly ? (
          <Textarea
            value={formData.description}
            isReadOnly={true}
            rows={4}
            {...fieldProps}
          />
        ) : (
          <Textarea
            value={formData.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Write a note"
            rows={4}
            {...fieldProps}
          />
        )}
      </FormControl>

      <FormControl>
        <FormLabel>Location</FormLabel>
        {readOnly ? (
          <Input
            value={formData.location}
            isReadOnly={true}
            {...fieldProps}
          />
        ) : (
          <CreatableSelect
            options={locationOptions}
            value={formData.location ? { value: formData.location, label: formData.location } : null}
            onChange={(selected: any) => onChange({
              location: selected ? selected.value : undefined
            })}
            placeholder="Select or create location..."
            styles={selectStyles}
            isClearable
            formatCreateLabel={(inputValue) => `Create location "${inputValue}"`}
            onCreateOption={async (inputValue) => {
              if (readOnly) return;

              // For locations, we don't need to create anything in the backend
              // Just update the form data and add to options
              onChange({ location: inputValue });

              // Add to options if not already present
              if (!locationOptions.some(option => option.value === inputValue)) {
                setLocationOptions([...locationOptions, { value: inputValue, label: inputValue }]);
              }

              toast({
                title: 'Location added',
                status: 'success',
                duration: 2000,
                isClosable: true,
              });
            }}
          />
        )}
      </FormControl>

      <FormControl>
        <FormLabel>Tags</FormLabel>
        <CreatableSelect
          isMulti
          options={tagOptions}
          value={formData.selectedTags}
          onChange={(selected: any) => onChange({
            tags: selected ? selected.map((tag: SelectOption) => tag.value) : []
          })}
          placeholder="Select or create tags..."
          styles={selectStyles}
          isClearable
          isDisabled={readOnly}
          formatCreateLabel={(inputValue) => `Create tag "${inputValue}"`}
          onCreateOption={async (inputValue) => {
            if (readOnly) return;

            try {
              const newTag = await tagApi.createTag(inputValue);
              const newOption = { value: newTag.name, label: newTag.name };
              setTagOptions([...tagOptions, newOption]);

              // Update the selected tags
              const updatedTags = [...formData.selectedTags, newOption];
              onChange({
                tags: updatedTags.map(tag => tag.value)
              });

              toast({
                title: 'Tag created',
                status: 'success',
                duration: 2000,
                isClosable: true,
              });
            } catch (error) {
              console.error('Error creating tag:', error);
              toast({
                title: 'Error creating tag',
                status: 'error',
                duration: 3000,
                isClosable: true,
              });
            }
          }}
        />
      </FormControl>

      <FormControl>
        <FormLabel>Boxes</FormLabel>
        <CreatableSelect
          isMulti
          options={shoeboxOptions}
          value={formData.selectedShoeboxes}
          onChange={(selected: any) => onChange({
            shoeboxes: selected ? selected.map((shoebox: SelectOption) => shoebox.value) : []
          })}
          placeholder="Select or create Boxes..."
          styles={selectStyles}
          isClearable
          isDisabled={readOnly}
          formatCreateLabel={(inputValue) => `Create Box "${inputValue}"`}
          onCreateOption={async (inputValue) => {
            if (readOnly) return;

            try {
              const newShoebox = await shoeboxApi.createShoebox(inputValue);
              const newOption = { value: newShoebox.name, label: newShoebox.name };
              setShoeboxOptions([...shoeboxOptions, newOption]);

              // Update the selected shoeboxes
              const updatedShoeboxes = [...formData.selectedShoeboxes, newOption];
              onChange({
                shoeboxes: updatedShoeboxes.map(shoebox => shoebox.value)
              });

              toast({
                title: 'Box created',
                status: 'success',
                duration: 2000,
                isClosable: true,
              });
            } catch (error) {
              console.error('Error creating shoebox:', error);
              toast({
                title: 'Error creating Box',
                status: 'error',
                duration: 3000,
                isClosable: true,
              });
            }
          }}
        />
      </FormControl>
      </Stack>
    </motion.div>
  );
};

export default VideoForm;
