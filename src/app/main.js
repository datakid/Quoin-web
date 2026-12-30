import { h, clear, svg, isApple } from '../ui/dom.js';
import { S, errorMessage, fmt } from '../ui/strings.js';
import { formatsFor } from '../ui/formats.js';
import { markImg, syncMarks, watchMarks } from '../ui/mark.js';
import { installTips } from '../ui/tip.js';
import { hasFilePicker, writeThroughPicker } from './file-save.js';
import { openPrintPreview, printWithoutPreview } from '../ui/print-preview.js';
import { buildRegistry } from './app-commands.js';
import { openPalette } from '../ui/wb/palette.js';
import { outlineModule } from '../core/vba/outline.js';
import { stepsOf } from '../core/wb/steps.js';
import { summariesFor } from './change-summary.js';
import { daxDialog } from '../ui/dax.js';
import { sessionDocument } from '../core/dax-session.js';
import { settingsDialog, shortcutsDialog, detailsDialog, changesDialog, confirmDialog, menu, popover } from '../ui/dialogs.js';
import { Session } from './session.js';
import { PRESET_ORDER } from '../core/wb/layout-presets.js';
import { queryFile, moduleFile, zipFiles, sanitizeFileName } from '../core/export/files.js';
import { QuoinError } from '../core/errors.js';
import { SetSession } from './set-session.js';
import { SetShell } from '../ui/set/shell.js';
import { sharedPool } from './pool.js';
import { snapshotDrop, splitRecipe, hasFolder, collectFiles, filesFromInput, indexPending } from './intake.js';
import { startCollect } from './collect-run.js';
import { startPlanRun, previewSupport } from './plan-run.js';
import { rowDiff } from './row-diff.js';
import { buildPlanOutput } from './outputs.js';
import { buildFolderOutput, hasDirectoryPicker } from './folder-output.js';
import { loadRecipeFile as readRecipeFile, saveRecipeFile } from './recipe-files.js';
import { createRecipeStore } from './recipe-store.js';
import { recipeTokens } from '../batch/resolve/tokens.js';
import { TOKENS } from '../batch/recipe/recipe.js';
import { createVariantTextLoader } from './variant-text.js';
import { groupVariants } from '../batch/verify/variants.js';

const DEFAULTS = { theme: 'system', density: 'comfortable', culture: 'en-US', timeoutS: 30, rowCap: 1000000, csvGuard: true, useUpstream: false, countRows: true, autoRunSteps: false, followCaret: true };

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function loadTheme() {
  try {
    const t = window.localStorage.getItem('quoin.theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

function applyDensity(d) {
  document.documentElement.classList.toggle('density-compact', d === 'compact');
}

function applyTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
  syncMarks();
  try {
    if (t === 'system') window.localStorage.removeItem('quoin.theme');
    else window.localStorage.setItem('quoin.theme', t);
  } catch {
    return;
  }
}

function saveBytes(bytes, name, mime) {
  const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const STATUS_INTERVAL_MS = 500;
const WORKBOOK_MIMES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  xltx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
  xltm: 'application/vnd.ms-excel.template.macroEnabled.12'
};
const OPENABLE_NAME = /\.(xlsx|xlsm|xltx|xltm|xls|xlsb|ods)$/i;

class Status {
  constructor(el, alertEl) {
    this.el = el;
    this.alertEl = alertEl;
    this.state = { run: null, compare: null, culture: 'en-US', note: '', edits: 0, flags: [], counts: '', alertText: '' };
    this.sig = null;
    this.lastAt = -Infinity;
    this.timer = null;
    this.zw = false;
    this.flush();
  }

  set(partial) {
    if (partial.note && partial.note === this.state.note) this.zw = !this.zw;
    Object.assign(this.state, partial);
    this.schedule();
  }

  describe() {
    const st = this.state;
    const f = formatsFor(st.culture);
    const bits = [];
    let alert = st.alertText || '';
    if (st.run) {
      if (st.run.cancelled) bits.push(S.cancelled);
      else if (st.run.fn) bits.push(S.functionStatus);
      else if (st.run.error) alert = alert || S.errorStatus(st.run.error);
      else if (st.run.rows !== undefined) bits.push(S.runStatus(st.run.rows, st.run.secs, f.integer.format(st.run.rows)));
      else bits.push(S.valueStatus(st.run.secs));
    }
    const items = [{ text: [st.counts, ...bits].filter(Boolean).join(' · ') || ' ' }];
    const c = st.compare;
    if (c) {
      if (c.disabled) items.push({ text: ` · ${c.disabled === 'time' ? S.compareTime : S.compareRandom}` });
      else if (c.reason === 'columns') items.push({ text: ` · ${S.compareColumns}` });
      else if (c.matches) items.push({ text: ` · ${S.matchesCache}`, dot: 'ok' });
      else items.push({ text: ` · ${c.reason === 'rows' ? S.rowCountDiffers(f.integer.format(c.got), f.integer.format(c.expected)) : S.cellsDiffer(f.integer.format(c.count))}`, dot: 'diff' });
    }
    if (st.flags && st.flags.includes('non-deterministic')) items.push({ text: ` · ${S.nonDeterministic}` });
    if (st.note) items.push({ text: ` · ${st.note}${this.zw ? '\u200b' : ''}` });
    items.push({ spacer: true });
    if (st.edits) items.push({ text: S.itemsEdited(st.edits) });
    if (st.culture && st.culture !== 'en-US') items.push({ text: ` · ${st.culture}` });
    return { items, alert };
  }

  schedule() {
    const { items, alert } = this.describe();
    if (alert !== this.alertEl.textContent) this.alertEl.textContent = alert;
    this.syncIdle(items, alert);
    if (JSON.stringify(items) === this.sig) return;
    const wait = STATUS_INTERVAL_MS - (performance.now() - this.lastAt);
    if (wait <= 0) this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, wait);
    }
  }

  flush() {
    const { items, alert } = this.describe();
    if (alert !== this.alertEl.textContent) this.alertEl.textContent = alert;
    const sig = JSON.stringify(items);
    if (sig === this.sig) return;
    this.sig = sig;
    this.lastAt = performance.now();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    clear(this.el);
    const flow = h('span', { class: 'status-flow' });
    for (const it of items) {
      if (it.spacer) flow.append(h('span', { class: 'spacer' }));
      else if (it.dot) flow.append(h('span', { class: `chip ${it.dot}` }, h('span', { class: `status-dot ${it.dot}` }), it.text.replace(/^ · /, '')));
      else flow.append(h('span', null, it.text));
    }
    this.el.append(flow);
    this.syncIdle(items, alert);
  }

  syncIdle(items, alert) {
    const idle = !alert && items.every((it) => it.spacer || !it.text || !it.text.trim());
    if (this.el.parentElement) this.el.parentElement.classList.toggle('is-idle', idle);
  }
}


