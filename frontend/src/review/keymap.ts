export type WatchAction =
  | 'togglePlay'
  | 'next'
  | 'previous'
  | 'toggleBest'
  | 'focusNote'
  | 'leaveNote'
  | 'throwOut'
  | 'openBoxPicker'
  | 'undo'
  | 'toggleHelp'
  | { type: 'toggleBox'; slot: number };

type KeyEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
};

export function keyToAction(
  e: KeyEvent,
  inEditable: boolean,
): WatchAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;

  if (e.key === 'Escape') return 'leaveNote';
  if (inEditable) return null;

  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  switch (key) {
    case ' ':
      return 'togglePlay';
    case 'ArrowRight':
    case 'l':
      return 'next';
    case 'ArrowLeft':
    case 'h':
      return 'previous';
    case 'b':
    case 'f':
      return 'toggleBest';
    case 'n':
      return 'focusNote';
    case 'x':
      return 'throwOut';
    case '1':
      return { type: 'toggleBox', slot: 1 };
    case '2':
      return { type: 'toggleBox', slot: 2 };
    case '3':
      return { type: 'toggleBox', slot: 3 };
    case '4':
      return { type: 'toggleBox', slot: 4 };
    case '5':
      return { type: 'toggleBox', slot: 5 };
    case '6':
      return { type: 'toggleBox', slot: 6 };
    case '7':
      return { type: 'toggleBox', slot: 7 };
    case '8':
      return { type: 'toggleBox', slot: 8 };
    case '9':
      return { type: 'toggleBox', slot: 9 };
    case '/':
      return 'openBoxPicker';
    case 'u':
      return 'undo';
    case '?':
      return 'toggleHelp';
    default:
      return null;
  }
}

export function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false;
  if (t.closest('input, textarea, select') !== null) return true;

  let element: Element | null = t;
  while (element !== null) {
    const editable = element.getAttribute('contenteditable');
    if (editable !== null) {
      const value = editable.trim().toLowerCase();
      if (value === 'false') return false;
      if (value === '' || value === 'true' || value === 'plaintext-only') {
        return true;
      }
    }
    element = element.parentElement;
  }

  return false;
}
