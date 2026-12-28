import { test, expect } from '@playwright/test';
import { openApp } from './helpers.js';

test('a phone can leave a macro module', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await openApp(page);
  await page.getByRole('button', { name: /sample workbook/ }).click();
  const bar = page.locator('.bottombar');
  await bar.getByRole('button', { name: 'Result' }).tap();
  await bar.getByRole('button', { name: 'Items' }).tap();
  await page.locator('.workspace').getByText('Sheet1', { exact: true }).first().tap();
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Result' })).toBeHidden();
  await expect(page.locator('.editor-wrap')).toBeVisible();
  await bar.getByRole('button', { name: 'Outline' }).tap();
  await expect(page.locator('.inspector')).toBeVisible();
  await bar.getByRole('button', { name: 'Items' }).tap();
  await expect(page.locator('.workspace > .rail')).toBeVisible();
  await context.close();
});
