import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  Flex,
  FormLabel,
  Heading,
  Image,
  Input,
  SimpleGrid,
  Spinner,
  Stack,
  Text,
  Textarea,
  useToast,
} from '@chakra-ui/react';
import {
  dayApi,
  eventSpanApi,
  videoApi,
  type Clip,
  type DayDetail,
  type DaysResponse,
  type EventSummary,
  type NamedRef,
  type StripDay,
} from '../../api/client';
import {
  countsLine,
  eventSizeLine,
  firstLine,
  keepers,
  nextNewDay,
  stillEvents,
  topBox,
} from '../../review/endOfDay';
import { formatLongDay, localToday } from '../../review/format';
import { serverErrorText } from '../../review/serverError';
import { BoxCard } from '../BoxCard';
import { MAX_NOTE_LENGTH, NOTE_PLACEHOLDER } from './NoteField';

export interface EndOfDayProps {
  /** The day from the /watch/:day route. */
  day: string;
  /** The day's Events, shared with the page header's pills. */
  events: NamedRef[];
  /** Called with the day's Events after a save. */
  onEventsChange: (events: NamedRef[]) => void;
  /** Called with the latest day when "Watch them" is chosen. */
  onWatchThem: (detail: DayDetail) => void;
  /** Called with the latest day when the keepers should play again. */
  onPlayKeepers: (detail: DayDetail) => void;
  canUndo: boolean;
  /** A save is running, so Undo has to wait. */
  saving: boolean;
  onUndo: () => void;
}

const loadErrorMessage = 'Could not load the end of day summary.';

/** The strip puts half its days before the day, so this looks back 30 days. */
const STILL_STRIP_DAYS = 60;

/**
 * Run a request inside an effect. Returns the effect's cleanup, which drops a
 * reply that arrives after the day changed or the screen closed.
 */
function load<T>(request: Promise<T>, onLoaded: (value: T) => void, onFailed?: () => void) {
  let current = true;
  request.then(
    (value) => current && onLoaded(value),
    () => current && onFailed?.(),
  );
  return () => {
    current = false;
  };
}

/** Long names wrap instead of running off a phone screen. */
const wrapping = { h: 'auto', py: '8px', whiteSpace: 'normal' } as const;

/** A low-key action, such as Undo. */
export const quiet = {
  ...wrapping,
  variant: 'ghost',
  color: 'text.secondary',
  fontWeight: 500,
  _hover: { bg: 'bg.raised', color: 'text.primary' },
  _active: { bg: 'bg.raised' },
} as const;

/** A screen's main action. */
export const big = { ...wrapping, minH: '56px', px: '24px', fontSize: '17px' } as const;

/** The centred column of the short clips and end of day screens. */
export function DayColumn({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack
      as="section"
      aria-label={label}
      maxW="760px"
      mx="auto"
      px="20px"
      pt="56px"
      pb="56px"
      spacing="36px"
    >
      {children}
    </Stack>
  );
}

/** The one `h1` of a DayColumn screen. */
export function DayTitle({ children }: { children: ReactNode }) {
  return (
    <Heading as="h1" fontSize="44px" fontWeight={700} lineHeight="1.15" color="text.primary">
      {children}
    </Heading>
  );
}

interface DayEventsProps extends Pick<EndOfDayProps, 'day' | 'events' | 'onEventsChange'> {
  /** The Event's clip count changes with this, so its size is read again. */
  thrownOut: number;
}

