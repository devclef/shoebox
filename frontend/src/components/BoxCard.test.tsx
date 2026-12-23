// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { BoxCard, NewBoxCard } from './BoxCard';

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
