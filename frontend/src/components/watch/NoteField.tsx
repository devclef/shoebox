import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@chakra-ui/react';
import { forwardRef } from 'react';

export const MAX_NOTE_LENGTH = 10000;

interface NoteFieldProps {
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
  function NoteField({ value, onSave, onEditingChange }, ref) {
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
        value={draft}
        maxLength={MAX_NOTE_LENGTH}
        placeholder="Add a note"
        aria-label="Note"
        fontFamily="Caveat, cursive"
        fontSize="xl"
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
