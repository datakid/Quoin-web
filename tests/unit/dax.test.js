import test from 'node:test';
import assert from 'node:assert/strict';
import { readSchema, workbookDax } from '../../src/core/dax.js';
import { unpackChunks } from '../../src/core/powerpivot.js';
import { parseXml } from '../../src/core/xml.js';

test('Power BI schema keeps multiline DAX, isolates tables and excludes M', () => {
  const measure = { name: 'Count', expression: ['VAR n = 3', 'RETURN n'] };
  const model = { tables: [
    { name: 'A', measures: [measure], columns: [{ name: 'Key', type: 'calculated', expression: '[Id] + 1' }], partitions: [{ name: 'Source', source: { type: 'm', expression: 'let x=1 in x' } }] },
    { name: 'B', measures: [measure], partitions: [{ name: 'B', source: { type: 'calculated', expression: 'CALENDAR(TODAY(), TODAY())' } }] }
  ] };
  const result = readSchema(Buffer.from(JSON.stringify({ model }), 'utf16le'));
  assert.deepEqual(result.map(x => x.kind), ['measure', 'column', 'measure', 'table']);
  assert.equal(result[0].expression, 'VAR n = 3\nRETURN n');
  assert.deepEqual(readSchema(Buffer.from(JSON.stringify(model))), result);
  assert.throws(() => readSchema(Buffer.from('{}')));
});

test('Power Pivot compressed chunks are bounded and permit overlapping references', () => {
  assert.deepEqual([...unpackChunks(Uint8Array.of(9, 0, 7, 0, 0, 0, 0, 64, 65, 5, 0), 9)], Array(9).fill(65));
  assert.throws(() => unpackChunks(Uint8Array.of(3, 0, 6, 0, 0, 0, 0, 128, 0, 0), 3));
});

test('Workbook connections survive an unreadable model without including SQL', async () => {
  const doc = parseXml('<connections><connection name="Local"><dbPr command="EVALUATE Sales"/></connection><connection name="Other"><dbPr command="SELECT * FROM Sales"/></connection></connections>', 'connections.xml');
  const result = await workbookDax({ connections: { doc }, hasDataModel: true, pkg: { bytes: async () => new Uint8Array(8) } });
  assert.equal(result.notice, 'partial');
  assert.deepEqual(result.items.map(x => x.expression), ['EVALUATE Sales']);
});

test('Excel model directory resolves measure scripts and preserves quoted semicolons', async () => {
  const encode = text => Buffer.from(text, 'utf16le');
  const script = encode(`<MdxScript><Commands><Command><Text>CREATE MEASURE 'Bob''s Store'[Tag] = "a;b"; CREATE MEASURE 'T'[Net] = SUM(T[Value]);</Text></Command></Commands></MdxScript>`);
  const log = encode(`<BackupLog><FileGroups><FileGroup><FileList><BackupFile><Path>MdxScript.1.scr.xml</Path><StoragePath>A</StoragePath><Size>${script.length}</Size></BackupFile></FileList></FileGroup></FileGroups></BackupLog>`);
  const directory = encode(`<VirtualDirectory><BackupFile><Path>A</Path><Size>${script.length}</Size><m_cbOffsetHeader>4096</m_cbOffsetHeader></BackupFile><BackupFile><Size>${log.length}</Size><m_cbOffsetHeader>${4096 + script.length}</m_cbOffsetHeader></BackupFile></VirtualDirectory>`);
  const page = Buffer.alloc(4096);
  encode('\ufeffSTREAM_STORAGE_SIGNATURE_)!@#$%^&*(').copy(page);
  encode(`<BackupLogHeader><m_cbOffsetHeader>${4096 + script.length + log.length}</m_cbOffsetHeader><DataSize>${directory.length}</DataSize></BackupLogHeader>`).copy(page, 72);
  const pkg = { bytes: async () => Buffer.concat([page, script, log, directory]) };
  const result = await workbookDax({ connections: {}, hasDataModel: true, pkg });
  assert.deepEqual(result.items.map(x => [x.table, x.name, x.expression]), [["Bob's Store", 'Tag', '"a;b"'], ['T', 'Net', 'SUM(T[Value])']]);
});