/** "What was this day?": puts the day in Events. Nothing is sent before a click. */
function DayEvents({ day, events, onEventsChange, thrownOut }: DayEventsProps) {
  const [strip, setStrip] = useState<StripDay[]>([]);
  // The Event last added here; `from` is the earlier day when "Still" added it.
  const [added, setAdded] = useState<{ id: string; from: string | null } | null>(null);
  const [size, setSize] = useState<EventSummary | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savingRef = useRef(false);
  const newEventRef = useRef<HTMLButtonElement>(null);
  const eventsRef = useRef(events);
  eventsRef.current = events;

  const eventsKey = events.map((e) => e.id).join(' ');
  const shown = events.find((e) => e.id === added?.id) ?? events[0];
  const shownId = shown?.id;

  // Changing the day's Events can move an Event's last day, so read it again.
  // Without the strip there is only no "Still" chip.
  useEffect(
    () => load(dayApi.strip(day, STILL_STRIP_DAYS), (res) => setStrip(res.days)),
    [day, eventsKey],
  );

  useEffect(() => {
    // An Event taken off and put back later was not carried over.
    setAdded((a) => (a && eventsRef.current.some((e) => e.id === a.id) ? a : null));
  }, [eventsKey]);

  // Without the summary there is only no size line.
  useEffect(() => {
    setSize(null);
    return shownId ? load(eventSpanApi.summary(shownId), setSize) : undefined;
  }, [shownId, eventsKey, thrownOut]);

  /** Run one save at a time; the chips change only after it succeeds. */
  const save = async (request: () => Promise<NamedRef[]>, onSaved?: () => void) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const saved = await request();
      // The server has it, so tell the page even if this screen just closed.
      // The page itself drops a reply for a day it has left.
      onEventsChange(saved.map(({ id, name: savedName }) => ({ id, name: savedName })));
      onSaved?.();
    } catch (err) {
      setError(serverErrorText(err) ?? 'Could not save the Event.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const ids = events.map((e) => e.id);
  const still = stillEvents(strip, day, events);

  const closeForm = () => {
    setNaming(false);
    setName('');
    newEventRef.current?.focus();
  };

  const createEvent = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    let createdId = '';
    void save(
      async () => {
        const created = await eventSpanApi.create({ name: trimmed, first_day: day, last_day: day });
        createdId = created.id;
        return [...eventsRef.current.filter((x) => x.id !== created.id), created];
      },
      () => {
        setAdded({ id: createdId, from: null });
        closeForm();
      },
    );
  };

  const chip = { ...wrapping, variant: 'chip', 'aria-disabled': saving } as const;

  return (
    <Box as="section" aria-labelledby="day-events-title">
      <Heading id="day-events-title" as="h2" fontSize="20px" fontWeight={700} mb="14px">
        What was this day?
      </Heading>
      <Flex gap="10px" wrap="wrap">
        {still?.events.map((ev) => (
          <Button
            key={`still-${ev.id}`}
            {...chip}
            onClick={() =>
              void save(
                () => dayApi.setEvents(day, [...ids, ev.id]),
                () => setAdded({ id: ev.id, from: still.date }),
              )
            }
          >
            Still {ev.name}
          </Button>
        ))}
        {events.map((ev) => (
          <Button
            key={ev.id}
            {...chip}
            aria-pressed={true}
            onClick={() =>
              void save(() => dayApi.setEvents(day, ids.filter((id) => id !== ev.id)))
            }
          >
            {ev.name}
          </Button>
        ))}
        <Button
          ref={newEventRef}
          {...chip}
          aria-expanded={naming}
          onClick={() => setNaming((open) => !open)}
        >
          A new event
        </Button>
        <Button {...chip} onClick={() => void save(() => dayApi.setEvents(day, []))}>
          Just an ordinary day
        </Button>
      </Flex>
      {naming && (
        <Box as="form" mt="16px" onSubmit={createEvent}>
          <FormLabel htmlFor="new-event-name">Name of the event</FormLabel>
          <Flex gap="10px" wrap="wrap">
            <Input
              id="new-event-name"
              autoFocus
              autoComplete="off"
              flex="1 1 220px"
              w="auto"
              h="44px"
              borderColor="border.control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeForm();
              }}
            />
            <Button type="submit" variant="primary" aria-disabled={saving}>
              Save event
            </Button>
          </Flex>
        </Box>
      )}
      {error && (
        <Text role="alert" mt="12px" fontSize="14px" color="text.primary">
          {error}
        </Text>
      )}
      {shown && size && (
        <Text mt="12px" fontSize="13px" color="text.muted">
          {eventSizeLine(size.day_count, size.clip_count, added?.id === shownId ? added?.from : null)}
        </Text>
      )}
    </Box>
  );
}

