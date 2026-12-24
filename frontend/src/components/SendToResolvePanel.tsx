import { useEffect, useState } from 'react';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  HStack,
  IconButton,
  Input,
  Text,
  VStack,
} from '@chakra-ui/react';
import axios from 'axios';
import { FaCheck, FaCopy, FaFileExport } from 'react-icons/fa';
import { ExportFilter, ExportResponse, exportApi } from '../api/client';

export interface SendToResolvePanelProps {
  /** The filter sent with the request; it matches the clips the page shows. */
  filter: ExportFilter;
  /** The Box name, or the page title such as 'Best of 2026'. */
  boxName: string;
  /** The filter label such as 'Fake Camp Week'; null when nothing is filtered. */
  filterLabel?: string | null;
  /** Clips that match the filter, ignoring Best only. */
  clipCount: number;
  /** Best clips that match the filter. */
  bestClipCount: number;
  /** The page's Best only state. The checkbox starts at it and follows it. */
  bestOnly?: boolean;
  /** Hide the Best only row, for a page that is always Best only. */
  hideBestOnly?: boolean;
  hasOriginals: boolean;
}

/** 'Sample Lake Trip Fake Camp Week': the folder name before the user types. */
export function defaultFolderName(boxName: string, filterLabel?: string | null): string {
  return [boxName, filterLabel].filter((part) => part && part.trim()).join(' ');
}

function clipWord(count: number): string {
  return count === 1 ? '1 clip' : `${count} clips`;
}

function serverErrorText(data: unknown): string | null {
  if (typeof data === 'string' && data.trim()) return data;
  if (!data || typeof data !== 'object') return null;

  const obj = data as { error?: unknown; message?: unknown };
  if (typeof obj.error === 'string' && obj.error) return obj.error;
  if (obj.error && typeof obj.error === 'object') {
    const inner = (obj.error as { message?: unknown }).message;
    if (typeof inner === 'string' && inner) return inner;
  }
  if (typeof obj.message === 'string' && obj.message) return obj.message;
  return null;
}

function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const serverText = serverErrorText(err.response?.data);
    if (serverText) return serverText;
    if (err.message) return err.message;
  }

  if (err && typeof err === 'object') {
    const response = (err as { response?: { data?: unknown } }).response;
    const serverText = serverErrorText(response?.data);
    if (serverText) return serverText;
  }

  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Please try again.';
}

const ROW_PROPS = { minH: '44px', w: 'full', fontSize: '15px' } as const;

export default function SendToResolvePanel({
  filter,
  boxName,
  filterLabel = null,
  clipCount,
  bestClipCount,
  bestOnly: pageBestOnly = false,
  hideBestOnly = false,
  hasOriginals,
}: SendToResolvePanelProps) {
  // null until the user types; then the typed value is kept across filters.
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const [numberByDate, setNumberByDate] = useState(true);
  const [notesFile, setNotesFile] = useState(true);
  const [bestOnly, setBestOnly] = useState(pageBestOnly);
  const [useOriginalFiles, setUseOriginalFiles] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setBestOnly(pageBestOnly);
  }, [pageBestOnly]);

  const folder = typedFolder ?? defaultFolderName(boxName, filterLabel);
  const count = bestOnly ? bestClipCount : clipCount;
  const summary = [boxName, filterLabel, clipWord(count)]
    .filter((part) => part && part.trim())
    .join(' · ');

  const handleExport = async () => {
    const trimmedName = folder.trim();
    if (!trimmedName || count === 0) return;

    setExporting(true);
    setError(null);
    setResult(null);
    setCopied(false);
    try {
      const response = await exportApi.exportVideos({
        filter,
        project_name: trimmedName,
        use_original_files: hasOriginals && useOriginalFiles,
        number_by_date: numberByDate,
        notes_file: notesFile,
        best_only: bestOnly,
      });
      setResult(response);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.export_path || !navigator.clipboard) return;
    await navigator.clipboard.writeText(result.export_path);
    setCopied(true);
  };

  return (
    <Box
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="14px"
      p="26px"
    >
      <VStack align="stretch" spacing="20px">
        <Box>
          <Heading as="h2" fontSize="22px" fontWeight="700">
            Send to Resolve
          </Heading>
          <Text mt={2} fontSize="15px" color="text.secondary">
            Copies the clips into a new folder for DaVinci Resolve. Nothing is
            moved or deleted.
          </Text>
        </Box>

        <Text fontSize="15px" fontWeight="700">
          {summary}
        </Text>

        <FormControl isRequired>
          <FormLabel fontSize="15px">Folder</FormLabel>
          <Input
            value={folder}
            onChange={(event) => setTypedFolder(event.target.value)}
            placeholder="Folder name"
          />
          <FormHelperText color="text.secondary">
            The date and time are added in front.
          </FormHelperText>
        </FormControl>

        <VStack align="stretch" spacing={0}>
          <Checkbox
            {...ROW_PROPS}
            isChecked={numberByDate}
            onChange={(event) => setNumberByDate(event.target.checked)}
          >
            Number the files in date order
          </Checkbox>
          <Checkbox
            {...ROW_PROPS}
            isChecked={notesFile}
            onChange={(event) => setNotesFile(event.target.checked)}
          >
            Add the notes as a text file
          </Checkbox>
          {!hideBestOnly && (
            <Checkbox
              {...ROW_PROPS}
              isChecked={bestOnly}
              onChange={(event) => setBestOnly(event.target.checked)}
            >
              Only the clips marked best
            </Checkbox>
          )}
          {hasOriginals && (
            <Checkbox
              {...ROW_PROPS}
              isChecked={useOriginalFiles}
              onChange={(event) => setUseOriginalFiles(event.target.checked)}
            >
              Use the original files
            </Checkbox>
          )}
        </VStack>

        <Button
          variant="primary"
          w="full"
          h="56px"
          minH="56px"
          fontSize="17px"
          leftIcon={<FaFileExport />}
          isLoading={exporting}
          loadingText="Copying"
          isDisabled={!folder.trim() || count === 0 || exporting}
          onClick={() => void handleExport()}
        >
          Copy {clipWord(count)}
        </Button>

        {error && (
          <Alert status="error" borderRadius="10px">
            <AlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {result && (
          <Box>
            <Text fontSize="15px">Copied {clipWord(result.video_count)} to</Text>
            <HStack mt={2} align="stretch">
              <Box
                as="code"
                flex="1"
                p={2}
                bg="bg.canvas"
                borderWidth="1px"
                borderColor="border.subtle"
                borderRadius="10px"
                fontFamily="mono"
                overflowX="auto"
                whiteSpace="nowrap"
              >
                {result.export_path}
              </Box>
              <IconButton
                aria-label="Copy export path"
                icon={copied ? <FaCheck /> : <FaCopy />}
                onClick={() => void handleCopy()}
              />
            </HStack>
          </Box>
        )}
      </VStack>
    </Box>
  );
}