const GLYPHS = {
  folder: [['path', { d: 'M2 12.5v-9h4l1.5 2H14v7z' }]],
  sample: [['path', { d: 'M9 1.5H3.5v13h9V5L9 1.5zM9 1.5V5h3.5' }], ['path', { d: 'M5.5 8h5v4.5h-5zM5.5 10.25h5M8 8v4.5' }]],
  search: [['circle', { cx: '7', cy: '7', r: '4.5' }], ['path', { d: 'M10.2 10.2 14 14' }]],
  print: [['path', { d: 'M5 6V2.5h6V6' }], ['rect', { x: '2.5', y: '6', width: '11', height: '5.5', rx: '1' }], ['path', { d: 'M5 9.5h6v4H5z' }]],
  settings: [['circle', { cx: '8', cy: '8', r: '3.75' }], ['circle', { cx: '8', cy: '8', r: '1.5' }], ['path', { d: 'M8 1.5v2.75M8 11.75v2.75M1.5 8h2.75M11.75 8h2.75M3.4 3.4l1.95 1.95M10.65 10.65l1.95 1.95M3.4 12.6l1.95-1.95M10.65 5.35l1.95-1.95' }]]
};

function glyph(name) {
  const box = svg('svg', { viewBox: '0 0 16 16', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'aria-hidden': 'true' }, ...GLYPHS[name].map(([tag, attrs]) => svg(tag, attrs)));
  return h('span', { class: 'glyph' }, box);
}

export class App {
  constructor(root) {
    this.root = root;
    this.settings = { ...DEFAULTS, theme: loadTheme() };
    this.faultInject = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('selfcheck') === 'fail';
    this.session = new Session();
    this.set = new SetSession();
    this.shell = null;
    this.fromSet = null;
    this.recipeHeld = null;
    this.recipeProblem = '';
    this.store = createRecipeStore(browserStorage());
    this.preview = null;
    this.build();
    this.bindGlobal();
    this.previewAfterIndexing = false;
    this.set.subscribe((ev) => {
      if (!this.ws && !this.shell && this.set.state !== 'empty') this.showSet();
      if (this.previewAfterIndexing && ev && ev.type === 'state' && ev.state === 'ready') {
        this.previewAfterIndexing = false;
        queueMicrotask(() => this.previewIfPossible());
      }
    });
  }

  build() {
    this.registry = buildRegistry(this);
    this.fileHead = h('span', { class: 'fn-head' });
    this.fileTail = h('span', { class: 'fn-tail' });
    this.backBtn = h('button', { class: 'btn btn-quiet back-button', type: 'button', onclick: () => this.backToSet() }, S.setBack);
    this.fileName = h('button', { class: 'file-name', type: 'button', hidden: true, onclick: () => this.showDetails() }, this.fileHead, this.fileTail);
    this.daxButton = h('button', { class: 'btn btn-quiet', type: 'button', hidden: true, 'aria-haspopup': 'dialog' }, S.dax.title);
    this.fileMeta = h('span', { class: 'file-meta item-meta', hidden: true });
    this.paletteBtn = h('button', { class: 'palette-trigger', type: 'button', hidden: true, 'aria-keyshortcuts': 'Control+K Meta+K', onclick: () => this.openPalette() }, glyph('search'), h('span', { class: 'palette-placeholder' }, S.palette.trigger), h('span', { class: 'kbd', 'aria-hidden': 'true' }, isApple() ? '⌘ K' : S.palette.kbd));
    this.printBtn = h('button', { class: 'btn btn-quiet print-button', type: 'button', hidden: true, 'aria-label': S.print, 'data-tip': S.print, onclick: () => this.openPrint() }, glyph('print'));
    this.changesBtn = h('button', { class: 'btn btn-secondary changes-button', type: 'button', hidden: true, 'aria-disabled': true, 'data-tip': S.downloadNone, onclick: () => this.ws && this.ws.openChangesTab() }, h('span', { class: 'changes-label' }, S.changesN(0)));
    this.changesSplit = h('button', { class: 'btn btn-secondary split-chevron changes-split', type: 'button', hidden: true, 'aria-label': S.download, 'data-tip': S.download, 'aria-haspopup': 'menu', 'aria-expanded': false, onclick: () => this.openChangesMenu() }, '\u2304');
    this.runSlot = h('span', { class: 'run-slot', hidden: true });
    this.settingsBtn = h('button', { class: 'btn btn-quiet settings-button', type: 'button', 'aria-label': S.settings, 'data-tip': S.settings, onclick: () => this.openSettings() }, glyph('settings'));
    this.moreBtn = h('button', { class: 'btn btn-quiet more-button', type: 'button', hidden: true, 'aria-label': S.more, 'data-tip': S.more, 'aria-haspopup': 'menu', 'aria-expanded': false, onclick: () => this.openMore() }, '\u22ef');
    this.topbar = h('header', { class: 'topbar' },
      h('h1', { class: 'brand' }, markImg('brand-mark', 28), h('span', { class: 'wordmark' }, S.appName)),
      this.fileName, this.fileMeta, this.daxButton, h('span', { class: 'spacer' }), this.paletteBtn, this.changesBtn, this.changesSplit, this.printBtn, this.runSlot, this.settingsBtn, this.moreBtn);
    this.input = h('input', { type: 'file', class: 'sr-only', multiple: true, accept: '.xlsx,.xlsm,.xltx,.xltm,.pbit,.bim,.pbix,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', tabindex: '-1', 'aria-label': S.chooseFile });
    this.input.addEventListener('change', () => {
      const files = [...(this.input.files || [])];
      this.input.value = '';
      this.pickFiles(files);
    });
    this.folderInput = h('input', { type: 'file', class: 'sr-only', multiple: true, webkitdirectory: true, tabindex: -1, 'aria-hidden': 'true' });
    this.folderInput.addEventListener('change', () => {
      const refs = filesFromInput(this.folderInput.files || []);
      this.folderInput.value = '';
      this.addToSet(refs);
    });
    this.mainEl = h('main', { class: 'content' });
    this.mainEl.style.minHeight = '0';
    this.mainEl.style.display = 'grid';
    this.statusEl = h('div', { class: 'status-main', id: 'status', role: 'status', 'aria-live': 'polite' });
    this.alertEl = h('div', { class: 'status-alert', id: 'alert', role: 'alert' });
    this.problemsBtn = h('button', { class: 'status-problems', type: 'button', hidden: true, onclick: () => this.ws && this.ws.openProblems() }, S.problems.count(0));
    this.barEl = h('div', { class: 'statusbar' }, this.statusEl, this.alertEl, this.problemsBtn);
    this.status = new Status(this.statusEl, this.alertEl);
    this.root.append(this.input, this.folderInput, this.topbar, this.mainEl, this.barEl);
    this.root.classList.add('app');
    this.showEmpty();
  }

