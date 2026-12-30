import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openWorkbook } from '../../src/core/workbook.js';
import { buildWorkbook, emptyChangeSet, applyChangeSet } from '../../src/core/save.js';
import { daxCommands, changedCommandEdits } from '../../src/core/dax-connections.js';
import { readZip } from '../../src/core/zip-read.js';
import { writeZip, rawFromEntry } from '../../src/core/zip-write.js';
import { Session } from '../../src/app/session.js';

export async function withCommands(bytes) {
  const extra = '<connection id="90" name="Sales rows" type="5" refreshedVersion="6"><dbPr connection="Data Model Connection" command="EVALUATE_x000d__x000a_FILTER(Sales, Sales[Name] = &quot;a_x005F_x0041_&quot;)" commandType="4"/></connection>'
    + '<connection id="91" name="Totals" type="5" refreshedVersion="6"><dbPr connection="Data Model Connection" command="EVALUATE Totals" commandType="4"/></connection>';
  const entries = [];
  for (const entry of readZip(bytes).entries) {
    if (entry.name !== 'xl/connections.xml') entries.push({ name: entry.name, raw: rawFromEntry(entry) });
    else entries.push({ name: entry.name, data: Buffer.from(Buffer.from(await entry.read()).toString('utf8').replace('</connections>', `${extra}</connections>`)) });
  }
  return writeZip(entries);
}

const fixture = () => withCommands(new Uint8Array(readFileSync(new URL('../fixtures/external/pq_vba_complex.xlsm', import.meta.url))));
const connections = async (bytes) => Buffer.from(await readZip(bytes).get('xl/connections.xml').read()).toString('utf8');

test('DAX connection commands are decoded from their stored form', async () => {
  const wb = await openWorkbook(await fixture(), 'sales.xlsm');
  assert.deepEqual(daxCommands(wb), [
    { id: '90', name: 'Sales rows', command: 'EVALUATE\r\nFILTER(Sales, Sales[Name] = "a_x0041_")' },
    { id: '91', name: 'Totals', command: 'EVALUATE Totals' }
  ]);
});

test('Saving a command changes only that attribute and keeps its line breaks', async () => {
  const bytes = await fixture();
  const wb = await openWorkbook(bytes, 'sales.xlsm');
  const commandEdits = new Map([['90', 'EVALUATE\nTOPN(5, Sales, "a_x0041_" & "<b>")']]);
  const out = await buildWorkbook(wb, { commandEdits, refreshOnLoad: false });
  assert.equal(out.commandsChanged, 1);
  const before = await connections(bytes);
  assert.equal(await connections(out.bytes), before.replace('command="EVALUATE_x000d__x000a_FILTER(Sales, Sales[Name] = &quot;a_x005F_x0041_&quot;)"', 'command="EVALUATE_x000d__x000a_TOPN(5, Sales, &quot;a_x005F_x0041_&quot; &amp; &quot;&lt;b>&quot;)"'));
  const back = await openWorkbook(out.bytes, 'sales.xlsm');
  assert.equal(daxCommands(back)[0].command, 'EVALUATE\r\nTOPN(5, Sales, "a_x0041_" & "<b>")');
});

test('A command can be saved together with a query edit and marked to refresh', async () => {
  const wb = await openWorkbook(await fixture(), 'sales.xlsm');
  const query = wb.queries[0];
  const out = await buildWorkbook(wb, { queryEdits: new Map([[query.name, `${query.original} `]]), commandEdits: new Map([['91', 'EVALUATE Other']]) });
  const xml = await connections(out.bytes);
  assert.match(xml, /<connection id="91"[^>]*refreshOnLoad="1"[^>]*><dbPr[^>]*command="EVALUATE Other"/);
});

test('Unchanged, blank and unknown commands are handled', async () => {
  const wb = await openWorkbook(await fixture(), 'sales.xlsm');
  assert.equal(changedCommandEdits(wb, new Map([['91', 'EVALUATE Totals']])).size, 0);
  assert.throws(() => changedCommandEdits(wb, new Map([['91', ' ']])), /dax\.empty/);
  assert.throws(() => changedCommandEdits(wb, new Map([['404', 'EVALUATE x']])), /dax\.unknown/);
  const changes = emptyChangeSet();
  changes.commands.set('404', 'EVALUATE x');
  await assert.rejects(applyChangeSet(wb, changes), /dax\.unknown/);
});

test('The session lists command edits with the other changes', async () => {
  const session = new Session();
  const bytes = await fixture();
  await session.open({ name: 'sales.xlsm', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  session.setCommand('90', 'EVALUATE Sales');
  assert.equal(session.editCount, 1);
  assert.deepEqual(session.changes().commands.get('Sales rows'), { original: 'EVALUATE\nFILTER(Sales, Sales[Name] = "a_x0041_")', current: 'EVALUATE Sales' });
  session.setCommand('90', 'EVALUATE\nFILTER(Sales, Sales[Name] = "a_x0041_")');
  assert.equal(session.editCount, 0);
});
