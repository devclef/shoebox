import axios from 'axios';

// Define base URL for API
const API_URL = '/api';

// Create axios instance
const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Types
export interface Video {
  id: string;
  file_path: string;
  file_name: string;
  title?: string;
  description?: string;
  created_date?: string;
  file_size?: number;
  thumbnail_path?: string;
  rating?: number;
  duration?: number;
  location?: string;
  event?: string;
  missing: boolean;
  created_at: string;
  updated_at: string;
}

export interface VideoWithMetadata extends Video {
  tags: string[];
  people: string[];
  shoeboxes: string[];
}

export interface CreateVideoDto {
  file_path: string;
  file_name: string;
  title?: string;
  description?: string;
  created_date?: string;
  file_size?: number;
  thumbnail_path?: string;
  rating?: number;
  location?: string;
  event?: string;
  tags: string[];
  people: string[];
}

export interface UpdateVideoDto {
  title?: string;
  description?: string;
  rating?: number;
  location?: string;
  event?: string;
  tags?: string[];
  people?: string[];
  shoeboxes?: string[];
}

export interface BulkUpdateVideoDto {
  video_ids: string[];
  update: UpdateVideoDto;
}

export interface VideoSearchParams {
  query?: string;
  tags?: string[];
  people?: string[];
  location?: string;
  event?: string;
  rating?: number;
  limit?: number;
  offset?: number;
  unreviewed?: boolean;
  sort_by?: string;
  sort_order?: string;
  start_date?: string;
  end_date?: string;
  min_duration?: number;
  max_duration?: number;
}

export interface Tag {
  id: string;
  name: string;
  created_at: string;
}

export interface TagUsage {
  id: string;
  name: string;
  video_count: number;
}

export interface Person {
  id: string;
  name: string;
  created_at: string;
}

export interface PersonUsage {
  id: string;
  name: string;
  video_count: number;
}

export interface LocationUsage {
  name: string;
  video_count: number;
}

export interface EventUsage {
  name: string;
  video_count: number;
}

export interface Shoebox {
  id: string;
  name: string;
  description?: string;
  created_at: string;
  updated_at: string;
  clip_count: number;
  best_count: number;
  total_duration_ms: number;
  newest_day: string | null;
}

export interface ShoeboxUsage {
  id: string;
  name: string;
  description?: string;
  video_count: number;
  clip_count?: number;
  best_count?: number;
  total_duration_ms?: number;
  newest_day?: string | null;
}

export interface ExportFilter {
  box?: string | null;
  event?: string | null;
  year?: number | null;
}

export interface ExportRequest {
  // Exactly one of video_ids or filter is given.
  video_ids?: string[] | null;
  filter?: ExportFilter | null;
  project_name: string;
  use_original_files?: boolean;
  number_by_date?: boolean;
  notes_file?: boolean;
  best_only?: boolean;
}

