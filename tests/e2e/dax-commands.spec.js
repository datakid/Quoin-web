import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp, ext } from './helpers.js';
import { readZip } from '../../src/core/zip-read.js';
import { writeZip, rawFromEntry } from '../../src/core/zip-write.js';

async function workbook() {
  const entries = [];
  for (const entry of readZip(new Uint8Array(readFileSync(ext('pq_vba_complex.xlsm')))).entries) {
    if (entry.name !== 'xl/connections.xml') entries.push({ name: entry.name, raw: rawFromEntry(entry) });
    else entries.push({ name: entry.name, data: Buffer.from(Buffer.from(await entry.read()).toString('utf8').replace('</connections>', '<connection id="90" name="Sales rows" type="5" refreshedVersion="6"><dbPr connection="Data Model Connection" command="EVALUATE Sales" commandType="4"/></connection></connections>')) });
  }
  return Buffer.from(await writeZip(entries));
}

test('a DAX connection command is edited, listed and saved with the workbook', async ({ page }) => {
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await openApp(page);
  await page.setInputFiles('input[type=file]', { name: 'sales.xlsm', mimeType: 'application/octet-stream', buffer: await workbook() });
  const open = page.getByRole('button', { name: /^1 DAX|^DAX/ });
  await open.click();
  const dialog = page.locator('dialog.dax-dialog');
  const code = dialog.locator('textarea');
  await expect(code).toHaveValue('EVALUATE Sales');
  await code.fill('EVALUATE\nTOPN(5, Sales)');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.topbar .changes-button')).toHaveText('Changes 1');
  await open.click();
  await expect(code).toHaveValue('EVALUATE\nTOPN(5, Sales)');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('.topbar .changes-button').click();
  await expect(page.locator('.changes-tab').getByText('Sales rows')).toBeVisible();
  await expect(page.locator('.changes-tab').getByText('DAX command', { exact: true })).toBeVisible();
  await page.locator('.topbar .changes-split').click();
  await page.getByRole('menuitem', { name: 'Download' }).click();
  await expect(page.getByText('1 DAX command changed.')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download', exact: true }).last().click()]);
  const saved = readZip(new Uint8Array(readFileSync(await download.path())));
  expect(Buffer.from(await saved.get('xl/connections.xml').read()).toString('utf8')).toContain('command="EVALUATE_x000a_TOPN(5, Sales)"');
});
