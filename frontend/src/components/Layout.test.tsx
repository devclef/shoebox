import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ChakraProvider } from '@chakra-ui/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../contexts/ScanContext', () => ({
  useScanContext: () => ({ scanStatus: { is_scanning: false } }),
}));

import Layout, {
  DrawerNavList,
  moreNavFooterItems,
  moreNavItems,
  primaryNavItems,
  scanBannerBorder,
  scanBannerGradient,
  wordmarkGradient,
} from './Layout';

// No DOM runner is installed, so render to static markup. Each call builds its own tree.
const render = (path = '/') =>
  renderToStaticMarkup(
    <ChakraProvider>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <div />
        </Layout>
      </MemoryRouter>
    </ChakraProvider>
  );

const order = (html: string, hrefs: string[]) => hrefs.map((h) => html.indexOf(`href="${h}"`));

describe('Layout nav', () => {
  it('has a More button with aria-label="More"', () => {
    expect(render()).toContain('aria-label="More"');
  });

  it('lists the More items in order, with Hidden and Thrown out after Export', () => {
    const hrefs = [...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    expect(hrefs.filter((h) => h !== '/missing')).toEqual([
      '/bulk-edit',
      '/manage',
      '/system',
      '/export',
      '/hidden',
      '/thrown-out',
    ]);
    const pos = order(render(), hrefs);
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });

  it('puts a divider before Export, then Hidden and Thrown out', () => {
    const html = render();
    const divider = html.indexOf('<hr');
    expect(divider).toBeGreaterThan(html.indexOf('href="/system"'));
    expect(divider).toBeLessThan(html.indexOf('href="/export"'));
    expect(html.indexOf('href="/export"')).toBeLessThan(html.indexOf('href="/hidden"'));
    expect(html.indexOf('href="/hidden"')).toBeLessThan(html.indexOf('href="/thrown-out"'));
  });

  it('keeps the primary links top-level, not in the More items', () => {
    const more = [...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    const primary = primaryNavItems.map((i) => i.to);
    expect(primary).toEqual(['/', '/boxes', '/loose']);
    expect(primary.some((p) => more.includes(p))).toBe(false);
    const html = render();
    expect(html.indexOf('href="/"')).toBeLessThan(html.indexOf('aria-label="More"'));
    expect(html.indexOf('href="/loose"')).toBeLessThan(html.indexOf('aria-label="More"'));
  });

  it('labels the Hidden and Thrown out links in the More menu', () => {
    const html = render();
    expect(html).toContain('Loose clips');
    expect(html).toContain('Hidden');
    expect(html).toContain('Thrown out');
  });
});

describe('Layout drawer', () => {
  it('lists the same items in the same order, with a divider before Export', () => {
    const html = renderToStaticMarkup(
      <ChakraProvider>
        <MemoryRouter>
          <DrawerNavList pathname="/" />
        </MemoryRouter>
      </ChakraProvider>
    );
    const hrefs = [...primaryNavItems, ...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    const pos = hrefs.map((h) => html.indexOf(`href="${h}"`));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    const divider = html.indexOf('<hr');
    expect(divider).toBeGreaterThan(html.indexOf('href="/system"'));
    expect(divider).toBeLessThan(html.indexOf('href="/export"'));
    expect(html.indexOf('href="/export"')).toBeLessThan(html.indexOf('href="/hidden"'));
    expect(html.indexOf('href="/hidden"')).toBeLessThan(html.indexOf('href="/thrown-out"'));
    expect(html.indexOf('href="/loose"')).toBeGreaterThan(html.indexOf('href="/"'));
  });

  it('lists the Boxes link in the primary nav', () => {
    const box = primaryNavItems.find((i) => i.to === '/boxes');
    expect(box?.label).toBe('Boxes');
    const html = render();
    expect(html).toContain('href="/boxes"');
    expect(html).toContain('>Boxes<');
  });

  it('lists the Boxes link in the drawer', () => {
    const html = renderToStaticMarkup(
      <ChakraProvider>
        <MemoryRouter>
          <DrawerNavList pathname="/" />
        </MemoryRouter>
      </ChakraProvider>
    );
    expect(html).toContain('href="/boxes"');
  });
});

// Emotion writes the generated CSS into <style> tags in the static markup.
const cssFor = (html: string, tag: string) => {
  const cls = html.match(new RegExp(`<${tag}[^>]*class="([^"]+)"`))?.[1] ?? '';
  return cls
    .split(' ')
    .map((c) => html.match(new RegExp(`\\.${c}\\{([^}]*)\\}`))?.[1] ?? '')
    .join(';');
};

describe('Layout styles', () => {
  it('gives the main element full width and column direction', () => {
    const css = cssFor(render(), 'main');
    expect(css).toContain('width:100%');
    expect(css).toContain('flex-direction:column');
    expect(css).toContain('margin:0 auto');
  });

  it('uses CSS variables, not bare brand tokens, in the wordmark gradient', () => {
    expect(wordmarkGradient).toContain('var(--chakra-colors-brand-500)');
    expect(wordmarkGradient).toContain('var(--chakra-colors-brand-700)');
    expect(wordmarkGradient).not.toMatch(/(^|[\s(,])brand\./);
    const css = cssFor(render(), 'h1');
    expect(css).toContain('var(--chakra-colors-brand-500)');
    expect(css).toMatch(/background-clip:text/);
    expect(css).not.toMatch(/[\s(,]brand\./);
  });

  it('uses no bare brand tokens in the scan banner strings', () => {
    expect(scanBannerGradient).not.toMatch(/brand\./);
    expect(scanBannerBorder).not.toMatch(/brand\./);
  });
});
