import { expect, test, type Page, type Route } from '@playwright/test';

import { resolveFixture } from './fixtures';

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
async function mockBackend(page: Page): Promise<string[]> {
  const unmockedRoutes: string[] = [];

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());

    // The <video> elements stream clips. An empty body is enough here.
    if (request.method() === 'GET' && /^\/api\/videos\/[^/]+\/stream$/.test(url.pathname)) {
      return route.fulfill({ status: 200, contentType: 'video/mp4', body: '' });
    }

    const body = resolveFixture(request.method(), url.pathname, url.search);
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

  return unmockedRoutes;
}

test('the built app renders without console or page errors', async ({ page }) => {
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

  const unmockedRoutes = await mockBackend(page);

  await page.goto('/');
  try {
    await expect(page.locator('#root > *').first()).toBeVisible();
  } finally {
    // Check the errors even when nothing rendered, so a blank page reports
    // the error that caused it instead of only a missing element.
    expect(unmockedRoutes, 'API routes with no smoke-test fixture').toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  }
});
