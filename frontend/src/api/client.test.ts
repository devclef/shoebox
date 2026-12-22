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
import { eventSpanApi } from './client';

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

describe('legacy eventApi', () => {
  it('is no longer exported', () => {
    expect(client).not.toHaveProperty('eventApi');
  });
});
