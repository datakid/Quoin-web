import { h, clear } from './dom.js';
import { highlightLines, matchBracket, splitLinesWithOffsets } from './highlight.js';
import { S } from './strings.js';

const OVERSCAN = 30;

function lineIndex(offsets, at) {
  let lo = 0;
  let hi = offsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid].end < at) lo = mid + 1;
    else hi = mid;
  }
  return lo < offsets.length && offsets[lo].start <= at ? lo : -1;
}

function columns(prefix) {
  let col = 0;
  for (let i = 0; i < prefix.length; i++) col += prefix[i] === '\t' ? 4 - col % 4 : 1;
  return col;
}

function compose(text, pieces, decos) {
  const marks = new Set([0, text.length]);
  for (const p of [...pieces, ...decos]) {
    marks.add(Math.max(0, Math.min(p.start, text.length)));
    marks.add(Math.max(0, Math.min(p.end, text.length)));
  }
  const cuts = [...marks].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    if (a === b) continue;
    const classes = [];
    for (const p of pieces) if (p.start <= a && p.end >= b) classes.push(p.cls);
    for (const d of decos) if (d.start <= a && d.end >= b) classes.push(d.cls);
    out.push({ text: text.slice(a, b), cls: classes.join(' ') });
  }
  return out;
}

export class Editor {
  constructor(host, { language = 'm', label = '', readOnly = false, onChange = null, forceFallbackUndo = false, onGutterLine = null } = {}) {
    this.language = language;
    this.onChange = onChange;
    this.onGutterLine = onGutterLine;
    this.error = null;
    this.markers = new Set();
    this.stepBand = null;
    this.findState = { open: false, query: '', matchCase: false, matches: [], current: -1 };
    this.fallback = forceFallbackUndo || typeof document.execCommand !== 'function';
    this.forceFallback = forceFallbackUndo;
    this.history = [];
    this.future = [];
    this.lines = [];
    this.offsets = [];
    this.bracket = null;
    this.gutterInner = h('div');
    this.gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' }, this.gutterInner);
    this.code = h('code');
    this.pre = h('pre', { 'aria-hidden': 'true' }, this.code);
    this.textarea = h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', 'aria-label': label, 'aria-multiline': 'true' });
    this.textarea.readOnly = readOnly;
    this.tooltip = null;
    this.findbar = this.buildFindbar();
    this.area = h('div', { class: 'code-area' }, this.pre, this.textarea, this.findbar);
    this.root = h('div', { class: 'editor-wrap' }, this.gutter, this.area);
    host.append(this.root);
    this.errorDesc = h('div', { class: 'sr-only', id: `err-${Math.random().toString(36).slice(2)}` });
    this.root.append(this.errorDesc);
    this.bind();
    this.measure();
  }

