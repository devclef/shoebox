// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { BoxCard, NewBoxCard } from './BoxCard';
import theme from '../theme';

const wrap = (ui: ReactNode) =>
  render(
    <ChakraProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </ChakraProvider>,
  );

describe('BoxCard', () => {
  afterEach(() => cleanup());

  it('shows the name and detail', () => {
    wrap(<BoxCard name="Sample Lake Trip" detail="38 clips · 6 best" />);
    expect(screen.getByText('Sample Lake Trip')).toBeTruthy();
    expect(screen.getByText('38 clips · 6 best')).toBeTruthy();
  });

  it('is a link when to is set', () => {
    wrap(<BoxCard name="Sample Lake Trip" detail="1 clip" to="/boxes/box-1" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/boxes/box-1');
    expect(link.textContent).toContain('Sample Lake Trip');
  });

  it('is not a link without to', () => {
    wrap(<BoxCard name="Fake Camp Week" detail="no clips yet" />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('marks the size, md by default and sm when asked', () => {
    const { container, unmount } = wrap(<BoxCard name="Sample Lake Trip" detail="1 clip" />);
    expect(container.querySelector('[data-size="md"]')).toBeTruthy();
    unmount();
    const sm = wrap(<BoxCard name="Fake Camp Week" detail="1 clip" size="sm" />);
    expect(sm.container.querySelector('[data-size="sm"]')).toBeTruthy();
    expect(sm.container.querySelector('[data-part="lid"]')).toBeTruthy();
  });

  it('draws the menu slot beside the link, not inside it', () => {
    wrap(
      <BoxCard
        name="Sample Lake Trip"
        detail="1 clip"
        to="/boxes/box-1"
        menu={<button type="button">More for Sample Lake Trip</button>}
      />,
    );
    const link = screen.getByRole('link');
    const button = screen.getByRole('button', { name: 'More for Sample Lake Trip' });
    expect(link.contains(button)).toBe(false);
  });

  it('has no menu slot when menu is not set', () => {
    const { container } = wrap(<BoxCard name="Fake Camp Week" detail="1 clip" to="/boxes/box-2" />);
    expect(container.querySelector('[data-part="menu"]')).toBeNull();
  });
});

describe('NewBoxCard', () => {
  afterEach(() => cleanup());

  it('is a button that calls its handler', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    wrap(<NewBoxCard onClick={onClick} />);
    const button = screen.getByRole('button', { name: '+ New box' });
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// Render with the app theme. In jsdom, Emotion puts the CSS in document.head.
const themed = (ui: ReactNode) =>
  render(
    <ChakraProvider theme={theme}>
      <MemoryRouter>{ui}</MemoryRouter>
    </ChakraProvider>,
  );

// The plain (no pseudo selector) CSS rules for an element's classes, with spaces removed.
const cssOf = (el: Element | null) => {
  const classes = new Set((el?.getAttribute('class') ?? '').split(' ').filter((c) => c.startsWith('css-')));
  const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules));
  return rules
    .filter((r): r is CSSStyleRule => r instanceof CSSStyleRule && classes.has(r.selectorText.slice(1)))
    .map((r) => r.cssText.replace(/\s+/g, ''))
    .join(';');
};

const part = (container: HTMLElement, name: string) => container.querySelector(`[data-part="${name}"]`);

describe('BoxCard look with the app theme', () => {
  afterEach(() => cleanup());

  it('draws a 16px lid that overhangs 4px each side in the box.lid colour', () => {
    const { container } = themed(<BoxCard name="Sample Lake Trip" detail="1 clip" />);
    const css = cssOf(part(container, 'lid'));
    expect(css).toContain('height:16px');
    expect(css).toContain('margin-inline:-4px');
    expect(css).toContain('var(--chakra-colors-box-lid)');
  });

  it('puts the body on bg.raised, at least 86px high', () => {
    const { container } = themed(<BoxCard name="Sample Lake Trip" detail="1 clip" />);
    const css = cssOf(part(container, 'body'));
    expect(css).toContain('var(--chakra-colors-bg-raised)');
    expect(css).toContain('min-height:86px');
  });

  it('writes the name in Caveat at 30px, weight 600', () => {
    const { container } = themed(<BoxCard name="Sample Lake Trip" detail="1 clip" />);
    const css = cssOf(part(container, 'name'));
    expect(css).toContain('var(--chakra-fonts-note)');
    expect(css).toContain('font-size:30px');
    expect(css).toContain('font-weight:600');
    expect(theme.fonts.note).toContain('Caveat');
  });

  it('uses a 12px lid, 3px overhang and 27px name when size is sm', () => {
    const { container } = themed(<BoxCard name="Fake Camp Week" detail="1 clip" size="sm" />);
    const lid = cssOf(part(container, 'lid'));
    expect(lid).toContain('height:12px');
    expect(lid).toContain('margin-inline:-3px');
    expect(cssOf(part(container, 'name'))).toContain('font-size:27px');
  });

  it('draws + New box as a button with a 2px dashed border.control border, radius 8px', () => {
    themed(<NewBoxCard onClick={() => {}} />);
    const button = screen.getByRole('button', { name: '+ New box' });
    expect(button.tagName).toBe('BUTTON');
    const css = cssOf(button);
    expect(css).toContain('border-width:2px');
    expect(css).toContain('border-style:dashed');
    expect(css).toContain('var(--chakra-colors-border-control)');
    expect(css).toContain('border-radius:8px');
  });
});
