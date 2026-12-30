import test from 'node:test';
import assert from 'node:assert/strict';
import { readSchema, workbookDax } from '../../src/core/dax.js';
import { writeSchema } from '../../src/core/dax-write.js';
import { daxDocument } from '../../src/core/dax-document.js';
import { writeTemplate } from '../../src/core/dax-template.js';
import { readZip } from '../../src/core/zip-read.js';
import { writeZip } from '../../src/core/zip-write.js';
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

test('Saving a model changes only the edited expression', () => {
  const source = '\ufeff{\r\n  "model": {\r\n    "tables": [{\r\n      "name": "A",\r\n      "measures": [\r\n        { "name": "One", "expression": [\r\n          "",\r\n          "VAR n = 1",\r\n          "RETURN n"\r\n        ] },\r\n        { "name": "Two", "expression": "2 + \\u0031", "other": 1.50 }\r\n      ]\r\n    }]\r\n  }\r\n}\r\n';
  const bytes = Buffer.from(source, 'utf8');
  const items = readSchema(bytes);
  assert.deepEqual(Buffer.from(writeSchema(bytes, [])), bytes);
  const one = Buffer.from(writeSchema(bytes, [{ path: items[0].path, expression: 'VAR n = 5\nRETURN n' }])).toString('utf8');
  assert.equal(one, source.replace('VAR n = 1', 'VAR n = 5'));
  const two = Buffer.from(writeSchema(bytes, [{ path: items[1].path, expression: ' "a" & "b" ' }])).toString('utf8');
  assert.equal(two, source.replace('"2 + \\u0031"', '"\\"a\\" & \\"b\\""'));
  assert.throws(() => writeSchema(bytes, [{ path: items[1].path, expression: '  ' }]), RangeError);
});

test('Saving a model keeps UTF-16 and reaches calculated tables', () => {
  const source = '{"tables":[{"name":"T","partitions":[{"name":"T","source":{"type":"calculated","expression":"ROW(\\"v\\", 1)"}}]}]}';
  const bytes = Buffer.from('\ufeff' + source, 'utf16le');
  const [item] = readSchema(bytes);
  const out = Buffer.from(writeSchema(bytes, [{ path: item.path, expression: 'ROW("v", 2)' }]));
  assert.deepEqual(out, Buffer.from('\ufeff' + source.replace(', 1)', ', 2)'), 'utf16le'));
});

test('A DAX document tracks drafts and saves them in turn', async () => {
  const bytes = Buffer.from(JSON.stringify({ tables: [{ name: 'T', measures: [{ name: 'M', expression: 'VAR n = 1\r\nRETURN n' }] }] }));
  const items = readSchema(bytes);
  const doc = daxDocument({ items, source: bytes, write: writeSchema });
  const [item] = doc.items;
  doc.set(item, 'VAR n = 2\nRETURN n');
  assert.equal(doc.changes, 1);
  doc.set(item, 'VAR n = 1\nRETURN n');
  assert.equal(doc.changes, 0);
  doc.set(item, ' ');
  assert.equal(doc.invalid, true);
  doc.revert(item);
  assert.equal(doc.invalid, false);
  doc.set(item, 'VAR n = 2\nRETURN n');
  const saving = doc.save();
  doc.set(item, 'VAR n = 3\nRETURN n');
  await saving;
  assert.equal(doc.changes, 1);
  assert.equal(readSchema(await doc.save())[0].expression, 'VAR n = 3\r\nRETURN n');
  assert.equal(doc.changes, 0);
  assert.equal(items[0].expression, 'VAR n = 1\r\nRETURN n');
  assert.equal(daxDocument({ items }).editable, false);
});

test('Saving a template rewrites the schema and drops the security bindings', async () => {
  const schema = JSON.stringify({ model: { tables: [{ name: 'T', measures: [{ name: 'M', expression: '1' }] }] } });
  const types = '\ufeff<?xml version="1.0" encoding="utf-8"?><Types><Default Extension="json" ContentType="" /><Override PartName="/DataModelSchema" ContentType="" /><Override PartName="/SecurityBindings" ContentType="" /></Types>';
  const bytes = await writeZip([
    { name: '[Content_Types].xml', data: Buffer.from(types) },
    { name: 'DataModelSchema', data: Buffer.from(schema, 'utf16le') },
    { name: 'Report/Layout', data: Buffer.from('layout '.repeat(50), 'utf16le') },
    { name: 'SecurityBindings', data: Buffer.from([1, 2, 3]) }
  ]);
  const [item] = readSchema(Buffer.from(schema, 'utf16le'));
  const before = readZip(bytes);
  const after = readZip(await writeTemplate(bytes, [{ path: item.path, expression: '2' }]));
  assert.deepEqual(after.entries.map(entry => entry.name), ['[Content_Types].xml', 'DataModelSchema', 'Report/Layout']);
  assert.equal(Buffer.from(await after.get('[Content_Types].xml').read()).toString('utf8'), types.replace('<Override PartName="/SecurityBindings" ContentType="" />', ''));
  assert.deepEqual(Buffer.from(await after.get('DataModelSchema').read()), Buffer.from(schema.replace('"1"', '"2"'), 'utf16le'));
  assert.deepEqual(Buffer.from(after.get('Report/Layout').rawCompressed()), Buffer.from(before.get('Report/Layout').rawCompressed()));
});
