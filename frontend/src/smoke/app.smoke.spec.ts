import { expect, test } from '@playwright/test';

// Loads the built app in a real browser and fails on any console error or
// uncaught page error, such as React error #527 (issue #224).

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

  // No backend runs here: answer every API call with an empty list so a
  // missing backend does not count as an app failure.
  await page.route('**/api/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '[]',
    }),
  );

  await page.goto('/');
  try {
    await expect(page.locator('#root > *').first()).toBeVisible();
  } finally {
    // Check the errors even when nothing rendered, so a blank page reports
    // the error that caused it instead of only a missing element.
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  }
});
