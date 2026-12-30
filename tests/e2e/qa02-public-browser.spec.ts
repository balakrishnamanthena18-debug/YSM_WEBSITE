import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-375', width: 375, height: 812 },
];

const PUBLIC_ROUTES = [
  '/',
  '/courses',
  '/about',
  '/contact',
  '/e-learning',
  '/login',
  '/register',
  '/forgot-password',
];

for (const vp of VIEWPORTS) {
  test.describe(`Viewport ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const route of PUBLIC_ROUTES) {
      test(`Route ${route} renders cleanly without overflow, broken images, or console errors`, async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const failedRequests: string[] = [];

        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => {
          pageErrors.push(err.message);
        });
        page.on('response', (res) => {
          if (res.url().startsWith('http://localhost:3000') && res.status() >= 400) {
            failedRequests.push(`${res.status()} ${res.url()}`);
          }
        });

        const response = await page.goto(route, { waitUntil: 'networkidle' });
        expect(response?.status()).toBe(200);

        const metrics = await page.evaluate(() => {
          const docEl = document.documentElement;
          const imgs = Array.from(document.querySelectorAll('img'));
          const brokenImgs = imgs
            .filter((img) => img.complete && img.naturalWidth === 0)
            .map((img) => img.getAttribute('src') || 'unknown');
          const missingAlt = imgs
            .filter((img) => !img.hasAttribute('alt'))
            .map((img) => img.getAttribute('src') || 'unknown');
          const h1Count = document.querySelectorAll('h1').length;

          return {
            scrollWidth: docEl.scrollWidth,
            innerWidth: window.innerWidth,
            brokenImgs,
            missingAlt,
            h1Count,
          };
        });

        expect(metrics.scrollWidth, `Horizontal overflow on ${route} at ${vp.name}`).toBeLessThanOrEqual(
          metrics.innerWidth
        );
        expect(metrics.brokenImgs, `Broken images on ${route}`).toEqual([]);
        expect(metrics.missingAlt, `Images missing alt on ${route}`).toEqual([]);
        expect(metrics.h1Count, `Expected >= 1 h1 on ${route}`).toBeGreaterThanOrEqual(1);
        expect(consoleErrors, `Console errors on ${route}`).toEqual([]);
        expect(pageErrors, `Page errors on ${route}`).toEqual([]);
        expect(failedRequests, `Failed local requests on ${route}`).toEqual([]);
      });
    }
  });
}

test('Interactive homepage flows, course detail navigation, and protected route redirects', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'networkidle' });

  // View All Programs / Show Less toggle
  const viewAllBtn = page.getByRole('button', { name: /view all programs/i });
  if (await viewAllBtn.isVisible()) {
    await viewAllBtn.click();
    await expect(page.getByRole('button', { name: /show less/i })).toBeVisible();
    await page.getByRole('button', { name: /show less/i }).click();
  }

  // Navigate to course catalog and first course detail page
  await page.goto('/courses', { waitUntil: 'networkidle' });
  const courseLink = page.locator('main a[href^="/courses/"]').first();
  await expect(courseLink).toBeVisible();
  const href = await courseLink.getAttribute('href');
  await page.goto(href!, { waitUntil: 'networkidle' });
  expect(await page.locator('h1').count()).toBeGreaterThanOrEqual(1);

  // Protected route redirects (unauthenticated)
  await page.goto('/learning', { waitUntil: 'networkidle' });
  expect(page.url()).toContain('/login');

  await page.goto('/admin', { waitUntil: 'networkidle' });
  expect(page.url()).toContain('/login');

  await page.goto('/checkout', { waitUntil: 'networkidle' });
  expect(page.url()).toContain('/register');
});

test('Mobile 375x812 navigation drawer and keyboard Tab focusability', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/', { waitUntil: 'networkidle' });

  const menuBtn = page.locator('header button[aria-label*="menu" i], header button:visible').last();
  await expect(menuBtn).toBeVisible();
  await menuBtn.click();
  await expect(page.locator('header a[href="/courses"]').last()).toBeVisible();

  // Keyboard Tab navigation and empty form validation on /login
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  const activeTag = await page.evaluate(() => document.activeElement?.tagName || '');
  expect(['A', 'BUTTON', 'INPUT']).toContain(activeTag);

  // Submitting empty login form should be blocked by HTML5 required validation (stays on /login)
  const submitBtn = page.locator('form button[type="submit"]').first();
  await submitBtn.click();
  expect(page.url()).toContain('/login');
});
