import { describe, expect, it } from 'vitest';
import { isEditableTarget, keyToAction, type WatchAction } from './keymap';

type KeyModifiers = {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

function press(key: string, modifiers: KeyModifiers = {}) {
  return {
    key,
    ctrlKey: modifiers.ctrlKey ?? false,
    metaKey: modifiers.metaKey ?? false,
    altKey: modifiers.altKey ?? false,
  };
}

function assertNever(action: never): never {
  throw new Error(`Unhandled WatchAction: ${JSON.stringify(action)}`);
}

// Compile-time exhaustive switch: adding a WatchAction variant without a
// case makes `action` non-never here and fails tsc.
function describeAction(action: WatchAction): string {
  if (typeof action === 'object') {
    switch (action.type) {
      case 'toggleBox':
        return `toggle box ${action.slot}`;
      default:
        return assertNever(action.type);
    }
  }

  switch (action) {
    case 'togglePlay':
      return 'toggle play';
    case 'next':
      return 'next';
    case 'previous':
      return 'previous';
    case 'toggleBest':
      return 'toggle best';
    case 'focusNote':
      return 'focus note';
    case 'leaveNote':
      return 'leave note';
    case 'throwOut':
      return 'throw out';
    case 'openBoxPicker':
      return 'open box picker';
    case 'undo':
      return 'undo';
    case 'toggleHelp':
      return 'toggle help';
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

const keyCases: Array<{ key: string; action: WatchAction; label: string }> = [
  { key: ' ', action: 'togglePlay', label: 'togglePlay' },
  { key: 'ArrowRight', action: 'next', label: 'next' },
  { key: 'l', action: 'next', label: 'next' },
  { key: 'L', action: 'next', label: 'next' },
  { key: 'ArrowLeft', action: 'previous', label: 'previous' },
  { key: 'h', action: 'previous', label: 'previous' },
  { key: 'H', action: 'previous', label: 'previous' },
  { key: 'b', action: 'toggleBest', label: 'toggleBest' },
  { key: 'B', action: 'toggleBest', label: 'toggleBest' },
  { key: 'f', action: 'toggleBest', label: 'toggleBest' },
  { key: 'F', action: 'toggleBest', label: 'toggleBest' },
  { key: 'n', action: 'focusNote', label: 'focusNote' },
  { key: 'N', action: 'focusNote', label: 'focusNote' },
  { key: 'Escape', action: 'leaveNote', label: 'leaveNote' },
  { key: 'x', action: 'throwOut', label: 'throwOut' },
  { key: 'X', action: 'throwOut', label: 'throwOut' },
  { key: '/', action: 'openBoxPicker', label: 'openBoxPicker' },
  { key: 'u', action: 'undo', label: 'undo' },
  { key: 'U', action: 'undo', label: 'undo' },
  { key: '?', action: 'toggleHelp', label: 'toggleHelp' },
  ...Array.from({ length: 9 }, (_, index) => ({
    key: String(index + 1),
    action: { type: 'toggleBox', slot: index + 1 } as WatchAction,
    label: `toggleBox slot ${index + 1}`,
  })),
];

const modifierCases: Array<[string, KeyModifiers]> = [
  ['Ctrl', { ctrlKey: true }],
  ['Meta', { metaKey: true }],
  ['Alt', { altKey: true }],
];

const chordKeys = [' ', 'ArrowRight', 'b', 'Escape', '1', '/'];

const editableSuppressedKeys = [
  ' ',
  'ArrowRight',
  'ArrowLeft',
  'l',
  'L',
  'h',
  'H',
  'b',
  'B',
  'f',
  'F',
  'n',
  'N',
  'x',
  'X',
  '1',
  '9',
  '/',
  'u',
  'U',
  '?',
];

describe('keyToAction', () => {
  it.each(keyCases)('maps $key to $label', ({ key, action }) => {
    expect(keyToAction(press(key), false)).toEqual(action);
  });

  it.each(modifierCases)('returns null for every %s chord', (_, modifiers) => {
    for (const key of chordKeys) {
      expect(keyToAction(press(key, modifiers), false)).toBeNull();
      expect(keyToAction(press(key, modifiers), true)).toBeNull();
    }
  });

  it('returns leaveNote for Escape while editing', () => {
    expect(keyToAction(press('Escape'), true)).toBe('leaveNote');
  });

  it.each(editableSuppressedKeys)(
    'returns null for %s while editing',
    (key) => {
      expect(keyToAction(press(key), true)).toBeNull();
    }
  );

  it('ignores keys with no binding', () => {
    expect(keyToAction(press('a'), false)).toBeNull();
    expect(keyToAction(press('Enter'), false)).toBeNull();
    expect(keyToAction(press('0'), false)).toBeNull();
  });
});

describe('isEditableTarget', () => {
  it('returns false for null', () => {
    expect(isEditableTarget(null)).toBe(false);
  });

  it.each(['INPUT', 'TEXTAREA', 'SELECT'])('detects %s elements', (tagName) => {
    expect(isEditableTarget(fakeElement({ tagName }))).toBe(true);
  });

  it('detects lower-case tag names', () => {
    expect(isEditableTarget(fakeElement({ tagName: 'textarea' }))).toBe(true);
  });

  it.each(['', 'true', 'TRUE', 'plaintext-only'])(
    'detects the contenteditable attribute %j',
    (contenteditable) => {
      expect(
        isEditableTarget(fakeElement({ tagName: 'DIV', contenteditable }))
      ).toBe(true);
    }
  );

  it('detects the isContentEditable property', () => {
    expect(
      isEditableTarget(
        fakeElement({ tagName: 'DIV', isContentEditable: true })
      )
    ).toBe(true);
  });

  it.each([true, 'true', 'plaintext-only'])(
    'detects the contentEditable property %j',
    (contentEditable) => {
      expect(isEditableTarget(fakeElement({ tagName: 'DIV', contentEditable }))).toBe(
        true
      );
    }
  );

  it('finds an editable ancestor', () => {
    const parent = fakeElement({
      tagName: 'DIV',
      contenteditable: 'true',
    });
    const child = fakeElement({ tagName: 'SPAN', parentElement: parent });

    expect(isEditableTarget(child)).toBe(true);
  });

  it('finds an input ancestor', () => {
    const parent = fakeElement({ tagName: 'INPUT' });
    const child = fakeElement({ tagName: 'SPAN', parentElement: parent });

    expect(isEditableTarget(child)).toBe(true);
  });

  it('returns false for contenteditable="false"', () => {
    expect(
      isEditableTarget(
        fakeElement({ tagName: 'DIV', contenteditable: 'false' })
      )
    ).toBe(false);
  });

  it.each([false, 'false'])(
    'returns false for contentEditable %j',
    (contentEditable) => {
      expect(isEditableTarget(fakeElement({ tagName: 'DIV', contentEditable }))).toBe(
        false
      );
    }
  );

  it('returns false for a non-editable element and ancestors', () => {
    const parent = fakeElement({ tagName: 'DIV' });
    const child = fakeElement({ tagName: 'SPAN', parentElement: parent });

    expect(isEditableTarget(child)).toBe(false);
  });
});

describe('WatchAction', () => {
  it('describes every action through an exhaustive switch', () => {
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
      { type: 'toggleBox', slot: 3 },
    ];

    expect(actions.map(describeAction)).toEqual([
      'toggle play',
      'next',
      'previous',
      'toggle best',
      'focus note',
      'leave note',
      'throw out',
      'open box picker',
      'undo',
      'toggle help',
      'toggle box 3',
    ]);
  });
});
