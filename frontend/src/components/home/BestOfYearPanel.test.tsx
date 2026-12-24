// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { ChakraProvider } from '@chakra-ui/react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen } from '@testing-library/react';
import theme from '../../theme';
import BestOfYearPanel from './BestOfYearPanel';

function renderPanel(year: number, count: number) {
  return render(
    <ChakraProvider theme={theme}>
      <MemoryRouter>
        <BestOfYearPanel year={year} count={count} />
      </MemoryRouter>
    </ChakraProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe('BestOfYearPanel', () => {
  it('shows a count above 1000 exactly', () => {
    renderPanel(2031, 1234);

    expect(screen.getByRole('heading', { name: 'Best of 2031' })).toBeTruthy();
    expect(
      screen.getByText('1234 clips marked best so far, from every box. This is the year-end film.'),
    ).toBeTruthy();
  });

  it('renders a count of 1500 exactly', () => {
    renderPanel(2034, 1500);

    expect(screen.getByRole('heading', { name: 'Best of 2034' })).toBeTruthy();
    expect(
      screen.getByText('1500 clips marked best so far, from every box. This is the year-end film.'),
    ).toBeTruthy();
  });

  it.each([
    [0, '0 clips'],
    [1, '1 clip'],
    [999, '999 clips'],
    [1000, '1000 clips'],
    [1001, '1001 clips'],
    [25_000, '25000 clips'],
  ])('shows %i as "%s"', (count, text) => {
    renderPanel(2032, count);

    expect(screen.getByText(`${text} marked best so far, from every box. This is the year-end film.`)).toBeTruthy();
  });

  it('links to the Best of year page', () => {
    renderPanel(2033, 1234);

    expect(screen.getByRole('link', { name: 'Open Best of 2033' }).getAttribute('href')).toBe('/best/2033');
  });
});
