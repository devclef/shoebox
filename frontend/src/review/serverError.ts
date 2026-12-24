import axios from 'axios';

/** The server's error text (`{ error: { message } }`, `{ error }`, `{ message }` or a string). */
export function serverErrorText(err: unknown): string | null {
  if (!axios.isAxiosError(err)) return null;
  const data: unknown = err.response?.data;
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
