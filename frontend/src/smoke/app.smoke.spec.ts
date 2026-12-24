import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import type { Clip } from '../api/client';
import {
  BEST_COUNT_TEXT,
  BEST_MONTH_HEADING,
  BEST_PATH,
  BEST_RESOLVE_SUMMARY,
  BEST_YEAR,
  BOX_FILTER_PATH,
  BOX_GROUP_HEADING,
  BOX_RESOLVE_SUMMARY,
  COPY_ONE_CLIP,
  BOX_ID,
  CARRY_BOX_NAMES,
  CARRY_DAY,
  CAMP_DAY,
  CAMP_DAY_CLIP_COUNT,
  CAMP_EVENT_SUMMARY_TEXT,
  END_COUNTS_TEXT,
  END_DAY,
  END_EVENT_SIZE,
  END_NEXT_DAY,
  HEADER_NAV,
  HOME_DAY,
  HOME_DAY_MORE,
  HOME_DAY_MORE_NARROW,
  HOME_DAY_SUBTITLE,
  HOME_LAYOUT_PX,
  MIN_MAIN_WIDTH_PX,
  MIN_WATCH_PLAYER_WIDTH_PX,
  PALETTE_RGB,
  SETTINGS_MENU_LABEL,
  VIDEO_ID,
  VIEWPORTS,
  WATCH_DAY,
  carryClips,
  clips,
  createCarryBackend,
  createEndOfDayBackend,
  dayDetail,
  endClips,
  event,
  fitsInViewport,
  gridRowCount,
  isOpaqueColor,
  missingVideos,
  resolveFixture,
  screenshotName,
  settings,
  shoebox,
  shoeboxes,
  showsAppHeader,
  system,
  tags,
  undersizedButtons,
  unnamedButtons,
  video,
  wordmarkProblem,
  type CarryBackend,
  type MeasuredButton,
  type WordmarkStyle,
} from './fixtures';
import { MAX_THUMBNAILS } from '../components/home/homeHelpers';
import { eventSizeLine } from '../review/endOfDay';
import { formatLongDay } from '../review/format';

// Loads the built app in a real browser and fails on any console error or
// uncaught page error, such as React error #527 (issue #224).

// A 1x1 transparent PNG, so thumbnail <img> tags load without an error.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * No backend runs here. Answer every API call with its typed fixture
 * (issue #242) and return the list of calls that had none, so a new route
 * fails the test by name instead of getting a body the page cannot read.
 */
async function mockBackend(page: Page, backend?: CarryBackend): Promise<string[]> {
  const unmockedRoutes: string[] = [];
  const resolve = (method: string, pathname: string, search: string, body: unknown) =>
    backend ? backend.resolve(method, pathname, search, body) : resolveFixture(method, pathname, search);

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());

    // The <video> elements stream clips. An empty body is enough here.
    if (request.method() === 'GET' && /^\/api\/videos\/[^/]+\/stream$/.test(url.pathname)) {
      return route.fulfill({ status: 200, contentType: 'video/mp4', body: '' });
    }

    const sent = request.postData();
    const body = resolve(
      request.method(),
      url.pathname,
      url.search,
      sent ? (JSON.parse(sent) as unknown) : undefined,
    );
    if (body === undefined) {
      unmockedRoutes.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'no smoke-test fixture for this route' }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  // Clip thumbnails and their placeholder are files, not API calls.
  const thumbnail = (route: Route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG });
  await page.route('**/thumbnails/**', thumbnail);
  await page.route('**/placeholder-thumbnail.jpg', thumbnail);
  await page.route('https://via.placeholder.com/**', thumbnail);

  return unmockedRoutes;
}

/** Collect console and page errors, and mock the backend, for one test. */
async function watchErrors(page: Page, backend?: CarryBackend) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  const unmockedRoutes = await mockBackend(page, backend);

  // Check the errors even when nothing rendered, so a blank page reports
  // the error that caused it instead of only a missing element.
  const check = () => {
    expect(unmockedRoutes, 'API routes with no smoke-test fixture').toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  };
  return check;
}

test('the built app renders without console or page errors', async ({ page }) => {
  const check = await watchErrors(page);

  await page.goto('/');
  try {
    await expect(page.locator('#root > *').first()).toBeVisible();
    // Let later requests run, so they count toward the error checks.
    await page.waitForLoadState('networkidle');
  } finally {
    check();
  }
});

test('the drawer close button and the missing files link are 44px targets', async ({ page }) => {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.tablet;
  await page.setViewportSize({ width, height });

  await page.goto('/');
  try {
    // offsetWidth and offsetHeight ignore the drawer's opening animation.
    const size = (el: HTMLElement) => ({ width: el.offsetWidth, height: el.offsetHeight });

    const missing = page.getByRole('alert').getByRole('link', { name: 'Missing Files' });
    await expect(missing).toBeVisible();
    expect((await missing.evaluate(size)).height).toBeGreaterThanOrEqual(44);

    await page.getByRole('button', { name: 'Open menu' }).click();
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close' });
    await expect(close).toBeVisible();
    const closeSize = await close.evaluate(size);
    expect(closeSize.width).toBeGreaterThanOrEqual(44);
    expect(closeSize.height).toBeGreaterThanOrEqual(44);

    await close.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    check();
  }
});

