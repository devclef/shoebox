import { useCallback, useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Box,
  Button,
  Flex,
  Heading,
  Link,
  Menu,
  MenuButton,
  MenuItem,
  MenuItemOption,
  MenuList,
  Spinner,
  Text,
  useToast,
} from '@chakra-ui/react';
import { FaTimes } from 'react-icons/fa';
import {
  dayApi,
  eventSpanApi,
  shoeboxApi,
  videoApi,
  type Clip,
  type DayDetail,
  type EventSpan,
  type NamedRef,
  type Shoebox,
  type StripDay,
} from '../api/client';
import { keepers } from '../review/endOfDay';
import { formatLongDay } from '../review/format';
import { serverErrorText } from '../review/serverError';
import { AroundThisDay } from '../components/watch/AroundThisDay';
import { ControlColumn } from '../components/watch/ControlColumn';
import { EndOfDay, quiet } from '../components/watch/EndOfDay';
import { ShortClipsTray } from '../components/watch/ShortClipsTray';
import { ThisDay } from '../components/watch/ThisDay';
import { VideoPlayer, type VideoPlayerHandle } from '../components/watch/VideoPlayer';
import { applyClipCounts, nextSlots } from '../review/boxSlots';
import {
  canRun,
  carriedBoxes,
  createSerialQueue,
  durationLabel,
  fetchAllClips,
  moveTo,
  nextAnnouncement,
  nextCarry,
  nextSavePayload,
  NO_CARRY,
  noteFor,
  seedNotes,
  snapshotOf,
  toggleSelected,
  unsavedPreselected,
  withPreselected,
  type Announcement,
  type BoxCarry,
  runDecision,
  slotsForLanding,
  slotsOnClipChange,
  type UndoEntry,
  type WatchPhase as Phase,
} from '../review/watchFlow';
import { isEditableTarget, keyToAction, type WatchAction } from '../review/keymap';

const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const;

export { serverErrorText };

const focusRing = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
  boxShadow: 'none',
};

interface WatchHeaderProps {
  day: string;
  events: NamedRef[];
  /** `Clip N of M · filmed HH:MM`, only while a clip is playing. */
  clipLine?: string;
  /** Show the day as plain text, for a screen that has its own `h1`. */
  dayAsText?: boolean;
  onEventsChange: (events: NamedRef[]) => void;
}

