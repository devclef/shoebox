import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ChakraProvider } from '@chakra-ui/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const scan = vi.hoisted(() => ({
  status: {} as Record<string, unknown>,
}));

vi.mock('../contexts/ScanContext', () => ({
  useScanContext: () => ({ scanStatus: scan.status }),
}));

import Layout, {
  DrawerNavList,
  isNavActive,
  isWatchRoute,
  moreNavFooterItems,
  moreNavItems,
  primaryNavItems,
} from './Layout';
import theme from '../theme';

afterEach(() => {
  scan.status = {};
});

// No DOM runner is installed, so render to static markup. Each call builds its own tree.
const render = (path = '/') =>
  renderToStaticMarkup(
    <ChakraProvider theme={theme}>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <div />
        </Layout>
      </MemoryRouter>
    </ChakraProvider>
  );

const renderDrawer = (pathname = '/') =>
  renderToStaticMarkup(
    <ChakraProvider theme={theme}>
      <MemoryRouter>
        <DrawerNavList pathname={pathname} />
      </MemoryRouter>
    </ChakraProvider>
  );

const order = (html: string, hrefs: string[]) => hrefs.map((h) => html.indexOf(`href="${h}"`));

const navHtml = (html: string) => html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? '';

// The opening <a> tag for each link in a fragment.
const anchors = (html: string) => html.match(/<a [^>]*>/g) ?? [];

const GEAR = 'aria-label="Settings and more"';

