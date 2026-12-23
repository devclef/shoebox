import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventInput, EventSpan } from './client';

const { get, post, put, del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
}));

vi.mock('axios', () => ({
  default: {
    create: () => ({ get, post, put, delete: del }),
  },
}));

import * as client from './client';
import { eventSpanApi, videoApi } from './client';

const input: EventInput = {
  name: 'Fake Camp Week',
  first_day: '2025-07-10',
  last_day: '2025-07-14',
};

const span: EventSpan = {
  id: 'event-1',
  name: 'Fake Camp Week',
  first_day: '2025-07-10',
  last_day: '2025-07-14',
  clip_count: 3,
};

describe('eventSpanApi', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('lists event spans with GET /events', async () => {
    get.mockResolvedValue({ data: [span] });

    await expect(eventSpanApi.list()).resolves.toEqual([span]);
    expect(get).toHaveBeenCalledWith('/events');
  });

  it('creates an event span with POST /events', async () => {
    post.mockResolvedValue({ data: span });

    await expect(eventSpanApi.create(input)).resolves.toEqual(span);
    expect(post).toHaveBeenCalledWith('/events', input);
  });

  it('updates an event span with PUT /events/{id}', async () => {
    put.mockResolvedValue({ data: span });

    await expect(eventSpanApi.update('event/1', input)).resolves.toEqual(span);
    expect(put).toHaveBeenCalledWith('/events/event%2F1', input);
  });

  it('deletes an event span with DELETE /events/{id}', async () => {
    del.mockResolvedValue({ data: undefined });

    await eventSpanApi.delete('event/1');
    expect(del).toHaveBeenCalledWith('/events/event%2F1');
  });
});

describe('videoApi.bestCount', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('requests GET /videos/best-count with the year query parameter', async () => {
    get.mockResolvedValue({ data: { year: 2024, count: 7 } });

    await videoApi.bestCount(2024);

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/videos/best-count', { params: { year: 2024 } });
  });

  it('requests /videos/best-count?year=2026 and returns { year, count }', async () => {
    get.mockResolvedValue({ data: { year: 2026, count: 1500 } });

    await expect(videoApi.bestCount(2026)).resolves.toEqual({ year: 2026, count: 1500 });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/videos/best-count', { params: { year: 2026 } });
  });

  it('does not call the clip list endpoint', async () => {
    get.mockResolvedValue({ data: { year: 2023, count: 0 } });

    await videoApi.bestCount(2023);

    const paths = get.mock.calls.map((call) => call[0]);
    expect(paths).not.toContain('/videos');
  });

  it('returns the parsed { year, count } body, including counts above 1000', async () => {
    get.mockResolvedValue({ data: { year: 2022, count: 1234 } });

    await expect(videoApi.bestCount(2022)).resolves.toEqual({ year: 2022, count: 1234 });
  });
});

describe('legacy eventApi', () => {
  it('is no longer exported', () => {
    expect(client).not.toHaveProperty('eventApi');
  });
});