export interface ExportResponse {
  export_path: string;
  video_count: number;
  files?: string[];
  notes_file?: string | null;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface CountedRef extends NamedRef {
  count: number;
}

export interface Clip extends Video {
  local_date: string;
  time_of_day: string;
  is_best: boolean;
  reviewed_at: string | null;
  discarded_at: string | null;
  hidden_override: boolean;
  is_short: boolean;
  boxes: NamedRef[];
  events: NamedRef[];
}

export type ReviewState = 'not_started' | 'in_progress' | 'done';

export interface DaySummary {
  date: string;
  clip_count: number;
  unreviewed_count: number;
  reviewed_count: number;
  best_count: number;
  short_count: number;
  thrown_out_count: number;
  total_duration_ms: number;
  events: NamedRef[];
  has_note: boolean;
  review_state: ReviewState;
}

export interface DaysResponse {
  today: string;
  window_days: number;
  new: DaySummary[];
  older: { day_count: number; clip_count: number; days: DaySummary[] };
  boxes: (NamedRef & { clip_count: number })[];
  best_years: number[];
}

export interface DayDetail {
  day: DaySummary;
  note: string | null;
  clips: Clip[];
  short_clips: Clip[];
  thrown_out: Clip[];
  summary: {
    reviewed: number;
    boxed: CountedRef[];
    best: number;
    with_note: number;
    thrown_out: number;
    still_unreviewed: number;
  };
  next_day: string | null;
  previous_day: string | null;
}

export interface StripDay {
  date: string;
  clip_count: number;
  unreviewed_count: number;
  best_count: number;
  events: NamedRef[];
  is_around: boolean;
}

export interface EventSpan extends NamedRef {
  first_day: string;
  last_day: string;
  clip_count?: number;
}

export interface EventSummary {
  event: EventSpan;
  day_count: number;
  days_with_clips: number;
  clip_count: number;
  unreviewed_count: number;
  best_count: number;
  thrown_out_count: number;
  total_duration_ms: number;
  boxes: CountedRef[];
}

export interface Settings {
  short_clip_seconds: number;
}

export interface ScanResponse {
  new_videos_count: number;
  new_videos: Video[];
}

export interface ScanStatusResponse {
  in_progress: boolean;
  new_videos_count: number;
  updated_videos_count: number;
  missing_count: number;
}

export interface FileSuggestion {
  candidate_path: string;
  duration?: number;
  file_size?: number;
  created_date?: string;
  duration_match?: boolean | null;
  file_size_match?: boolean | null;
  created_date_match?: boolean | null;
}

export interface MissingVideoWithSuggestions extends VideoWithMetadata {
  suggestion?: FileSuggestion | null;
}

// API functions
export interface ClipListParams {
  box?: string; // box id, or 'none' for Loose clips
  event?: string;
  year?: number;
  day?: string;
  best?: boolean;
  hidden?: boolean;
  discarded?: boolean;
  order?: 'oldest' | 'newest';
  limit?: number;
  offset?: number;
}

export interface ClipState {
  box_ids: string[];
  is_best: boolean;
  note: string | null;
  discarded: boolean;
  reviewed_at: string | null;
}

export const videoApi = {
  // Get all videos with pagination
  getVideos: async (limit = 100, offset = 0): Promise<Video[]> => {
    const response = await apiClient.get(`/videos?limit=${limit}&offset=${offset}`);
    return response.data;
  },

  // Get a single video by ID
  getVideo: async (id: string): Promise<VideoWithMetadata> => {
    const response = await apiClient.get(`/videos/${id}`);
    return response.data;
  },

  // Update a video
  updateVideo: async (id: string, data: UpdateVideoDto): Promise<VideoWithMetadata> => {
    const response = await apiClient.put(`/videos/${id}`, data);
    return response.data;
  },

  // Bulk update multiple videos
  bulkUpdateVideos: async (data: BulkUpdateVideoDto): Promise<Video[]> => {
    const response = await apiClient.post('/videos/bulk-update', data);
    return response.data;
  },

  // Delete a video
  deleteVideo: async (id: string): Promise<void> => {
    await apiClient.delete(`/videos/${id}`);
  },

  // Search videos
  searchVideos: async (params: VideoSearchParams): Promise<VideoWithMetadata[]> => {
    const response = await apiClient.post('/videos/search', params);
    return response.data;
  },

  // GET /videos with the review filters
  list: async (params: ClipListParams = {}): Promise<Clip[]> => {
    const response = await apiClient.get('/videos', { params });
    return response.data;
  },

  // GET /videos/best-years
  bestYears: async (): Promise<number[]> => {
    const response = await apiClient.get('/videos/best-years');
    return response.data;
  },

  // PUT /videos/{id}/best
  setBest: async (id: string, isBest: boolean): Promise<Clip> => {
    const response = isBest
      ? await apiClient.put(`/videos/${id}/best`)
      : await apiClient.delete(`/videos/${id}/best`);
    return response.data;
  },

  // POST /videos/{id}/discard
  discard: async (id: string): Promise<Clip> => {
    const response = await apiClient.post(`/videos/${id}/discard`);
    return response.data;
  },

  // POST /videos/{id}/restore
  restore: async (id: string): Promise<Clip> => {
    const response = await apiClient.post(`/videos/${id}/restore`);
    return response.data;
  },

  // POST /videos/{id}/reviewed
  markReviewed: async (id: string): Promise<Clip> => {
    const response = await apiClient.post(`/videos/${id}/reviewed`);
    return response.data;
  },

  // DELETE /videos/{id}/reviewed
  unmarkReviewed: async (id: string): Promise<Clip> => {
    const response = await apiClient.delete(`/videos/${id}/reviewed`);
    return response.data;
  },

  // PUT /videos/{id}/hidden-override
  setHiddenOverride: async (id: string, hiddenOverride: boolean): Promise<Clip> => {
    const response = await apiClient.put(`/videos/${id}/hidden-override`, {
      hidden_override: hiddenOverride,
    });
    return response.data;
  },

  // PUT /videos/{id}/state (undo)
  setState: async (id: string, state: ClipState): Promise<Clip> => {
    const response = await apiClient.put(`/videos/${id}/state`, state);
    return response.data;
  },

  // POST /videos/bulk-discard
  bulkDiscard: async (videoIds: string[]): Promise<{ discarded_count: number }> => {
    const response = await apiClient.post('/videos/bulk-discard', { video_ids: videoIds });
    return response.data;
  },
};

export const tagApi = {
  // Get all tags
  getTags: async (): Promise<Tag[]> => {
    const response = await apiClient.get('/tags');
    return response.data;
  },

  // Get tag usage statistics
  getTagUsage: async (): Promise<TagUsage[]> => {
    const response = await apiClient.get('/tags/usage');
    return response.data;
  },

  // Delete unused tags
  deleteUnusedTags: async (): Promise<void> => {
    await apiClient.delete('/tags/unused');
  },

  // Create a new tag
  createTag: async (name: string): Promise<Tag> => {
    const response = await apiClient.post('/tags', { name });
    return response.data;
  },

  // Delete a tag by ID
  deleteTag: async (id: string): Promise<void> => {
    await apiClient.delete(`/tags/${id}`);
  },
};

export const personApi = {
  // Get all people
  getPeople: async (): Promise<Person[]> => {
    const response = await apiClient.get('/people');
    return response.data;
  },

  // Get person usage statistics
  getPersonUsage: async (): Promise<PersonUsage[]> => {
    const response = await apiClient.get('/people/usage');
    return response.data;
  },

  // Delete unused people
  deleteUnusedPeople: async (): Promise<void> => {
    await apiClient.delete('/people/unused');
  },

  // Create a new person
  createPerson: async (name: string): Promise<Person> => {
    const response = await apiClient.post('/people', { name });
    return response.data;
  },

  // Delete a person by ID
  deletePerson: async (id: string): Promise<void> => {
    await apiClient.delete(`/people/${id}`);
  },
};

export const locationApi = {
  // Get all locations
  getLocations: async (): Promise<string[]> => {
    const response = await apiClient.get('/locations');
    return response.data;
  },

  // Get location usage statistics
  getLocationUsage: async (): Promise<LocationUsage[]> => {
    const response = await apiClient.get('/locations/usage');
    return response.data;
  },

  // Update a location
  updateLocation: async (oldLocation: string, newLocation: string): Promise<number> => {
    const response = await apiClient.post('/locations/update', {
      old_location: oldLocation,
      new_location: newLocation
    });
    return response.data;
  },

  // Delete a location
  deleteLocation: async (location: string): Promise<number> => {
    const response = await apiClient.delete(`/locations/${encodeURIComponent(location)}`);
    return response.data;
  },
};

export const eventApi = {
  // Get all events
  getEvents: async (): Promise<string[]> => {
    const response = await apiClient.get('/events');
    return response.data;
  },

  // Get event usage statistics
  getEventUsage: async (): Promise<EventUsage[]> => {
    const response = await apiClient.get('/events/usage');
    return response.data;
  },

  // Update an event
  updateEvent: async (oldEvent: string, newEvent: string): Promise<number> => {
    const response = await apiClient.post('/events/update', {
      old_event: oldEvent,
      new_event: newEvent
    });
    return response.data;
  },

  // Delete an event
  deleteEvent: async (event: string): Promise<number> => {
    const response = await apiClient.delete(`/events/${encodeURIComponent(event)}`);
    return response.data;
  },
};

export interface EventInput {
  name: string;
  first_day: string;
  last_day: string;
}

export const dayApi = {
  // GET /days?today=YYYY-MM-DD
  list: async (today?: string): Promise<DaysResponse> => {
    const response = await apiClient.get('/days', { params: today ? { today } : {} });
    return response.data;
  },

  // GET /days/{date}?today=YYYY-MM-DD
  get: async (date: string, today?: string): Promise<DayDetail> => {
    const response = await apiClient.get(`/days/${encodeURIComponent(date)}`, {
      params: today ? { today } : {},
    });
    return response.data;
  },

  // GET /days/strip?around=YYYY-MM-DD&days=14
  strip: async (around: string, days?: number): Promise<{ around: string; days: StripDay[] }> => {
    const response = await apiClient.get('/days/strip', { params: { around, days } });
    return response.data;
  },

  // PUT /days/{date}/events
  setEvents: async (
    date: string,
    eventIds: string[]
  ): Promise<(NamedRef & { first_day: string; last_day: string })[]> => {
    const response = await apiClient.put(`/days/${encodeURIComponent(date)}/events`, {
      event_ids: eventIds,
    });
    return response.data;
  },

  // PUT /days/{date}/note
  setNote: async (date: string, note: string): Promise<{ date: string; note: string | null }> => {
    const response = await apiClient.put(`/days/${encodeURIComponent(date)}/note`, { note });
    return response.data;
  },
};

export const settingsApi = {
  // GET /settings
  get: async (): Promise<Settings> => {
    const response = await apiClient.get('/settings');
    return response.data;
  },

  // PUT /settings
  update: async (settings: Settings): Promise<Settings> => {
    const response = await apiClient.put('/settings', settings);
    return response.data;
  },
};

export const eventSpanApi = {
  // GET /events
  list: async (): Promise<EventSpan[]> => {
    const response = await apiClient.get('/events');
    return response.data;
  },

  // POST /events
  create: async (input: EventInput): Promise<EventSpan> => {
    const response = await apiClient.post('/events', input);
    return response.data;
  },

  // PUT /events/{id}
  update: async (id: string, input: EventInput): Promise<EventSpan> => {
    const response = await apiClient.put(`/events/${encodeURIComponent(id)}`, input);
    return response.data;
  },

  // DELETE /events/{id}
  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/events/${encodeURIComponent(id)}`);
  },

  // GET /events/{id}/summary
  summary: async (id: string): Promise<EventSummary> => {
    const response = await apiClient.get(`/events/${encodeURIComponent(id)}/summary`);
    return response.data;
  },
};

export const scanApi = {
  // Scan directories for new videos
  scanDirectories: async (): Promise<ScanResponse> => {
    const response = await apiClient.post('/scan');
    return response.data;
  },

  // Trigger a rescan
  rescan: async (): Promise<{ message: string; scan_started: boolean }> => {
    const response = await apiClient.post('/scan');
    return response.data;
  },
};

export const missingApi = {
  // Get all missing videos (with suggestions)
  getMissingVideos: async (): Promise<MissingVideoWithSuggestions[]> => {
    const response = await apiClient.get('/videos/missing');
    return response.data;
  },

  // Update a video's file path
  updateFilePath: async (id: string, filePath: string): Promise<Video> => {
    const response = await apiClient.put(`/videos/${id}/path`, { file_path: filePath });
    return response.data;
  },

  // Delete a video (remove from Shoebox)
  deleteVideo: async (id: string): Promise<void> => {
    await apiClient.delete(`/videos/${id}`);
  },

  // Bulk delete videos
  bulkDelete: async (ids: string[]): Promise<{ deleted_count: number }> => {
    const response = await apiClient.delete('/videos/bulk-delete', { data: { video_ids: ids } });
    return response.data;
  },

  // Trigger a rescan
  rescan: async (): Promise<{ message: string; scan_started: boolean }> => {
    const response = await apiClient.post('/scan');
    return response.data;
  },
};

export const exportApi = {
  // Export videos
  exportVideos: async (data: ExportRequest): Promise<ExportResponse> => {
    const response = await apiClient.post('/export', data);
    return response.data;
  },
};

export const shoeboxApi = {
  // Get all shoeboxes
  getShoeboxes: async (): Promise<Shoebox[]> => {
    const response = await apiClient.get('/shoeboxes');
    return response.data;
  },

  // Get shoebox usage statistics
  getShoeboxUsage: async (): Promise<ShoeboxUsage[]> => {
    const response = await apiClient.get('/shoeboxes/usage');
    return response.data;
  },

  // Create a new shoebox
  createShoebox: async (name: string, description?: string): Promise<Shoebox> => {
    const response = await apiClient.post('/shoeboxes', { name, description });
    return response.data;
  },

  // Get a shoebox by ID
  getShoebox: async (id: string): Promise<Shoebox> => {
    const response = await apiClient.get(`/shoeboxes/${id}`);
    return response.data;
  },

  // Update a shoebox
  updateShoebox: async (id: string, name: string, description?: string): Promise<Shoebox> => {
    const response = await apiClient.put(`/shoeboxes/${id}`, { name, description });
    return response.data;
  },

  // Delete a shoebox
  deleteShoebox: async (id: string): Promise<void> => {
    await apiClient.delete(`/shoeboxes/${id}`);
  },

  // Add a video to a shoebox
  addVideoToShoebox: async (shoeboxId: string, videoId: string): Promise<void> => {
    await apiClient.put(`/shoeboxes/${shoeboxId}/videos/${videoId}`);
  },

  // Remove a video from a shoebox
  removeVideoFromShoebox: async (shoeboxId: string, videoId: string): Promise<void> => {
    await apiClient.delete(`/shoeboxes/${shoeboxId}/videos/${videoId}`);
  },

  // Get videos in a shoebox
  getVideosInShoebox: async (shoeboxId: string): Promise<string[]> => {
    const response = await apiClient.get(`/shoeboxes/${shoeboxId}/videos`);
    return response.data;
  },

  // Cleanup unused shoeboxes
  cleanupUnusedShoeboxes: async (): Promise<{ count: number }> => {
    const response = await apiClient.post('/shoeboxes/cleanup');
    return response.data;
  },
};

export default apiClient;
