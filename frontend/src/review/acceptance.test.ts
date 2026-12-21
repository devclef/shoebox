import { describe, expect, it } from 'vitest';
import { nextSlots } from './boxSlots';
import { isEditableTarget, keyToAction, type WatchAction } from './keymap';

type KeyModifiers = {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

function event(key: string, modifiers: KeyModifiers = {}) {
  return {
    key,
    ctrlKey: modifiers.ctrlKey ?? false,
    metaKey: modifiers.metaKey ?? false,
    altKey: modifiers.altKey ?? false,
  };
}

function assertNever(value: never): never {
  throw new Error(`Unhandled WatchAction: ${JSON.stringify(value)}`);
}

// Compile-time exhaustiveness: a new WatchAction variant without a case
// leaves a non-never value here and fails tsc.
function actionName(action: WatchAction): string {
  if (typeof action === 'object') {
    switch (action.type) {
      case 'toggleBox':
        return `toggleBox ${action.slot}`;
      default:
        return assertNever(action.type);
    }
  }

  switch (action) {
    case 'togglePlay':
      return 'togglePlay';
    case 'next':
      return 'next';
    case 'previous':
      return 'previous';
    case 'toggleBest':
      return 'toggleBest';
    case 'focusNote':
      return 'focusNote';
    case 'leaveNote':
      return 'leaveNote';
    case 'throwOut':
      return 'throwOut';
    case 'openBoxPicker':
      return 'openBoxPicker';
    case 'undo':
      return 'undo';
    case 'toggleHelp':
      return 'toggleHelp';
    default:
      return assertNever(action);
  }
}

type FakeElementInit = {
  tagName?: string;
  isContentEditable?: boolean;
  contentEditable?: string | boolean;
  contenteditable?: string | null;
  parentElement?: EventTarget | null;
};

function fakeElement(init: FakeElementInit): EventTarget {
  const { contenteditable, ...rest } = init;
  return {
    ...rest,
    getAttribute: (name: string) =>
      name === 'contenteditable' ? (contenteditable ?? null) : null,
  } as unknown as EventTarget;
}

const d74Cases: Array<{ key: string; action: WatchAction }> = [
  { key: ' ', action: 'togglePlay' },
  { key: 'ArrowRight', action: 'next' },
  { key: 'l', action: 'next' },
  { key: 'L', action: 'next' },
  { key: 'ArrowLeft', action: 'previous' },
  { key: 'h', action: 'previous' },
  { key: 'H', action: 'previous' },
  { key: 'b', action: 'toggleBest' },
  { key: 'B', action: 'toggleBest' },
  { key: 'f', action: 'toggleBest' },
  { key: 'F', action: 'toggleBest' },
  { key: 'n', action: 'focusNote' },
  { key: 'N', action: 'focusNote' },
  { key: 'Escape', action: 'leaveNote' },
  { key: 'x', action: 'throwOut' },
  { key: 'X', action: 'throwOut' },
  { key: '/', action: 'openBoxPicker' },
  { key: 'u', action: 'undo' },
  { key: 'U', action: 'undo' },
  { key: '?', action: 'toggleHelp' },
  ...Array.from({ length: 9 }, (_, index) => ({
    key: String(index + 1),
    action: { type: 'toggleBox', slot: index + 1 } as WatchAction,
  })),
];

const modifierCases: Array<[string, KeyModifiers]> = [
  ['Ctrl', { ctrlKey: true }],
  ['Meta', { metaKey: true }],
  ['Alt', { altKey: true }],
];

describe('ticket #173 acceptance', () => {
  describe('D7.4 keyboard map', () => {
    it.each(d74Cases)('maps $key to $action', ({ key, action }) => {
      expect(keyToAction(event(key), false)).toEqual(action);
    });

    it.each(modifierCases)('returns null with %s held', (_, modifiers) => {
      for (const { key } of d74Cases) {
        expect(keyToAction(event(key, modifiers), false)).toBeNull();
      }
    });

    it('returns only leaveNote for Escape while editing', () => {
      expect(keyToAction(event('Escape'), true)).toBe('leaveNote');

      for (const { key } of d74Cases) {
        if (key !== 'Escape') {
          expect(keyToAction(event(key), true)).toBeNull();
        }
      }
    });
  });

  describe('isEditableTarget', () => {
    it.each(['INPUT', 'TEXTAREA', 'SELECT'])('is true for %s', (tagName) => {
      expect(isEditableTarget(fakeElement({ tagName }))).toBe(true);
    });

    it.each(['', 'true', 'plaintext-only'])(
      'is true for contenteditable=%j',
      (contenteditable) => {
        expect(
          isEditableTarget(fakeElement({ tagName: 'DIV', contenteditable }))
        ).toBe(true);
      }
    );

    it('is true for the isContentEditable and contentEditable properties', () => {
      expect(
        isEditableTarget(
          fakeElement({ tagName: 'DIV', isContentEditable: true })
        )
      ).toBe(true);
      expect(
        isEditableTarget(
          fakeElement({ tagName: 'DIV', contentEditable: 'true' })
        )
      ).toBe(true);
    });

    it('is true through an editable ancestor', () => {
      const parent = fakeElement({ tagName: 'DIV', contenteditable: 'true' });
      const child = fakeElement({ tagName: 'SPAN', parentElement: parent });

      expect(isEditableTarget(child)).toBe(true);
    });

    it('is false for null, plain elements and contenteditable="false"', () => {
      expect(isEditableTarget(null)).toBe(false);
      expect(isEditableTarget(fakeElement({ tagName: 'DIV' }))).toBe(false);
      expect(
        isEditableTarget(
          fakeElement({ tagName: 'DIV', contenteditable: 'false' })
        )
      ).toBe(false);
    });
  });

  describe('nextSlots', () => {
    it('returns most-recent first', () => {
      expect(nextSlots(['box-b', 'box-c'], ['box-a'])).toEqual([
        'box-a',
        'box-b',
        'box-c',
      ]);
      expect(nextSlots([], ['box-b', 'box-a'])).toEqual(['box-b', 'box-a']);
    });

    it('returns no duplicates', () => {
      expect(
        nextSlots(['box-a', 'box-b', 'box-a'], ['box-b', 'box-c', 'box-c'])
      ).toEqual(['box-b', 'box-c', 'box-a']);
    });

    it('returns at most nine slots', () => {
      const recent = Array.from(
        { length: 12 },
        (_, index) => `box-${index + 1}`
      );
      const slots = nextSlots(recent, ['box-used']);

      expect(slots).toHaveLength(9);
      expect(slots[0]).toBe('box-used');
      expect(new Set(slots).size).toBe(9);
    });
  });

  describe('WatchAction', () => {
    it('handles every variant through an exhaustive switch', () => {
      const actions: WatchAction[] = [
        'togglePlay',
        'next',
        'previous',
        'toggleBest',
        'focusNote',
        'leaveNote',
        'throwOut',
        'openBoxPicker',
        'undo',
        'toggleHelp',
        { type: 'toggleBox', slot: 9 },
      ];

      expect(actions.map(actionName)).toEqual([
        'togglePlay',
        'next',
        'previous',
        'toggleBest',
        'focusNote',
        'leaveNote',
        'throwOut',
        'openBoxPicker',
        'undo',
        'toggleHelp',
        'toggleBox 9',
      ]);
    });
  });
});