/** The way on: the next new day, or Home when there is none. */
function WayOn({ day }: { day: string }) {
  const [days, setDays] = useState<DaysResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => load(dayApi.list(localToday()), setDays, () => setFailed(true)), []);

  const next = days ? nextNewDay(days.new, day) : null;
  const bigLink = { ...big, as: RouterLink };

  return (
    <Flex as="nav" aria-label="Where to next" minH="56px" align="center" gap="14px" wrap="wrap">
      {!days && !failed && <Text color="text.muted">Looking for the next day…</Text>}
      {failed && (
        <>
          <Text color="text.secondary">Could not look for the next day.</Text>
          <Button {...bigLink} to="/">
            Go to Home
          </Button>
        </>
      )}
      {next && (
        <Button {...bigLink} variant="primary" to={`/watch/${next}`}>
          Next: {formatLongDay(next)}
        </Button>
      )}
      {days && !next && (
        <>
          <Button {...bigLink} variant="primary" to="/">
            You&apos;re caught up. Done for today
          </Button>
          {days.older.day_count > 0 && (
            <Button {...bigLink} variant="outline" to="/">
              A day from the older pile
            </Button>
          )}
        </>
      )}
    </Flex>
  );
}

/** The end of day screen (R4). Every day starts with its own fresh state. */
export function EndOfDay(props: EndOfDayProps) {
  return <EndOfDayScreen key={props.day} {...props} />;
}

/**
 * Loads its own copy of the day so the counts, the thrown-out clips and the
 * note are current when the watch flow reaches it.
 */