// Clip lists and the video page show the title, or the file name without one.
const shown = (c: Clip) => c.title || c.file_name;

// Every page, with text it can only show once its fixture data loaded.
const pages: { path: string; text: string }[] = [
  { path: '/', text: 'New since last time' },
  { path: `/watch/${WATCH_DAY}`, text: dayDetail.clips[0].file_name },
  { path: '/boxes', text: shoebox.name },
  { path: `/boxes/${BOX_ID}`, text: shoebox.name },
  // The shared clip card shows no title, only the clip's box names below it.
  { path: BEST_PATH, text: shoebox.name },
  { path: '/loose', text: shown(clips.loose) },
  { path: '/hidden', text: shown(clips.short) },
  { path: '/thrown-out', text: shown(clips.thrownOut) },
  { path: `/videos/${VIDEO_ID}`, text: shown(video) },
  { path: '/manage', text: tags[0].name },
  { path: '/missing', text: shown(missingVideos[0]) },
  { path: '/bulk-edit', text: shown(clips.boxed) },
  { path: '/export', text: shown(clips.boxed) },
  { path: '/system', text: system.server.host },
];

for (const { path, text } of pages) {
  test(`page ${path} renders its content without errors`, async ({ page }) => {
    const check = await watchErrors(page);

    await page.goto(path);
    try {
      await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
      // Requests that start later, such as /api/settings on /system or
      // /api/locations/usage on /export, must also reach the checks.
      await page.waitForLoadState('networkidle');
    } finally {
      check();
    }
  });
}

// ---- Computed styles and screenshots (issue #243) ------------------------
// The theme once rendered 11px buttons, an invisible wordmark, no page
// background and a collapsed page. These read the browser's computed styles,
// so a theme key Chakra ignores fails here instead of only looking wrong.

/** Screenshots land beside test-results, in git-ignored node_modules. */
function screenshotFile(pagePath: string, width: number): string {
  const playwrightDir = path.dirname(test.info().project.outputDir);
  const dir = path.join(playwrightDir, 'screenshots');
  mkdirSync(dir, { recursive: true });
  return path.join(dir, screenshotName(pagePath, width));
}

/** Open a page at a viewport size and wait until its data has rendered. */
async function openAt(page: Page, pagePath: string, text: string, width: number, height: number) {
  await mockBackend(page);
  await page.setViewportSize({ width, height });
  await page.goto(pagePath);
  await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
}

function measureButtons(page: Page): Promise<MeasuredButton[]> {
  return page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>('button, [role="button"], [role="tab"]');
    return Array.from(controls)
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden';
      })
      .map((el) => ({
        name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
        role: el.getAttribute('role') ?? 'button',
        height: Math.round(el.getBoundingClientRect().height * 100) / 100,
      }));
  });
}

function readWordmark(page: Page): Promise<WordmarkStyle | null> {
  return page.evaluate(() => {
    const heading = Array.from(document.querySelectorAll<HTMLElement>('h1')).find(
      (el) => el.textContent?.trim() === 'Shoebox' && el.getBoundingClientRect().width > 0,
    );
    if (!heading) return null;
    const style = getComputedStyle(heading);
    const rect = heading.getBoundingClientRect();
    return {
      backgroundImage: style.backgroundImage,
      backgroundClip: style.backgroundClip,
      webkitBackgroundClip: style.getPropertyValue('-webkit-background-clip'),
      webkitTextFillColor: style.getPropertyValue('-webkit-text-fill-color'),
      color: style.color,
      width: rect.width,
      height: rect.height,
    };
  });
}

for (const { path: pagePath, text } of pages) {
  test(`page ${pagePath} has a styled layout at 1440x900`, async ({ page }) => {
    const { width, height } = VIEWPORTS.desktop;
    await openAt(page, pagePath, text, width, height);
    await page.screenshot({ path: screenshotFile(pagePath, width), fullPage: true });

    expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);

    const bodyBackground = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(isOpaqueColor(bodyBackground), `body background ${bodyBackground}`).toBe(true);

    const mainWidth = await page.evaluate(
      () => document.querySelector('main')?.getBoundingClientRect().width ?? 0,
    );
    expect(mainWidth, 'main width').toBeGreaterThanOrEqual(MIN_MAIN_WIDTH_PX);

    // The watch pages hide the app header and its wordmark (issue #247).
    const wordmark = await readWordmark(page);
    if (showsAppHeader(pagePath)) {
      expect(wordmark, 'a visible "Shoebox" h1 wordmark').not.toBeNull();
      expect(wordmarkProblem(wordmark as WordmarkStyle)).toBeUndefined();
    } else {
      expect(wordmark, 'no app wordmark on a watch page').toBeNull();
    }
  });

  test(`page ${pagePath} does not scroll sideways at 820x1180`, async ({ page }) => {
    const { width, height } = VIEWPORTS.tablet;
    await openAt(page, pagePath, text, width, height);
    await page.screenshot({ path: screenshotFile(pagePath, width), fullPage: true });

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(innerWidth);
  });
}

