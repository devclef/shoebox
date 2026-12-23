import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@chakra-ui/react';
import { forwardRef } from 'react';

export const MAX_NOTE_LENGTH = 10000;

export const NOTE_PLACEHOLDER = 'A few words, if you want';

interface NoteFieldProps {
  /** Id for the textarea, so a visible label can point at it. */
  id?: string;
  value: string;
  onSave: (value: string) => void;
  /** Called with true on focus and false on blur, so the page can suspend the keyboard map. */
  onEditingChange?: (editing: boolean) => void;
}

/**
 * Note text field. The keyboard map ignores keys typed here (the field is an
 * editable target); Esc and blur save the text and leave the field.
 */
export const NoteField = forwardRef<HTMLTextAreaElement, NoteFieldProps>(
  function NoteField({ id, value, onSave, onEditingChange }, ref) {
    const [draft, setDraft] = useState(value);

    // Last value saved or sent; a repeated save with the same value does nothing.
    const lastSent = useRef(value);

    useEffect(() => {
      setDraft(value);
      lastSent.current = value;
    }, [value]);

    const save = () => {
      if (draft === lastSent.current) return;
      lastSent.current = draft;
      onSave(draft);
    };

    return (
      <Textarea
        ref={ref}
        id={id}
        value={draft}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={NOTE_PLACEHOLDER}
        // Without a visible label, the field still has a name.
        aria-label={id ? undefined : 'Note'}
        fontFamily="note"
        fontSize="25px"
        rows={3}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => onEditingChange?.(true)}
        onBlur={() => {
          save();
          onEditingChange?.(false);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            // onBlur does the single save.
            e.currentTarget.blur();
          }
        }}
      />
    );
  },
);