  showSet() {
    clear(this.mainEl);
    this.ws = null;
    this.daxButton.hidden = true;
    this.daxButton.onclick = null;
    this.zone = null;
    this.fileName.hidden = true;
    this.problemsBtn.hidden = true;
    this.paletteBtn.hidden = true;
    this.printBtn.hidden = true;
    this.changesBtn.hidden = true;
    this.changesSplit.hidden = true;
    this.runSlot.hidden = true;
    this.moreBtn.hidden = false;
    this.fileMeta.hidden = false;
    this.shell = new SetShell(this.mainEl, this.set, {
      onSummary: (c) => {
        if (this.fromSet) return;
        this.fileMeta.textContent = S.setSummary(c.files, c.queries);
        document.title = S.setTitle(c.files);
      },
      onCollect: () => this.collectSet(),
      onCancel: () => this.cancelSetRun(),
      onOpen: (id) => this.openFromSet(id),
      onLoadRecipe: (file) => this.loadRecipeFile(file),
      onClearRecipe: () => this.clearRecipe(),
      onSaveRecipe: () => this.saveRecipeHere(),
      onDownloadRecipe: () => this.downloadRecipe(),
      onUseStored: (name) => this.useStoredRecipe(name),
      onDeleteStored: (name) => this.deleteStoredRecipe(name),
      onPreview: () => this.previewRecipe(),
      onGet: () => this.getRecipe({ folder: false }),
      onGetFolder: () => this.getRecipe({ folder: true }),
      canPickFolder: hasDirectoryPicker(),
      onPreviewCleared: () => this.forgetPreview(),
      loadVariantText: (item, version) => this.variantText(item, version),
      groupVariants
    });
    this.showRecipe(this.recipeView());
  }

  unmountShell() {
    if (!this.shell) return;
    this.preview = null;
    this.shell.destroy();
    this.shell = null;
    document.title = S.appName;
  }

