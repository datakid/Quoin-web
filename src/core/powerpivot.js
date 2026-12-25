import { parseXml } from './xml.js';

const cap = 32 * 1024 * 1024;
const field = (node, key) => node.child(key)?.text() || '';
const flag = (node, key) => /^(true|1)$/i.test(field(node, key));

function check(ok) {
  if (!ok) throw new Error('Invalid or unsupported Power Pivot metadata');
}

function number(node, key) {
  const value = field(node, key).trim();
  check(/^\d{1,12}$/.test(value));
  return Number(value);
}

export function unpackChunks(bytes, size) {
  check(size >= 0 && size <= cap);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const out = new Uint8Array(size);
  let i = 0;
  let p = 0;
  while (i < bytes.length) {
    const start = p;
    const stop = p + data.getUint16(i, true);
    const end = i + 4 + data.getUint16(i + 2, true);
    i += 4;
    check(stop <= size && end <= bytes.length && end > i);
    if (end - i === stop - p) {
      out.set(bytes.subarray(i, end), p);
      p = stop;
    } else {
      let bits = 0;
      let flags = 0;
      let saved = -1;
      while (p < stop) {
        if (!bits) {
          flags = data.getUint32(i, true);
          i += 4;
          bits = 32;
        }
        check(i < end);
        if (!(flags >>> --bits & 1)) {
          out[p++] = bytes[i++];
          continue;
        }
        const word = data.getUint16(i, true);
        i += 2;
        const distance = (word >>> 3) + 1;
        let n = word & 7;
        if (n === 7) {
          if (saved < 0) {
            const pair = data.getUint8(i++);
            n += pair & 15;
            saved = pair >>> 4;
          } else {
            n += saved;
            saved = -1;
          }
          if (n === 22) {
            n += data.getUint8(i++);
            if (n === 277) {
              n = data.getUint16(i, true);
              i += 2;
              if (!n) {
                n = data.getUint32(i, true);
                i += 4;
              }
            }
          }
        }
        n += 3;
        check(i <= end && distance <= p - start && p + n <= stop);
        for (let j = 0; j < n; j++, p++) out[p] = out[p - distance];
      }
    }
    i = end;
  }
  check(p === size);
  return out;
}

function xml(bytes) {
  check(bytes.length <= cap);
  const encoding = bytes[0] === 255 || bytes[1] === 0 ? 'utf-16le' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\0+$/, '');
  return parseXml(text, 'xl/model/item.data').root;
}

function statements(text, add) {
  const token = /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[(?:[^\]]|\]\])*\]|\/\*[\s\S]*?\*\/|(?:\/\/|--)[^\n\r]*|;|\bCREATE\s+MEASURE\s+/gi;
  let start = -1;
  for (const match of text.matchAll(token)) {
    if (/^create/i.test(match[0])) start = match.index + match[0].length;
    else if (match[0] === ';' && start !== -1) {
      const parts = /^(?:'((?:[^']|'')*)'|([^\[]*?))\s*\[((?:[^\]]|\]\])+)\]\s*:?=\s*([\s\S]+)$/.exec(text.slice(start, match.index));
      if (parts) add('measure', (parts[1] || parts[2] || '').replaceAll("''", "'"), parts[3].replaceAll(']]', ']'), parts[4]);
      start = -1;
    }
  }
}

export function powerPivot(bytes, add) {
  check(new TextDecoder('utf-16le').decode(bytes.subarray(0, 72)).startsWith('STREAM_STORAGE_SIGNATURE_'));
  const header = xml(bytes.subarray(72, 4096));
  const slice = (node, key, trim) => {
    const offset = number(node, 'm_cbOffsetHeader');
    const size = number(node, key);
    check(size >= trim && size <= cap && offset + size <= bytes.length);
    return bytes.subarray(offset, offset + size - trim);
  };
  const entries = xml(slice(header, 'DataSize', 0)).childrenNamed('BackupFile');
  const trim = flag(header, 'ErrorCode') ? 4 : 0;
  const log = xml(slice(entries.pop(), 'Size', trim));
  const files = new Map(entries.map(entry => [field(entry, 'Path'), entry]));
  let remaining = cap;
  let found = false;
  for (const storage of log.findAll('FileList')) {
    for (const file of storage.childrenNamed('BackupFile')) {
      const path = field(file, 'Path');
      if (!/\.(scr|dim|det)\.xml$/i.test(path)) continue;
      const entry = files.get(field(file, 'StoragePath'));
      const size = number(file, 'Size');
      check(entry && size > 0 && (remaining -= size) >= 0);
      const raw = slice(entry, 'Size', trim);
      const root = xml(flag(header, 'ApplyCompression') ? unpackChunks(raw, size) : raw);
      found = true;
      for (const command of root.findAll('Command')) statements(`${field(command, 'Text')};`, add);
      const group = root.find('MeasureGroup') || root;
      for (const measure of group.findAll('Measure')) {
        add('measure', field(group, 'Name'), field(measure, 'Name'), field(measure, 'MeasureExpression'));
      }
      const dim = root.find('Dimension') || root;
      for (const attribute of dim.findAll('Attribute')) {
        const source = attribute.child('NameColumn')?.child('Source');
        if (source) add('column', field(dim, 'Name'), field(attribute, 'Name'), field(source, 'Expression'));
      }
    }
  }
  check(found);
}
