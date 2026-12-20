// Hazır kutu bileşenleri. LLM'in ürettiği JSON tanımını bunlar çizer.
// Güvenlik: hiçbir yerde innerHTML kullanılmaz; tüm metinler textContent ile basılır (XSS yok).

const SVG = 'http://www.w3.org/2000/svg';

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c) el.append(c);
  return el;
}

function s(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// ---------- note ----------
function note(body, w, ctx) {
  const ta = h('textarea', { class: 'note-text', 'aria-label': 'Not metni', readonly: ctx.readonly, placeholder: 'Bir şeyler yaz…' });
  ta.value = w.props.text;
  let t;
  ta.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => ctx.update({ ...w.props, text: ta.value.slice(0, 2000) }), 400);
  });
  body.classList.add(`note-${w.props.color}`);
  body.append(ta);
  return () => clearTimeout(t);
}

// ---------- todo ----------
function todo(body, w, ctx) {
  let items = w.props.items.map((i) => ({ ...i }));
  const list = h('ul', { class: 'todo-list' });
  const save = () => ctx.update({ items });
  const draw = () => {
    list.replaceChildren(
      ...items.map((it, i) =>
        h('li', { class: it.done ? 'done' : '' },
          h('label', {},
            h('input', { type: 'checkbox', checked: it.done, disabled: ctx.readonly, onchange: (e) => { items[i].done = e.target.checked; draw(); save(); } }),
            h('span', { text: it.text })),
          ctx.readonly ? null : h('button', { class: 'todo-del', title: 'Maddeyi sil', 'aria-label': 'Maddeyi sil', text: '×', onclick: () => { items.splice(i, 1); draw(); save(); } }))));
    if (!items.length) list.append(h('li', { class: 'todo-empty', text: 'Henüz madde yok.' }));
  };
  draw();
  body.append(list);
  if (!ctx.readonly) {
    const input = h('input', { class: 'todo-add', placeholder: '+ Yeni madde, Enter', maxlength: 200, 'aria-label': 'Yeni madde' });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value.trim()) {
        if (items.length >= 30) return;
        items.push({ text: input.value.trim(), done: false });
        input.value = '';
        draw();
        save();
      }
    });
    body.append(input);
  }
}

// ---------- countdown ----------
function countdown(body, w, ctx) {
  const target = Date.parse(w.props.target);
  const start = w.props.start ? Date.parse(w.props.start) : w.createdAt || Date.now();
  const cells = ['gün', 'saat', 'dk', 'sn'].map((label) => {
    const v = h('b', { text: '0' });
    return { v, el: h('div', { class: 'cd-cell' }, v, h('small', { text: label })) };
  });
  const row = h('div', { class: 'cd-row' }, cells.map((c) => c.el));
  const when = h('div', { class: 'cd-when', text: new Date(target).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' }) });
  const bar = h('div', { class: 'cd-bar-fill' });
  const pct = h('span', { class: 'cd-pct' });
  const progress = w.props.showProgress ? h('div', { class: 'cd-progress' }, h('div', { class: 'cd-bar' }, bar), pct) : null;
  body.append(row, when);
  if (progress) body.append(progress);
  const tick = () => {
    const now = ctx.now();
    let diff = Math.max(0, target - now);
    if (diff === 0) {
      row.replaceChildren(h('div', { class: 'cd-done', text: 'Süre doldu 🎉' }));
    } else {
      const parts = [Math.floor(diff / 864e5), Math.floor(diff / 36e5) % 24, Math.floor(diff / 6e4) % 60, Math.floor(diff / 1e3) % 60];
      parts.forEach((p, i) => { cells[i].v.textContent = String(p); });
    }
    if (progress) {
      const total = Math.max(1, target - start);
      const ratio = Math.min(1, Math.max(0, (now - start) / total));
      bar.style.width = `${(ratio * 100).toFixed(1)}%`;
      pct.textContent = `%${Math.round(ratio * 100)}`;
    }
  };
  tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}

// ---------- link ----------
function link(body, w) {
  body.append(h('ul', { class: 'link-list' },
    w.props.links.map((l) => {
      const host = new URL(l.url).hostname.replace(/^www\./, '');
      return h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'link-badge', text: (l.label || host)[0].toLocaleUpperCase('tr-TR') }),
        h('span', { class: 'link-label', text: l.label }),
        h('span', { class: 'link-host', text: host })));
    })));
}

