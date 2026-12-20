// tuval. — ana uygulama: giriş, tuval ızgarası, niyet akışı, önizleme/onay, kalıcılık.

import { validateAction, validateWidget, GRID_COLS, MAX_H } from './schema.js';
import { askClaude, LlmError, MODELS, PREVIEW_ID } from './llm.js';
import { parseIntentLocally } from './localIntent.js';
import { renderWidgetBody, h } from './widgets.js';
import * as auth from './auth.js';
import { loadCanvas, saveCanvas, loadSettings, saveSettings, clearUserData } from './storage.js';

const $ = (sel) => document.querySelector(sel);
const ROW_H = 90;
const GAP = 14;
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const state = {
  user: null,
  settings: null,
  widgets: [],
  mounted: new Map(), // id -> { el, cleanup }
  pending: null, // { kind: 'create'|'update'|'delete', def?, pos?, targetId? }
  preview: null, // { el, cleanup }
  targetId: null,
  busy: false,
};

const canvas = $('#canvas');
const input = $('#intent-input');

// ---------------------------------------------------------------- yardımcılar

const uid = () => `w_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
const byId = (id) => state.widgets.find((w) => w.id === id);
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const effectiveMode = () => (state.settings.mode === 'claude' && state.settings.apiKey ? 'claude' : 'local');

const ICONS = {
  sparkle: 'M12 2l1.8 5.6L19.5 9l-5.7 1.6L12 16l-1.8-5.4L4.5 9l5.7-1.4L12 2zm7 12l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9L19 14z',
  minus: 'M5 11h14v2H5z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  trash: 'M9 3h6l1 2h4v2H4V5h4l1-2zM6 9h12l-1 12H7L6 9z',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  p.setAttribute('fill', 'currentColor');
  svg.append(p);
  return svg;
}

function toast(message, { type = 'info', action = null, timeout = 6000 } = {}) {
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, h('span', { text: message }));
  if (action) el.append(h('button', { class: 'toast-action', text: action.label, onclick: () => { el.remove(); action.fn(); } }));
  el.append(h('button', { class: 'toast-close', 'aria-label': 'Kapat', text: '×', onclick: () => el.remove() }));
  $('#toasts').append(el);
  if (timeout) setTimeout(() => el.remove(), timeout);
}

function showAssistant(text, kind = '') {
  const el = $('#assistant-msg');
  el.className = `assistant-msg ${kind}`;
  el.textContent = text;
  el.hidden = !text;
}

// ---------------------------------------------------------------- giriş

async function handleAuth(kind) {
  const err = $('#login-error');
  err.textContent = '';
  const u = $('#login-user').value;
  const p = $('#login-pass').value;
  const r = kind === 'login' ? await auth.login(u, p) : await auth.register(u, p);
  if (!r.ok) {
    err.textContent = r.error;
    return;
  }
  $('#login-pass').value = '';
  enterApp(r.username);
}

function enterApp(user) {
  state.user = user;
  state.settings = loadSettings(user);
  const { widgets, dropped } = loadCanvas(user);
  state.widgets = widgets;
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#user-name').textContent = user;
  for (const w of state.widgets) mountWidget(w);
  layoutAll();
  updateChrome();
  if (dropped) toast(`${dropped} kayıtlı kutu bozuk olduğu için yüklenmedi.`, { type: 'error' });
  input.focus();
}

function leaveApp() {
  clearPending();
  for (const id of [...state.mounted.keys()]) unmountWidget(id);
  state.widgets = [];
  state.user = null;
  setTarget(null);
  showAssistant('');
  auth.logout();
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  $('#login-user').focus();
}

// ---------------------------------------------------------------- ızgara

const colW = () => canvas.clientWidth / GRID_COLS;

function place(el, { x, y, w, h: hh }) {
  const cw = colW();
  el.style.left = `${x * cw + GAP / 2}px`;
  el.style.top = `${y * ROW_H + GAP / 2}px`;
  el.style.width = `${w * cw - GAP}px`;
  el.style.height = `${hh * ROW_H - GAP}px`;
}

function previewBox() {
  const p = state.pending;
  if (!p || p.kind === 'delete') return null;
  const base = p.kind === 'update' ? byId(p.targetId) : null;
  return {
    id: PREVIEW_ID,
    ...p.def,
    x: base ? clamp(base.x, 0, GRID_COLS - p.def.w) : p.pos.x,
    y: base ? base.y : p.pos.y,
    createdAt: base ? base.createdAt : Date.now(),
  };
}

function layoutAll() {
  for (const w of state.widgets) {
    const m = state.mounted.get(w.id);
    if (m) place(m.el, w);
  }
  const pb = previewBox();
  if (pb && state.preview) place(state.preview.el, pb);
  const items = pb ? [...state.widgets, pb] : state.widgets;
  const bottom = Math.max(0, ...items.map((i) => i.y + i.h));
  canvas.style.height = `${Math.max(window.innerHeight - 210, (bottom + 2) * ROW_H)}px`;
  canvas.style.setProperty('--col', `${colW()}px`);
  $('#empty-hint').hidden = items.length > 0;
  renderSuggestions();
}

function resolveCollisions(movedId) {
  const queue = [movedId];
  let guard = 0;
  while (queue.length && guard++ < 500) {
    const a = byId(queue.shift());
    if (!a) continue;
    for (const b of state.widgets) {
      if (b.id !== a.id && overlap(a, b)) {
        b.y = a.y + a.h;
        queue.push(b.id);
      }
    }
  }
}

function findFreeSpot(w, hh) {
  for (let y = 0; y < 500; y++) {
    for (let x = 0; x <= GRID_COLS - w; x++) {
      const box = { x, y, w, h: hh };
      if (!state.widgets.some((o) => overlap(box, o))) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}

function persist() {
  const data = state.widgets.map(({ id, type, title, x, y, w, h: hh, props, createdAt }) => ({ id, type, title, x, y, w, h: hh, props, createdAt }));
  if (!saveCanvas(state.user, data)) toast('Tuval kaydedilemedi (tarayıcı depolaması dolu ya da kapalı).', { type: 'error' });
}

// ---------------------------------------------------------------- kutular

function iconBtn(name, label, fn) {
  const b = h('button', { class: 'w-btn', type: 'button', title: label, 'aria-label': label, onclick: (e) => { e.stopPropagation(); fn(); } });
  b.append(icon(name));
  return b;
}

function createFrame(widget, { preview = false, badge = '' } = {}) {
  const el = h('article', { class: `widget type-${widget.type}${preview ? ' preview' : ''}`, 'data-id': widget.id, tabindex: preview ? null : 0 });
  const head = h('header', { class: 'w-head' }, h('h3', { class: 'w-title', text: widget.title }));
  if (preview) {
    head.append(h('span', { class: 'w-badge', text: badge }));
  } else {
    head.append(h('div', { class: 'w-actions' },
      iconBtn('sparkle', 'İyileştir', () => setTarget(widget.id)),
      iconBtn('minus', 'Küçült', () => resizeBy(widget.id, -1, -1)),
      iconBtn('plus', 'Büyüt', () => resizeBy(widget.id, 1, 1)),
      iconBtn('trash', 'Sil', () => requestDelete(widget.id))));
  }
  const body = h('div', { class: 'w-body' });
  el.append(head, body);
  if (!preview) {
    const handle = h('div', { class: 'w-resize', title: 'Boyutlandır', 'aria-hidden': 'true' });
    el.append(handle);
    attachDrag(head, el, widget.id);
    attachResize(handle, el, widget.id);
    el.addEventListener('keydown', (e) => onWidgetKey(e, widget.id));
  }
  return { el, body };
}

function mountWidget(w) {
  const { el, body } = createFrame(w);
  const cleanup = renderWidgetBody(body, w, {
    update: (props) => {
      const cur = byId(w.id);
      if (!cur) return;
      const r = validateWidget({ ...cur, props });
      if (!r.ok) return;
      cur.props = r.value.props;
      persist();
    },
  });
  canvas.append(el);
  state.mounted.set(w.id, { el, cleanup });
  place(el, w);
  return el;
}

function unmountWidget(id) {
  const m = state.mounted.get(id);
  if (!m) return;
  m.cleanup();
  m.el.remove();
  state.mounted.delete(id);
}

function remountWidget(id) {
  unmountWidget(id);
  const w = byId(id);
  if (w) mountWidget(w);
}

function resizeBy(id, dw, dh) {
  const w = byId(id);
  if (!w) return;
  w.w = clamp(w.w + dw, 1, GRID_COLS - w.x);
  w.h = clamp(w.h + dh, 1, MAX_H);
  resolveCollisions(id);
  persist();
  layoutAll();
}

function moveBy(id, dx, dy) {
  const w = byId(id);
  if (!w) return;
  w.x = clamp(w.x + dx, 0, GRID_COLS - w.w);
  w.y = Math.max(0, w.y + dy);
  resolveCollisions(id);
  persist();
  layoutAll();
}

function onWidgetKey(e, id) {
  if (e.target !== e.currentTarget) return; // kutu içindeki input'ları bozma
  const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (map[e.key]) {
    e.preventDefault();
    const [dx, dy] = map[e.key];
    if (e.shiftKey) resizeBy(id, dx, dy);
    else moveBy(id, dx, dy);
  } else if (e.key === 'Delete') {
    requestDelete(id);
  }
}

function ghostFor(w) {
  const g = h('div', { class: 'drop-ghost' });
  canvas.append(g);
  place(g, w);
  g.dataset.x = w.x; g.dataset.y = w.y; g.dataset.w = w.w; g.dataset.h = w.h;
  return g;
}

function attachDrag(handle, el, id) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const w = byId(id);
    if (!w) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const offX = e.clientX - rect.left;
    const offY = e.clientY - rect.top;
    const ghost = ghostFor(w);
    el.classList.add('dragging');
    const move = (ev) => {
      const c = canvas.getBoundingClientRect();
      const left = ev.clientX - c.left - offX;
      const top = ev.clientY - c.top - offY;
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      const nx = clamp(Math.round(left / colW()), 0, GRID_COLS - w.w);
      const ny = Math.max(0, Math.round(top / ROW_H));
      ghost.dataset.x = nx; ghost.dataset.y = ny;
      place(ghost, { ...w, x: nx, y: ny });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      w.x = +ghost.dataset.x;
      w.y = +ghost.dataset.y;
      ghost.remove();
      el.classList.remove('dragging');
      resolveCollisions(id);
      persist();
      layoutAll();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
    handle.addEventListener('pointercancel', up, { once: true });
  });
}

function attachResize(handle, el, id) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const w = byId(id);
    if (!w) return;
    e.preventDefault();
    e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startY = e.clientY;
    const startW = el.offsetWidth, startH = el.offsetHeight;
    const ghost = ghostFor(w);
    el.classList.add('resizing');
    const move = (ev) => {
      const pw = Math.max(80, startW + ev.clientX - startX);
      const ph = Math.max(60, startH + ev.clientY - startY);
      el.style.width = `${pw}px`;
      el.style.height = `${ph}px`;
      const nw = clamp(Math.round((pw + GAP) / colW()), 1, GRID_COLS - w.x);
      const nh = clamp(Math.round((ph + GAP) / ROW_H), 1, MAX_H);
      ghost.dataset.w = nw; ghost.dataset.h = nh;
      place(ghost, { ...w, w: nw, h: nh });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      w.w = +ghost.dataset.w;
      w.h = +ghost.dataset.h;
      ghost.remove();
      el.classList.remove('resizing');
      resolveCollisions(id);
      persist();
      layoutAll();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
    handle.addEventListener('pointercancel', up, { once: true });
  });
}

// ---------------------------------------------------------------- hedef seçimi

function setTarget(id) {
  state.targetId = id;
  const chip = $('#target-chip');
  for (const { el } of state.mounted.values()) el.classList.remove('targeted');
  const w = id ? byId(id) : null;
  if (w) {
    state.mounted.get(id)?.el.classList.add('targeted');
    chip.textContent = `✦ ${w.title}  ×`;
    chip.hidden = false;
    input.placeholder = `"${w.title}" için ne değişsin? Örn: ilerleme çubuğu ekle`;
    input.focus();
  } else {
    chip.hidden = true;
    input.placeholder = 'Ne görmek istersin? Örn: Final sınavıma geri sayım koy';
  }
}

// ---------------------------------------------------------------- önizleme ve onay

function setPending(p, message) {
  clearPending();
  state.pending = p;
  renderPreview();
  const bar = $('#confirm-bar');
  const t = p.kind === 'delete' ? byId(p.targetId)?.title : p.def.title;
  $('#confirm-text').textContent =
    p.kind === 'create' ? `"${t}" — Saklayayım mı?` : p.kind === 'update' ? `"${t}" bu haliyle güncellensin mi?` : `"${t}" silinsin mi?`;
  $('#confirm-yes').textContent = p.kind === 'delete' ? 'Evet, sil' : 'Evet';
  bar.hidden = false;
  bar.classList.toggle('danger', p.kind === 'delete');
  showAssistant(message || '');
  layoutAll();
  const el = state.preview?.el || state.mounted.get(p.targetId)?.el;
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}

function renderPreview() {
  if (state.preview) {
    state.preview.cleanup();
    state.preview.el.remove();
    state.preview = null;
  }
  for (const { el } of state.mounted.values()) el.classList.remove('replaced', 'pending-delete');
  const p = state.pending;
  if (!p) return;
  if (p.kind === 'delete') {
    state.mounted.get(p.targetId)?.el.classList.add('pending-delete');
    return;
  }
  const box = previewBox();
  const { el, body } = createFrame(box, { preview: true, badge: p.kind === 'update' ? 'Yeni hali' : 'Önizleme' });
  const cleanup = renderWidgetBody(body, box, { readonly: true });
  canvas.append(el);
  place(el, box);
  if (p.kind === 'update') state.mounted.get(p.targetId)?.el.classList.add('replaced');
  state.preview = { el, cleanup };
}

function clearPending() {
  state.pending = null;
  renderPreview();
  $('#confirm-bar').hidden = true;
}

function confirmPending(yes) {
  const p = state.pending;
  if (!p) return;
  clearPending();
  if (!yes) {
    showAssistant(p.kind === 'delete' ? 'Tamam, silmedim.' : 'Tamam, vazgeçtim; önizlemeyi kaldırdım.');
    layoutAll();
    return;
  }
  if (p.kind === 'create') {
    const w = { id: uid(), ...p.def, x: p.pos.x, y: p.pos.y, createdAt: Date.now() };
    state.widgets.push(w);
    mountWidget(w).classList.add('just-pinned');
    resolveCollisions(w.id);
    showAssistant(`"${w.title}" tuvale sabitlendi. Sürükleyerek taşıyabilir, köşesinden boyutlandırabilirsin.`);
  } else if (p.kind === 'update') {
    const w = byId(p.targetId);
    if (w) {
      Object.assign(w, p.def);
      w.x = clamp(w.x, 0, GRID_COLS - w.w);
      remountWidget(w.id);
      state.mounted.get(w.id)?.el.classList.add('just-pinned');
      resolveCollisions(w.id);
      showAssistant(`"${w.title}" güncellendi.`);
    }
    setTarget(null);
  } else if (p.kind === 'delete') {
    const w = byId(p.targetId);
    unmountWidget(p.targetId);
    state.widgets = state.widgets.filter((x) => x.id !== p.targetId);
    if (state.targetId === p.targetId) setTarget(null);
    showAssistant(w ? `"${w.title}" silindi.` : '');
  }
  persist();
  layoutAll();
  input.focus();
}

function requestDelete(id) {
  const w = byId(id);
  if (w) setPending({ kind: 'delete', targetId: id }, '');
}

// ---------------------------------------------------------------- niyet akışı

function setBusy(b) {
  state.busy = b;
  $('#send-btn').disabled = b;
  $('#send-btn').textContent = b ? '…' : 'Gönder';
  document.body.classList.toggle('busy', b);
}

const EDIT_VERB = /(büyüt|buyut|küçült|kucult|ilerleme|değiştir|degistir|güncelle|guncelle|renk|mavi|yeşil|pembe|sarı|gri|saniye|daha)/i;

async function submitIntent(text, { forceLocal = false } = {}) {
  text = String(text || '').trim();
  if (!text || state.busy) return;

  const context = [...state.widgets];
  const ids = state.widgets.map((w) => w.id);
  const pb = previewBox();
  if (pb) { context.push(pb); ids.push(PREVIEW_ID); }
  // Kayıtlı kutuların silinme önizlemesi de "hedef" sayılır
  const targetId = state.targetId || (pb ? PREVIEW_ID : null);
  const mode = forceLocal ? 'local' : effectiveMode();

  setBusy(true);
  showAssistant(mode === 'claude' ? 'Claude düşünüyor…' : 'Düşünüyorum…', 'thinking');
  let raw;
  try {
    if (mode === 'claude') {
      const r = await askClaude({
        apiKey: state.settings.apiKey, model: state.settings.model, intent: text,
        widgets: context, now: new Date(), timeZone: TIME_ZONE, targetId,
      });
      raw = r.input;
      if (r.usage) console.info('[tuval] token kullanımı', r.usage);
    } else {
      const localTarget = state.targetId || (pb && EDIT_VERB.test(text) ? PREVIEW_ID : null);
      raw = parseIntentLocally(text, context, new Date(), localTarget);
    }
  } catch (e) {
    console.warn('[tuval] istek başarısız', e);
    setBusy(false);
    showAssistant('');
    const msg = e instanceof LlmError ? e.message : 'Beklenmeyen bir hata oluştu; tuvalin güvende.';
    toast(msg, { type: 'error', timeout: 10000, action: mode === 'claude' ? { label: 'Yerel modla dene', fn: () => submitIntent(text, { forceLocal: true }) } : null });
    return;
  }
  setBusy(false);

  const v = validateAction(raw, ids);
  if (!v.ok) {
    console.warn('[tuval] şemaya uymayan çıktı reddedildi', raw, v.errors);
    showAssistant('');
    toast(`Önerilen kutu kurallara uymadı (${v.errors[0]}). İsteği biraz farklı söylemeyi dene.`, { type: 'error', timeout: 10000 });
    return;
  }
  input.value = '';
  applyAction(v.value);
}

function applyAction(a) {
  switch (a.action) {
    case 'none':
      showAssistant(a.message || 'Bunu bir kutuya çeviremedim. Farklı söylemeyi dener misin?');
      break;
    case 'create':
      setPending({ kind: 'create', def: a.widget, pos: findFreeSpot(a.widget.w, a.widget.h) }, a.message);
      break;
    case 'update':
      if (a.targetId === PREVIEW_ID) {
        const p = state.pending;
        const pos = p.kind === 'create' ? findFreeSpot(a.widget.w, a.widget.h) : undefined;
        setPending({ ...p, def: a.widget, ...(pos ? { pos } : {}) }, a.message);
      } else {
        setPending({ kind: 'update', targetId: a.targetId, def: a.widget }, a.message);
      }
      break;
    case 'delete':
      if (a.targetId === PREVIEW_ID) confirmPending(false);
      else setPending({ kind: 'delete', targetId: a.targetId }, a.message);
      break;
  }
}

// ---------------------------------------------------------------- kenar çubukları

const SUGGESTIONS = [
  'Final sınavıma 15 Ocak saat 9\'da geri sayım koy',
  'Bugünkü yapılacaklarım: rapor yaz, spor, market',
  'İstanbul hava durumu',
  'Tokyo saati',
];

function renderSuggestions() {
  const box = $('#suggestions');
  const show = state.widgets.length === 0 && !state.pending;
  box.replaceChildren(...(show ? SUGGESTIONS.map((s) => h('button', { type: 'button', class: 'chip', text: s, onclick: () => submitIntent(s) })) : []));
}

function updateChrome() {
  const pill = $('#mode-pill');
  if (effectiveMode() === 'claude') {
    pill.textContent = `● Claude · ${state.settings.model.replace('claude-', '')}`;
    pill.className = 'mode-pill on';
  } else {
    pill.textContent = state.settings.mode === 'claude' ? '○ Yerel mod · Claude anahtarı ekle' : '○ Yerel mod';
    pill.className = 'mode-pill';
  }
}

function openSettings() {
  const s = state.settings;
  const form = $('#settings-form');
  form.mode.value = s.mode;
  $('#api-key').value = s.apiKey;
  const sel = $('#model-select');
  sel.replaceChildren(...[...new Set([...MODELS, s.model])].map((m) => h('option', { value: m, text: m, selected: m === s.model })));
  $('#settings-dialog').showModal();
}

function setupVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  const btn = $('#mic-btn');
  btn.hidden = false;
  let rec = null;
  btn.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'tr-TR';
    rec.interimResults = true;
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      input.value = r[0].transcript;
      if (r.isFinal) submitIntent(input.value);
    };
    rec.onerror = (e) => { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi.' : 'Ses anlaşılamadı, tekrar dene.', { type: 'error' }); };
    rec.onend = () => { rec = null; btn.classList.remove('listening'); };
    btn.classList.add('listening');
    try { rec.start(); } catch { rec = null; btn.classList.remove('listening'); }
  });
}

// ---------------------------------------------------------------- olaylar

$('#login-form').addEventListener('submit', (e) => { e.preventDefault(); handleAuth('login'); });
$('#register-btn').addEventListener('click', () => handleAuth('register'));
$('#logout-btn').addEventListener('click', leaveApp);
$('#settings-btn').addEventListener('click', openSettings);
$('#mode-pill').addEventListener('click', openSettings);
$('#target-chip').addEventListener('click', () => setTarget(null));
$('#confirm-yes').addEventListener('click', () => confirmPending(true));
$('#confirm-no').addEventListener('click', () => confirmPending(false));

$('#intent-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!input.value.trim() && state.pending) confirmPending(true);
  else submitIntent(input.value);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.pending && !$('#settings-dialog').open) confirmPending(false);
  else if (e.key === 'Escape' && state.targetId) setTarget(null);
});

$('#settings-dialog').addEventListener('close', () => {
  if ($('#settings-dialog').returnValue !== 'save') return;
  const form = $('#settings-form');
  state.settings = { mode: form.mode.value === 'local' ? 'local' : 'claude', apiKey: $('#api-key').value.trim(), model: $('#model-select').value };
  saveSettings(state.user, state.settings);
  updateChrome();
  toast(effectiveMode() === 'claude' ? 'Claude modu açık.' : 'Yerel mod açık.');
});

$('#clear-canvas').addEventListener('click', () => {
  if (!window.confirm('Tuvaldeki bütün kutular silinsin mi? Bu geri alınamaz.')) return;
  clearPending();
  for (const id of [...state.mounted.keys()]) unmountWidget(id);
  state.widgets = [];
  clearUserData(state.user);
  setTarget(null);
  layoutAll();
  $('#settings-dialog').close();
});

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(layoutAll, 80); });

// Z9: beklenmeyen hiçbir hata sayfayı düşürmez
window.addEventListener('error', (e) => { console.error(e.error || e.message); toast('Beklenmeyen bir hata oldu; sayfa çalışmaya devam ediyor.', { type: 'error' }); });
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('Beklenmeyen bir hata oldu; sayfa çalışmaya devam ediyor.', { type: 'error' }); });

// ---------------------------------------------------------------- başlat

setupVoice();
const existing = auth.currentUser();
if (existing) enterApp(existing);
else $('#login-user').focus();