/** The watch page's own header: close link, the day, its Events and the clip line. */
export const WatchHeader: React.FC<WatchHeaderProps> = ({
  day,
  events,
  clipLine,
  dayAsText = false,
  onEventsChange,
}) => {
  const [allEvents, setAllEvents] = useState<EventSpan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadEvents = () => {
    if (allEvents) return;
    eventSpanApi
      .list()
      .then(setAllEvents)
      .catch((err: unknown) => setError(serverErrorText(err) ?? 'Could not load the Events.'));
  };

  const toggleEvent = async (id: string) => {
    if (saving) return;
    const current = events.map((e) => e.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setSaving(true);
    setError(null);
    try {
      const saved = await dayApi.setEvents(day, next);
      onEventsChange(saved.map(({ id: savedId, name }) => ({ id: savedId, name })));
    } catch (err) {
      setError(serverErrorText(err) ?? 'Could not save the Event.');
    } finally {
      setSaving(false);
    }
  };

  const chosen = new Set(events.map((e) => e.id));
  // An Event made on the end of day screen may be newer than the loaded list.
  const options: NamedRef[] | null = allEvents && [
    ...allEvents,
    ...events.filter((e) => !allEvents.some((known) => known.id === e.id)),
  ];
  const pills: { key: string; label: string; ariaLabel?: string }[] =
    events.length > 0
      ? events.map((e) => ({ key: e.id, label: e.name }))
      : [{ key: 'add', label: '+ Event', ariaLabel: 'Add Event' }];

  return (
    <Box as="header" px="32px" py="16px">
      <Flex align="center" gap="16px" wrap="wrap">
        <Link
          as={RouterLink}
          to="/"
          aria-label="Stop watching"
          display="inline-flex"
          alignItems="center"
          justifyContent="center"
          minW="44px"
          minH="44px"
          borderRadius="full"
          color="text.muted"
          _hover={{ bg: 'bg.raised', color: 'text.primary' }}
          _focusVisible={focusRing}
        >
          <FaTimes aria-hidden="true" />
        </Link>
        <Heading as={dayAsText ? 'p' : 'h1'} fontSize="16px" fontWeight="700" color="text.primary">
          {formatLongDay(day)}
        </Heading>
        {pills.map((pill) => (
          <Menu key={pill.key} isLazy onOpen={loadEvents}>
            <MenuButton
              aria-label={pill.ariaLabel}
              minH="44px"
              px="0"
              bg="transparent"
              border="none"
              borderRadius="full"
              cursor="pointer"
              _focusVisible={focusRing}
            >
              <Box
                as="span"
                display="inline-flex"
                alignItems="center"
                h="36px"
                px="14px"
                borderRadius="full"
                border="1px solid"
                borderColor="action.bg"
                color="action.bg"
                fontSize="14px"
                fontWeight="600"
                _hover={{ bg: 'bg.raised' }}
              >
                {pill.label}
              </Box>
            </MenuButton>
            <MenuList bg="bg.surface" borderColor="border.subtle" minW="200px">
              {options === null ? (
                <MenuItem isDisabled minH="44px">
                  Loading Events…
                </MenuItem>
              ) : options.length === 0 ? (
                <MenuItem isDisabled minH="44px">
                  No Events yet
                </MenuItem>
              ) : (
                options.map((ev) => (
                  <MenuItemOption
                    key={ev.id}
                    type="checkbox"
                    isChecked={chosen.has(ev.id)}
                    isDisabled={saving}
                    minH="44px"
                    onClick={() => void toggleEvent(ev.id)}
                  >
                    {ev.name}
                  </MenuItemOption>
                ))
              )}
            </MenuList>
          </Menu>
        ))}
        {clipLine && (
          <Text fontSize="15px" color="text.muted">
            {clipLine}
          </Text>
        )}
      </Flex>
      {error && (
        <Text role="alert" mt="8px" fontSize="14px" color="text.primary">
          {error}
        </Text>
      )}
    </Box>
  );
};

/** The one-line shortcut hint under the context panel. */
export const SHORTCUT_LINE =
  'Space to pause · arrow keys for previous and next · F for best · 1 to 9 to put in a box · N to write a note · X to throw out · U to undo · ? for all';

/** Narrower than the theme's lg breakpoint (1024px). */
export const BELOW_LG_QUERY = '(max-width: 1023.98px)';

/** True below lg; false where matchMedia is missing. */
const belowLgQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(BELOW_LG_QUERY)
    : null;

export function useBelowLg(): boolean {
  const query = belowLgQuery;
  const [below, setBelow] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const mql = query();
    if (!mql) return;
    setBelow(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setBelow(e.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);
  return below;
}

/** Load the 14-day strip centred on the route day. */
export function loadAroundStrip(
  day: string,
): Promise<{ around: string; days: StripDay[] }> {
  return dayApi.strip(day, 14);
}

interface Preselect {
  clipId: string;
  ids: string[];
}

const NO_PRESELECT: Preselect = { clipId: '', ids: [] };

/** The carried boxes `clip` shows as selected on top of its saved ones. */
function preselectFor(clip: Clip | undefined, carry: BoxCarry): Preselect {
  if (!clip) return NO_PRESELECT;
  const own = clip.boxes.map((b) => b.id);
  return { clipId: clip.id, ids: carriedBoxes(clip, carry).filter((id) => !own.includes(id)) };
}

/**
 * Box ids shown as selected: the saved ones plus any unsaved carried ones.
 * Whether a clip gets carried boxes is decided once, on landing (goTo ->
 * preselectFor). reviewed_at is not checked here, because Best marks the
 * clip reviewed on the server and must not drop the carried boxes.
 */
function shownBoxIds(clip: Clip, pre: Preselect): string[] {
  return withPreselected(clip, pre.clipId === clip.id ? pre.ids : []);
}

/** Carried boxes still shown on `clip` but not saved to it. */
function unsavedCarried(clip: Clip, pre: Preselect): string[] {
  return unsavedPreselected(clip, pre.clipId === clip.id ? pre.ids : []);
}

const WatchDayPage: React.FC = () => {
  const { day = '' } = useParams<{ day: string }>();
  const toast = useToast();
  const dayRef = useRef(day);
  dayRef.current = day;

  const [phase, setPhase] = useState<Phase>('loading');
  const [clips, setClips] = useState<Clip[]>([]);
  const [shortClips, setShortClips] = useState<Clip[]>([]);
  // Clips the day response lists as already thrown out: shown in This day, not openable.
  const [thrownOutBefore, setThrownOutBefore] = useState<Clip[]>([]);
  const [index, setIndex] = useState(0);
  const [allBoxes, setAllBoxes] = useState<Shoebox[]>([]);
  const [slotIds, setSlotIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [announcement, setAnnouncement] = useState<Announcement>({ text: '', seq: 0 });
  const [stripDays, setStripDays] = useState<StripDay[]>([]);
  const [stripAround, setStripAround] = useState<string | undefined>(undefined);
  // Bumped after Best, Throw out and Undo so the strip reloads its Event totals.
  const [stripRefresh, setStripRefresh] = useState(0);
  const refreshStrip = () => setStripRefresh((n) => n + 1);
  const [dayEvents, setDayEvents] = useState<NamedRef[]>([]);
  const belowLg = useBelowLg();
  const say = useCallback(
    (text: string) => setAnnouncement((a) => nextAnnouncement(a, text)),
    [],
  );

  const playerRef = useRef<VideoPlayerHandle>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const usedBoxes = useRef<string[]>([]);
  const clipsRef = useRef<Clip[]>([]);
  clipsRef.current = clips;
  const notesRef = useRef<Record<string, string>>({});
  notesRef.current = notes;

  // Boxes carried from the last kept clip (not drawn, so a ref).
  const carryRef = useRef<BoxCarry>(NO_CARRY);
  // Carried boxes shown as selected on one clip but not saved yet.
  const [preselect, setPreselect] = useState<Preselect>(NO_PRESELECT);
  const preselectRef = useRef<Preselect>(NO_PRESELECT);
  preselectRef.current = preselect;
  const clearCarry = () => {
    carryRef.current = nextCarry(carryRef.current, { type: 'newDay' });
    preselectRef.current = NO_PRESELECT;
    setPreselect(NO_PRESELECT);
  };

  const serial = useRef(createSerialQueue(setSaving));
  const enqueue = serial.current.enqueue;
  const busy = { get current() { return serial.current.isBusy(); } };

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    setDayEvents([]);
    Promise.all([shoeboxApi.getShoeboxes(), dayApi.get(day)])
      .then(([boxes, detail]) => {
        if (cancelled) return;
        setDayEvents(detail.day.events ?? []);
        // The queue is the day's long clips only; short clips go to the tray.
        const list = detail.clips;
        const shorts = detail.short_clips;
        setClips(list);
        setShortClips(shorts);
        setThrownOutBefore(detail.thrown_out ?? []);
        setNotes(seedNotes(list));
        setAllBoxes(boxes);
        setSlotIds(nextSlots(boxes.map((b) => b.id), []));
        setIndex(0);
        setUndoStack([]);
        usedBoxes.current = [];
        // Opening another day clears the carry.
        carryRef.current = nextCarry(carryRef.current, { type: 'newDay' });
        preselectRef.current = NO_PRESELECT;
        setPreselect(NO_PRESELECT);
        setPhase(
          list.length > 0 ? 'watching' : shorts.length > 0 ? 'short' : 'end',
        );
      })
      .catch(() => {
        if (!cancelled) setPhase('error');
      });
    return () => {
      cancelled = true;
    };
  }, [day]);

  // The strip is a separate request so a strip failure never blocks playback.
  useEffect(() => {
    let cancelled = false;
    setStripDays([]);
    setStripAround(undefined);
    loadAroundStrip(day)
      .then((res) => {
        if (cancelled) return;
        setStripDays(res.days);
        setStripAround(
          res.days.find((stripDay) => stripDay.is_around)?.date ?? day,
        );
      })
      .catch(() => {
        if (cancelled) return;
        setStripDays([]);
        setStripAround(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [day]);

  const clip: Clip | undefined = clips[index];

  /** Start the queue again from the end of day screen, with nothing carried over. */
  const restart = (detail: DayDetail, long: Clip[], shorts: Clip[]) => {
    // The page's Events are newer than the ones `detail` was loaded with.
    const list = long.map((c) => ({ ...c, events: dayEvents }));
    setClips(list);
    setShortClips(shorts);
    setThrownOutBefore(detail.thrown_out ?? []);
    setNotes(seedNotes(list));
    setIndex(0);
    setUndoStack([]);
    usedBoxes.current = [];
    clearCarry();
    setSlotIds(nextSlots(allBoxes.map((b) => b.id), []));
    setPhase(list.length > 0 ? 'watching' : 'short');
  };

  /**
   * "Watch them": only the clips that are still unreviewed. Long clips play
   * first; the short clips tray follows when there are any.
   */
  const watchUnreviewed = (detail: DayDetail) => {
    const unreviewed = (c: Clip) => c.reviewed_at === null;
    restart(detail, detail.clips.filter(unreviewed), detail.short_clips.filter(unreviewed));
  };

  /** "Play the day's keepers again": long and short keepers in one queue, no tray. */
  const playKeepers = (detail: DayDetail) => restart(detail, keepers(detail), []);

  const fail = useCallback(
    (what: string) => {
      const message = `Could not ${what}. The clip is still here.`;
      say(message);
      toast({ title: message, status: 'error', duration: 5000, isClosable: true });
    },
    [toast, say],
  );

  /** Move to another clip; Box slots change only here. */
  const goTo = useCallback((target: number, carry: BoxCarry) => {
    const landing = moveTo(target, clips.length);
    // Read now: React may run the updater after the ref is cleared below.
    const used = usedBoxes.current;
    const landingClip = clipsRef.current[landing.index];
    const pre = preselectFor(landingClip, carry);
    const changed = landing.index !== index;
    // A carried box must keep a numbered slot, so it shows as selected.
    const shown = changed && landingClip ? shownBoxIds(landingClip, pre) : [];
    setSlotIds((prev) => {
      const order = slotsOnClipChange(prev, used, index, landing.index);
      return changed ? slotsForLanding(order, shown) : order;
    });
    if (changed) usedBoxes.current = [];
    carryRef.current = carry;
    preselectRef.current = pre;
    setPreselect(pre);
    setPickerOpen(false);
    setPhase(landing.phase === 'end' && shortClips.length > 0 ? 'short' : landing.phase);
    setIndex(landing.index);
  }, [clips.length, index, shortClips.length]);

  const replaceClip = (updated: Clip) =>
    setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));

  /** Run one decision; it counts as done only after the request succeeds. */
  const decide = useCallback(
    (
      what: string,
      done: string,
      request: (c: Clip) => Promise<Clip>,
      after?: () => void,
    ) => {
      if (!clip) return Promise.resolve(false);
      const startIndex = index;
      const startId = clip.id;
      return enqueue(async () => {
        // The clip as it is now, after any earlier queued save.
        const current = clipsRef.current.find((c) => c.id === startId) ?? clip;
        const before: UndoEntry = {
          videoId: startId,
          index: startIndex,
          state: snapshotOf(current, notesRef.current),
        };
        return runDecision(before, () => request(current), {
          onSuccess: (updated, undoEntry) => {
            setAllBoxes((prev) => applyClipCounts(prev, current, updated));
            replaceClip(updated);
            setUndoStack((s) => [...s, undoEntry]);
            say(done);
            after?.();
          },
          onFailure: () => fail(what),
        });
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clip, index, fail, say],
  );

  const toggleBest = () =>
    decide('save Best', 'Saved', (c) => videoApi.setBest(c.id, !c.is_best), refreshStrip);

  const toggleBoxById = (box: Shoebox) => {
    const pre = preselectRef.current;
    if (clip && unsavedCarried(clip, pre).includes(box.id)) {
      // A carried box is not saved yet, so turning it off sends nothing.
      // Only a carried box the clip has not saved lands here, so the first
      // press turns it off on screen at once.
      const next = { ...pre, ids: toggleSelected(pre.ids, box.id) };
      preselectRef.current = next;
      setPreselect(next);
      say(`${box.name} off`);
      return Promise.resolve();
    }
    return decide('save the Box', 'Saved', async (c) => {
      if (c.boxes.some((b) => b.id === box.id)) {
        await shoeboxApi.removeVideoFromShoebox(box.id, c.id);
      } else {
        await shoeboxApi.addVideoToShoebox(box.id, c.id);
      }
      const all = await fetchAllClips((p) => videoApi.list(p), day);
      return all.find((x) => x.id === c.id) ?? c;
    }).then((ok) => {
      if (ok) usedBoxes.current = [box.id, ...usedBoxes.current];
    });
  };

  const boxForSlot = (slot: number): Shoebox | undefined => {
    const id = slotIds[slot - 1];
    return allBoxes.find((b) => b.id === id);
  };

  const saveNote = (value: string) => {
    if (!clip) return;
    const id = clip.id;
    void decide('save the note', 'Saved', (c) =>
      videoApi.setState(c.id, { ...snapshotOf(c, notesRef.current), note: value }),
    ).then((ok) => {
      if (ok) {
        notesRef.current = { ...notesRef.current, [id]: value };
        setNotes((n) => ({ ...n, [id]: value }));
      }
    });
  };

  const keepAndNext = () => {
    if (!clip) return;
    const carryOn = (boxIds: string[]) =>
      goTo(index + 1, nextCarry(carryRef.current, { type: 'next', boxIds }));
    // A reviewed clip (such as one Best just marked) still saves any carried
    // boxes it shows; only a clip with nothing unsaved moves on without a request.
    if (clip.reviewed_at && unsavedCarried(clip, preselectRef.current).length === 0) {
      carryOn(clip.boxes.map((b) => b.id));
      return;
    }
    let saved: string[] = [];
    void decide(
      'save',
      'Saved',
      (c) => {
        saved = shownBoxIds(c, preselectRef.current);
        // No unsaved carried box: Best, Note and boxes are already saved by
        // their own requests, so marking reviewed is all that is left.
        // markReviewed keeps the server's values instead of resending them.
        if (unsavedCarried(c, preselectRef.current).length === 0) {
          return videoApi.markReviewed(c.id);
        }
        // Carried boxes, Best, Note and reviewed go in one request.
        const { state } = nextSavePayload(c, index, saved, notesRef.current, new Date());
        return videoApi.setState(c.id, state);
      },
      () => carryOn(saved),
    );
  };

  // Throw out saves no carried box and keeps the carry as it was.
  const throwOut = () =>
    void decide('throw out the clip', 'Thrown out', (c) => videoApi.discard(c.id), () => {
      refreshStrip();
      goTo(index + 1, nextCarry(carryRef.current, { type: 'throwOut' }));
    });

  const goBack = () => {
    if (index > 0) goTo(index - 1, nextCarry(carryRef.current, { type: 'back' }));
  };

  const undo = () => {
    if (undoStack.length === 0) return;
    void enqueue(async () => {
      const entry = undoStack[undoStack.length - 1];
      try {
        const restored = await videoApi.setState(entry.videoId, entry.state);
        const before = clipsRef.current.find((c) => c.id === restored.id);
        if (before) setAllBoxes((prev) => applyClipCounts(prev, before, restored));
        setClips((prev) => prev.map((c) => (c.id === restored.id ? restored : c)));
        notesRef.current = { ...notesRef.current, [restored.id]: entry.state.note ?? '' };
        setNotes((n) => ({ ...n, [restored.id]: entry.state.note ?? '' }));
        setUndoStack((s) => s.slice(0, -1));
        refreshStrip();
        say('Undone');
        if (entry.index !== index || phase === 'end' || phase === 'short') {
          setPhase('watching');
          // Undo moves back, so the carry is cleared like Back.
          goTo(entry.index, nextCarry(carryRef.current, { type: 'back' }));
        }
      } catch {
        fail('undo');
      }
    });
  };

  const createBox = async (name: string) => {
    try {
      // The server's reply to a create has no counts, and a new Box is empty.
      const box = {
        ...(await shoeboxApi.createShoebox(name)),
        clip_count: 0,
        best_count: 0,
        total_duration_ms: 0,
        newest_day: null,
      };
      setAllBoxes((prev) => [...prev, box]);
      setPickerOpen(false);
      await toggleBoxById(box);
    } catch {
      fail('create the Box');
    }
  };

  const run = (action: WatchAction) => {
    if (!canRun(busy.current, saving)) return;
    if (phase === 'end' || phase === 'short') {
      if (action === 'undo') undo();
      return;
    }
    if (phase !== 'watching') return;
    if (typeof action === 'object') {
      const box = boxForSlot(action.slot);
      if (box) void toggleBoxById(box);
      return;
    }
    switch (action) {
      case 'togglePlay':
        playerRef.current?.togglePlay();
        break;
      case 'next':
        keepAndNext();
        break;
      case 'previous':
        goBack();
        break;
      case 'toggleBest':
        void toggleBest();
        break;
      case 'focusNote':
        noteRef.current?.focus();
        break;
      case 'leaveNote':
        if (pickerOpen) setPickerOpen(false);
        else noteRef.current?.blur();
        break;
      case 'throwOut':
        throwOut();
        break;
      case 'openBoxPicker':
        setPickerOpen(true);
        break;
      case 'undo':
        undo();
        break;
      case 'toggleHelp':
        setHelpOpen((o) => !o);
        break;
    }
  };

  // One window listener; it always calls the latest handlers.
  const runRef = useRef(run);
  runRef.current = run;
  const editingRef = useRef(editingNote);
  editingRef.current = editingNote;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Keys typed in the Event menu belong to the menu, not the clip.
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
      const action = keyToAction(
        e,
        editingRef.current || isEditableTarget(e.target),
      );
      if (action === null) return;
      e.preventDefault();
      runRef.current(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const status = (
    <Box role="status" aria-live="polite" sx={visuallyHidden}>
      <span key={announcement.seq}>{announcement.text}</span>
    </Box>
  );

  const strip = <AroundThisDay days={stripDays} around={stripAround ?? day} refreshKey={stripRefresh} />;

  const changeEvents = (saved: NamedRef[]) => {
    // A reply for a day the page has already left.
    if (dayRef.current !== day) return;
    setDayEvents(saved);
    // A day's Events apply to every clip filmed that day.
    setClips((prev) => prev.map((c) => ({ ...c, events: saved })));
  };

  const header = (
    <WatchHeader
      day={day}
      events={dayEvents}
      clipLine={
        phase === 'watching' && clip
          ? `Clip ${index + 1} of ${clips.length} · filmed ${clip.time_of_day.slice(0, 5)}`
          : undefined
      }
      dayAsText={phase === 'end' || phase === 'short'}
      onEventsChange={changeEvents}
    />
  );

  if (phase === 'loading') {
    return (
      <>
        {header}
        <Box p={6}>
          {status}
          {strip}
          <Spinner aria-label="Loading clips" />
        </Box>
      </>
    );
  }
  if (phase === 'error') {
    return (
      <>
        {header}
        <Box p={6}>
          {status}
          {strip}
          <Text>Could not load the clips for {day}.</Text>
        </Box>
      </>
    );
  }
  if (phase === 'short') {
    return (
      <>
        {header}
        {status}
        <ShortClipsTray
          clips={shortClips}
          onKept={(kept) => setShortClips((prev) => prev.filter((c) => c.id !== kept.id))}
          onDiscarded={(gone) => {
            const ids = new Set(gone.map((c) => c.id));
            setShortClips((prev) => prev.filter((c) => !ids.has(c.id)));
          }}
          onDone={() => setPhase('end')}
        >
          <Box>
            <Button
              {...quiet}
              onClick={undo}
              isDisabled={undoStack.length === 0 || saving}
              aria-keyshortcuts="U"
            >
              Undo
            </Button>
          </Box>
        </ShortClipsTray>
      </>
    );
  }
  if (phase === 'end') {
    return (
      <>
        {header}
        {status}
        <EndOfDay
          day={day}
          events={dayEvents}
          onEventsChange={changeEvents}
          onWatchThem={watchUnreviewed}
          onPlayKeepers={playKeepers}
          canUndo={undoStack.length > 0}
          saving={saving}
          onUndo={undo}
        />
      </>
    );
  }
  if (!clip) {
    return (
      <>
        {header}
        <Box p={6}>
          {status}
          {strip}
        </Box>
      </>
    );
  }

  const slots = slotIds
    .map((id) => allBoxes.find((b) => b.id === id))
    .filter((b): b is Shoebox => b !== undefined);

  const reviewedIds = new Set(clips.filter((c) => c.reviewed_at).map((c) => c.id));
  const bestIds = new Set(
    [...clips, ...thrownOutBefore].filter((c) => c.is_best).map((c) => c.id),
  );
  const thrownOutIds = new Set(clips.filter((c) => c.discarded_at).map((c) => c.id));
  const selectClip = (clipId: string) => {
    if (!canRun(busy.current, saving)) return;
    const target = clips.findIndex((c) => c.id === clipId);
    if (target < 0 || target === index) return;
    // A jump to a reviewed clip clears the carry; an unreviewed clip keeps it.
    const carry = clips[target].reviewed_at
      ? nextCarry(carryRef.current, { type: 'jump' })
      : carryRef.current;
    goTo(target, carry);
  };

  return (
    <>
    {header}
    <Box
      display="grid"
      w="full"
      px="32px"
      pb={belowLg ? '96px' : '24px'}
      gap="28px"
      gridTemplateColumns={{ base: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(320px, 1fr)' }}
      gridTemplateRows={{ base: 'auto', lg: 'auto 1fr' }}
      gridTemplateAreas={{
        base: '"player" "controls" "context"',
        lg: '"player controls" "context controls"',
      }}
      alignItems="start"
    >
      {status}
      <Box as="section" aria-label="Player" gridArea="player" minW={0}>
        <VideoPlayer
          ref={playerRef}
          videoId={clip.id}
          fileName={clip.file_name}
          poster={clip.thumbnail_path}
          onEnded={() => undefined}
        />
      </Box>
      <Box gridArea="controls" minW={0}>
        <ControlColumn
          ref={noteRef}
          position={index + 1}
          total={clips.length}
          fileName={clip.file_name}
          timeOfDay={clip.time_of_day}
          duration={durationLabel(clip.duration)}
          events={clip.events.map((e) => e.name)}
          boxes={shownBoxIds(clip, preselect)
            .map(
              (id) =>
                allBoxes.find((x) => x.id === id) ??
                (clip.boxes.find((b) => b.id === id) as Shoebox | undefined),
            )
            .filter((b): b is Shoebox => b !== undefined)}
          slots={slots}
          allBoxes={allBoxes}
          best={clip.is_best}
          note={noteFor(clip, notes)}
          saving={saving}
          canUndo={undoStack.length > 0}
          canPrevious={index > 0}
          pickerOpen={pickerOpen}
          helpOpen={helpOpen}
          onToggleBest={() => void toggleBest()}
          onToggleBox={(slot) => run({ type: 'toggleBox', slot })}
          onOpenPicker={() => setPickerOpen(true)}
          onClosePicker={() => setPickerOpen(false)}
          onPickBox={(box) => {
            setPickerOpen(false);
            void toggleBoxById(box);
          }}
          onCreateBox={(name) => void createBox(name)}
          onFocusNote={() => noteRef.current?.focus()}
          onSaveNote={saveNote}
          onEditingChange={setEditingNote}
          onThrowOut={throwOut}
          onNext={keepAndNext}
          onPrevious={goBack}
          onUndo={undo}
          onToggleHelp={() => setHelpOpen((o) => !o)}
        />
      </Box>
      <Box gridArea="context" minW={0}>
        <Box
          as="section"
          aria-label="This day"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="10px"
          p="16px 18px"
        >
          {strip}
          <ThisDay
            clips={clips}
            thrownOut={thrownOutBefore}
            currentClipId={clip.id}
            bestIds={bestIds}
            thrownOutIds={thrownOutIds}
            reviewedIds={reviewedIds}
            onSelect={selectClip}
          />
        </Box>
        <Text mt="12px" fontSize="13px" color="text.muted">
          {SHORTCUT_LINE}
        </Text>
      </Box>
    </Box>
    {belowLg && (
      <Flex
        role="toolbar"
        aria-label="Quick actions"
        position="fixed"
        bottom={0}
        left={0}
        right={0}
        zIndex="sticky"
        gap="12px"
        px="16px"
        py="12px"
        bg="bg.surface"
        borderTop="1px solid"
        borderColor="border.subtle"
      >
        <Button
          flex="1"
          minH="52px"
          variant="outline"
          aria-pressed={clip.is_best}
          isDisabled={saving}
          onClick={() => void toggleBest()}
        >
          Best
        </Button>
        <Button flex="1" minH="52px" variant="outline" isDisabled={saving} onClick={throwOut}>
          Throw out
        </Button>
        <Button flex="2" minH="52px" variant="primary" isDisabled={saving} onClick={keepAndNext}>
          Next clip
        </Button>
      </Flex>
    )}
    </>
  );
};

export default WatchDayPage;
