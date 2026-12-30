import { h, clear } from './dom.js';
import { openDialog, confirmDialog } from './dialogs.js';
import { S } from './strings.js';
import { daxDocument } from '../core/dax-document.js';

export function daxDialog(filename, model, save) {
  const doc = model.live ? model : daxDocument(model);
  const { items, notice } = doc;
  const labels = S.dax;
  const search = h('input', { type: 'search', placeholder: labels.search, 'aria-label': labels.search });
  const list = h('div', { class: 'dax-list' });
  const title = h('strong', { 'aria-live': 'polite' });
  const editable = doc.editable && (doc.live || Boolean(save));
  const code = editable
    ? h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' })
    : h('pre', { tabindex: '0', 'aria-labelledby': 'dax-title' });
  const pane = h('div', { class: 'dax-pane' }, title, code);
  const status = h('span', { class: 'item-meta', role: 'status' });
  const revert = h('button', { type: 'button', class: 'btn', disabled: true }, labels.revert);
  const saveButton = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, labels.save);
  let current;
  let currentButton;
  let saving = false;
  const leave = event => { event.preventDefault(); event.returnValue = ''; };
  const sync = () => {
    revert.disabled = !current || !(doc.changed(current) || (doc.live && doc.invalid));
    saveButton.disabled = saving || !doc.changes || doc.invalid;
    status.textContent = doc.invalid ? labels.empty : '';
    currentButton?.classList.toggle('dax-edited', Boolean(current && doc.changed(current)));
    if (doc.changes) window.addEventListener('beforeunload', leave);
    else window.removeEventListener('beforeunload', leave);
  };
  code.oninput = () => {
    doc.set(current, code.value);
    sync();
  };
  revert.onclick = () => {
    doc.revert(current);
    code.value = doc.text(current);
    sync();
  };
  saveButton.onclick = async () => {
    saving = true;
    sync();
    let outcome = labels.saved;
    try {
      save(await doc.save(), filename);
      for (const button of list.children) button.classList.remove('dax-edited');
    } catch {
      outcome = labels.saveFailed;
    }
    saving = false;
    sync();
    status.textContent = outcome;
  };
  const dialog = h('dialog', { class: 'dax-dialog', 'aria-labelledby': 'dax-title' },
    h('h2', { id: 'dax-title' }, labels.title, ' · ', filename),
    h('p', { class: 'item-meta' }, notice ? labels[notice] : items.length ? (editable ? (doc.live ? labels.live : labels.editable) : labels.readOnly) : labels.none));
  function render() {
    clear(list);
    const term = search.value.toLowerCase().trim();
    let active;
    for (const item of items) {
      const name = item.table ? `${item.table} · ${item.name}` : item.name;
      if (term && !name.toLowerCase().includes(term) && !item.expression.toLowerCase().includes(term)) continue;
      const button = h('button', { type: 'button', 'aria-pressed': 'false' },
        h('span', { class: 'item-meta' }, labels[item.kind]), h('span', {}, name));
      if (doc.changed(item)) button.classList.add('dax-edited');
      button.onclick = () => {
        if (active) active.setAttribute('aria-pressed', 'false');
        active = button;
        button.setAttribute('aria-pressed', 'true');
        title.textContent = name;
        current = item;
        doc.select();
        currentButton = button;
        if (editable) {
          code.value = doc.text(item);
          code.setAttribute('aria-label', name);
          code.disabled = false;
          code.readOnly = !doc.canEdit(item);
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
    if (doc.changes && !(await confirmDialog({ title: labels.discardTitle, body: labels.discardBody(doc.changes), confirmLabel: labels.discard }))) return;
    dialog.close();
  };
  dialog.addEventListener('cancel', event => {
    if (!doc.changes) return;
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => window.removeEventListener('beforeunload', leave));
  dialog.append(h('div', { class: 'dialog-actions' }, ...(editable ? [status, revert, ...(doc.live ? [] : [saveButton])] : []), h('button', { type: 'button', class: 'btn', onclick: close }, S.close)));
  openDialog(dialog);
}
