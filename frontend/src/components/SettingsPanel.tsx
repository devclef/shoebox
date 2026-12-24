import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  NumberDecrementStepper,
  NumberIncrementStepper,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  useToast,
} from '@chakra-ui/react';
import axios from 'axios';
import { settingsApi } from '../api/client';
import { fieldProps, panelProps } from './adminStyles';

const GENERIC_ERROR = 'Could not save settings. Please try again.';

function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data: unknown = err.response?.data;
    if (typeof data === 'string' && data.trim()) return data;
    if (data && typeof data === 'object') {
      const obj = data as { error?: unknown; message?: unknown };
      if (typeof obj.error === 'string' && obj.error) return obj.error;
      if (obj.error && typeof obj.error === 'object') {
        const inner = (obj.error as { message?: unknown }).message;
        if (typeof inner === 'string' && inner) return inner;
      }
      if (typeof obj.message === 'string' && obj.message) return obj.message;
    }
  }
  return GENERIC_ERROR;
}

export default function SettingsPanel() {
  const toast = useToast();
  const [value, setValue] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const settings = await settingsApi.get();
    setValue(String(settings.short_clip_seconds));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const settings = await settingsApi.get();
        if (!cancelled) setValue(String(settings.short_clip_seconds));
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const parsed = Number.parseInt(value, 10);
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 60;

  const handleSave = async () => {
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      await settingsApi.update({ short_clip_seconds: parsed });
      await load();
      toast({ title: 'Settings saved', status: 'success', duration: 3000, isClosable: true });
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast({ title: 'Could not save settings', description: message, status: 'error', isClosable: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box {...panelProps}>
      <Heading as="h2" size="md" mb={4}>
        Settings
      </Heading>
      {error && (
        <Alert status="error" mb={4}>
          <AlertIcon />
          {error}
        </Alert>
      )}
      <FormControl mb={4} isDisabled={loading || saving}>
        <FormLabel>Short clip (seconds)</FormLabel>
        <NumberInput
          min={0}
          max={60}
          step={1}
          precision={0}
          value={value}
          onChange={(valueAsString) => setValue(valueAsString)}
        >
          <NumberInputField {...fieldProps} />
          <NumberInputStepper>
            <NumberIncrementStepper aria-label="Increase short clip seconds" />
            <NumberDecrementStepper aria-label="Decrease short clip seconds" />
          </NumberInputStepper>
        </NumberInput>
        <FormHelperText color="text.muted">
          Clips shorter than this are shown together at the end of each day. 0 turns this off.
        </FormHelperText>
      </FormControl>
      <Button
        variant="outline"
        onClick={handleSave}
        isLoading={saving}
        isDisabled={loading || saving || !valid}
      >
        Save
      </Button>
    </Box>
  );
}
