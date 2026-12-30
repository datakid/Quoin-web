import { readZip } from './zip-read.js';
import { writeZip, rawFromEntry } from './zip-write.js';
import { decodeSchema, encodeSchema } from './dax-text.js';
import { writeSchema } from './dax-write.js';

const bindings = 'securitybindings';

async function unbind(entry) {
  const file = decodeSchema(await entry.read());
  const text = file.text.replace(/<Override\b[^>]*PartName="\/SecurityBindings"[^>]*(?:\/>|>\s*<\/Override>)/i, '');
  return encodeSchema({ ...file, text });
}

export async function writeTemplate(bytes, changes) {
  const entries = [];
  for (const entry of readZip(bytes).entries) {
    const name = entry.name.toLowerCase();
    if (name === bindings) continue;
    if (name === 'datamodelschema') entries.push({ name: entry.name, data: writeSchema(await entry.read(), changes) });
    else if (name === '[content_types].xml') entries.push({ name: entry.name, data: await unbind(entry) });
    else entries.push({ name: entry.name, raw: rawFromEntry(entry) });
  }
  return writeZip(entries);
}
