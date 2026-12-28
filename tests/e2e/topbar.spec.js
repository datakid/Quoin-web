import { test, expect } from '@playwright/test';
import { openApp, loadFile, item, runButton, fx } from './helpers.js';

for (const width of [700, 768, 900, 1024, 1100]) {
  test(`the top bar fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openApp(page);
    await page.getByRole('button', { name: /sample workbook/ }).click();
    await expect(page.locator('.topbar .run-main')).toBeVisible();
    const report = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      clipped: [...document.querySelectorAll('.topbar button:not(.file-name, .palette-trigger)')]
        .filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.textContent),
      name: document.querySelector('.topbar .file-name').getBoundingClientRect().width
    }));
    expect(report.overflow).toBeLessThanOrEqual(0);
    expect(report.clipped).toEqual([]);
    expect(report.name).toBeGreaterThan(60);
    await expect(page.locator('.topbar .palette-trigger')).toHaveAccessibleName(/Search/);
  });
}

test('starting a run does not move the top bar', async ({ page }) => {
  await openApp(page);
  await loadFile(page, fx('long-run.xlsx'));
  await item(page, 'Slow').click();
  const changes = page.locator('.topbar .changes-split');
  const before = await changes.boundingBox();
  await runButton(page).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  expect(await changes.boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(runButton(page)).toBeVisible();
});
