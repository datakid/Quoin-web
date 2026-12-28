const BOM = '\ufeff';

export function decodeSchema(bytes) {
  const encoding = bytes[0] === 255 || bytes[1] === 0 ? 'utf-16le' : bytes[0] === 254 || bytes[0] === 0 ? 'utf-16be' : 'utf-8';
  let text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  const bom = text.startsWith(BOM);
  if (bom) text = text.slice(1);
  const body = text.replace(/\0+$/, '');
  return { text: body, tail: text.slice(body.length), bom, encoding };
}

export function encodeSchema({ text, tail, bom, encoding }) {
  const full = (bom ? BOM : '') + text + tail;
  if (encoding === 'utf-8') return new TextEncoder().encode(full);
  const out = new Uint8Array(full.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < full.length; i++) view.setUint16(i * 2, full.charCodeAt(i), encoding === 'utf-16le');
  return out;
}