  showEmpty(message) {
    this.unmountShell();
    clear(this.mainEl);
    this.ws = null;
    this.daxButton.hidden = true;
    this.daxButton.onclick = null;
    this.fileName.hidden = true;
    this.fileMeta.hidden = true;
    this.problemsBtn.hidden = true;
    this.paletteBtn.hidden = true;
    this.printBtn.hidden = true;
    this.changesBtn.hidden = true;
    this.changesSplit.hidden = true;
    this.runSlot.hidden = true;
    this.moreBtn.hidden = false;
    const pick = () => this.input.click();
    this.zone = h('div', { class: 'dropzone', onclick: (ev) => { if (!ev.target.closest('button')) pick(); } },
      h('img', { class: 'start-art', src: 'public/workbook.svg', alt: '', width: '256', height: '144' }),
      h('p', { class: 'start-drop' }, S.start.drop),
      h('p', { class: 'item-meta' }, S.emptyPrompt),
      h('p', { class: 'item-meta start-formats' }, S.start.formats),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: pick }, S.start.choose));
    const action = (icon, title, note, run) => h('button', { class: 'start-action', type: 'button', onclick: run },
      glyph(icon),
      h('span', { class: 'start-action-text' }, h('span', { class: 'start-action-title' }, title), h('span', { class: 'item-meta' }, note)));
    this.themeBtn = h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => this.cycleTheme() }, S.moreTheme(this.themeName()));
    this.mainEl.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' },
      markImg('mark', 64),
      h('h2', null, S.tagline),
      h('p', { class: 'start-lead' }, S.start.lead),
      message ? h('div', { class: 'message error', role: 'alert' }, message) : null,
      this.zone,
      h('div', { class: 'start-actions' },
        action('folder', S.start.folder, S.start.folderNote, () => this.chooseFolder()),
        action('sample', S.start.sample, S.start.sampleNote, () => this.openSample())),
      h('div', { class: 'start-tools' },
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => this.openShortcuts() }, S.moreShortcuts),
        this.themeBtn,
        h('a', { class: 'btn btn-quiet', href: 'https://github.com/datakid/Quoin-web', target: '_blank', rel: 'noopener noreferrer' }, S.start.source)),
      h('p', { class: 'footnote' }, S.emptyFoot))));
  }

  async openSample() {
    let sample;
    try {
      sample = await import('../core/sample-workbook.js');
    } catch {
      this.refuse(S.start.sampleFailed);
      return;
    }
    await this.openFile(new File([sample.sampleBytes()], sample.SAMPLE_NAME));
  }

  themeName() {
    return this.settings.theme === 'dark' ? S.themeDark : this.settings.theme === 'light' ? S.themeLight : S.themeSystem;
  }

  cycleTheme() {
    const next = this.settings.theme === 'system' ? 'light' : this.settings.theme === 'light' ? 'dark' : 'system';
    Object.assign(this.settings, { theme: next });
    applyTheme(next);
    this.syncThemeLabel();
  }

  syncThemeLabel() {
    if (this.themeBtn) this.themeBtn.textContent = S.moreTheme(this.themeName());
  }

  bindGlobal() {
    this.installPrintFallback();
    this.dragDepth = 0;
    const setOver = (on) => {
      if (this.zone) this.zone.classList.toggle('is-over', on);
    };
    const hasFiles = (ev) => !ev.dataTransfer || Array.from(ev.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      this.dragDepth++;
      setOver(true);
    });
    window.addEventListener('dragover', (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
      setOver(true);
    });
    window.addEventListener('dragleave', (ev) => {
      if (!hasFiles(ev)) return;
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) setOver(false);
    });
    window.addEventListener('drop', (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      this.dragDepth = 0;
      setOver(false);
      this.handleDrop(ev.dataTransfer);
    });
    this.leaveGuard = (ev) => {
      ev.preventDefault();
      ev.returnValue = S.unsavedLeave;
    };
    this.guarding = false;
    window.addEventListener('keydown', (ev) => this.onKey(ev));
  }

  refuse(text) {
    if (this.ws || this.shell) this.status.set({ alertText: text });
    else this.showEmpty(text);
  }

  pickFiles(files) {
    if (!files.length) return null;
    if (files.length === 1) return this.openFile(files[0]);
    if (this.ws) return this.refuse(S.pickOne);
    return this.addToSet(filesFromInput(files));
  }

  handleDrop(dt) {
    if (!dt) return;
    const first = dt.items && dt.items[0];
    const handle = first && typeof first.getAsFileSystemHandle === 'function' ? first.getAsFileSystemHandle().catch(() => null) : null;
    const whole = snapshotDrop(dt);
    const { recipes, rest: snapshot } = splitRecipe(whole);
    const files = snapshot.files;
    if (recipes.length > 1) return this.refuse(S.dropRecipeMany);
    if (recipes.length === 1) return this.dropWithRecipe(recipes[0], snapshot);
    if (this.ws) {
      if (hasFolder(snapshot)) this.refuse(S.dropFolder);
      else if (files.length > 1) this.refuse(S.dropOne);
      else if (files.length === 1) this.openFile(files[0], handle);
    } else if (files.length === 1 && !hasFolder(snapshot)) this.openFile(files[0], handle);
    else if (files.length > 0 || hasFolder(snapshot)) this.collectIntoSet(snapshot);
  }

  async collectIntoSet(snapshot) {
    const { files, unreadable } = await collectFiles(snapshot);
    return this.addToSet(files, unreadable);
  }

  async dropWithRecipe(recipe, snapshot) {
    const empty = snapshot.files.length === 0;
    if (this.ws) return this.refuse(S.dropRecipeOpen);
    if (empty && !this.shell) return this.refuse(S.dropRecipeAlone);
    await this.loadRecipeFile(recipe);
    if (empty) return;
    if (!this.recipeHeld) {
      await this.collectIntoSet(snapshot);
      return;
    }
    this.previewAfterIndexing = true;
    const result = await this.collectIntoSet(snapshot);
    if (result && result.added > 0) return;
    this.previewAfterIndexing = false;
    if (result) this.previewIfPossible();
  }

  addToSet(refs, unreadable = []) {
    if (!refs.length && !unreadable.length) return null;
    let result;
    try {
      result = this.set.addFiles(refs);
    } catch {
      this.status.set({ alertText: S.setBusy });
      return null;
    }
    if (unreadable.length) this.status.set({ alertText: S.unreadableItems(unreadable.length) });
    indexPending(this.set, sharedPool());
    return result;
  }

  variantText(item, version) {
    if (!this.variantLoader) {
      const now = new Date().toISOString();
      this.variantLoader = createVariantTextLoader({ pool: sharedPool(), session: this.set, now, runId: `v${now}` });
    }
    return this.variantLoader(item, version);
  }

  openFromSet(id) {
    const rec = this.set.file(id);
    if (!rec || rec.status !== 'ready' || (this.fromSet === id && this.ws) || this.openingId === id) return;
    this.openingId = id;
    this.openFile(rec.file, null, id).finally(() => {
      this.openingId = null;
    });
  }

  syncSetMarker() {
    if (this.fromSet) this.set.setEdited(this.fromSet, this.session.isDirty());
  }

  async backToSet() {
    if (!this.fromSet || !this.shell) return;
    if (this.session.editCount > 0 && !(await confirmDialog({ title: S.setBackTitle, body: S.setBackBody(this.session.editCount), confirmLabel: S.setBackConfirm, cancelLabel: S.setBackKeep }))) return;
    const id = this.fromSet;
    this.set.setEdited(id, false);
    this.fromSet = null;
    if (this.ws) {
      this.ws.runner.stop({ type: 'result', status: 'cancelled' });
      this.ws.root.remove();
    }
    this.ws = null;
    this.daxButton.hidden = true;
    this.daxButton.onclick = null;
    this.session = new Session();
    this.status.set({ run: null, compare: null, note: '', edits: 0, counts: '', alertText: '' });
    this.backBtn.remove();
    for (const el of [this.fileName, this.problemsBtn, this.paletteBtn, this.printBtn, this.changesBtn, this.changesSplit, this.runSlot]) el.hidden = true;
    this.syncLeaveGuard();
    this.shell.closeFile();
    this.fileMeta.hidden = false;
  }

  collectSet() {
    if (this.setRun) return this.setRun.promise;
    const now = new Date().toISOString();
    let run;
    try {
      run = startCollect({ session: this.set, pool: sharedPool(), now, runId: `r${now}` });
    } catch {
      this.status.set({ alertText: S.setBusy });
      return Promise.resolve(null);
    }
    this.setRun = run;
    return run.promise.then((out) => {
      if (this.setRun === run) this.setRun = null;
      if (out.ok) {
        saveBytes(out.bytes, out.name, 'application/zip');
        if (this.shell) this.shell.showResult(out.rows, 'report');
      }
      else if (out.code) this.status.set({ alertText: errorMessage(out.code) });
      return out;
    });
  }

  cancelSetRun() {
    if (!this.setRun) return;
    this.setRun.cancel();
  }

  showRecipe(view) {
    if (this.shell) this.shell.setRecipeView(view);
  }

  showKept(text) {
    if (this.shell) this.shell.setRecipeKept(text);
  }

  recipeView(extra = {}) {
    const held = this.recipeHeld;
    const stored = this.storedRecipes();
    if (!held) return { loaded: null, warnings: [], tokensUsed: [], error: this.recipeProblem, notes: [], canPreview: false, canGet: false, ...stored, ...extra };
    const support = previewSupport(held.recipe);
    const previewable = support.ok;
    const canGet = previewable && !!this.preview && this.preview.counts.changed > 0;
    const tokens = recipeTokens(held.recipe);
    const tokenWarnings = tokens.unknown.map((t) => ({ code: 'recipe.token', path: t }));
    return { loaded: { name: held.name, kind: held.recipe.recipe }, warnings: [...held.warnings, ...tokenWarnings], tokensUsed: tokens.used, error: '', notes: previewable ? [] : [S.recipeNotPreviewable], canPreview: previewable, canGet, ...stored, ...extra };
  }

  storedRecipes() {
    const { recipes, skipped } = this.store.listRecipes();
    return { stored: recipes.map(({ name, kind }) => ({ name, kind })), storedSkipped: skipped };
  }

  forgetPreview() {
    this.preview = null;
    this.showRecipe(this.recipeView());
  }

  async loadRecipeFile(file) {
    this.recipeHeld = null;
    this.recipeProblem = '';
    this.preview = null;
    if (this.shell) this.shell.clearPreview();
    const out = await readRecipeFile(file);
    if (!out.ok) {
      this.recipeProblem = this.recipeFileProblem(out);
      return this.showRecipe(this.recipeView());
    }
    this.recipeHeld = { name: file.name, recipe: out.recipe, warnings: out.warnings };
    this.showRecipe(this.recipeView());
  }

  recipeFileProblem(out) {
    if (out.code === 'recipe.tooLarge') return S.recipeTooLarge;
    if (out.code === 'recipe.invalid' && out.detail === 'the file could not be read') return S.recipeUnreadable;
    return errorMessage(out.code, { detail: out.detail });
  }

  keptRecipe() {
    const { recipe, name } = this.recipeHeld;
    return typeof recipe.name === 'string' && recipe.name.trim() ? recipe : { ...recipe, name: name.replace(/\.quoin-recipe\.json$/i, '').replace(/\.json$/i, '') };
  }

  saveRecipeHere() {
    if (!this.recipeHeld) return;
    const recipe = this.keptRecipe();
    const out = this.store.saveRecipe(recipe);
    if (!out.ok) return this.showKept(errorMessage(out.code));
    this.showRecipe(this.recipeView());
    this.showKept(S.recipeSaved(recipe.name));
  }

  downloadRecipe() {
    if (!this.recipeHeld) return;
    const out = saveRecipeFile(this.keptRecipe());
    if (!out.ok) return this.showKept(errorMessage(out.code, { detail: out.detail }));
    saveBytes(out.bytes, out.name, 'application/json');
    this.showKept(S.recipeDownloaded(out.name));
  }

  useStoredRecipe(name) {
    const found = this.store.listRecipes().recipes.find((r) => r.name === name);
    if (!found) return this.showRecipe(this.recipeView());
    this.recipeHeld = { name: found.name, recipe: found.recipe, warnings: [] };
    this.recipeProblem = '';
    this.preview = null;
    if (this.shell) this.shell.clearPreview();
    this.showRecipe(this.recipeView());
  }

  deleteStoredRecipe(name) {
    const out = this.store.deleteRecipe(name);
    if (!out.ok) return this.showKept(errorMessage(out.code));
    this.showRecipe(this.recipeView());
    this.showKept(S.recipeDeleted(name));
  }

  clearRecipe() {
    this.recipeHeld = null;
    this.recipeProblem = '';
    this.preview = null;
    if (this.shell) this.shell.clearPreview();
    this.showRecipe(this.recipeView());
  }

  planProblem(out) {
    if (out.code !== 'plan.invalid' || !out.errors.length) return errorMessage(out.code, { count: out.count });
    const first = out.errors[0];
    const text = errorMessage(first.code, { token: first.detail, detail: first.detail });
    const more = out.errors.length > 1 ? ` ${S.recipePlanMore(out.errors.length - 1)}` : '';
    const hint = out.errors.every((e) => e.code === 'recipe.token') ? ` ${S.recipeTokensAre(TOKENS.join(', '))}` : '';
    return `${text}${more}${hint}`;
  }

  async getRecipe({ folder }) {
    const held = this.recipeHeld;
    const preview = this.preview;
    if (!held || !preview || this.setRun || !this.shell) return null;
    let confirmSignatures = false;
    if (preview.signedCount > 0) {
      confirmSignatures = await confirmDialog({ title: S.signedTitle, body: S.signedBody(preview.signedCount), confirmLabel: S.signedConfirm, cancelLabel: S.signedBack });
      if (!confirmSignatures) return null;
    }
    let root = null;
    if (folder) {
      try {
        root = await window.showDirectoryPicker({ mode: 'readwrite' });
      } catch (e) {
        if (!e || e.name !== 'AbortError') this.showRecipe(this.recipeView({ error: S.folderUnavailable }));
        return null;
      }
    }
    const now = new Date().toISOString();
    const build = (result, hooks) => (folder ? buildFolderOutput(root, result, hooks) : buildPlanOutput(result));
    let run;
    try {
      run = startPlanRun({ session: this.set, pool: sharedPool(), recipe: held.recipe, now: preview.now, runId: `g${now}`, mode: 'run', preview, confirmSignatures, loadAlignText: (item, version) => this.variantText(item, version), build });
    } catch {
      this.status.set({ alertText: S.setBusy });
      return null;
    }
    this.setRun = run;
    return run.promise.then((out) => {
      if (this.setRun === run) this.setRun = null;
      if (!this.shell) return out;
      if (out.cancelled) {
        if (this.preview === preview) {
          this.shell.showResult(preview.rows, 'preview', { detailFor: (i) => rowDiff(preview, i) });
          this.showRecipe(this.recipeView({ notes: [out.written ? S.recipeStopped(out.written, out.into) : S.recipeStoppedNone(folder)] }));
        }
        return out;
      }
      if (!out.ok) {
        if (out.code === 'plan.stale' || out.code === 'plan.invalid') this.preview = null;
        this.showRecipe(this.recipeView({ error: this.planProblem(out) }));
        this.shell.recipePanel.restoreFocus();
        return out;
      }
      const output = out.output;
      if (!folder) saveBytes(output.bytes, output.name, 'application/zip');
      this.preview = null;
      this.shell.showResult(output.rows, 'report');
      const notes = [S.recipeResult(out.counts), folder ? S.recipeGotFolder(output.name, output.files.length) : S.recipeGotZip(output.name)];
      const closing = S.runClosing(out.counts);
      if (closing) notes.push(closing);
      if (out.defect) {
        notes.push(S.runDefect(out.diverged.length));
        this.status.set({ alertText: S.runDefect(out.diverged.length) });
      }
      this.showRecipe(this.recipeView({ notes }));
      this.shell.recipePanel.restoreFocus();
      return out;
    });
  }

  previewIfPossible() {
    if (this.recipeHeld && previewSupport(this.recipeHeld.recipe).ok) this.previewRecipe();
  }

  previewRecipe() {
    const held = this.recipeHeld;
    if (!held || this.setRun || !this.shell) return Promise.resolve(null);
    const now = new Date().toISOString();
    let run;
    try {
      if (this.set.state !== 'ready') {
        this.set.beginChoose();
        this.set.endChoose();
      }
      run = startPlanRun({ session: this.set, pool: sharedPool(), recipe: held.recipe, now, runId: `p${now}`, mode: 'preview', loadAlignText: (item, version) => this.variantText(item, version) });
    } catch {
      this.status.set({ alertText: S.setBusy });
      return Promise.resolve(null);
    }
    this.preview = null;
    this.showRecipe(this.recipeView());
    this.setRun = run;
    return run.promise.then((out) => {
      if (this.setRun === run) this.setRun = null;
      if (!this.shell || out.cancelled) return out;
      if (out.ok) {
        this.preview = out;
        this.shell.showResult(out.rows, 'preview', { detailFor: (i) => rowDiff(out, i) });
        this.showRecipe(this.recipeView({ notes: [...(out.plan.recipe.recipe === 'transform' && out.plan.summary.files ? [S.planSummary(out.plan.summary)] : []), S.recipeCounts(out.counts), ...(out.signedCount ? [S.recipeSigned(out.signedCount)] : [])] }));
      } else {
        this.showRecipe(this.recipeView({ error: this.planProblem(out) }));
      }
      this.shell.recipePanel.restoreFocus();
      if (out.ok) this.shell.revealResult();
      return out;
    });
  }

  chooseFolder() {
    this.folderInput.click();
  }

  async openPrint() {
    if (!this.ws || this.printView) return;
    await openPrintPreview(this, this.printBtn);
  }

  installPrintFallback() {
    window.addEventListener('beforeprint', () => {
      if (this.printView || !this.ws) return;
      this.tempPrint = printWithoutPreview(this);
      if (this.tempPrint) document.body.append(this.tempPrint);
    });
    window.addEventListener('afterprint', () => {
      if (this.tempPrint) {
        this.tempPrint.remove();
        this.tempPrint = null;
      }
    });
  }

  syncDownload() {
    const n = this.session.editCount;
    this.changesBtn.setAttribute('aria-disabled', String(n === 0));
    if (n === 0) this.changesBtn.setAttribute('data-tip', S.downloadNone);
    else this.changesBtn.removeAttribute('data-tip');
    this.changesBtn.querySelector('.changes-label').textContent = S.changesN(n);
  }

  syncLeaveGuard() {
    const dirty = this.session.editCount > 0;
    if (dirty === this.guarding) return;
    this.guarding = dirty;
    if (dirty) window.addEventListener('beforeunload', this.leaveGuard);
    else window.removeEventListener('beforeunload', this.leaveGuard);
  }

  onKey(ev) {
    if (this.printView) return;
    if (ev.key !== 'Escape' && document.querySelector('dialog[open]')) return;
    const cmd = this.registry.dispatch(ev, this);
    if (!cmd) return;
    const r = cmd.run(this, ev);
    if (cmd.id !== 'shortcuts' && r !== false) ev.preventDefault();
  }

  openShortcuts() {
    shortcutsDialog([...this.registry.sheet(), ...S.shortcutNotes]);
  }

  openPalette(initial = '') {
    const ws = this.ws;
    const lineOf = (text, at) => text.slice(0, at).split(/\r\n|\r|\n/).length;
    let procs = null;
    const source = {
      items: () => (ws ? ws.items() : []),
      commands: () => this.registry.list(this),
      procedures: () => {
        if (procs) return procs;
        procs = [];
        if (ws) {
          for (const m of this.session.modules) {
            const kind = m.kind === 'standard' || m.kind === 'class' ? m.kind : 'document';
            for (const p of outlineModule(this.session.textOf({ type: 'module', name: m.name }), { moduleKind: kind }).procedures) procs.push({ name: p.name, module: m.name, line: p.startLine });
          }
        }
        return procs;
      },
      steps: () => {
        if (!ws || !ws.item || ws.item.type !== 'query') return [];
        const text = ws.editor.getText();
        return stepsOf(text, 0).steps.map((st) => ({ name: st.name, line: lineOf(text, st.span.start) }));
      }
    };
    openPalette(source, {
      initial,
      onItem: (item) => ws.select(item),
      onCommand: (c) => {
        const cmd = this.registry.get(c.id);
        if (cmd && cmd.run) cmd.run(this);
      },
      onProcedure: (p) => {
        ws.select({ type: 'module', name: p.module });
        ws.editor.goto(p.line, 1);
      },
      onStep: (st) => ws.editor.goto(st.line, 1),
      onLine: (n) => ws.editor.goto(n, 1)
    });
  }

  async openFile(file, handlePromise, setId = null) {
    if (/\.(pbit|bim|pbix)$/i.test(file.name)) {
      try {
        const { powerBi } = await import('../core/dax.js');
        daxDialog(file.name, await powerBi(file), (bytes, name) => saveBytes(bytes, name, /\.bim$/i.test(name) ? 'application/json' : undefined));
      } catch {
        this.refuse(S.dax.invalid);
      }
      return;
    }
    if (!OPENABLE_NAME.test(file.name)) {
      this.refuse(S.dropType);
      return;
    }
    if (this.session.editCount > 0 && !(await confirmDialog({ title: S.discardTitle, body: S.discardBody(this.session.editCount), confirmLabel: S.discard }))) return;
    const workbench = import('./workbench.js');
    const next = new Session();
    this.status.set({ alertText: '' });
    try {
      await next.open(file);
    } catch (e) {
      const code = e instanceof QuoinError ? e.code : 'read';
      this.refuse(errorMessage(code));
      return;
    }
    this.status.set({ run: null, compare: null, note: '', edits: 0, counts: '' });
    next.sourceHandle = handlePromise ? await handlePromise : null;
    const { Workbench } = await workbench;
    this.session = next;
    this.settings = { ...this.settings };
    if (this.ws) this.ws.runner.stop({ type: 'result', status: 'cancelled' });
    const inSet = setId !== null && !!this.shell;
    if (inSet) {
      if (this.ws) this.ws.root.remove();
      this.shell.openFile(setId);
    } else {
      this.unmountShell();
      clear(this.mainEl);
    }
    if (this.fromSet && this.fromSet !== setId) this.set.setEdited(this.fromSet, false);
    this.fromSet = inSet ? setId : null;
    if (inSet) this.fileName.before(this.backBtn);
    else this.backBtn.remove();
    clear(this.runSlot);
    this.ws = new Workbench(inSet ? this.shell.host : this.mainEl, this.session, this.settings, this.status, { runSlot: this.runSlot });
    this.ws.onEdit(() => {
      this.status.set({ edits: this.session.editCount });
      this.syncDownload();
      this.syncLeaveGuard();
      this.syncSetMarker();
    });
    this.ws.onSave = (bytes, name, mime) => saveBytes(bytes, name, mime);
    this.ws.readoutEl = this.barEl;
    if (inSet && window.matchMedia('(min-width: 1100px) and (max-width: 1279px)').matches) this.ws.toggleInspector();
    this.ws.onProblems = (counts) => {
      const n = counts.error + counts.warning + counts.info;
      this.problemsBtn.textContent = S.problems.count(n);
      this.problemsBtn.classList.toggle('has-errors', counts.error > 0);
      this.problemsBtn.hidden = false;
    };
    this.syncDownload();
    this.syncLeaveGuard();
    this.syncSetMarker();
    const dot = file.name.lastIndexOf('.');
    const split = dot > 0 ? dot : file.name.length;
    this.fileHead.textContent = file.name.slice(0, split);
    this.fileTail.textContent = file.name.slice(split);
    this.fileName.hidden = false;
    this.fileMeta.textContent = S.fileMeta(file.size);
    this.fileMeta.hidden = false;
    this.paletteBtn.hidden = false;
    this.printBtn.hidden = false;
    this.changesBtn.hidden = false;
    this.changesSplit.hidden = false;
    this.runSlot.hidden = false;
    this.moreBtn.hidden = false;
    this.status.set({ counts: S.fileCounts(next.queries.length, next.modules.length) });
    this.ws.renderRail();
    this.ws.selectFirst();
    this.ws.focusRail();
    this.announceWarnings();
    document.title = S.titleWithApp(file.name);
    this.daxButton.hidden = true;
    this.daxButton.onclick = null;
    if (next.wb.hasDataModel || next.wb.connections.doc) {
      const { workbookDax } = await import('../core/dax.js');
      const result = await workbookDax(next.wb);
      if (this.session !== next || !this.ws || (!result.items.length && !result.notice)) return;
      this.daxButton.textContent = result.items.length ? S.dax.count(result.items.length) : S.dax.title;
      this.daxButton.onclick = () => daxDialog(file.name, sessionDocument(result, next, () => this.ws.edited()));
      this.daxButton.hidden = false;
      if (result.items.length && !next.queries.length && !next.modules.length && !document.querySelector('dialog[open]')) this.daxButton.click();
    }
  }

  announceWarnings() {
    const w = this.session.wb.warnings.map((x) => x.code);
    if (w.length) this.status.set({ note: `${S.noticePrefix}${[...new Set(w)].join(', ')}` });
  }

  showDetails() {
    const wb = this.session.wb;
    detailsDialog([
      [S.filePrefix, wb.fileName],
      [S.fileSize, S.sizeKb(this.session.size)],
      [S.fileFormat, wb.format],
      [S.fileSheets, String(wb.sheets.length)],
      [S.fileTables, String(wb.tables.length)],
      [S.fileQueries, String(wb.queries.length)],
      [S.fileModules, String(this.session.modules.length)]
    ]);
  }

  openMore() {
    const ws = this.ws;
    const count = this.session ? this.session.editCount : 0;
    const wide = ws ? ws.presetsAvailable() : false;
    const theme = this.themeName();
    const density = this.settings.density === 'compact' ? S.densityCompact : S.densityComfortable;
    if (!ws) {
      menu(this.moreBtn, [
        { label: S.moreOpenFile, run: () => this.input.click() },
        { label: S.moreTheme(theme), run: () => this.cycleTheme() },
        { label: S.moreDensity(density), run: () => {
          const next = this.settings.density === 'comfortable' ? 'compact' : 'comfortable';
          Object.assign(this.settings, { density: next });
          applyDensity(next);
        } },
        { label: S.settings, run: () => this.openSettings() },
        { label: S.moreShortcuts, run: () => this.openShortcuts() },
        { label: S.moreAbout, run: () => this.openAbout() }
      ]);
      return;
    }
    menu(this.moreBtn, [
      { label: S.moreOpenFile, run: () => this.input.click() },
      { label: S.moreDetails, run: () => this.showDetails() },
      { label: S.moreFind, run: () => ws.openFind(false) },
      { heading: true, label: S.moreLayout },
      { label: S.moreTheme(theme), run: () => this.cycleTheme() },
      { label: S.moreDensity(density), run: () => {
        const next = this.settings.density === 'comfortable' ? 'compact' : 'comfortable';
        Object.assign(this.settings, { density: next });
        applyDensity(next);
      } },
      ...PRESET_ORDER.map((id) => ({ label: S.presets[id], run: () => ws.applyPreset(id), disabled: !wide })),
      { heading: true, label: S.sourcesUi.title },
      { label: S.menuSources, run: () => ws.openSources() },
      { label: S.settings, run: () => this.openSettings() },
      { label: S.moreShortcuts, run: () => this.openShortcuts() },
      { label: S.moreAbout, run: () => this.openAbout() },
      { heading: true, label: S.moreChanges },
      { label: S.moreRevert, run: () => ws.revertAllConfirmed(), disabled: !count }
    ]);
  }

  openChangesMenu() {
    const count = this.session ? this.session.editCount : 0;
    menu(this.changesSplit, [
      { label: S.moreReview(count), run: () => this.openChanges(), disabled: count === 0 },
      { label: S.saveCopy, run: () => this.openExport() },
      { label: S.download, run: () => this.openDownload(), disabled: count === 0 }
    ]);
  }

  openAbout() {
    detailsDialog([[S.appName, S.aboutBody]]);
  }

  openSettings() {
    settingsDialog(this.settings, (next) => {
      Object.assign(this.settings, next);
      applyTheme(next.theme);
      queueMicrotask(() => this.syncThemeLabel());
      applyDensity(next.density);
      if (this.ws) this.ws.grid.remeasure();
      this.status.set({ culture: next.culture });
      if (this.ws) {
        this.ws.settings = this.settings;
        this.ws.applyCulture();
        this.ws.refreshSteps();
      }
    });
  }

  openDownload() {
    const s = this.session;
    if (s.editCount === 0) return;
    const qn = s.queryEdits.size;
    const mn = s.moduleEdits.size;
    const cn = s.commandEdits.size;
    const total = qn + mn + cn;
    const signed = !!(s.wb.vba && s.wb.vba.signed) && mn > 0;
    const refresh = h('input', { type: 'checkbox', id: 'dl-refresh', checked: true });
    const ack = h('input', { type: 'checkbox', id: 'dl-ack' });
    const msg = h('p', { class: 'warn', role: 'alert', hidden: true });
    const blocked = s.vbaProblems();
    const firstBlocked = blocked.size ? [...blocked][0] : null;
    const structure = (this.ws ? this.ws.structureRows(s.moduleEdits) : []).slice(0, 5);
    const go = h('button', { class: 'btn btn-primary', type: 'button', disabled: total === 0 || signed || blocked.size > 0 }, S.download);
    const content = h('div', { class: 'popover-body' },
      h('p', null, total === 0 ? S.downloadNone : S.changedSummary(qn, mn, cn)),
      qn || cn ? h('label', { class: 'check', for: 'dl-refresh' }, refresh, S.refreshOnOpen) : null,
      qn || cn ? h('p', { class: 'note' }, S.cacheNote) : null,
      firstBlocked ? h('p', { class: 'warn', role: 'alert' }, S.vbaBlocked(firstBlocked[0], errorMessage(firstBlocked[1][0].code, firstBlocked[1][0]))) : null,
      structure.length ? h('div', { class: 'note structure-note' }, h('p', null, S.structure.title(structure.length)), h('ul', { class: 'structure-list' }, ...structure.map((p) => h('li', null, `${p.item.name}: ${S.problem[p.code] ? S.problem[p.code](p.args) : p.code}`)))) : null,
      signed ? h('p', { class: 'warn' }, S.signedNote) : null,
      signed ? h('label', { class: 'check', for: 'dl-ack' }, ack, S.understand) : null,
      msg,
      h('div', { class: 'dialog-actions' }, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
        pop.close();
        this.openChanges();
      } }, S.reviewChanges), go));
    const pop = popover(this.changesSplit, content, null, S.download);
    ack.addEventListener('change', () => {
      go.disabled = !ack.checked || total === 0 || blocked.size > 0;
    });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const res = await s.download({ refreshOnLoad: refresh.checked, acknowledgeSignature: ack.checked, faultInject: this.faultInject });
        const saved = await this.saveWorkbook(res.bytes);
        if (!saved) {
          go.disabled = false;
          return;
        }
        pop.close();
      } catch (e) {
        const code = e instanceof QuoinError ? e.code : 'write.selfcheck';
        msg.hidden = false;
        clear(msg);
        msg.append(code.startsWith('m.parse') ? e.message.replace(/^m\.parse: /, '') : errorMessage(code === 'vba.codepage' ? 'vba.codepage' : code, { cp: e.part || '' }), ' ', h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => navigator.clipboard && navigator.clipboard.writeText(`${code} ${e.message}`) }, S.copyDetails));
        go.disabled = false;
      }
    });
    (total === 0 ? content : go).focus && go.focus();
  }

  async saveWorkbook(bytes) {
    const s = this.session;
    const name = s.suggestedName();
    const mime = WORKBOOK_MIMES[name.slice(name.lastIndexOf('.') + 1)] || WORKBOOK_MIMES.xlsx;
    if (hasFilePicker()) {
      const out = await writeThroughPicker({
        bytes,
        name,
        mime,
        extension: name.slice(name.lastIndexOf('.') + 1),
        description: S.workbookFileType,
        sourceHandle: s.sourceHandle,
        confirmReplace: (n) => confirmDialog({ title: S.replaceTitle, body: S.replaceBody(n), confirmLabel: S.replaceConfirm, cancelLabel: S.chooseAnotherName })
      });
      if (!out) return false;
      this.status.set({ note: S.savedTo(out.name) });
      return true;
    }
    saveBytes(bytes, name, mime);
    this.status.set({ note: S.downloaded(name) });
    return true;
  }

  openChanges() {
    const changes = this.session.changes();
    const names = new Set([...changes.queries.keys(), ...changes.modules.keys()]);
    const moduleKind = (n) => {
      const m = this.session.module(n);
      return m && (m.kind === 'standard' || m.kind === 'class') ? m.kind : 'document';
    };
    const problems = (this.ws ? this.ws.problemRows : []).filter((p) => names.has(p.item.name) && (p.severity === 'error' || p.severity === 'warning'));
    if (this.ws) {
      const seen = new Set(problems.map((p) => `${p.code}:${p.item.name}:${p.line}`));
      for (const p of this.ws.structureRows(this.session.moduleEdits)) {
        if (names.has(p.item.name) && !seen.has(`${p.code}:${p.item.name}:${p.line}`)) problems.push(p);
      }
    }
    changesDialog(changes, {
      summaries: summariesFor(changes, moduleKind),
      problems,
      onRevertAll: async () => {
        const n = this.session.editCount;
        const ok = await confirmDialog({ title: S.revertAllTitle, body: S.revertAllBody(n), confirmLabel: S.revertAll });
        if (!ok) {
          this.openChanges();
          return;
        }
        this.ws.revertAll();
        this.status.set({ note: S.revertedAll });
      }
    });
  }

  async exportResult(format, ext) {
    const res = await this.ws.runner.export(format, { guard: this.settings.csvGuard });
    if (res.error || !res.bytes) return;
    saveBytes(res.bytes, sanitizeFileName(this.ws.item.name, ext), res.mime);
  }

  codeFiles(kind) {
    const s = this.session;
    const files = [];
    if (kind === 'queries' || kind === 'all') for (const q of s.queries) files.push({ ...queryFile(q.name, s.textOf({ type: 'query', name: q.name })), name: `queries/${queryFile(q.name, '').name}` });
    if (kind === 'modules' || kind === 'all') {
      const cp = s.wb.vba && s.wb.vba.project ? s.wb.vba.project.codePage : 1252;
      for (const m of s.modules) files.push({ ...moduleFile(m, s.composeModule(m.name), cp), name: `modules/${moduleFile(m, '', cp).name}` });
    }
    return files;
  }

  openExport() {
    const ws = this.ws;
    const item = ws.item;
    const s = this.session;
    const tbl = ws.hasTableResult;
    const entries = [
      { heading: true, label: S.exportResult },
      { label: S.exportCsv, run: () => this.exportResult('csv', '.csv'), disabled: !tbl },
      { label: S.exportCsvBom, run: () => this.exportResult('csvbom', '.csv'), disabled: !tbl },
      { label: S.exportTsv, run: () => this.exportResult('tsv', '.tsv'), disabled: !tbl },
      { label: S.exportJson, run: () => this.exportResult('json', '.json'), disabled: !ws.hasValueResult },
      { label: S.exportXlsx, run: () => this.exportResult('xlsx', '.xlsx'), disabled: !tbl },
      { heading: true, label: S.exportCode },
      { label: S.exportQuery, run: () => this.saveCode(item), disabled: !item || item.type !== 'query' },
      { label: S.exportQueries, run: () => this.saveZip('queries'), disabled: !s.queries.length },
      { label: S.exportModule, run: () => this.saveCode(item), disabled: !item || item.type !== 'module' },
      { label: S.exportModules, run: () => this.saveZip('modules'), disabled: !s.modules.length },
      { label: S.exportEverything, run: () => this.saveZip('all'), disabled: !s.queries.length && !s.modules.length },
      { heading: true, label: S.print },
      { label: S.printPreviewTitle, run: () => this.openPrint() },
      { heading: true, label: S.exportSettings },
      { check: this.settings.csvGuard, id: 'guard', label: S.csvGuardLabel, onToggle: (v) => {
        this.settings.csvGuard = v;
      } }
    ];
    menu(this.changesSplit, entries);
  }

  saveCode(item) {
    const s = this.session;
    if (item.type === 'query') {
      const f = queryFile(item.name, s.textOf(item));
      saveBytes(f.data, f.name, 'text/plain');
    } else {
      const m = s.module(item.name);
      const cp = s.wb.vba.project.codePage;
      const f = moduleFile(m, s.composeModule(item.name), cp);
      saveBytes(f.data, f.name, 'text/plain');
    }
  }

  async saveZip(kind) {
    const files = this.codeFiles(kind);
    const bytes = await zipFiles(files);
    const base = (this.session.wb.fileName || 'workbook').replace(/\.[^.]*$/, '');
    saveBytes(bytes, sanitizeFileName(`${base} ${kind === 'all' ? 'code' : kind}.zip`, '.zip'), 'application/zip');
  }
}

export function boot() {
  applyTheme(loadTheme());
  watchMarks();
  installTips();
  const root = document.getElementById('app');
  const app = new App(root);
  window.__quoin = app;
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => undefined);
  }
  return app;
}

export { fmt };
