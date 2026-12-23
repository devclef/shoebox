import { beforeEach, describe, expect, it, vi } from 'vitest';

// No DOM runner is installed, so the hooks are replaced by a tiny slot harness
// and NoteField's render function is called directly. Each test resets it.
const h = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  effects: [] as { deps: unknown[] | undefined; fn: () => void }[],
  prevDeps: [] as (unknown[] | undefined)[],
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const i = h.cursor++;
      if (!(i in h.slots)) h.slots[i] = init;
      return [h.slots[i], (v: unknown) => (h.slots[i] = v)];
    },
    useRef: (init: unknown) => {
      const i = h.cursor++;
      if (!(i in h.slots)) h.slots[i] = { current: init };
      return h.slots[i];
    },
    useEffect: (fn: () => void, deps?: unknown[]) => {
      const i = h.cursor++;
      const prev = h.prevDeps[i];
      const changed = !prev || !deps || deps.some((d, k) => d !== prev[k]);
      h.prevDeps[i] = deps;
      if (changed) h.effects.push({ deps, fn });
    },
  };
});

vi.mock('@chakra-ui/react', () => ({ Textarea: () => null }));

import { NOTE_PLACEHOLDER, NoteField } from './NoteField';

type Props = {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  onBlur: () => void;
  onKeyDown: (e: { key: string; stopPropagation: () => void; currentTarget: { blur: () => void } }) => void;
};

const mount = (value: string, onSave: (v: string) => void) => {
  h.slots = [];
  h.cursor = 0;
  h.effects = [];
  h.prevDeps = [];
  const render = () => {
    h.cursor = 0;
    h.effects = [];
    const el = (NoteField as unknown as { render: (p: unknown, r: null) => { props: Props } }).render(
      { value, onSave },
      null,
    );
    h.effects.forEach((e) => e.fn());
    return el.props;
  };
  render();
  const props = () => render();
  // blur() on a focused field fires onBlur once.
  const target = { blur: () => props().onBlur() };
  return {
    type: (text: string) => props().onChange({ target: { value: text } }),
    escape: () => props().onKeyDown({ key: 'Escape', stopPropagation: () => {}, currentTarget: target }),
    blur: () => props().onBlur(),
  };
};

describe('NoteField save', () => {
  beforeEach(() => vi.clearAllMocks());

  it('saves a changed Note once on Escape', () => {
    const onSave = vi.fn();
    const f = mount('old', onSave);
    f.type('new text');
    f.escape();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('new text');
  });

  it('saves a changed Note once on blur', () => {
    const onSave = vi.fn();
    const f = mount('before', onSave);
    f.type('after');
    f.blur();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('after');
  });

  it('does not save on Escape when nothing changed', () => {
    const onSave = vi.fn();
    const f = mount('same', onSave);
    f.escape();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('NoteField looks', () => {
  const props = (extra: Record<string, unknown>) => {
    h.slots = [];
    h.cursor = 0;
    h.effects = [];
    h.prevDeps = [];
    const el = (NoteField as unknown as {
      render: (p: unknown, r: null) => { props: Record<string, unknown> };
    }).render({ value: '', onSave: () => {}, ...extra }, null);
    return el.props;
  };

  it('shows the placeholder in 3 rows of Caveat 25px', () => {
    const p = props({});
    expect(NOTE_PLACEHOLDER).toBe('A few words, if you want');
    expect(p.placeholder).toBe(NOTE_PLACEHOLDER);
    expect(p.rows).toBe(3);
    expect(p.fontFamily).toBe('note');
    expect(p.fontSize).toBe('25px');
  });

  it('leaves the name to a visible label when it has an id', () => {
    const p = props({ id: 'watch-note' });
    expect(p.id).toBe('watch-note');
    expect(p['aria-label']).toBeUndefined();
  });

  it('keeps the name Note when it has no label', () => {
    expect(props({})['aria-label']).toBe('Note');
  });
});
