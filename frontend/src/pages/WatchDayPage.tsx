import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Heading, SimpleGrid, Spinner, Text, useToast } from '@chakra-ui/react';
import {
  shoeboxApi,
  videoApi,
  type Clip,
  type ClipState,
  type Shoebox,
} from '../api/client';
import { ControlColumn } from '../components/watch/ControlColumn';
import { VideoPlayer, type VideoPlayerHandle } from '../components/watch/VideoPlayer';
import { nextSlots } from '../review/boxSlots';
import {
  dayListParams,
  moveTo,
  runDecision,
  slotsOnClipChange,
  undoRequest,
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

function formatDuration(seconds?: number): string {
  if (seconds === undefined || seconds === null) return 'unknown';
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stateOf(clip: Clip, note: string | null): ClipState {
  return {
    box_ids: clip.boxes.map((b) => b.id),
    is_best: clip.is_best,
    note,
    discarded: clip.discarded_at !== null,
    reviewed_at: clip.reviewed_at,
  };
}

const WatchDayPage: React.FC = () => {
  const { day = '' } = useParams<{ day: string }>();
  const toast = useToast();

  const [phase, setPhase] = useState<Phase>('loading');
  const [clips, setClips] = useState<Clip[]>([]);
  const [index, setIndex] = useState(0);
  const [allBoxes, setAllBoxes] = useState<Shoebox[]>([]);
  const [slotIds, setSlotIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const playerRef = useRef<VideoPlayerHandle>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const usedBoxes = useRef<string[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    Promise.all([
      videoApi.list(dayListParams(day)),
      shoeboxApi.getShoeboxes(),
    ])
      .then(([list, boxes]) => {
        if (cancelled) return;
        setClips(list);
        setAllBoxes(boxes);
        setSlotIds(nextSlots(boxes.map((b) => b.id), []));
        setIndex(0);
        setUndoStack([]);
        usedBoxes.current = [];
        setPhase(list.length > 0 ? 'watching' : 'end');
      })
      .catch(() => {
        if (!cancelled) setPhase('error');
      });
    return () => {
      cancelled = true;
    };
  }, [day]);

  const clip: Clip | undefined = clips[index];

  const fail = useCallback(
    (what: string) => {
      const message = `Could not ${what}. The clip is still here.`;
      setAnnouncement(message);
      toast({ title: message, status: 'error', duration: 5000, isClosable: true });
    },
    [toast],
  );

  /** Move to another clip; Box slots change only here. */
  const goTo = useCallback((target: number) => {
    const landing = moveTo(target, clips.length);
    setSlotIds((prev) => slotsOnClipChange(prev, usedBoxes.current, index, landing.index));
    if (landing.index !== index) usedBoxes.current = [];
    setPickerOpen(false);
    setPhase(landing.phase);
    setIndex(landing.index);
  }, [clips.length, index]);

  const replaceClip = (updated: Clip) =>
    setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));

  /** Run one decision; it counts as done only after the request succeeds. */
  const decide = useCallback(
    async (
      what: string,
      done: string,
      request: (c: Clip) => Promise<Clip>,
      after?: () => void,
    ) => {
      if (!clip || busy.current) return false;
      busy.current = true;
      setSaving(true);
      const before: UndoEntry = {
        videoId: clip.id,
        index,
        state: stateOf(clip, notes[clip.id] ?? null),
      };
      try {
        return await runDecision(before, () => request(clip), {
          onSuccess: (updated, undoEntry) => {
            replaceClip(updated);
            setUndoStack((s) => [...s, undoEntry]);
            setAnnouncement(done);
            after?.();
          },
          onFailure: () => fail(what),
        });
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [clip, index, notes, fail],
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
      const [fresh] = await videoApi.list(dayListParams(day)).then((l) =>
        l.filter((x) => x.id === c.id),
      );
      return fresh ?? c;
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
      videoApi.setState(c.id, stateOf(c, value)),
    ).then((ok) => {
      if (ok) setNotes((n) => ({ ...n, [id]: value }));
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

  const undo = async () => {
    const req = undoRequest(undoStack);
    if (!req || busy.current) return;
    const entry = undoStack[undoStack.length - 1];
    busy.current = true;
    setSaving(true);
    try {
      const restored = await videoApi.setState(entry.videoId, entry.state);
      setClips((prev) => prev.map((c) => (c.id === restored.id ? restored : c)));
      setNotes((n) => ({ ...n, [restored.id]: entry.state.note ?? '' }));
      setUndoStack((s) => s.slice(0, -1));
      setAnnouncement('Undone');
      if (entry.index !== index || phase === 'end') {
        setPhase('watching');
        goTo(entry.index);
      }
    } catch {
      fail('undo');
    } finally {
      busy.current = false;
      setSaving(false);
    }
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
        void undo();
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
      {announcement}
    </Box>
  );

  if (phase === 'loading') {
    return (
      <Box p={6}>
        {status}
        <Spinner aria-label="Loading clips" />
      </Box>
    );
  }
  if (phase === 'error') {
    return (
      <Box p={6}>
        {status}
        <Text>Could not load the clips for {day}.</Text>
      </Box>
    );
  }
  if (phase === 'end' || !clip) {
    return (
      <Box p={6}>
        {status}
        <Heading size="md">End of {day}</Heading>
        <Text>Summary comes next.</Text>
      </Box>
    );
  }

  const slots = slotIds
    .map((id) => allBoxes.find((b) => b.id === id))
    .filter((b): b is Shoebox => b !== undefined);

  return (
    <Box p={4}>
      {status}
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
          duration={formatDuration(clip.duration)}
          events={clip.events.map((e) => e.name)}
          boxes={clip.boxes.map(
            (b) => allBoxes.find((x) => x.id === b.id) ?? ({ ...b } as Shoebox),
          )}
          slots={slots}
          allBoxes={allBoxes}
          best={clip.is_best}
          note={notes[clip.id] ?? ''}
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
          onUndo={() => void undo()}
          onToggleHelp={() => setHelpOpen((o) => !o)}
        />
      </SimpleGrid>
    </Box>
  );
};

export default WatchDayPage;
