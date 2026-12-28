const BOM = '\ufeff';

export function decodeSchema(bytes) {
  const encoding = bytes[0] === 255 || bytes[1] === 0 ? 'utf-16le' : bytes[0] === 254 || bytes[0] === 0 ? 'utf-16be' : 'utf-8';
  let text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  const bom = text.startsWith(BOM);
  if (bom) text = text.slice(1);
  const body = text.replace(/\0+$/, '');
  return { text: body, tail: text.slice(body.length), bom, encoding };
}

function encodeSchema({ text, tail, bom, encoding }) {
  const full = (bom ? BOM : '') + text + tail;
  if (encoding === 'utf-8') return new TextEncoder().encode(full);
  const out = new Uint8Array(full.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < full.length; i++) view.setUint16(i * 2, full.charCodeAt(i), encoding === 'utf-16le');
  return out;
}

function skipSpace(text, at) {
  while (' \t\r\n'.includes(text[at])) at++;
  return at;
}

function stringEnd(text, at) {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') return i + 1;
  }
  throw new Error('Unterminated string');
}

function valueEnd(text, at) {
  if (text[at] === '"') return stringEnd(text, at);
  if (text[at] !== '{' && text[at] !== '[') {
    while (at < text.length && !',}] \t\r\n'.includes(text[at])) at++;
    return at;
  }
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') i = stringEnd(text, i) - 1;
    else if (ch === '{' || ch === '[') depth++;
    else if ((ch === '}' || ch === ']') && --depth === 0) return i + 1;
  }
  throw new Error('Unterminated value');
}

function childAt(text, at, key) {
  const object = text[at] === '{';
  let found = -1;
  let index = 0;
  let i = skipSpace(text, at + 1);
  while (i < text.length && text[i] !== '}' && text[i] !== ']') {
    let name = index++;
    if (object) {
      const end = stringEnd(text, i);
      name = JSON.parse(text.slice(i, end));
      i = skipSpace(text, skipSpace(text, end) + 1);
    }
    if (name === key) found = i;
    i = skipSpace(text, valueEnd(text, i));
    if (text[i] === ',') i = skipSpace(text, i + 1);
  }
  if (found < 0) throw new Error('Missing expression');
  return found;
}

function spanOf(text, path) {
  let at = skipSpace(text, 0);
  for (const key of path) at = childAt(text, at, key);
  return [at, valueEnd(text, at)];
}

function format(source, edited) {
  const value = JSON.parse(source);
  const array = Array.isArray(value);
  const raw = array ? value.join('\n') : value;
  let next = edited.replace(/\r\n?/g, '\n').trim();
  if (raw.includes('\r\n')) next = next.replace(/\n/g, '\r\n');
  next = raw.match(/^\s*/)[0] + next + raw.slice(raw.trimEnd().length);
  if (!array) return JSON.stringify(next);
  const items = next.split('\n').map(line => JSON.stringify(line));
  const open = source.match(/^\[(\r?\n)([ \t]*)/);
  if (!open) return `[${items.join(', ')}]`;
  const [, eol, indent] = open;
  const close = source.match(/\n([ \t]*)\]$/)?.[1] ?? '';
  return `[${eol}${indent}${items.join(`,${eol}${indent}`)}${eol}${close}]`;
}

export function writeSchema(bytes, changes) {
  const file = decodeSchema(bytes);
  const root = JSON.parse(file.text);
  const prefix = root.model ? ['model'] : [];
  const edits = changes.map(({ path, expression }) => {
    if (!expression.trim()) throw new RangeError('Empty expression');
    const [start, end] = spanOf(file.text, [...prefix, ...path]);
    return { start, end, text: format(file.text.slice(start, end), expression) };
  }).sort((a, b) => b.start - a.start);
  for (const { start, end, text } of edits) file.text = file.text.slice(0, start) + text + file.text.slice(end);
  return encodeSchema(file);
}
