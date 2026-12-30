import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ROUTES = ['/', '/courses', '/about', '/contact', '/login', '/register'];

test.describe('WCAG 2.1 AA Accessibility Scan', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Run axe-core once in Chromium');

  for (const route of ROUTES) {
    test(`axe WCAG 2.1 AA audit on ${route}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route, { waitUntil: 'networkidle' });

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const summary = results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.length,
        help: v.help,
      }));

      console.log(`AXE_SUMMARY ${route}:`, JSON.stringify(summary));
      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(
        criticalOrSerious,
        `Critical/Serious WCAG violations on ${route}: ${JSON.stringify(summary)}`
      ).toEqual([]);
    });
  }
});

test.describe('WebKit / Safari Compatibility', () => {
  test.skip(({ browserName }) => browserName !== 'webkit', 'WebKit-only suite');

  for (const vp of [
    { name: 'desktop-1440', width: 1440, height: 900 },
    { name: 'mobile-390', width: 390, height: 844 },
  ]) {
    for (const route of ['/', '/courses', '/login', '/register']) {
      test(`WebKit ${vp.name} ${route}`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const res = await page.goto(route, { waitUntil: 'networkidle' });
        expect(res?.status()).toBe(200);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow, `Overflow in WebKit ${vp.name} on ${route}`).toBe(false);
        expect(errors).toEqual([]);
      });
    }
  }
});
