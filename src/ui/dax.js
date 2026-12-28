import { h, clear } from './dom.js';
import { openDialog, confirmDialog } from './dialogs.js';
import { S } from './strings.js';
import { writeSchema } from '../core/dax-write.js';

export function daxDialog(filename, { items, notice, source }, save) {
  const labels = S.dax;
  const search = h('input', { type: 'search', placeholder: labels.search, 'aria-label': labels.search });
  const list = h('div', { class: 'dax-list' });
  const title = h('strong', { 'aria-live': 'polite' });
  const editable = Boolean(source && save);
  const code = editable
    ? h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' })
    : h('pre', { tabindex: '0', 'aria-labelledby': 'dax-title' });
  const pane = h('div', { class: 'dax-pane' }, title, code);
  const edits = new Map();
  const status = h('span', { class: 'item-meta', role: 'status' });
  const revert = h('button', { type: 'button', class: 'btn', disabled: true }, labels.revert);
  const saveButton = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, labels.save);
  let current;
  let currentButton;
  let original = source;
  const leave = event => { event.preventDefault(); event.returnValue = ''; };
  const sync = () => {
    const empty = [...edits.values()].some(value => !value.trim());
    revert.disabled = !current || !edits.has(current);
    saveButton.disabled = !edits.size || empty;
    status.textContent = empty ? labels.empty : '';
    currentButton?.classList.toggle('dax-edited', edits.has(current));
    if (edits.size) window.addEventListener('beforeunload', leave);
    else window.removeEventListener('beforeunload', leave);
  };
  code.oninput = () => {
    if (code.value === current.expression) edits.delete(current);
    else edits.set(current, code.value);
    sync();
  };
  revert.onclick = () => {
    edits.delete(current);
    code.value = current.expression;
    sync();
  };
  saveButton.onclick = () => {
    try {
      original = writeSchema(original, [...edits].map(([item, expression]) => ({ path: item.path, expression })));
    } catch {
      status.textContent = labels.saveFailed;
      return;
    }
    save(original, filename);
    for (const [item, expression] of edits) item.expression = expression.trim();
    edits.clear();
    for (const button of list.children) button.classList.remove('dax-edited');
    sync();
    status.textContent = labels.saved;
  };
  const dialog = h('dialog', { class: 'dax-dialog', 'aria-labelledby': 'dax-title' },
    h('h2', { id: 'dax-title' }, labels.title, ' · ', filename),
    h('p', { class: 'item-meta' }, notice ? labels[notice] : items.length ? (editable ? labels.editable : labels.readOnly) : labels.none));
  function render() {
    clear(list);
    const term = search.value.toLowerCase().trim();
    let active;
    for (const item of items) {
      const name = item.table ? `${item.table} · ${item.name}` : item.name;
      if (term && !name.toLowerCase().includes(term) && !item.expression.toLowerCase().includes(term)) continue;
      const button = h('button', { type: 'button', 'aria-pressed': 'false' },
        h('span', { class: 'item-meta' }, labels[item.kind]), h('span', {}, name));
      if (edits.has(item)) button.classList.add('dax-edited');
      button.onclick = () => {
        if (active) active.setAttribute('aria-pressed', 'false');
        active = button;
        button.setAttribute('aria-pressed', 'true');
        title.textContent = name;
        current = item;
        currentButton = button;
        if (editable) {
          code.value = edits.get(item) ?? item.expression;
          code.setAttribute('aria-label', name);
          code.disabled = false;
          sync();
        } else code.textContent = item.expression;
        code.scrollTop = 0;
      };
      list.append(button);
      if (!active) button.click();
    }
    if (!active) {
      title.textContent = labels.missing;
      current = currentButton = undefined;
      if (editable) {
        code.value = '';
        code.disabled = true;
        sync();
      } else clear(code);
    }
  }
  if (items.length) {
    search.oninput = render;
    dialog.append(search, h('div', { class: 'dax-panels' }, list, pane));
    render();
  }
  const close = async () => {
    if (edits.size && !(await confirmDialog({ title: labels.discardTitle, body: labels.discardBody(edits.size), confirmLabel: labels.discard }))) return;
    dialog.close();
  };
  dialog.addEventListener('cancel', event => {
    if (!edits.size) return;
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => window.removeEventListener('beforeunload', leave));
  dialog.append(h('div', { class: 'dialog-actions' }, ...(editable ? [status, revert, saveButton] : []), h('button', { type: 'button', class: 'btn', onclick: close }, S.close)));
  openDialog(dialog);
}