// ---------- clock ----------
function clock(body, w, ctx) {
  const time = h('div', { class: 'clock-time' });
  const date = h('div', { class: 'clock-date' });
  body.append(time, date, h('div', { class: 'clock-tz', text: w.props.label || w.props.timezone.split('/').pop().replace('_', ' ') }));
  const tick = () => {
    const now = new Date(ctx.now());
    time.textContent = now.toLocaleTimeString('tr-TR', { timeZone: w.props.timezone, hour: '2-digit', minute: '2-digit', second: w.props.showSeconds ? '2-digit' : undefined });
    date.textContent = now.toLocaleDateString('tr-TR', { timeZone: w.props.timezone, weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}

// ---------- weather ----------
const WMO = [
  [[0], 'Açık', '☀️'], [[1, 2], 'Az bulutlu', '🌤️'], [[3], 'Kapalı', '☁️'], [[45, 48], 'Sisli', '🌫️'],
  [[51, 53, 55, 56, 57], 'Çisenti', '🌦️'], [[61, 63, 65, 66, 67], 'Yağmurlu', '🌧️'], [[71, 73, 75, 77], 'Karlı', '❄️'],
  [[80, 81, 82], 'Sağanak', '🌧️'], [[85, 86], 'Kar sağanağı', '🌨️'], [[95, 96, 99], 'Gök gürültülü', '⛈️'],
];
const wmo = (c) => WMO.find(([codes]) => codes.includes(c)) || [[], 'Bilinmiyor', '🌡️'];
const geoCache = new Map();

async function fetchJson(url, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function weather(body, w) {
  const box = h('div', { class: 'wx' }, h('div', { class: 'wx-loading', text: 'Hava durumu yükleniyor…' }));
  body.append(box);
  let alive = true;
  const load = async () => {
    try {
      let { latitude, longitude } = w.props;
      let place = w.props.city;
      if (latitude === undefined) {
        const key = w.props.city.toLocaleLowerCase('tr-TR');
        let g = geoCache.get(key);
        if (!g) {
          const j = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(w.props.city)}`);
          if (!j.results?.length) throw new Error('city');
          g = j.results[0];
          geoCache.set(key, g);
        }
        ({ latitude, longitude } = g);
        place = g.name;
      }
      const unit = w.props.units === 'fahrenheit' ? '&temperature_unit=fahrenheit' : '';
      const f = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto${unit}`);
      if (!alive) return;
      const [, label, icon] = wmo(f.current.weather_code);
      const deg = w.props.units === 'fahrenheit' ? '°F' : '°C';
      box.replaceChildren(
        h('div', { class: 'wx-main' }, h('span', { class: 'wx-icon', text: icon }), h('span', { class: 'wx-temp', text: `${Math.round(f.current.temperature_2m)}${deg}` })),
        h('div', { class: 'wx-label', text: `${label} · ${place}` }),
        h('div', { class: 'wx-meta', text: `En yüksek ${Math.round(f.daily.temperature_2m_max[0])}° · En düşük ${Math.round(f.daily.temperature_2m_min[0])}° · Rüzgâr ${Math.round(f.current.wind_speed_10m)} km/s` }));
    } catch (e) {
      if (!alive) return;
      const msg = e.message === 'city' ? `"${w.props.city}" adında bir şehir bulamadım.` : 'Hava durumu şu an alınamadı.';
      box.replaceChildren(h('div', { class: 'wx-error', text: msg }), h('button', { class: 'btn-ghost small', text: 'Tekrar dene', onclick: load }));
    }
  };
  load();
  const id = setInterval(load, 15 * 60 * 1000);
  return () => { alive = false; clearInterval(id); };
}

// ---------- chart ----------
function chart(body, w) {
  const { labels, values, kind, unit } = w.props;
  const W = 320, H = 170, padL = 30, padB = 26, padT = 18;
  const max = Math.max(...values, 0), min = Math.min(...values, 0);
  const span = max - min || 1;
  const y = (v) => padT + (H - padT - padB) * (1 - (v - min) / span);
  const step = (W - padL - 8) / values.length;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': w.title });
  svg.append(s('line', { x1: padL, x2: W - 4, y1: y(0), y2: y(0), class: 'chart-axis' }));
  const maxT = s('text', { x: 2, y: padT + 4, class: 'chart-tick' }); maxT.textContent = String(max);
  svg.append(maxT);
  if (kind === 'line') {
    const pts = values.map((v, i) => `${padL + step * i + step / 2},${y(v)}`).join(' ');
    svg.append(s('polyline', { points: pts, class: 'chart-line' }));
    values.forEach((v, i) => svg.append(s('circle', { cx: padL + step * i + step / 2, cy: y(v), r: 3.5, class: 'chart-dot' })));
  } else {
    values.forEach((v, i) => {
      const bw = Math.max(4, step * 0.62);
      svg.append(s('rect', { x: padL + step * i + (step - bw) / 2, y: Math.min(y(v), y(0)), width: bw, height: Math.max(1, Math.abs(y(0) - y(v))), rx: 3, class: 'chart-bar' }));
    });
  }
  values.forEach((v, i) => {
    const cx = padL + step * i + step / 2;
    const lab = s('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'chart-label' });
    lab.textContent = labels[i].slice(0, Math.max(3, Math.floor(step / 6.5)));
    const val = s('text', { x: cx, y: Math.min(y(v), y(0)) - 4, 'text-anchor': 'middle', class: 'chart-val' });
    val.textContent = String(v);
    svg.append(lab, val);
  });
  body.append(svg);
  if (unit) body.append(h('div', { class: 'chart-unit', text: `Birim: ${unit} · Toplam ${values.reduce((a, b) => a + b, 0)}` }));
}

const RENDERERS = { note, todo, countdown, link, clock, weather, chart };

/**
 * Kutunun gövdesini çizer. Hata olursa sayfa değil yalnızca bu kutu etkilenir (Z9).
 * @returns {() => void} temizleme fonksiyonu (zamanlayıcıları durdurur)
 */
export function renderWidgetBody(body, widget, ctx) {
  body.replaceChildren();
  try {
    const cleanup = RENDERERS[widget.type](body, widget, { now: () => Date.now(), update: () => {}, readonly: false, ...ctx });
    return typeof cleanup === 'function' ? cleanup : () => {};
  } catch (e) {
    console.error('Kutu çizilemedi', e);
    body.replaceChildren(h('div', { class: 'widget-error', text: 'Bu kutu çizilemedi. İyileştirmeyi ya da silmeyi deneyebilirsin.' }));
    return () => {};
  }
}

export { h };
