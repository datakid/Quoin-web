const lines = value => value.replace(/\r\n?/g, '\n');

export function daxDocument({ items, notice, source, write }) {
  const entries = items.map(item => ({ ...item }));
  const drafts = new Map();
  let current = source;
  return {
    items: entries,
    notice,
    editable: Boolean(write),
    get changes() {
      return drafts.size;
    },
    get invalid() {
      return [...drafts.values()].some(value => !value.trim());
    },
    text: item => drafts.get(item) ?? lines(item.expression),
    changed: item => drafts.has(item),
    set(item, value) {
      const next = lines(value);
      if (next === lines(item.expression)) drafts.delete(item);
      else drafts.set(item, next);
    },
    revert(item) {
      drafts.delete(item);
    },
    save() {
      current = write(current, [...drafts].map(([item, expression]) => ({ path: item.path, expression })));
      for (const [item, expression] of drafts) item.expression = expression.trim();
      drafts.clear();
      return current;
    }
  };
}
