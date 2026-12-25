import { readZip } from './zip-read.js';
import { powerPivot } from './powerpivot.js';

const schemaLimit = 32 * 1024 * 1024;

function collect() {
  const items = [];
  const ids = new Set();
  function add(kind, table, name, value) {
    if (Array.isArray(value) && value.every(line => typeof line === 'string')) value = value.join('\n');
    if (typeof value !== 'string' || !value.trim() || typeof name !== 'string' || !name || typeof table !== 'string') return;
    const id = JSON.stringify([kind, table, name]);
    if (ids.has(id)) return;
    if (items.length >= 20000) throw new RangeError('DAX item limit');
    ids.add(id);
    items.push({ kind, table, name, expression: value.trim() });
  }
  return { items, add };
}

export function readSchema(bytes) {
  if (bytes.length > schemaLimit) throw new RangeError('Schema size');
  const encoding = bytes[0] === 255 || bytes[1] === 0 ? 'utf-16le' : bytes[0] === 254 || bytes[0] === 0 ? 'utf-16be' : 'utf-8';
  const json = JSON.parse(new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\0+$/, ''));
  const model = json.model ?? json;
  if (!Array.isArray(model.tables)) throw new Error('Missing model tables');
  const { add, items } = collect();
  for (const table of model.tables) {
    for (const measure of table.measures || []) add('measure', table.name, measure.name, measure.expression);
    for (const column of table.columns || []) {
      if (column.type === 'calculated' || !column.type) add('column', table.name, column.name, column.expression);
    }
    for (const partition of table.partitions || []) {
      if (partition.source?.type === 'calculated') add('table', table.name, partition.name || table.name, partition.source.expression);
    }
    for (const item of table.calculationGroup?.calculationItems || []) add('item', table.name, item.name, item.expression);
  }
  return items;
}

export async function powerBi(file) {
  const bim = /\.bim$/i.test(file.name);
  if (file.size > (bim ? schemaLimit : 200000000)) throw new RangeError('File size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bim) return { items: readSchema(bytes) };
  const zip = readZip(bytes);
  const schema = zip.get('DataModelSchema');
  if (!schema && zip.has('DataModel')) return { items: [], notice: 'binary' };
  if (!schema || schema.uncompressedSize > schemaLimit) throw new Error('Missing schema');
  return { items: readSchema(await schema.read()) };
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
