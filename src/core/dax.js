import { readZip } from './zip-read.js';
import { powerPivot } from './powerpivot.js';
import { decodeSchema } from './dax-text.js';
import { writeSchema } from './dax-write.js';
import { writeTemplate } from './dax-template.js';

const schemaLimit = 32 * 1024 * 1024;

function collect() {
  const items = [];
  const ids = new Set();
  function add(kind, table, name, value, path) {
    if (Array.isArray(value) && value.every(line => typeof line === 'string')) value = value.join('\n');
    if (typeof value !== 'string' || !value.trim() || typeof name !== 'string' || !name || typeof table !== 'string') return;
    const id = JSON.stringify([kind, table, name]);
    if (ids.has(id)) return;
    if (items.length >= 20000) throw new RangeError('DAX item limit');
    ids.add(id);
    items.push({ kind, table, name, expression: value.trim(), ...(path && { path }) });
  }
  return { items, add };
}

export function readSchema(bytes) {
  if (bytes.length > schemaLimit) throw new RangeError('Schema size');
  const json = JSON.parse(decodeSchema(bytes).text);
  const model = json.model ?? json;
  if (!Array.isArray(model.tables)) throw new Error('Missing model tables');
  const { add, items } = collect();
  for (const [t, table] of model.tables.entries()) {
    const at = (...rest) => ['tables', t, ...rest, 'expression'];
    for (const [i, measure] of (table.measures || []).entries()) add('measure', table.name, measure.name, measure.expression, at('measures', i));
    for (const [i, column] of (table.columns || []).entries()) {
      if (column.type === 'calculated' || !column.type) add('column', table.name, column.name, column.expression, at('columns', i));
    }
    for (const [i, partition] of (table.partitions || []).entries()) {
      if (partition.source?.type === 'calculated') add('table', table.name, partition.name || table.name, partition.source.expression, at('partitions', i, 'source'));
    }
    for (const [i, item] of (table.calculationGroup?.calculationItems || []).entries()) add('item', table.name, item.name, item.expression, at('calculationGroup', 'calculationItems', i));
  }
  return items;
}

export async function powerBi(file) {
  const bim = /\.bim$/i.test(file.name);
  if (file.size > (bim ? schemaLimit : 200000000)) throw new RangeError('File size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bim) return { items: readSchema(bytes), source: bytes, write: writeSchema };
  const zip = readZip(bytes);
  const schema = zip.get('DataModelSchema');
  if (!schema && zip.has('DataModel')) return { items: [], notice: 'binary' };
  if (!schema || schema.uncompressedSize > schemaLimit) throw new Error('Missing schema');
  const items = readSchema(await schema.read());
  return /\.pbit$/i.test(file.name) ? { items, source: bytes, write: writeTemplate } : { items };
}

export async function workbookDax(wb) {
  const { add, items } = collect();
  try {
    for (const connection of wb.connections.doc?.root.findAll('connection') || []) {
      const command = connection.child('dbPr')?.attr('command') || '';
      if (/^\s*(EVALUATE\b|DEFINE\s+(MEASURE|VAR|TABLE|COLUMN|FUNCTION)\b)/i.test(command)) add('query', '', connection.attr('name'), command);
    }
    if (wb.hasDataModel) powerPivot(await wb.pkg.bytes('xl/model/item.data'), add);
    return { items };
  } catch {
    return { items, notice: 'partial' };
  }
}
