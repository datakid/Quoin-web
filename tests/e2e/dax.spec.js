import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp } from './helpers.js';
import { readZip } from '../../src/core/zip-read.js';
import { writeZip } from '../../src/core/zip-write.js';

const source = JSON.stringify({ model: { tables: [{ name: 'Sales', measures: [
  { name: 'Total', expression: 'SUM(Sales[Value])' },
  { name: 'Count', expression: ['VAR n = 1', 'RETURN n'] }
] }] } }, null, 2);

test('model.bim expressions are edited, guarded and saved', async ({ page }) => {
  await openApp(page);
  await page.setInputFiles('input[type=file]', { name: 'model.bim', mimeType: 'application/json', buffer: Buffer.from(source) });
  const dialog = page.locator('dialog.dax-dialog');
  const code = dialog.locator('textarea');
  const save = dialog.getByRole('button', { name: 'Save model' });
  await expect(save).toBeDisabled();
  await code.fill('SUM(Sales[Net])');
  await dialog.getByRole('button', { name: /Count/ }).click();
  await code.fill('  ');
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: 'Revert' }).click();
  await page.keyboard.press('Escape');
  const confirm = page.getByRole('dialog', { name: /Discard/ });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect(download.suggestedFilename()).toBe('model.bim');
  expect(readFileSync(await download.path(), 'utf8')).toBe(source.replace('Sales[Value]', 'Sales[Net]'));
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('a .pbit template is edited and saved', async ({ page }) => {
  const template = await writeZip([
    { name: 'DataModelSchema', data: Buffer.from(source, 'utf16le') },
    { name: 'SecurityBindings', data: Buffer.from([1]) }
  ]);
  await openApp(page);
  await page.setInputFiles('input[type=file]', { name: 'sales.pbit', mimeType: 'application/octet-stream', buffer: Buffer.from(template) });
  const dialog = page.locator('dialog.dax-dialog');
  await dialog.locator('textarea').fill('SUM(Sales[Net])');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Save model' }).click()]);
  expect(download.suggestedFilename()).toBe('sales.pbit');
  const saved = readZip(new Uint8Array(readFileSync(await download.path())));
  expect(saved.has('SecurityBindings')).toBe(false);
  expect(Buffer.from(await saved.get('DataModelSchema').read()).toString('utf16le')).toBe(source.replace('Sales[Value]', 'Sales[Net]'));
  await expect(dialog.getByRole('status')).toHaveText('Saved a copy.');
});