  buildFindbar() {
    this.findInput = h('input', { type: 'text', 'aria-label': S.find, autocomplete: 'off' });
    this.findCount = h('span', { class: 'item-meta' });
    this.findLive = h('span', { class: 'sr-only', 'aria-live': 'polite' });
    this.announceTimer = null;
    this.matchCaseBox = h('input', { type: 'checkbox', id: `mc-${Math.random().toString(36).slice(2)}` });
    const bar = h(
      'div',
      { class: 'findbar', hidden: true, role: 'search' },
      this.findInput,
      h('button', { class: 'btn', type: 'button', 'aria-label': S.findPrev, onclick: () => this.stepFind(-1) }, '↑'),
      h('button', { class: 'btn', type: 'button', 'aria-label': S.findNext, onclick: () => this.stepFind(1) }, '↓'),
      h('label', { class: 'check', for: this.matchCaseBox.id }, this.matchCaseBox, S.matchCase),
      this.findCount,
      this.findLive
    );
    this.findInput.addEventListener('input', () => {
      this.findState.query = this.findInput.value;
      this.recomputeFind(true);
    });
    this.matchCaseBox.addEventListener('change', () => {
      this.findState.matchCase = this.matchCaseBox.checked;
      this.recomputeFind(true);
    });
    this.findInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.stepFind(ev.shiftKey ? -1 : 1);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeFind();
      }
    });
    return bar;
  }

  measure() {
    const cs = getComputedStyle(this.textarea);
    const lh = parseFloat(cs.lineHeight);
    this.lineHeight = Number.isFinite(lh) && lh > 0 ? lh : 22;
    this.padTop = parseFloat(cs.paddingTop) || 12;
    this.padLeft = parseFloat(cs.paddingLeft) || 16;
    const probe = h('span', null, 'M'.repeat(10));
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'pre';
    probe.style.fontFamily = cs.fontFamily;
    probe.style.fontSize = cs.fontSize;
    this.area.append(probe);
    this.charWidth = probe.getBoundingClientRect().width / 10 || 8;
    probe.remove();
  }

  bind() {
    const ta = this.textarea;
    this.gutter.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-line]');
      if (el && this.onGutterLine) this.onGutterLine(Number(el.dataset.line));
    });
    ta.addEventListener('input', () => {
      if (this.fallback) this.pushHistory();
      this.afterEdit();
    });
    ta.addEventListener('scroll', () => {
      this.hideTooltip();
      this.paint();
    });
    ta.addEventListener('selectionchange', () => this.markCaret());
    ta.addEventListener('focus', () => this.markCaret());
    ta.addEventListener('blur', () => this.hideTooltip());
    ta.addEventListener('keydown', (ev) => this.onKey(ev));
    ta.addEventListener('keyup', () => this.updateBracket());
    ta.addEventListener('click', () => this.updateBracket());
    ta.addEventListener('mousemove', (ev) => this.onHover(ev));
    ta.addEventListener('mouseleave', () => this.hideTooltip());
    new ResizeObserver(() => {
      this.measure();
      this.paint();
    }).observe(this.area);
  }

  pushHistory() {
    const ta = this.textarea;
    const last = this.history[this.history.length - 1];
    const snap = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
    if (!last || last.value !== snap.value) this.history.push(snap);
    if (this.history.length > 500) this.history.shift();
    this.future = [];
  }

  restore(snap) {
    this.textarea.value = snap.value;
    this.textarea.setSelectionRange(snap.start, snap.end);
    this.afterEdit();
  }

  undoFallback() {
    if (this.history.length < 2) return;
    this.future.push(this.history.pop());
    this.restore(this.history[this.history.length - 1]);
  }

  redoFallback() {
    if (!this.future.length) return;
    const snap = this.future.pop();
    this.history.push(snap);
    this.restore(snap);
  }

  insertText(text) {
    const ta = this.textarea;
    if (!this.fallback && document.execCommand('insertText', false, text)) return;
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
    this.pushHistory();
    this.afterEdit();
  }

  replaceRange(start, end, text, selStart, selEnd) {
    const ta = this.textarea;
    ta.setSelectionRange(start, end);
    if (this.fallback || !document.execCommand('insertText', false, text)) {
      ta.setRangeText(text, start, end, 'end');
      if (this.fallback) this.pushHistory();
      this.afterEdit();
    }
    ta.setSelectionRange(selStart, selEnd);
  }

  onKey(ev) {
    const ta = this.textarea;
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && !ev.shiftKey && ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      this.openFind();
      return;
    }
    if (ev.key === 'F3') {
      ev.preventDefault();
      if (!this.findState.open) this.openFind();
      else this.stepFind(ev.shiftKey ? -1 : 1);
      return;
    }
    if (this.fallback && mod && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.redoFallback();
      else this.undoFallback();
      return;
    }
    if (this.fallback && mod && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      this.redoFallback();
      return;
    }
    if (ta.readOnly) return;
    if (ev.key === 'Tab' && !mod && !ev.altKey) {
      ev.preventDefault();
      this.indent(ev.shiftKey);
    } else if (ev.key === 'Enter' && !mod && !ev.shiftKey) {
      ev.preventDefault();
      const before = ta.value.slice(0, ta.selectionStart);
      const lineStart = before.lastIndexOf('\n') + 1;
      const indent = /^[ \t]*/.exec(before.slice(lineStart))[0];
      this.insertText(`\n${indent}`);
    }
  }

  indent(outdent) {
    const ta = this.textarea;
    const { value, selectionStart: s, selectionEnd: e } = ta;
    const multi = value.slice(s, e).includes('\n');
    if (!multi && !outdent) {
      this.insertText('    ');
      return;
    }
    const lineStart = value.lastIndexOf('\n', s - 1) + 1;
    let lineEnd = value.indexOf('\n', e);
    if (lineEnd < 0) lineEnd = value.length;
    const block = value.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    let firstDelta = 0;
    let total = 0;
    const next = lines.map((line, i) => {
      if (!outdent) {
        total += 4;
        if (i === 0) firstDelta = 4;
        return `    ${line}`;
      }
      const m = /^( {1,4}|\t)/.exec(line);
      const cut = m ? m[0].length : 0;
      total -= cut;
      if (i === 0) firstDelta = -cut;
      return line.slice(cut);
    });
    this.replaceRange(lineStart, lineEnd, next.join('\n'), Math.max(lineStart, s + firstDelta), e + total);
  }

  replaceDiff(next, caret = null) {
    const cur = this.textarea.value;
    const max = Math.min(cur.length, next.length);
    let a = 0;
    while (a < max && cur[a] === next[a]) a++;
    let b = 0;
    while (b < max - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
    if (a === cur.length && a === next.length) return;
    const at = caret === null ? next.length - b : caret;
    this.textarea.focus({ preventScroll: true });
    this.replaceRange(a, cur.length - b, next.slice(a, next.length - b), at, at);
  }

  getSelectionText() {
    return this.textarea.value.slice(this.textarea.selectionStart, this.textarea.selectionEnd);
  }

  caretOffset() {
    return this.textarea.selectionStart;
  }

  caretRect() {
    const ta = this.textarea;
    const at = ta.selectionStart;
    const li = Math.max(0, lineIndex(this.offsets, at));
    const line = this.offsets[li] || { start: 0, end: 0 };
    const prefix = ta.value.slice(line.start, at);
    const cols = columns(prefix);
    const rect = ta.getBoundingClientRect();
    return {
      left: rect.left + this.padLeft + cols * this.charWidth - ta.scrollLeft,
      top: rect.top + this.padTop + li * this.lineHeight - ta.scrollTop,
      height: this.lineHeight
    };
  }

  setText(text) {
    this.textarea.value = text;
    this.history = [{ value: text, start: 0, end: 0 }];
    this.future = [];
    this.textarea.scrollTop = 0;
    this.textarea.scrollLeft = 0;
    this.afterEdit(false);
  }

  getText() {
    return this.textarea.value;
  }

  setLabel(label) {
    this.textarea.setAttribute('aria-label', label);
  }

  setLanguage(language) {
    this.language = language;
    this.afterEdit(false);
  }

  setReadOnly(flag) {
    this.textarea.readOnly = flag;
  }

  focus() {
    this.textarea.focus();
  }

  setStepBand(fromLine, toLine) {
    const next = fromLine === null ? null : [fromLine, toLine];
    const same = !next && !this.stepBand || next && this.stepBand && next[0] === this.stepBand[0] && next[1] === this.stepBand[1];
    if (same) return;
    this.stepBand = next;
    this.paint();
  }

  setMarkers(lines) {
    const next = new Set(lines);
    if (next.size === this.markers.size && [...next].every((l) => this.markers.has(l))) return;
    this.markers = next;
    this.paint();
  }

  setError(err) {
    this.hideTooltip();
    this.error = err;
    this.errorDesc.textContent = err ? S.lineCol(err.message, err.line, err.col) : '';
    if (err) this.textarea.setAttribute('aria-describedby', this.errorDesc.id);
    else this.textarea.removeAttribute('aria-describedby');
    this.paint();
  }

  afterEdit(notify = true) {
    const text = this.textarea.value;
    this.offsets = splitLinesWithOffsets(text);
    this.lines = highlightLines(text, this.language);
    this.hideTooltip();
    if (this.findState.open) this.recomputeFind(false, false);
    this.updateBracket(false);
    this.paint();
    if (notify && this.onChange) this.onChange(text);
  }

  markCaret() {
    const ta = this.textarea;
    const at = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd;
    const i = lineIndex(this.offsets, at);
    const row = i < 0 ? null : this.gutterInner.children[i - this.firstLine];
    if (this.caretRow === row) return;
    const line = i < 0 ? null : this.code.children[i - this.firstLine];
    this.caretRow?.classList.remove('is-caret');
    this.caretLine?.classList.remove('is-caret');
    row?.classList.add('is-caret');
    line?.classList.add('is-caret');
    this.caretRow = row;
    this.caretLine = line;
  }

  updateBracket(repaint = true) {
    const ta = this.textarea;
    const next = ta.selectionStart === ta.selectionEnd ? matchBracket(ta.value, ta.selectionStart, this.language) : null;
    const same = (this.bracket || []).join() === (next || []).join();
    this.bracket = next;
    if (repaint && !same) this.paint();
    else if (repaint) this.markCaret();
  }

  decorationsFor(li) {
    const { start, end } = this.offsets[li];
    const decos = [];
    const push = (a, b, cls) => {
      const s = Math.max(a, start);
      const e = Math.min(b, end);
      if (e > s) decos.push({ start: s - start, end: e - start, cls });
      else if (a === b && a >= start && a <= end && cls === 'tok-err') decos.push({ start: Math.max(0, a - start - 1), end: a - start, cls });
    };
    if (this.error) {
      const eStart = this.error.start;
      const eEnd = Math.max(this.error.end, eStart + 1);
      push(eStart, eEnd, 'tok-err');
    }
    if (this.bracket) for (const b of this.bracket) push(b, b + 1, 'tok-match');
    const { matches, query, current } = this.findState;
    let lo = 0;
    let hi = matches.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (matches[mid] + query.length <= start) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < matches.length && matches[i] < end; i++) {
      push(matches[i], matches[i] + query.length, i === current ? 'tok-find-current' : 'tok-find');
    }
    return decos;
  }

  paint() {
    const ta = this.textarea;
    const total = this.offsets.length;
    const top = ta.scrollTop;
    const first = Math.max(0, Math.floor(top / this.lineHeight) - OVERSCAN);
    const last = Math.min(total - 1, Math.ceil((top + ta.clientHeight) / this.lineHeight) + OVERSCAN);
    clear(this.code);
    const text = ta.value;
    for (let li = first; li <= last; li++) {
      const { start, end } = this.offsets[li];
      const segs = compose(text.slice(start, end), this.lines[li] || [], this.decorationsFor(li));
      const row = h('span', { class: 'ln' });
      row.style.display = 'block';
      row.style.minHeight = `${this.lineHeight}px`;
      for (const s of segs) row.append(s.cls ? h('span', { class: s.cls }, s.text) : document.createTextNode(s.text));
      this.code.append(row);
    }
    this.code.style.display = 'block';
    this.code.style.transform = `translate(${this.padLeft - ta.scrollLeft}px, ${this.padTop + first * this.lineHeight - top}px)`;
    this.pre.style.padding = '0';
    clear(this.gutterInner);
    const nums = [];
    const errLine = this.error ? this.error.line - 1 : -1;
    for (let li = first; li <= last; li++) {
      const line = li + 1;
      const band = this.stepBand && line >= this.stepBand[0] && line <= this.stepBand[1];
      const cls = li === errLine ? 'gutter-err' : this.markers.has(line) ? 'gutter-mark' : band ? `gutter-step${line === this.stepBand[0] ? ' gutter-step-start' : ''}` : null;
      nums.push(h('div', cls ? { class: cls, 'data-line': String(line) } : { 'data-line': String(line) }, cls === 'gutter-err' || cls === 'gutter-mark' ? `● ${line}` : String(line)));
    }
    for (const n of nums) {
      n.style.height = `${this.lineHeight}px`;
      this.gutterInner.append(n);
    }
    this.firstLine = first;
    this.markCaret();
    this.gutterInner.style.transform = `translateY(${first * this.lineHeight - top}px)`;
    this.gutter.style.setProperty('--digits', String(Math.max(2, String(total).length)));
  }

  positionAt(ev) {
    const rect = this.textarea.getBoundingClientRect();
    const y = ev.clientY - rect.top + this.textarea.scrollTop - this.padTop;
    const x = ev.clientX - rect.left + this.textarea.scrollLeft - this.padLeft;
    const line = this.offsets[Math.floor(y / this.lineHeight)];
    if (!line || x < 0) return -1;
    const target = Math.floor(x / this.charWidth);
    const text = this.textarea.value;
    let col = 0;
    for (let i = line.start; i < line.end; i++) {
      col += text[i] === '\t' ? 4 - col % 4 : 1;
      if (col > target) return i;
    }
    return target === col ? line.end : -1;
  }

  onHover(ev) {
    if (!this.error) {
      this.hideTooltip();
      return;
    }
    const pos = this.positionAt(ev);
    const e = this.error;
    if (pos >= e.start && pos <= Math.max(e.end, e.start + 1)) this.showTooltip(ev, S.lineCol(e.message, e.line, e.col));
    else this.hideTooltip();
  }

  showTooltip(ev, text) {
    if (!this.tooltip) {
      this.tooltip = h('div', { class: 'tooltip editor-diagnostic', role: 'tooltip' });
      document.body.append(this.tooltip);
    }
    const tip = this.tooltip;
    if (tip.textContent === text) return;
    tip.textContent = text;
    const left = Math.min(ev.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
    const below = ev.clientY + 16;
    const top = below + tip.offsetHeight + 8 <= window.innerHeight ? below : ev.clientY - tip.offsetHeight - 12;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }

  hideTooltip() {
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = null;
    }
  }

  openFind() {
    this.findState.open = true;
    this.findbar.hidden = false;
    const sel = this.textarea.value.slice(this.textarea.selectionStart, this.textarea.selectionEnd);
    if (sel && !sel.includes('\n')) {
      this.findInput.value = sel;
      this.findState.query = sel;
    }
    this.recomputeFind(true);
    this.findInput.focus();
    this.findInput.select();
  }

  announceFind(text) {
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      if (this.findLive.textContent !== text) this.findLive.textContent = text;
    }, 300);
  }

  closeFind() {
    clearTimeout(this.announceTimer);
    this.findLive.textContent = '';
    this.findState.open = false;
    this.findbar.hidden = true;
    this.findState.matches = [];
    this.findState.current = -1;
    this.paint();
    this.textarea.focus();
  }

  recomputeFind(jump, repaint = true) {
    const { query, matchCase } = this.findState;
    const matches = [];
    if (query) {
      const hay = matchCase ? this.textarea.value : this.textarea.value.toLowerCase();
      const needle = matchCase ? query : query.toLowerCase();
      let at = hay.indexOf(needle);
      while (at >= 0 && matches.length < 5000) {
        matches.push(at);
        at = hay.indexOf(needle, at + Math.max(1, needle.length));
      }
    }
    this.findState.matches = matches;
    this.findState.current = matches.length ? Math.min(Math.max(this.findState.current, 0), matches.length - 1) : -1;
    this.findCount.textContent = query ? (matches.length ? S.matchCount(this.findState.current + 1, matches.length) : S.noMatches) : '';
    this.announceFind(this.findCount.textContent);
    if (jump && matches.length) this.revealMatch();
    if (repaint) this.paint();
  }

  stepFind(dir) {
    const n = this.findState.matches.length;
    if (!n) return;
    this.findState.current = (this.findState.current + dir + n) % n;
    this.findCount.textContent = S.matchCount(this.findState.current + 1, n);
    this.announceFind(this.findCount.textContent);
    this.revealMatch();
    this.paint();
  }

  revealMatch() {
    const at = this.findState.matches[this.findState.current];
    if (at === undefined) return;
    const ta = this.textarea;
    const li = lineIndex(this.offsets, at);
    if (li < 0) return;
    const y = li * this.lineHeight;
    if (y < ta.scrollTop || y > ta.scrollTop + ta.clientHeight - this.lineHeight * 2) ta.scrollTop = Math.max(0, y - ta.clientHeight / 2);
    const col = columns(ta.value.slice(this.offsets[li].start, at));
    const x = col * this.charWidth;
    if (x < ta.scrollLeft || x > ta.scrollLeft + ta.clientWidth - 40) ta.scrollLeft = Math.max(0, x - ta.clientWidth / 2);
  }

  goto(line, col) {
    const li = Math.max(0, Math.min(this.offsets.length - 1, line - 1));
    const pos = Math.min(this.offsets[li].start + Math.max(0, col - 1), this.offsets[li].end);
    this.textarea.focus();
    this.textarea.setSelectionRange(pos, pos);
    this.textarea.scrollTop = Math.max(0, li * this.lineHeight - this.textarea.clientHeight / 2);
  }
}
