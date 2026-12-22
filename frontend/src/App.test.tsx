import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ChakraProvider } from '@chakra-ui/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./contexts/ScanContext', () => ({
  useScanContext: () => ({ scanStatus: { is_scanning: false } }),
}));

// No DOM runner is installed, so effects never run and <Navigate> cannot move the
// location. Replace it with a marker that shows the target and the replace flag.
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    Navigate: ({ to, replace }: { to: string; replace?: boolean }) => (
      <span data-redirect={to} data-replace={String(!!replace)} />
    ),
  };
});

vi.mock('./pages/HomePage', () => ({ default: () => <p>home-page</p> }));
vi.mock('./pages/BoxesPage', () => ({ default: () => <p>boxes-page</p> }));
vi.mock('./pages/BoxPage', () => ({ default: () => <p>box-page</p> }));
vi.mock('./pages/BestOfYearPage', () => ({
  default: () => <p>best-of-year-page</p>,
}));
vi.mock('./pages/MissingVideosPage', () => ({ default: () => <p>missing-page</p> }));

import App from './App';

const render = (path: string) =>
  renderToStaticMarkup(
    <ChakraProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ChakraProvider>
  );

describe('App routes', () => {
  it('redirects /unreviewed to / with replace', () => {
    const html = render('/unreviewed');
    expect(html).toContain('data-redirect="/"');
    expect(html).toContain('data-replace="true"');
    expect(html).not.toContain('home-page');
  });

  it('still renders the Missing page at /missing, and the nav has no Unreviewed link', () => {
    const html = render('/missing');
    expect(html).toContain('missing-page');
    expect(html).not.toContain('data-redirect');
    expect(html).not.toContain('href="/unreviewed"');
    expect(html).not.toContain('Unreviewed');
  });

  it('renders the Boxes list at /boxes and the Box page at /boxes/:id', () => {
    const list = render('/boxes');
    expect(list).toContain('boxes-page');
    expect(list).toContain('href="/boxes"');
    expect(render('/boxes/b1')).toContain('box-page');
  });

  it('renders the Best of year page at /best/:year', () => {
    expect(render('/best/2026')).toContain('best-of-year-page');
  });
});
