// Kutu (widget) şeması ve doğrulayıcı.
// LLM'den gelen her çıktı buradan geçer; şemaya uymayan çıktı reddedilir (Z9).
// Bağımlılık yok: hem tarayıcıda hem Node testlerinde aynı dosya kullanılır.

export const WIDGET_TYPES = ['note', 'todo', 'countdown', 'link', 'clock', 'weather', 'chart'];
export const ACTIONS = ['create', 'update', 'delete', 'none'];
export const GRID_COLS = 12;
export const MAX_H = 8;
export const NOTE_COLORS = ['yellow', 'blue', 'green', 'pink', 'gray'];

export const DEFAULT_SIZE = {
  note: [3, 2],
  todo: [3, 3],
  countdown: [4, 2],
  link: [3, 2],
  clock: [3, 2],
  weather: [3, 2],
  chart: [4, 3],
};

export const DEFAULT_TITLE = {
  note: 'Not',
  todo: 'Yapılacaklar',
  countdown: 'Geri sayım',
  link: 'Bağlantılar',
  clock: 'Saat',
  weather: 'Hava durumu',
  chart: 'Grafik',
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const bool = (v) => v === true || v === 'true';

function int(v, min, max, def) {
  const n = Number(v);
  if (v === undefined || v === null || v === '' || !Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function num(v, min, max) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (v === undefined || v === null || v === '' || !Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

export function isValidDate(s) {
  return typeof s === 'string' && s.length <= 40 && !Number.isNaN(Date.parse(s));
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  let s = u.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s; // "github.com" -> https://github.com
  try {
    const url = new URL(s);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null; // javascript:, data: vb. reddedilir
    if (!url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

function validateProps(type, p, errors) {
  switch (type) {
    case 'note': {
      const text = str(p.text, 2000);
      if (text === null) errors.push('note: "text" metin olmalı');
      const color = NOTE_COLORS.includes(p.color) ? p.color : 'yellow';
      return { text: text ?? '', color };
    }
    case 'todo': {
      if (!Array.isArray(p.items)) {
        errors.push('todo: "items" bir dizi olmalı');
        return null;
      }
      const items = [];
      for (const it of p.items.slice(0, 30)) {
        const text = typeof it === 'string' ? str(it, 200) : isObj(it) ? str(it.text, 200) : null;
        if (text) items.push({ text, done: isObj(it) ? bool(it.done) : false });
      }
      return { items };
    }
    case 'countdown': {
      if (!isValidDate(p.target)) {
        errors.push('countdown: "target" geçerli bir tarih olmalı (örn. 2027-01-15T09:00)');
        return null;
      }
      const out = { target: p.target.trim(), showProgress: bool(p.showProgress) };
      if (isValidDate(p.start) && Date.parse(p.start) < Date.parse(p.target)) out.start = p.start.trim();
      return out;
    }
    case 'link': {
      if (!Array.isArray(p.links) || p.links.length === 0) {
        errors.push('link: "links" en az bir bağlantı içermeli');
        return null;
      }
      const links = [];
      for (const l of p.links.slice(0, 10)) {
        if (!isObj(l)) continue;
        const url = safeUrl(l.url);
        if (!url) continue;
        const label = str(l.label, 40) || new URL(url).hostname.replace(/^www\./, '');
        links.push({ label, url });
      }
      if (links.length === 0) errors.push('link: güvenli (http/https) bir adres bulunamadı');
      return { links };
    }
    case 'clock': {
      let timezone = 'Europe/Istanbul';
      if (p.timezone !== undefined && p.timezone !== null && p.timezone !== '') {
        if (!isValidTimeZone(p.timezone)) errors.push(`clock: bilinmeyen saat dilimi "${String(p.timezone).slice(0, 40)}"`);
        else timezone = p.timezone;
      }
      const out = { timezone, showSeconds: bool(p.showSeconds) };
      const label = str(p.label, 40);
      if (label) out.label = label;
      return out;
    }
    case 'weather': {
      const city = str(p.city, 80);
      const latitude = num(p.latitude, -90, 90);
      const longitude = num(p.longitude, -180, 180);
      const hasCoords = latitude !== null && longitude !== null;
      if (!city && !hasCoords) errors.push('weather: "city" ya da koordinat gerekli');
      const out = { city: city || '', units: p.units === 'fahrenheit' ? 'fahrenheit' : 'celsius' };
      if (hasCoords) Object.assign(out, { latitude, longitude });
      return out;
    }
    case 'chart': {
      const kind = p.kind === 'line' ? 'line' : 'bar';
      if (!Array.isArray(p.labels) || !Array.isArray(p.values)) {
        errors.push('chart: "labels" ve "values" dizi olmalı');
        return null;
      }
      if (p.labels.length !== p.values.length || p.values.length === 0 || p.values.length > 24) {
        errors.push('chart: "labels" ve "values" aynı uzunlukta olmalı (1-24)');
        return null;
      }
      const values = p.values.map((v) => num(v, -1e9, 1e9));
      if (values.some((v) => v === null)) {
        errors.push('chart: "values" yalnızca sayı içermeli');
        return null;
      }
      const labels = p.labels.map((l) => (str(String(l ?? ''), 20) || '?'));
      const out = { kind, labels, values };
      const unit = str(p.unit, 12);
      if (unit) out.unit = unit;
      return out;
    }
  }
  return null;
}

/** Bir kutu tanımını doğrular ve normalleştirir. */
export function validateWidget(input) {
  if (!isObj(input)) return { ok: false, errors: ['Kutu tanımı bir nesne olmalı'] };
  const { type } = input;
  if (!WIDGET_TYPES.includes(type)) {
    return { ok: false, errors: [`Bilinmeyen kutu türü: "${String(type).slice(0, 30)}"`] };
  }
  const errors = [];
  const [dw, dh] = DEFAULT_SIZE[type];
  const title = str(input.title, 60) || DEFAULT_TITLE[type];
  const w = int(input.w, 1, GRID_COLS, dw);
  const h = int(input.h, 1, MAX_H, dh);
  const props = validateProps(type, isObj(input.props) ? input.props : {}, errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { type, title, w, h, props } };
}

/** LLM'in döndürdüğü eylemi (create/update/delete/none) doğrular. */
export function validateAction(input, existingIds = []) {
  if (!isObj(input)) return { ok: false, errors: ['Eylem bir nesne olmalı'] };
  const { action } = input;
  if (!ACTIONS.includes(action)) return { ok: false, errors: [`Bilinmeyen eylem: "${String(action).slice(0, 20)}"`] };
  const message = str(input.message, 300) || '';
  if (action === 'none') return { ok: true, value: { action, message } };

  const targetId = typeof input.targetId === 'string' ? input.targetId : null;
  if (action === 'update' || action === 'delete') {
    if (!targetId || !existingIds.includes(targetId)) {
      return { ok: false, errors: ['Değiştirilecek kutu bulunamadı (geçersiz targetId)'] };
    }
  }
  if (action === 'delete') return { ok: true, value: { action, targetId, message } };

  const w = validateWidget(input.widget);
  if (!w.ok) return { ok: false, errors: w.errors };
  return { ok: true, value: { action, targetId: action === 'update' ? targetId : null, widget: w.value, message } };
}

/** localStorage'dan okunan kayıtlı kutuyu (konumuyla) doğrular. */
export function validateStoredWidget(input) {
  if (!isObj(input) || typeof input.id !== 'string') return null;
  const r = validateWidget(input);
  if (!r.ok) return null;
  const v = r.value;
  return {
    id: input.id,
    ...v,
    x: int(input.x, 0, GRID_COLS - v.w, 0),
    y: int(input.y, 0, 500, 0),
    createdAt: Number.isFinite(input.createdAt) ? input.createdAt : Date.now(),
  };
}
