import { test, expect } from '@playwright/test';
import { openApp, loadFile, item, runButton, fx, ext } from './helpers.js';
import { openSet } from './fable-batch.js';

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

for (const width of [390, 768, 900, 1024, 1100]) {
  test(`a file opened from a folder fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const name = 'a-rather-long-workbook-name-2026.xlsm';
    await openSet(page, [[name, ext('pq_vba_complex.xlsm')], ['b.xlsm', ext('pq_vba_complex.xlsm')]]);
    await page.getByText(name).first().click();
    await expect(page.locator('.topbar .run-main')).toBeVisible();
    const report = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      right: Math.max(...[...document.querySelectorAll('.topbar button')].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect().right)) - innerWidth,
      filter: document.querySelector('.set-files input').getBoundingClientRect().height,
      tabs: (document.querySelector('.bottombar')?.getBoundingClientRect().bottom || 0) - innerHeight
    }));
    expect(report.overflow).toBeLessThanOrEqual(0);
    expect(report.right).toBeLessThanOrEqual(0);
    expect(report.filter).toBeGreaterThanOrEqual(28);
    expect(report.tabs).toBeLessThanOrEqual(0);
  });
}

for (const [width, start] of [[1100, 'closed'], [1200, 'closed'], [1280, 'open']]) {
  test(`a file opened from a folder leaves room for the editor at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openSet(page, [['a.xlsm', ext('pq_vba_complex.xlsm')], ['b.xlsm', ext('pq_vba_complex.xlsm')]]);
    await page.getByText('a.xlsm').first().click();
    await expect(page.locator('.workspace')).toHaveAttribute('data-inspector', start);
    expect((await page.locator('.editor-wrap').boundingBox()).width).toBeGreaterThan(340);
    if (start === 'closed') {
      await page.getByRole('button', { name: 'Show or hide the steps panel' }).click();
      await expect(page.locator('.workspace')).toHaveAttribute('data-inspector', 'open');
    }
  });
}
