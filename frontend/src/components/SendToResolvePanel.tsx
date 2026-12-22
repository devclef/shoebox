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
  filter: ExportFilter;
  projectName: string;
  showBestOnly: boolean;
  defaultBestOnly?: boolean;
  hasOriginals: boolean;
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

export default function SendToResolvePanel({
  filter,
  projectName,
  showBestOnly,
  defaultBestOnly = false,
  hasOriginals,
}: SendToResolvePanelProps) {
  const [name, setName] = useState(projectName);
  const [numberByDate, setNumberByDate] = useState(true);
  const [notesFile, setNotesFile] = useState(true);
  const [bestOnly, setBestOnly] = useState(defaultBestOnly);
  const [useOriginalFiles, setUseOriginalFiles] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setName(projectName);
  }, [projectName]);

  const handleExport = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) return;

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
        best_only: showBestOnly && bestOnly,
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
    <Box borderWidth="1px" borderRadius="md" p={4}>
      <Heading size="md" mb={4}>
        Send to Resolve
      </Heading>
      <VStack align="stretch" spacing={4}>
        <FormControl isRequired>
          <FormLabel>Project name</FormLabel>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Enter project name"
          />
          <FormHelperText>This will be used to create the export folder.</FormHelperText>
        </FormControl>

        <VStack align="stretch" spacing={2}>
          <Checkbox
            isChecked={numberByDate}
            onChange={(event) => setNumberByDate(event.target.checked)}
          >
            Number files by date
          </Checkbox>
          <Checkbox
            isChecked={notesFile}
            onChange={(event) => setNotesFile(event.target.checked)}
          >
            Write notes.txt
          </Checkbox>
          {showBestOnly && (
            <Checkbox
              isChecked={bestOnly}
              onChange={(event) => setBestOnly(event.target.checked)}
            >
              Best clips only
            </Checkbox>
          )}
          {hasOriginals && (
            <Checkbox
              isChecked={useOriginalFiles}
              onChange={(event) => setUseOriginalFiles(event.target.checked)}
            >
              Use original files
            </Checkbox>
          )}
        </VStack>

        <Box>
          <Button
            colorScheme="blue"
            leftIcon={<FaFileExport />}
            isLoading={exporting}
            loadingText="Sending"
            isDisabled={!name.trim() || exporting}
            onClick={() => void handleExport()}
          >
            Send to Resolve
          </Button>
        </Box>

        {error && (
          <Alert status="error">
            <AlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {result && (
          <Box>
            <Text>Copied {result.video_count} clips to</Text>
            <HStack mt={2} align="stretch">
              <Box
                as="code"
                flex="1"
                p={2}
                borderWidth="1px"
                borderRadius="md"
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