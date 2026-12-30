import { applyEdits, attributeEdit, decodeCellText, parseXml } from './xml.js';
import { QuoinError } from './errors.js';

const DAX = /^\s*(EVALUATE\b|DEFINE\s+(MEASURE|VAR|TABLE|COLUMN|FUNCTION)\b)/i;

export const commandLines = (value) => value.replace(/\r\n?/g, '\n');

const encode = (value) => value
  .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
  .replace(/[\x00-\x1f]/g, (ch) => `_x${ch.charCodeAt(0).toString(16).padStart(4, '0')}_`);

const commandOf = (element) => decodeCellText(element.child('dbPr')?.attr('command') || '');

export function daxCommands(wb) {
  return (wb.connections.doc?.root.childrenNamed('connection') || [])
    .map((element) => ({ id: element.attr('id'), name: element.attr('name') || '', command: commandOf(element) }))
    .filter((entry) => DAX.test(entry.command));
}

export function changedCommandEdits(wb, edits) {
  const out = new Map();
  for (const [id, text] of edits) {
    const entry = daxCommands(wb).find((c) => c.id === id);
    if (!entry) throw new QuoinError('dax.unknown', id);
    if (!text.trim()) throw new QuoinError('dax.empty', id);
    if (commandLines(text) !== commandLines(entry.command)) out.set(id, entry.command.includes('\r\n') ? commandLines(text).replace(/\n/g, '\r\n') : commandLines(text));
  }
  return out;
}

export async function writeCommands(wb, pkg, commands, { refreshOnLoad = false } = {}) {
  const part = wb.connections.part;
  const current = await pkg.text(part);
  const elements = parseXml(current.text, part).root.childrenNamed('connection');
  const edits = [];
  for (const [id, command] of commands) {
    const element = elements.find((el) => el.attr('id') === id);
    const db = element?.child('dbPr');
    if (!db) throw new QuoinError('dax.unknown', id);
    edits.push(attributeEdit(db, 'command', encode(command)));
    if (refreshOnLoad) edits.push(attributeEdit(element, 'refreshOnLoad', '1'));
  }
  const text = applyEdits(current.text, edits);
  await pkg.setText(part, text, current);
  return { part, text };
}