describe('Layout header', () => {
  it('shows the Shoebox wordmark as a link to /', () => {
    // Emotion may place <style> tags between the link and its heading.
    const html = render('/boxes');
    expect(html).toMatch(
      /<a [^>]*href="\/"[^>]*>(?:\s|<style[^>]*>[^<]*<\/style>)*<h1[^>]*>Shoebox<\/h1>/,
    );
  });

  it('has no logo image', () => {
    expect(render()).not.toContain('<img');
  });

  it('lists Home, Boxes and Loose clips in order, with no icons', () => {
    expect(primaryNavItems.map((i) => [i.label, i.to])).toEqual([
      ['Home', '/'],
      ['Boxes', '/boxes'],
      ['Loose clips', '/loose'],
    ]);
    const nav = navHtml(render());
    const labels = [...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Home', 'Boxes', 'Loose clips']);
    expect(nav).not.toContain('<svg');
    expect(render()).not.toContain('>Videos<');
  });

  it.each([
    ['/', '/'],
    ['/boxes', '/boxes'],
    ['/boxes/123', '/boxes'],
    ['/loose', '/loose'],
  ])('marks only the active link on %s', (path, activeHref) => {
    const current = anchors(navHtml(render(path))).filter((a) => a.includes('aria-current="page"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain(`href="${activeHref}"`);
  });

  it('marks no nav link on a page outside the nav', () => {
    expect(navHtml(render('/system'))).not.toContain('aria-current');
  });

  it('matches Home only on / and other links on their sub-paths', () => {
    expect(isNavActive('/', '/')).toBe(true);
    expect(isNavActive('/', '/boxes')).toBe(false);
    expect(isNavActive('/boxes', '/boxes/123')).toBe(true);
    expect(isNavActive('/boxes', '/boxesx')).toBe(false);
  });

  it('has one gear button that opens the settings menu', () => {
    const html = render();
    expect(html.split(GEAR)).toHaveLength(2);
    const button = html.match(new RegExp(`<button[^>]*${GEAR}[^>]*>`))?.[0] ?? '';
    expect(button).toContain('aria-haspopup="menu"');
    const menuId = button.match(/aria-controls="([^"]+)"/)?.[1];
    expect(menuId).toBeTruthy();
    expect(html).toContain(`id="${menuId}"`);
    expect(html).not.toContain('aria-label="More"');
  });

  it('puts the gear after the primary links', () => {
    const html = render();
    expect(html.indexOf('href="/loose"')).toBeLessThan(html.indexOf(GEAR));
  });

  it('has no colour mode toggle', () => {
    const html = render();
    expect(html).not.toMatch(/toggle colou?r mode/i);
  });

  it('keeps the mobile menu button', () => {
    expect(render()).toContain('aria-label="Open menu"');
  });
});

describe('Layout header on watch pages', () => {
  it.each(['/watch/2026-01-02', '/watch/2026-01-02/extra'])('hides the app header on %s', (path) => {
    const html = render(path);
    expect(html).not.toContain('<header');
    expect(html).not.toContain('>Shoebox</h1>');
    expect(html).not.toContain('aria-label="Open menu"');
    expect(html).not.toContain(GEAR);
    expect(html).toContain('<main');
    expect(html).toContain('data-width="full"');
  });

  it.each(['/', '/boxes', '/loose', '/watchlist', '/system'])('shows the app header on %s', (path) => {
    const html = render(path);
    expect(html).toContain('<header');
    expect(html).toContain('>Shoebox</h1>');
    expect(html).not.toContain('data-width="full"');
  });

  it('matches only /watch and its sub-paths', () => {
    expect(isWatchRoute('/watch')).toBe(true);
    expect(isWatchRoute('/watch/2026-01-02')).toBe(true);
    expect(isWatchRoute('/watchlist')).toBe(false);
    expect(isWatchRoute('/')).toBe(false);
    expect(isWatchRoute('/boxes/watch/1')).toBe(false);
  });
});

describe('Layout settings menu', () => {
  it('lists the menu items in order, with Hidden and Thrown out after Export', () => {
    const hrefs = [...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    expect(hrefs).toEqual([
      '/bulk-edit',
      '/missing',
      '/manage',
      '/system',
      '/export',
      '/hidden',
      '/thrown-out',
    ]);
    const html = render();
    const pos = order(html, hrefs);
    expect(pos.every((p) => p > html.indexOf(GEAR))).toBe(true);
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

  it('keeps the primary links out of the menu', () => {
    const more = [...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    const primary = primaryNavItems.map((i) => i.to);
    expect(primary.some((p) => more.includes(p))).toBe(false);
  });

  it('labels the Hidden and Thrown out links', () => {
    const html = render();
    expect(html).toContain('Loose clips');
    expect(html).toContain('Hidden');
    expect(html).toContain('Thrown out');
  });
});

describe('Layout drawer', () => {
  it('lists the same items in the same order, with a divider before Export', () => {
    const html = renderDrawer();
    const hrefs = [...primaryNavItems, ...moreNavItems, ...moreNavFooterItems].map((i) => i.to);
    const pos = order(html, hrefs);
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    const divider = html.indexOf('<hr');
    expect(divider).toBeGreaterThan(html.indexOf('href="/system"'));
    expect(divider).toBeLessThan(html.indexOf('href="/export"'));
  });

  it('uses the Home label and the Boxes link', () => {
    const html = renderDrawer();
    expect(html).toContain('>Home<');
    expect(html).not.toContain('>Videos<');
    expect(html).toContain('href="/boxes"');
  });

  it('marks Boxes active on a box page', () => {
    const current = anchors(renderDrawer('/boxes/123')).filter((a) => a.includes('aria-current="page"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/boxes"');
  });
});

describe('Layout scan banner', () => {
  it('shows the missing files banner with a link to the Missing page', () => {
    scan.status = { inProgress: false, missingCount: 2, newVideosCount: 0, updatedVideosCount: 0 };
    const html = render();
    expect(html).toContain('2 missing files detected');
    expect(html).toMatch(/href="\/missing"[^>]*>Missing Files</);
  });

  it('shows the scan in progress banner', () => {
    scan.status = { inProgress: true, missingCount: 0, newVideosCount: 3, updatedVideosCount: 1 };
    const html = render();
    expect(html).toContain('Scan in progress');
    expect(html).toContain('3 new');
  });

  it('shows no banner when idle', () => {
    expect(render()).not.toContain('missing file');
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

  it('styles the wordmark in Caveat with the action colour and no gradient', () => {
    const css = cssFor(render(), 'h1');
    expect(css).toContain('var(--chakra-fonts-note)');
    expect(css).toContain('font-size:34px');
    expect(css).toContain('font-weight:600');
    expect(css).toContain('var(--chakra-colors-action-bg)');
    expect(css).not.toContain('gradient');
  });

  it('puts the header on the canvas with a subtle bottom line', () => {
    const css = cssFor(render(), 'header');
    expect(css).toContain('var(--chakra-colors-bg-canvas)');
    expect(css).toContain('var(--chakra-colors-border-subtle)');
    expect(css).toContain('gap:32px');
  });

  it('uses no gradient on the header, wordmark or nav', () => {
    const html = render();
    for (const tag of ['header', 'h1', 'nav']) {
      expect(cssFor(html, tag)).not.toContain('gradient');
    }
  });

  it('puts the scan banner on a surface token, not pale yellow', () => {
    scan.status = { inProgress: false, missingCount: 1, newVideosCount: 0, updatedVideosCount: 0 };
    const css = cssFor(render(), 'div[^>]*role="alert"');
    expect(css).toContain('var(--chakra-colors-bg-surface)');
    expect(css).toContain('var(--chakra-colors-border-subtle)');
    expect(css).toContain('var(--chakra-colors-text-primary)');
  });
});

// Every CSS rule body (any selector suffix, e.g. :focus-visible) for the classes on one element.
const rulesForTag = (html: string, openTag: string) => {
  const cls = openTag.match(/class="([^"]+)"/)?.[1] ?? '';
  return cls
    .split(' ')
    .filter((c) => c.startsWith('css-'))
    .flatMap((c) => [...html.matchAll(new RegExp(`\\.${c}([^{]*)\\{([^}]*)\\}`, 'g'))])
    .map((m) => ({ selector: m[1], body: m[2] }));
};

const headerLinks = (html: string) => anchors(html.match(/<header[\s\S]*?<\/header>/)?.[0] ?? '').filter(
  (a) => !a.includes('role="menuitem"')
);

describe('Layout focus ring and targets (#245 QA)', () => {
  it('draws the focus ring from the focus-ring variable on header links', () => {
    const html = render();
    const links = headerLinks(html);
    expect(links.length).toBe(1 + primaryNavItems.length);
    for (const a of links) {
      const focus = rulesForTag(html, a).filter((r) => r.selector.includes('focus-visible'));
      const body = focus.map((r) => r.body).join(';');
      expect(body, a).toContain('outline:3px solid var(--chakra-colors-focus-ring)');
      expect(body, a).toContain('outline-offset:2px');
      expect(body, a).not.toContain('rgba(14, 165, 233');
    }
  });

  it('gives the wordmark and nav links a 44px minimum height', () => {
    const html = render();
    for (const a of headerLinks(html)) {
      const base = rulesForTag(html, a)
        .filter((r) => r.selector === '')
        .map((r) => r.body)
        .join(';');
      expect(base, a).toContain('min-height:44px');
      expect(base, a).toContain('display:inline-flex');
      expect(base, a).toContain('align-items:center');
    }
  });

  it.each([
    ['info (scanning)', { inProgress: true, missingCount: 0, newVideosCount: 0, updatedVideosCount: 0 }, 'info'],
    ['warning (missing files)', { inProgress: false, missingCount: 2, newVideosCount: 0, updatedVideosCount: 0 }, 'warning'],
  ])('colours the %s banner icon with action.bg', (_name, status, alertStatus) => {
    scan.status = status;
    const html = render();
    expect(html).toContain(`data-status="${alertStatus}"`);
    const icon = html.match(/<span[^>]*class="[^"]*chakra-alert__icon[^"]*"[^>]*>/)?.[0] ?? '';
    expect(icon).not.toBe('');
    const base = rulesForTag(html, icon)
      .filter((r) => r.selector === '')
      .map((r) => r.body)
      .join(';');
    expect(base).toContain('color:var(--chakra-colors-action-bg)');
  });

  it('gives the missing files link a 44px minimum height and the focus ring', () => {
    scan.status = { inProgress: false, missingCount: 2, newVideosCount: 0, updatedVideosCount: 0 };
    const html = render();
    const link = html.match(/<a [^>]*>(?=Missing Files<)/)?.[0] ?? '';
    expect(link).toContain('href="/missing"');
    const rules = rulesForTag(html, link);
    const body = (pick: (selector: string) => boolean) =>
      rules.filter((r) => pick(r.selector)).map((r) => r.body).join(';');
    expect(body((sel) => sel === '')).toContain('min-height:44px');
    expect(body((sel) => sel.includes('focus-visible'))).toContain(
      'outline:3px solid var(--chakra-colors-focus-ring)',
    );
  });
});
