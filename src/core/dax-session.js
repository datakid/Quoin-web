export function sessionDocument({ items, notice }, session, onChange) {
  const canEdit = (item) => item.kind === 'query' && Boolean(item.path);
  let blank = false;
  return {
    items,
    notice,
    live: true,
    editable: items.some(canEdit),
    canEdit,
    get invalid() {
      return blank;
    },
    text: (item) => (canEdit(item) ? session.commandText(item.path[0]) : item.expression),
    changed: (item) => canEdit(item) && session.commandEdits.has(item.path[0]),
    select() {
      blank = false;
    },
    set(item, value) {
      blank = !value.trim();
      if (blank) return;
      session.setCommand(item.path[0], value);
      onChange();
    },
    revert(item) {
      blank = false;
      session.revertCommand(item.path[0]);
      onChange();
    }
  };
}
