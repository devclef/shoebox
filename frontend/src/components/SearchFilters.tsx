import React, { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Heading,
  Select as ChakraSelect,
  Button,
  useDisclosure,
  Collapse,
  SimpleGrid,
  Checkbox,
  Input,
  Text
} from '@chakra-ui/react';
import { FaFilter, FaChevronDown, FaChevronUp } from 'react-icons/fa';
import ReactSelect from 'react-select';
import { tagApi, locationApi, TagUsage, LocationUsage, VideoSearchParams } from '../api/client';
import { tokenSelectStyles as selectStyles } from './VideoForm';
import { fieldProps, panelProps } from './adminStyles';

interface SearchFiltersProps {
  onFilterChange: (filters: Partial<VideoSearchParams>) => void;
  initialFilters?: Partial<VideoSearchParams>;
}

interface SelectOption {
  value: string;
  label: string;
  count?: number;
}

const SearchFilters: React.FC<SearchFiltersProps> = ({ onFilterChange, initialFilters }) => {
  const { isOpen, onToggle } = useDisclosure();
  const [tags, setTags] = useState<SelectOption[]>([]);
  const [locations, setLocations] = useState<SelectOption[]>([]);
  const [selectedTags, setSelectedTags] = useState<SelectOption[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<SelectOption | null>(null);
  const [isUnreviewed, setIsUnreviewed] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<string>('created_date');
  const [sortOrder, setSortOrder] = useState<string>('DESC');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [minDuration, setMinDuration] = useState<string>('');
  const [maxDuration, setMaxDuration] = useState<string>('');
  const [loading, setLoading] = useState(true);

  // Load tags and locations on component mount
  useEffect(() => {
    const fetchFilters = async () => {
      setLoading(true);
      try {
        // Fetch tags with usage count
        const tagsData = await tagApi.getTagUsage();
        const tagOptions = tagsData.map((tag: TagUsage) => ({
          value: tag.name,
          label: `${tag.name} (${tag.video_count})`,
          count: tag.video_count
        }));
        setTags(tagOptions);

        // Fetch locations with usage count
        const locationsData = await locationApi.getLocationUsage();
        const locationOptions = locationsData.map((location: LocationUsage) => ({
          value: location.name,
          label: `${location.name} (${location.video_count})`,
          count: location.video_count
        }));
        setLocations(locationOptions);
      } catch (error) {
        console.error('Error fetching filters:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchFilters();
  }, []);

  // Initialize filters from props
  useEffect(() => {
    if (initialFilters) {
      // Initialize date filters if provided
      if (initialFilters.start_date) {
        setStartDate(initialFilters.start_date);
      }
      if (initialFilters.end_date) {
        setEndDate(initialFilters.end_date);
      }

      // Initialize location filter if provided
      if (initialFilters.location && locations.length > 0) {
        const locationOption = locations.find(loc => loc.value === initialFilters.location);
        if (locationOption) {
          setSelectedLocation(locationOption);
        }
      }
    }
  }, [initialFilters, locations]);

  // Apply filters
  const applyFilters = () => {
    onFilterChange({
      tags: selectedTags.map(tag => tag.value),
      location: selectedLocation ? selectedLocation.value : undefined,
      unreviewed: isUnreviewed || undefined,
      sort_by: sortBy || undefined,
      sort_order: sortOrder || undefined,
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      min_duration: minDuration ? parseInt(minDuration, 10) : undefined,
      max_duration: maxDuration ? parseInt(maxDuration, 10) : undefined
    });
  };

  // Reset filters
  const resetFilters = () => {
    setSelectedTags([]);
    setSelectedLocation(null);
    setIsUnreviewed(false);
    setSortBy('created_date');
    setSortOrder('DESC');
    setStartDate('');
    setEndDate('');
    setMinDuration('');
    setMaxDuration('');
    onFilterChange({
      tags: undefined,
      location: undefined,
      unreviewed: undefined,
      sort_by: 'created_date',
      sort_order: 'DESC',
      start_date: undefined,
      end_date: undefined,
      min_duration: undefined,
      max_duration: undefined
    });
  };

  return (
    <Box mb={6} {...panelProps}>
      <Flex justify="space-between" align="center" onClick={onToggle} cursor="pointer">
        {/* The click bubbles up to the Flex, so the heading and the button both toggle. */}
        <Heading as="h2" size="md">
          <Box as="button" type="button" aria-expanded={isOpen} minH="44px" display="flex" alignItems="center" gap={2}>
            <FaFilter aria-hidden />
            Filters
          </Box>
        </Heading>
        <Box>
          {isOpen ? <FaChevronUp /> : <FaChevronDown />}
        </Box>
      </Flex>

      <Collapse in={isOpen} animateOpacity>
        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4} mt={4}>
          <Box>
            <Heading size="sm" mb={2}>Tags</Heading>
            <ReactSelect
              isMulti
              options={tags}
              value={selectedTags}
              onChange={(selected: any) => setSelectedTags(selected || [])}
              placeholder="Select tags..."
              isLoading={loading}
              styles={selectStyles}
            />
          </Box>
        </SimpleGrid>

        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mt={4}>
          <Box>
            <Heading size="sm" mb={2}>Location</Heading>
            <ReactSelect
              options={locations}
              value={selectedLocation}
              onChange={(selected: any) => setSelectedLocation(selected)}
              placeholder="Select location..."
              isLoading={loading}
              styles={selectStyles}
              isClearable
            />
          </Box>
        </SimpleGrid>

        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mt={4}>
          <Box>
            <Heading size="sm" mb={2}>Start Date</Heading>
            <Input
              {...fieldProps}
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              placeholder="Start date"
            />
            <Text fontSize="xs" color="text.muted" mt={1}>
              Filter videos created on or after this date
            </Text>
          </Box>

          <Box>
            <Heading size="sm" mb={2}>End Date</Heading>
            <Input
              {...fieldProps}
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              placeholder="End date"
            />
            <Text fontSize="xs" color="text.muted" mt={1}>
              Filter videos created on or before this date
            </Text>
          </Box>
        </SimpleGrid>

        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mt={4}>
          <Box>
            <Heading size="sm" mb={2}>Min Duration (seconds)</Heading>
            <Input
              {...fieldProps}
              type="number"
              value={minDuration}
              onChange={(e) => setMinDuration(e.target.value)}
              placeholder="Minimum duration"
              min="0"
            />
            <Text fontSize="xs" color="text.muted" mt={1}>
              Filter videos with duration greater than or equal to this value
            </Text>
          </Box>

          <Box>
            <Heading size="sm" mb={2}>Max Duration (seconds)</Heading>
            <Input
              {...fieldProps}
              type="number"
              value={maxDuration}
              onChange={(e) => setMaxDuration(e.target.value)}
              placeholder="Maximum duration"
              min="0"
            />
            <Text fontSize="xs" color="text.muted" mt={1}>
              Filter videos with duration less than or equal to this value
            </Text>
          </Box>
        </SimpleGrid>

        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mt={4}>
          <Box>
            <Heading size="sm" mb={2}>Sort By</Heading>
            <ChakraSelect
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              placeholder="Default (Created Date)"
              {...fieldProps}
            >
              <option value="created_date">Created Date</option>
              <option value="duration">Duration</option>
              <option value="title">Title</option>
              <option value="file_size">File Size</option>
            </ChakraSelect>
          </Box>

          <Box>
            <Heading size="sm" mb={2}>Sort Order</Heading>
            <ChakraSelect
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              {...fieldProps}
            >
              <option value="ASC">Ascending</option>
              <option value="DESC">Descending</option>
            </ChakraSelect>
          </Box>
        </SimpleGrid>

        <Box mt={4}>
          <Checkbox
            isChecked={isUnreviewed}
            onChange={(e) => setIsUnreviewed(e.target.checked)}
          >
            Show only unreviewed videos
          </Checkbox>
        </Box>

        <Flex mt={4} justify="flex-end" gap={2}>
          <Button variant="outline" onClick={resetFilters}>
            Reset
          </Button>
          <Button variant="outline" onClick={applyFilters}>
            Apply Filters
          </Button>
        </Flex>
      </Collapse>
    </Box>
  );
};

export default SearchFilters;