// ---- The watch page layout (issue #247) ----------------------------------

test('the watch page has a large player and reachable actions at 1440x900', async ({ page }) => {
  const check = await watchErrors(page);
  const viewport = VIEWPORTS.desktop;
  const watchPath = `/watch/${WATCH_DAY}`;
  await page.setViewportSize(viewport);

  await page.goto(watchPath);
  try {
    await expect(page.getByText(dayDetail.clips[0].file_name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(dayDetail.day.events[0].name).first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    await page.screenshot({ path: screenshotFile('/watch-layout', viewport.width), fullPage: true });

    const player = page.locator('section[aria-label="Player"] video');
    await expect(player).toBeVisible();
    const playerBox = await player.boundingBox();
    expect(playerBox, 'player bounding box').not.toBeNull();
    expect(playerBox?.width ?? 0, 'player width').toBeGreaterThanOrEqual(MIN_WATCH_PLAYER_WIDTH_PX);

    // The sticky mobile bar is not drawn at this width, so only one shows.
    const next = page.getByRole('button', { name: 'Next clip', exact: true });
    await expect(next).toHaveCount(1);
    await expect(next).toBeVisible();
    const nextBox = await next.boundingBox();
    expect(nextBox, 'Next clip bounding box').not.toBeNull();
    expect(
      fitsInViewport(nextBox ?? { x: 0, y: 0, width: 0, height: 0 }, viewport),
      `Next clip ${JSON.stringify(nextBox)} inside ${viewport.width}x${viewport.height}`,
    ).toBe(true);

    await expect(page.getByRole('link', { name: 'Stop watching', exact: true })).toBeVisible();
  } finally {
    check();
  }
});

// ---- Box carry-over (issue #249) ------------------------------------------

test('boxes picked on one clip stay selected on the next clip', async ({ page }) => {
  const backend = createCarryBackend();
  const check = await watchErrors(page, backend);
  const viewport = VIEWPORTS.desktop;
  await page.setViewportSize(viewport);

  await page.goto(`/watch/${CARRY_DAY}`);
  try {
    const [first, second] = carryClips;
    await expect(page.getByText(first.file_name, { exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    // Box buttons are named "<slot> <box name>"; the slot can change between clips.
    const boxButton = (name: string) =>
      page.getByRole('button', { name: new RegExp(`^\\d+ ${name}$`) });

    for (const name of CARRY_BOX_NAMES) {
      await boxButton(name).click();
      await expect(boxButton(name)).toHaveAttribute('aria-pressed', 'true');
    }

    // The This day strip marks the clip on screen with aria-current.
    const current = page.locator('button[aria-current="true"]');
    await expect(current).toHaveAttribute('aria-label', `${first.file_name}, still to watch`);

    await page.getByRole('button', { name: 'Next clip', exact: true }).click();
    await expect(current).toHaveAttribute('aria-label', `${second.file_name}, still to watch`);

    for (const name of CARRY_BOX_NAMES) {
      await expect(boxButton(name)).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(
      page.getByText('A clip can go in several boxes. Boxes stay selected from the last clip.', {
        exact: true,
      }),
    ).toBeVisible();

    // Best marks the clip reviewed on the server; the carried boxes stay on.
    // The Best button's label changes when pressed, so find it by place.
    const best = page.getByRole('group', { name: 'Clip controls' }).getByRole('button').first();
    await page.keyboard.press('f');
    await expect(best).toHaveAttribute('aria-pressed', 'true');
    await page.waitForLoadState('networkidle');
    for (const name of CARRY_BOX_NAMES) {
      await expect(boxButton(name)).toHaveAttribute('aria-pressed', 'true');
    }

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/watch-box-carry', viewport.width), fullPage: true });

    // Next saves clip 2 with both carried boxes and Best.
    await page.getByRole('button', { name: 'Next clip', exact: true }).click();
    await expect
      .poll(() => backend.clips()[1].boxes.map((b) => b.name).sort())
      .toEqual([...CARRY_BOX_NAMES].sort());
    expect(backend.clips()[1].is_best).toBe(true);
  } finally {
    check();
  }
});

// ---- The watch day panel (issue #248) ------------------------------------
// The Around this day strip and the This day grid for a 62-clip camp day.

for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.tablet]) {
  test(`the watch day panel fits and wraps at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const check = await watchErrors(page);
    await page.setViewportSize(viewport);

    await page.goto(`/watch/${CAMP_DAY}`);
    try {
      const panel = page.locator('section[aria-label="This day"]');
      await expect(panel.getByRole('heading', { name: 'Around this day' })).toBeVisible();
      await expect(panel.getByText(CAMP_EVENT_SUMMARY_TEXT, { exact: true })).toBeVisible();
      await expect(
        panel.getByRole('heading', { name: `This day: ${CAMP_DAY_CLIP_COUNT} clips` }),
      ).toBeVisible();
      await page.waitForLoadState('networkidle');

      await page.screenshot({
        path: screenshotFile('/watch-day-panel', viewport.width),
        fullPage: true,
      });

      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(innerWidth);

      const tiles = panel.locator('ul[aria-label="Clips this day"] > li');
      await expect(tiles).toHaveCount(CAMP_DAY_CLIP_COUNT);
      const tops = await tiles.evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().top),
      );
      expect(gridRowCount(tops), 'thumbnail grid rows').toBeGreaterThan(1);
    } finally {
      check();
    }
  });
}

// ---- The end of day screen (issue #250) ----------------------------------

for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.tablet]) {
  test(`the end of day screen asks "What was this day?" at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const backend = createEndOfDayBackend();
    const check = await watchErrors(page, backend);
    await page.setViewportSize(viewport);

    await page.goto(`/watch/${END_DAY}`);
    try {
      // Watch the day to its end. The key works at both widths.
      const queue = endClips.filter((c) => !c.discarded_at);
      for (const [i, c] of queue.entries()) {
        await expect(
          page.getByText(`Clip ${i + 1} of ${queue.length} · filmed ${c.time_of_day}`),
        ).toBeVisible();
        await page.keyboard.press('ArrowRight');
      }

      const screen = page.locator('section[aria-label="End of day"]');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: `That's ${formatLongDay(END_DAY)}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(screen.getByText("You've watched it all", { exact: true })).toBeVisible();
      await expect(screen.getByText(END_COUNTS_TEXT, { exact: true })).toBeVisible();
      await expect(
        screen.getByRole('heading', { level: 2, name: 'What was this day?' }),
      ).toBeVisible();
      await expect(screen.getByLabel('Write on the back of the day')).toBeVisible();
      await expect(page.locator('section[aria-label="Around this day"]')).toHaveCount(0);

      const next = screen.getByRole('link', {
        name: `Next: ${formatLongDay(END_NEXT_DAY)}`,
        exact: true,
      });
      await expect(next).toHaveAttribute('href', `/watch/${END_NEXT_DAY}`);
      expect((await next.boundingBox())?.height ?? 0, 'next day link height').toBeGreaterThanOrEqual(
        56,
      );

      const still = screen.getByRole('button', { name: `Still ${event.name}`, exact: true });
      await still.click();
      await expect(
        screen.getByRole('button', { name: event.name, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(still).toHaveCount(0);
      await expect(
        screen.getByText(eventSizeLine(END_EVENT_SIZE.days, END_EVENT_SIZE.clips, CAMP_DAY), {
          exact: true,
        }),
      ).toBeVisible();

      await page.waitForLoadState('networkidle');
      await page.screenshot({
        path: screenshotFile('/watch-end-of-day', viewport.width),
        fullPage: true,
      });

      const column = await screen.boundingBox();
      expect(column, 'end of day column').not.toBeNull();
      expect(column?.width ?? 0, 'end of day column width').toBeLessThanOrEqual(760);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(innerWidth);
      expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);
    } finally {
      check();
    }
  });
}

// ---- The owner's palette (issue #245) ------------------------------------
// The app is dark only, so an old saved 'light' colour mode must not change
// any of these colours.

/** The computed colour and background of the first element a locator finds. */
function colorsOf(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.color, background: style.backgroundColor };
  });
}

/**
 * Open Home at 1440x900 and check the header and the palette's computed
 * colours, then save a full-page screenshot named after `shotName`.
 */
async function expectOwnerPalette(page: Page, shotName: string) {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.desktop;
  await page.setViewportSize({ width, height });

  await page.goto('/');
  try {
    // Home's large card shows the next day's subtitle once the data loaded.
    await expect(page.getByText('New since last time', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(HOME_DAY_SUBTITLE, { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // The header: Home, Boxes and Loose clips, then the gear menu.
    const nav = page.locator('header nav');
    await expect(nav.getByRole('link')).toHaveText([...HEADER_NAV]);
    const header = page.locator('header');
    await expect(header.getByRole('link', { name: 'Videos', exact: true })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'More', exact: true })).toHaveCount(0);
    await expect(header.getByRole('button', { name: /colou?r mode|dark|light/i })).toHaveCount(0);

    // Every header link (wordmark and nav) is at least a 44px target.
    // offsetHeight is the layout height. getBoundingClientRect would include the
    // 0.8 scale that Chakra puts on the closed gear menu, so a 44px item would read 35.2px.
    const linkHeights = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('header a')).map((a) => ({
        href: a.getAttribute('href'),
        height: a.offsetHeight,
      })),
    );
    expect(linkHeights.length, 'header links').toBeGreaterThan(0);
    expect(
      linkHeights.filter((l) => l.height < 44),
      'header links under 44px',
    ).toEqual([]);

    const body = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      return { background: style.backgroundColor, color: style.color };
    });
    expect(body.background, 'body background (bg.canvas)').toBe(PALETTE_RGB.canvas);
    expect(body.color, 'body text (text.primary)').toBe(PALETTE_RGB.text);

    const wordmark = page.locator('header h1', { hasText: /^Shoebox$/ }).first();
    await expect(wordmark).toBeVisible();
    expect(
      await wordmark.evaluate((el) => getComputedStyle(el).color),
      'wordmark colour (action.bg)',
    ).toBe(PALETTE_RGB.actionBg);

    // Home's primary action is the solid watch link on the large next-day card.
    const primary = await colorsOf(
      page,
      `main [data-part="next-day"] a[href="/watch/${HOME_DAY}"]`,
    );
    expect(primary.background, 'primary button background (action.bg)').toBe(PALETTE_RGB.actionBg);
    expect(primary.color, 'primary button text (action.fg)').toBe(PALETTE_RGB.actionFg);

    await page.screenshot({ path: screenshotFile(shotName, width), fullPage: true });

    await page.getByRole('button', { name: SETTINGS_MENU_LABEL }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'System' })).toBeVisible();
  } finally {
    check();
  }
}

test('Home uses the owner palette and the new header', async ({ page }) => {
  await expectOwnerPalette(page, '/palette');
});

test('Home stays dark when local storage holds a saved light colour mode', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('chakra-ui-color-mode', 'light');
  });
  await expectOwnerPalette(page, '/palette-saved-light');

  // main.tsx overwrites the old value, so a reload cannot turn light either.
  const saved = await page.evaluate(() => window.localStorage.getItem('chakra-ui-color-mode'));
  expect(saved, 'saved colour mode after load').toBe('dark');
});

// ---- The Boxes and Box pages (issue #251) ---------------------------------

test('the Boxes page shows a card for every box at 1440x900', async ({ page }) => {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.desktop;
  await page.setViewportSize({ width, height });

  await page.goto('/boxes');
  try {
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Boxes', exact: true })).toBeVisible();

    const grid = main.locator('[data-part="boxes"]');
    for (const box of shoeboxes) {
      const card = grid.locator(`a[href="/boxes/${box.id}"]`);
      await expect(card).toBeVisible();
      await expect(card.locator('[data-part="name"]')).toHaveText(box.name);
      await expect(grid.getByRole('button', { name: `More for ${box.name}` })).toBeVisible();
    }
    await expect(grid.getByRole('button', { name: '+ New box' })).toBeVisible();

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/boxes-cards', width), fullPage: true });
    expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);
  } finally {
    check();
  }
});

test('a filtered Box page shows its chip, group and clips, and plays the box', async ({
  page,
}) => {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.desktop;
  await page.setViewportSize({ width, height });

  await page.goto(BOX_FILTER_PATH);
  try {
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1, name: shoebox.name })).toBeVisible();

    const chips = main.getByRole('navigation', { name: 'Show' });
    await expect(chips.getByRole('button', { name: event.name })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(chips.getByRole('button', { name: 'Everything' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(main.getByRole('checkbox', { name: 'Best only' })).toBeChecked();

    await expect(main.getByRole('heading', { level: 2, name: BOX_GROUP_HEADING })).toBeVisible();
    const card = main.locator(`a[href="/videos/${clips.boxed.id}"]`);
    await expect(card).toHaveCount(1);
    const label = await card.getAttribute('aria-label');
    expect(label?.startsWith(`${clips.boxed.file_name}, `), `clip card label ${label}`).toBe(true);
    await expect(card.locator('[data-part="best-star"]')).toBeVisible();

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/box-filtered', width), fullPage: true });
    expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);

    await main.getByRole('button', { name: 'Play the box' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(shoebox.name, { exact: true })).toBeVisible();
    await expect(dialog.getByText('1 of 1', { exact: true })).toBeVisible();
    await expect(dialog.locator('video')).toHaveCount(1);
    expect(unnamedButtons(await measureButtons(page)), 'dialog buttons with no name').toEqual([]);

    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    check();
  }
});

// ---- Home sections (issue #246) -------------------------------------------

/**
 * Read Home's content Stack, the parent of the title section (issue #275):
 * its computed padding, its CSS gap, and the measured space between the
 * title section and the next one.
 */
async function homeLayout(page: Page) {
  const title = page.locator('main section[aria-labelledby="home-title"]');
  await expect(title).toBeVisible();
  return title.evaluate((section) => {
    const stack = section.parentElement as HTMLElement;
    const style = getComputedStyle(stack);
    const next = section.nextElementSibling as HTMLElement;
    return {
      paddingLeft: style.paddingLeft,
      paddingRight: style.paddingRight,
      paddingTop: style.paddingTop,
      rowGap: style.rowGap,
      sectionGap: Math.round(
        next.getBoundingClientRect().top - section.getBoundingClientRect().bottom,
      ),
    };
  });
}

function expectHomeLayout(layout: Awaited<ReturnType<typeof homeLayout>>, side: string) {
  expect(layout.paddingLeft, 'Home padding-left').toBe(side);
  expect(layout.paddingRight, 'Home padding-right').toBe(side);
  expect(layout.paddingTop, 'Home padding-top').toBe(HOME_LAYOUT_PX.top);
  expect(layout.rowGap, 'Home gap between sections').toBe(`${HOME_LAYOUT_PX.sectionGap}px`);
  expect(layout.sectionGap, 'Home space below the title section').toBe(HOME_LAYOUT_PX.sectionGap);
}

test('home has 20px side padding at 390px wide', async ({ page }) => {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.phone;
  await page.setViewportSize({ width, height });

  await page.goto('/');
  try {
    await expect(page.locator('main [data-part="next-day"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your boxes' })).toBeVisible();
    expectHomeLayout(await homeLayout(page), HOME_LAYOUT_PX.sidePhone);

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/home-sections', width), fullPage: true });
  } finally {
    check();
  }
});

test('home shows its five sections at 1440x900', async ({ page }) => {
  const check = await watchErrors(page);
  const { width, height } = VIEWPORTS.desktop;
  await page.setViewportSize({ width, height });

  await page.goto('/');
  try {
    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: 'New since last time' })).toBeVisible();
    await expect(main.locator('[data-part="next-day"]')).toBeVisible();
    await expect(main.locator('[data-part="thumbnail"]').first()).toBeVisible();

    await expect(main.getByRole('heading', { name: 'Your boxes' })).toBeVisible();
    await expect(main.getByText(shoebox.name, { exact: true }).first()).toBeVisible();
    await expect(main.getByRole('button', { name: '+ New box' })).toBeVisible();

    await expect(main.getByRole('heading', { name: /^Best of \d{4}$/ })).toBeVisible();

    await expect(main.getByRole('heading', { name: 'The older pile' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Pick a day' })).toBeVisible();

    await expect(
      main.getByRole('link', {
        name: `Hiding clips shorter than ${settings.short_clip_seconds} seconds · change`,
      }),
    ).toBeVisible();

    // 1440px is above the theme's lg breakpoint, so the sides are 48px.
    expectHomeLayout(await homeLayout(page), HOME_LAYOUT_PX.sideWide);

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/home-sections', width), fullPage: true });
  } finally {
    check();
  }
});

// ---- Home's next day with hidden short clips (issue #274) -----------------
// The subtitle and the "+N" count only the visible clips, never the short ones.

test('home counts only visible clips on the next-day card at 1440x900', async ({ page }) => {
  const check = await watchErrors(page);
  await page.setViewportSize(VIEWPORTS.desktop);

  await page.goto('/');
  try {
    const card = page.locator('main [data-part="next-day"]');
    await expect(card.getByText(HOME_DAY_SUBTITLE, { exact: true })).toBeVisible();
    await expect(card.getByRole('link', { name: 'Start watching' })).toHaveAttribute(
      'href',
      `/watch/${HOME_DAY}`,
    );

    const thumbs = card.locator('[data-part="thumbnail"]');
    await expect(thumbs).toHaveCount(MAX_THUMBNAILS);
    await expect(thumbs.last().locator('[data-part="more"]')).toHaveText(HOME_DAY_MORE);
    await expect(card.locator('[data-part="more"]')).toHaveCount(1);
    await expect(card.locator('[data-part="more-narrow"]')).toBeHidden();

    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: screenshotFile('/home-hidden-short', 1440), fullPage: true });
  } finally {
    check();
  }
});

test('home counts only visible clips in the narrow "+N" at 820x1180', async ({ page }) => {
  const check = await watchErrors(page);
  await page.setViewportSize(VIEWPORTS.tablet);

  await page.goto('/');
  try {
    const card = page.locator('main [data-part="next-day"]');
    await expect(card.getByText(HOME_DAY_SUBTITLE, { exact: true })).toBeVisible();

    const shownThumbs = card.locator('[data-part="thumbnail"]:visible');
    await expect(shownThumbs).toHaveCount(3);
    await expect(shownThumbs.last().locator('[data-part="more-narrow"]')).toHaveText(
      HOME_DAY_MORE_NARROW,
    );
    await expect(card.locator('[data-part="more-narrow"]')).toBeVisible();

    await page.waitForLoadState('networkidle');
  } finally {
    check();
  }
});

// ---- Best of year and Send to Resolve (issue #252) ------------------------

test.describe('Best of year and the Send to Resolve panel', () => {
  // The month headings come from Intl, so pin the browser's language.
  test.use({ locale: 'en-US' });

  test('Best of year groups its clips by month and sends them to Resolve', async ({ page }) => {
    const check = await watchErrors(page);
    const { width, height } = VIEWPORTS.desktop;
    await page.setViewportSize({ width, height });

    await page.goto(BEST_PATH);
    try {
      const main = page.locator('main');
      await expect(main.getByText('Best of', { exact: true })).toBeVisible();
      await expect(
        main.getByRole('heading', { level: 1, name: String(BEST_YEAR), exact: true }),
      ).toBeVisible();
      await expect(main.getByText(BEST_COUNT_TEXT, { exact: true })).toBeVisible();
      await expect(main.getByRole('button', { name: 'Play them all' })).toBeEnabled();

      await expect(
        main.getByRole('heading', { level: 2, name: BEST_MONTH_HEADING, exact: true }),
      ).toBeVisible();
      const card = main.locator(`a[href="/videos/${clips.boxed.id}"]`);
      await expect(card).toHaveCount(1);
      await expect(card.locator('[data-part="best-star"]')).toBeVisible();
      await expect(main.getByText(shoebox.name, { exact: true })).toBeVisible();

      const panel = main.locator('aside');
      await expect(panel.getByRole('heading', { name: 'Send to Resolve' })).toBeVisible();
      await expect(panel.getByText(BEST_RESOLVE_SUMMARY, { exact: true })).toBeVisible();
      await expect(panel.getByRole('button', { name: COPY_ONE_CLIP, exact: true })).toBeEnabled();
      await expect(panel.getByText('Only the clips marked best')).toHaveCount(0);

      await expect(main.getByText('Events:')).toHaveCount(0);

      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: screenshotFile('/best-of-year', width), fullPage: true });
      expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);
      expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);
    } finally {
      check();
    }
  });

  test('the Box page shows the restyled Send to Resolve panel', async ({ page }) => {
    const check = await watchErrors(page);
    const { width, height } = VIEWPORTS.desktop;
    await page.setViewportSize({ width, height });

    await page.goto(BOX_FILTER_PATH);
    try {
      const main = page.locator('main');
      await expect(main.getByRole('heading', { level: 2, name: BOX_GROUP_HEADING })).toBeVisible();

      const panel = main.locator('aside');
      await expect(panel.getByRole('heading', { name: 'Send to Resolve' })).toBeVisible();
      await expect(panel.getByText(BOX_RESOLVE_SUMMARY, { exact: true })).toBeVisible();
      await expect(panel.getByRole('textbox')).toHaveValue(`${shoebox.name} ${event.name}`);
      await expect(panel.getByText('The date and time are added in front.')).toBeVisible();
      await expect(
        panel.getByRole('checkbox', { name: 'Number the files in date order' }),
      ).toBeChecked();
      await expect(panel.getByRole('checkbox', { name: 'Add the notes as a text file' })).toBeChecked();
      await expect(panel.getByRole('checkbox', { name: 'Only the clips marked best' })).toBeChecked();
      await expect(panel.getByRole('button', { name: COPY_ONE_CLIP, exact: true })).toBeEnabled();

      await expect(main.getByText('Events:')).toHaveCount(0);

      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: screenshotFile('/box-resolve-panel', width), fullPage: true });
      expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);
    } finally {
      check();
    }
  });
});

// ---- Loose clips, Hidden and Thrown out (issue #253) ---------------------

const clipListPages = [
  { path: '/loose', title: 'Loose clips', clip: clips.loose, action: 'Put in a box' },
  { path: '/hidden', title: 'Hidden clips', clip: clips.short, action: 'Show as normal' },
  { path: '/thrown-out', title: 'Thrown out', clip: clips.thrownOut, action: 'Restore' },
];

for (const { path: pagePath, title, clip, action } of clipListPages) {
  for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.tablet]) {
    test(`${pagePath} shows Box page clip cards under a written-out day at ${viewport.width}px`, async ({
      page,
    }) => {
      const check = await watchErrors(page);
      await page.setViewportSize(viewport);
      await page.goto(pagePath);
      try {
        const main = page.locator('main');
        const heading = main.getByRole('heading', { level: 1, name: title, exact: true });
        await expect(heading).toBeVisible();
        const titleStyle = await heading.evaluate((el) => ({
          fontSize: getComputedStyle(el).fontSize,
          fontWeight: getComputedStyle(el).fontWeight,
          icons: el.parentElement?.querySelectorAll(':scope > svg').length ?? 0,
        }));
        expect(titleStyle).toEqual({ fontSize: '34px', fontWeight: '700', icons: 0 });

        const day = main.getByRole('region', { name: formatLongDay(clip.local_date) });
        await expect(day).toBeVisible();
        const card = day.locator(`a[href="/videos/${clip.id}"]`);
        await expect(card).toHaveCount(1);
        const label = await card.getAttribute('aria-label');
        expect(label?.startsWith(`${clip.file_name}, `), `clip card label ${label}`).toBe(true);
        await expect(day.getByRole('button', { name: action })).toBeVisible();

        const contentWidth = await heading.evaluate(
          (el) => el.parentElement?.getBoundingClientRect().width ?? 0,
        );
        expect(contentWidth, 'content width').toBeLessThanOrEqual(1180);

        await page.waitForLoadState('networkidle');
        await page.screenshot({
          path: screenshotFile(`${pagePath}-cards`, viewport.width),
          fullPage: true,
        });
        expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);
        expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);
        const { scrollWidth, innerWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(innerWidth);
      } finally {
        check();
      }
    });
  }
}

test('Loose clips puts a clip in a Box from the box picker', async ({ page }) => {
  const check = await watchErrors(page);
  await page.setViewportSize(VIEWPORTS.desktop);
  await page.goto('/loose');
  try {
    const main = page.locator('main');
    await main.getByRole('button', { name: 'Put in a box' }).click();
    const dialog = page.getByRole('dialog', { name: `Put ${clips.loose.file_name} in a box` });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Search Boxes' }).fill(shoebox.name);
    await dialog.getByRole('button', { name: shoebox.name, exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(main.locator(`a[href="/videos/${clips.loose.id}"]`)).toHaveCount(0);
    await expect(main.getByText('Nothing loose. Every clip is in a Box.')).toBeVisible();
    await page.screenshot({ path: screenshotFile('/loose-filed', 1440), fullPage: true });
  } finally {
    check();
  }
});

// ---- The clip page (issue #253) ------------------------------------------

for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.tablet]) {
  test(`the clip page shows a large player and the Best, Box and note controls at ${viewport.width}px`, async ({
    page,
  }) => {
    const check = await watchErrors(page);
    await page.setViewportSize(viewport);
    await page.goto(`/videos/${VIDEO_ID}`);
    try {
      const main = page.locator('main');
      const heading = main.getByRole('heading', { level: 1, name: shown(video), exact: true });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((el) => getComputedStyle(el).fontSize)).toBe('34px');
      await expect(main.getByText(`Created: ${formatLongDay(video.local_date)}`)).toBeVisible();
      await expect(main.getByRole('region', { name: 'Boxes' }).getByText(shoebox.name)).toBeVisible();

      const playerWidth = await main.locator('video').evaluate((el) => el.getBoundingClientRect().width);
      expect(playerWidth, 'player width').toBeGreaterThanOrEqual(640);
      const contentWidth = await heading.evaluate((el) => el.parentElement?.getBoundingClientRect().width ?? 0);
      expect(contentWidth, 'content width').toBeLessThanOrEqual(1180);

      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: screenshotFile('/clip-page', viewport.width), fullPage: true });
      expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);
      expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);

      const best = main.getByRole('button', { name: 'Marked as one of the best' });
      await expect(best).toHaveAttribute('aria-pressed', 'true');
      await best.click();
      await expect(main.getByRole('button', { name: 'One of the best' })).toHaveAttribute('aria-pressed', 'false');
    } finally {
      check();
    }
  });
}

// ---- Admin pages, filters and settings (issue #253) ----------------------

const adminPages = [
  { path: '/manage', title: 'Manage Data', text: tags[0].name },
  { path: '/missing', title: 'Missing files', text: shown(missingVideos[0]) },
  { path: '/bulk-edit', title: 'Bulk Edit Videos', text: shown(clips.boxed) },
  { path: '/export', title: 'Export Videos', text: shown(clips.boxed) },
  { path: '/system', title: 'System Information', text: system.server.host },
];

for (const { path: pagePath, title, text } of adminPages) {
  for (const viewport of [VIEWPORTS.desktop, VIEWPORTS.tablet]) {
    test(`${pagePath} has a 34px title, 44px targets and no sideways scroll at ${viewport.width}px`, async ({
      page,
    }) => {
      const check = await watchErrors(page);
      await page.setViewportSize(viewport);
      await page.goto(pagePath);
      try {
        const main = page.locator('main');
        await expect(main.getByText(text, { exact: true }).first()).toBeVisible();
        const heading = main.getByRole('heading', { level: 1, name: title, exact: true });
        await expect(heading).toBeVisible();
        const titleStyle = await heading.evaluate((el) => ({
          fontSize: getComputedStyle(el).fontSize,
          fontWeight: getComputedStyle(el).fontWeight,
          icons: el.querySelectorAll('svg').length,
        }));
        expect(titleStyle).toEqual({ fontSize: '34px', fontWeight: '700', icons: 0 });
        const columnWidth = await heading.evaluate((el) => {
          for (let node = el.parentElement; node; node = node.parentElement) {
            if (getComputedStyle(node).maxWidth === '1180px') return node.getBoundingClientRect().width;
          }
          return null;
        });
        expect(columnWidth, 'a page column capped at 1180px').not.toBeNull();
        expect(columnWidth as number).toBeLessThanOrEqual(1180);

        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: screenshotFile(`${pagePath}-admin`, viewport.width), fullPage: true });
        expect(undersizedButtons(await measureButtons(page)), 'buttons under 44px').toEqual([]);
        expect(unnamedButtons(await measureButtons(page)), 'buttons with no name').toEqual([]);
        const { scrollWidth, innerWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(innerWidth);
      } finally {
        check();
      }
    });
  }
}

test('Manage Data writes out the days of an Event', async ({ page }) => {
  const check = await watchErrors(page);
  await page.setViewportSize(VIEWPORTS.desktop);
  await page.goto('/manage');
  try {
    await page.getByRole('tab', { name: 'Events' }).click();
    const row = page.getByRole('row', { name: new RegExp(event.name) });
    await expect(row.getByText(formatLongDay(event.first_day), { exact: true })).toBeVisible();
    await expect(row.getByText(formatLongDay(event.last_day), { exact: true })).toBeVisible();
  } finally {
    check();
  }
});
