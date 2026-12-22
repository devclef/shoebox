import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Button, SimpleGrid, Spinner, Text, useToast } from '@chakra-ui/react';
import {
  dayApi,
  shoeboxApi,
  videoApi,
  type Clip,
  type DayDetail,
  type Shoebox,
  type StripDay,
} from '../api/client';
import { AroundThisDay } from '../components/watch/AroundThisDay';
import { ControlColumn } from '../components/watch/ControlColumn';
import { EndOfDay } from '../components/watch/EndOfDay';
import { ShortClipsTray } from '../components/watch/ShortClipsTray';
import { ThisDay } from '../components/watch/ThisDay';
import { VideoPlayer, type VideoPlayerHandle } from '../components/watch/VideoPlayer';
import { nextSlots } from '../review/boxSlots';
import {
  canRun,
  createSerialQueue,
  durationLabel,
  fetchAllClips,
  moveTo,
  nextAnnouncement,
  noteFor,
  seedNotes,
  snapshotOf,
  type Announcement,
  runDecision,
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

/** Load the 14-day strip centred on the route day. */
export function loadAroundStrip(
  day: string,
): Promise<{ around: string; days: StripDay[] }> {
  return dayApi.strip(day, 14);
}

const WatchDayPage: React.FC = () => {
  const { day = '' } = useParams<{ day: string }>();
  const toast = useToast();

  const [phase, setPhase] = useState<Phase>('loading');
  const [clips, setClips] = useState<Clip[]>([]);
  const [shortClips, setShortClips] = useState<Clip[]>([]);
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

  const serial = useRef(createSerialQueue(setSaving));
  const enqueue = serial.current.enqueue;
  const busy = { get current() { return serial.current.isBusy(); } };

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    Promise.all([shoeboxApi.getShoeboxes(), dayApi.get(day)])
      .then(([boxes, detail]) => {
        if (cancelled) return;
        // The queue is the day's long clips only; short clips go to the tray.
        const list = detail.clips;
        const shorts = detail.short_clips;
        setClips(list);
        setShortClips(shorts);
        setNotes(seedNotes(list));
        setAllBoxes(boxes);
        setSlotIds(nextSlots(boxes.map((b) => b.id), []));
        setIndex(0);
        setUndoStack([]);
        usedBoxes.current = [];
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

  /**
   * "Watch them" from the end-of-day summary: restart the queue with the
   * clips that are still unreviewed. Long clips play first; the short clips
   * tray follows when there are any.
   */
  const watchUnreviewed = (detail: DayDetail) => {
    const list = detail.clips.filter((c) => c.reviewed_at === null);
    const shorts = detail.short_clips.filter((c) => c.reviewed_at === null);
    setClips(list);
    setShortClips(shorts);
    setNotes(seedNotes(list));
    setIndex(0);
    setUndoStack([]);
    usedBoxes.current = [];
    setSlotIds(nextSlots(allBoxes.map((b) => b.id), []));
    setPhase(list.length > 0 ? 'watching' : 'short');
  };

  const fail = useCallback(
    (what: string) => {
      const message = `Could not ${what}. The clip is still here.`;
      say(message);
      toast({ title: message, status: 'error', duration: 5000, isClosable: true });
    },
    [toast, say],
  );

  /** Move to another clip; Box slots change only here. */
  const goTo = useCallback((target: number) => {
    const landing = moveTo(target, clips.length);
    setSlotIds((prev) => slotsOnClipChange(prev, usedBoxes.current, index, landing.index));
    if (landing.index !== index) usedBoxes.current = [];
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
    decide('save Best', 'Saved', (c) => videoApi.setBest(c.id, !c.is_best));

  const toggleBoxById = (box: Shoebox) =>
    decide('save the Box', 'Saved', async (c) => {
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
    if (clip.reviewed_at) {
      goTo(index + 1);
      return;
    }
    void decide('save', 'Saved', (c) => videoApi.markReviewed(c.id), () =>
      goTo(index + 1),
    );
  };

  const throwOut = () =>
    void decide('throw out the clip', 'Thrown out', (c) => videoApi.discard(c.id), () =>
      goTo(index + 1),
    );

  const undo = () => {
    if (undoStack.length === 0) return;
    void enqueue(async () => {
      const entry = undoStack[undoStack.length - 1];
      try {
        const restored = await videoApi.setState(entry.videoId, entry.state);
        setClips((prev) => prev.map((c) => (c.id === restored.id ? restored : c)));
        notesRef.current = { ...notesRef.current, [restored.id]: entry.state.note ?? '' };
        setNotes((n) => ({ ...n, [restored.id]: entry.state.note ?? '' }));
        setUndoStack((s) => s.slice(0, -1));
        say('Undone');
        if (entry.index !== index || phase === 'end' || phase === 'short') {
          setPhase('watching');
          goTo(entry.index);
        }
      } catch {
        fail('undo');
      }
    });
  };

  const createBox = async (name: string) => {
    try {
      const box = await shoeboxApi.createShoebox(name);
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
        if (index > 0) goTo(index - 1);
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

  const strip = <AroundThisDay days={stripDays} around={stripAround ?? day} />;

  if (phase === 'loading') {
    return (
      <Box p={6}>
        {status}
        {strip}
        <Spinner aria-label="Loading clips" />
      </Box>
    );
  }
  if (phase === 'error') {
    return (
      <Box p={6}>
        {status}
        {strip}
        <Text>Could not load the clips for {day}.</Text>
      </Box>
    );
  }
  if (phase === 'short') {
    return (
      <Box p={6}>
        {status}
        {strip}
        <ShortClipsTray
          clips={shortClips}
          onKept={(kept) => setShortClips((prev) => prev.filter((c) => c.id !== kept.id))}
          onDiscarded={(gone) => {
            const ids = new Set(gone.map((c) => c.id));
            setShortClips((prev) => prev.filter((c) => !ids.has(c.id)));
          }}
          onDone={() => setPhase('end')}
        />
        <Button
          mt={3}
          onClick={undo}
          isDisabled={undoStack.length === 0 || saving}
          aria-keyshortcuts="U"
        >
          Undo
        </Button>
      </Box>
    );
  }
  if (phase === 'end') {
    return (
      <Box p={6}>
        {status}
        {strip}
        <EndOfDay day={day} onWatchThem={watchUnreviewed} />
        <Button
          mt={3}
          onClick={undo}
          isDisabled={undoStack.length === 0 || saving}
          aria-keyshortcuts="U"
        >
          Undo
        </Button>
      </Box>
    );
  }
  if (!clip) {
    return (
      <Box p={6}>
        {status}
        {strip}
      </Box>
    );
  }

  const slots = slotIds
    .map((id) => allBoxes.find((b) => b.id === id))
    .filter((b): b is Shoebox => b !== undefined);

  const reviewedIds = new Set(clips.filter((c) => c.reviewed_at).map((c) => c.id));
  const selectClip = (clipId: string) => {
    if (!canRun(busy.current, saving)) return;
    const target = clips.findIndex((c) => c.id === clipId);
    if (target >= 0 && target !== index) goTo(target);
  };

  return (
    <Box p={4}>
      {status}
      {strip}
      <ThisDay
        clips={clips}
        currentClipId={clip.id}
        reviewedIds={reviewedIds}
        onSelect={selectClip}
      />
      <SimpleGrid columns={{ base: 1, lg: 3 }} spacing={4}>
        <Box gridColumn={{ lg: 'span 2' }}>
          <VideoPlayer
            ref={playerRef}
            videoId={clip.id}
            fileName={clip.file_name}
            poster={clip.thumbnail_path}
            onEnded={() => undefined}
          />
        </Box>
        <ControlColumn
          ref={noteRef}
          position={index + 1}
          total={clips.length}
          fileName={clip.file_name}
          timeOfDay={clip.time_of_day}
          duration={durationLabel(clip.duration)}
          events={clip.events.map((e) => e.name)}
          boxes={clip.boxes.map(
            (b) => allBoxes.find((x) => x.id === b.id) ?? ({ ...b } as Shoebox),
          )}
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
          onPrevious={() => index > 0 && goTo(index - 1)}
          onUndo={undo}
          onToggleHelp={() => setHelpOpen((o) => !o)}
        />
      </SimpleGrid>
    </Box>
  );
};

export default WatchDayPage;