function EndOfDayScreen({
  day,
  events,
  onEventsChange,
  onWatchThem,
  onPlayKeepers,
  canUndo,
  saving,
  onUndo,
}: EndOfDayProps) {
  const toast = useToast();
  const [detail, setDetail] = useState<DayDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [showThrownOut, setShowThrownOut] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const alive = useRef(true);
  const noteFocused = useRef(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /**
   * Fetch the day. The first load shows a spinner and a request error; later
   * refreshes keep the summary on screen. False only when the request failed,
   * not when a newer one replaced it.
   */
  const fetchDay = useCallback(
    async (initial: boolean): Promise<boolean> => {
      const seq = ++requestSeq.current;
      if (initial) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const next = await dayApi.get(day, localToday());
        if (seq !== requestSeq.current) return true;
        setDetail(next);
        if (!noteFocused.current) setNote(next.note ?? '');
        setLoadError(null);
        setActionError(null);
        return true;
      } catch {
        if (seq !== requestSeq.current) return true;
        if (initial) setLoadError(loadErrorMessage);
        return false;
      } finally {
        if (seq === requestSeq.current && initial) setLoading(false);
      }
    },
    [day],
  );

  useEffect(() => {
    void fetchDay(true);
    return () => {
      // Ignore a response that arrives after the day or the screen changed.
      requestSeq.current += 1;
    };
  }, [fetchDay]);

  const reportError = (title: string) => {
    if (!alive.current) return;
    setActionError(title);
    toast({ title, status: 'error', duration: 5000, isClosable: true });
  };

  const restore = async (clip: Clip) => {
    setRestoringId(clip.id);
    setActionError(null);
    try {
      await videoApi.restore(clip.id);
    } catch {
      reportError('Could not undo the throw out.');
      if (alive.current) setRestoringId(null);
      return;
    }
    const refreshed = await fetchDay(false);
    if (!refreshed) reportError('Could not refresh the day.');
    if (alive.current) setRestoringId(null);
  };

  const saveNote = async () => {
    if (!detail || note === (detail.note ?? '')) return;
    setSavingNote(true);
    setActionError(null);
    try {
      await dayApi.setNote(day, note);
      const refreshed = await fetchDay(false);
      if (!refreshed) reportError('Could not refresh the day.');
    } catch {
      reportError('Could not save the day note.');
    } finally {
      if (alive.current) setSavingNote(false);
    }
  };

  const thrownOut = detail?.thrown_out ?? [];
  const biggestBox = detail && topBox(detail.summary.boxed);

  return (
    <DayColumn label="End of day">
      <Box>
        {detail && (
          <Flex align="center" gap="14px" wrap="wrap" mb="6px">
            <Text fontSize="15px" color="text.muted">
              {firstLine(detail.summary.still_unreviewed)}
            </Text>
            {detail.summary.still_unreviewed > 0 && (
              <Button size="sm" onClick={() => onWatchThem(detail)}>
                Watch them
              </Button>
            )}
          </Flex>
        )}
        <DayTitle>That&apos;s {formatLongDay(day)}</DayTitle>
        {detail && (
          <Text mt="10px" fontSize="17px" color="text.secondary">
            {countsLine(detail.summary)}
          </Text>
        )}
        {loading && <Spinner mt="20px" aria-label="Loading end of day" />}
        {(loadError || actionError) && (
          <Text role="alert" mt="14px" color="text.primary">
            {loadError ?? actionError}
          </Text>
        )}
      </Box>

      {detail && (
        <DayEvents
          day={day}
          events={events}
          onEventsChange={onEventsChange}
          thrownOut={thrownOut.length}
        />
      )}

      {detail && detail.summary.boxed.length > 0 && (
        <SimpleGrid
          as="section"
          aria-label="Boxes from this day"
          columns={{ base: 1, sm: 3 }}
          spacing="18px"
        >
          {detail.summary.boxed.map((box) => (
            <BoxCard
              key={box.id}
              size="sm"
              name={box.name}
              detail={`${box.count} added`}
              to={`/boxes/${box.id}`}
            />
          ))}
        </SimpleGrid>
      )}

      {detail && (
        <Box>
          <FormLabel htmlFor="day-note" fontSize="20px" fontWeight={700} mb="12px">
            Write on the back of the day
          </FormLabel>
          <Textarea
            id="day-note"
            aria-describedby="day-note-help"
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            placeholder={NOTE_PLACEHOLDER}
            rows={3}
            fontFamily="note"
            fontSize="27px"
            borderColor="border.control"
            aria-busy={savingNote}
            onChange={(e) => setNote(e.target.value)}
            onFocus={() => {
              noteFocused.current = true;
            }}
            onBlur={() => {
              noteFocused.current = false;
              void saveNote();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur();
            }}
          />
          <Text id="day-note-help" mt="8px" fontSize="13px" color="text.muted">
            Optional. It stays with every clip from this day.
          </Text>
        </Box>
      )}

      <WayOn day={day} />

      {detail && (
        <Box borderTop="1px solid" borderColor="border.subtle" pt="20px">
          <Flex gap="8px" wrap="wrap">
            {keepers(detail).length > 0 && (
              <Button {...quiet} onClick={() => onPlayKeepers(detail)}>
                Play the day&apos;s keepers again
              </Button>
            )}
            {biggestBox && (
              <Button {...quiet} as={RouterLink} to={`/boxes/${biggestBox.id}`}>
                Open {biggestBox.name}
              </Button>
            )}
            {thrownOut.length > 0 && (
              <Button
                {...quiet}
                aria-expanded={showThrownOut}
                onClick={() => setShowThrownOut((open) => !open)}
              >
                See the {thrownOut.length} thrown out
              </Button>
            )}
            {canUndo && (
              <Button {...quiet} isDisabled={saving} aria-keyshortcuts="U" onClick={onUndo}>
                Undo
              </Button>
            )}
          </Flex>
          {showThrownOut && thrownOut.length > 0 && (
            <SimpleGrid
              as="section"
              aria-label="Thrown out clips"
              columns={{ base: 1, sm: 2, md: 3 }}
              spacing="14px"
              mt="16px"
            >
              {thrownOut.map((clip) => (
                <Box key={clip.id} bg="bg.surface" borderRadius="8px" p="10px">
                  <Image
                    src={clip.thumbnail_path}
                    alt={clip.file_name}
                    w="100%"
                    h="96px"
                    objectFit="cover"
                    borderRadius="4px"
                    bg="bg.raised"
                  />
                  <Text fontSize="13px" noOfLines={1} my="8px">
                    {clip.file_name}
                  </Text>
                  <Button
                    size="sm"
                    isDisabled={restoringId !== null}
                    onClick={() => void restore(clip)}
                  >
                    Undo throw out
                  </Button>
                </Box>
              ))}
            </SimpleGrid>
          )}
        </Box>
      )}
    </DayColumn>
  );
}

export default EndOfDay;
