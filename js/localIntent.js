// Anahtarsız "yerel mod": kural tabanlı Türkçe niyet çözücü.
// Claude'a erişilemediğinde ya da anahtar girilmediğinde devreye girer,
// böylece canlı linki deneyen herkes uygulamayı kullanabilir.
// Çıktısı Claude'un canvas_action çıktısıyla AYNI biçimdedir ve aynı şemadan geçer.

import { DEFAULT_SIZE, GRID_COLS, MAX_H } from './schema.js';
import { PREVIEW_ID } from './llm.js';

const lower = (s) => s.toLocaleLowerCase('tr-TR');
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

const MONTHS = [
  ['ocak'], ['şubat', 'subat'], ['mart'], ['nisan'], ['mayıs', 'mayis'], ['haziran'],
  ['temmuz'], ['ağustos', 'agustos'], ['eylül', 'eylul'], ['ekim'], ['kasım', 'kasim'], ['aralık', 'aralik'],
];

const KEYWORDS = {
  countdown: ['geri sayım', 'geri sayim', 'gerisayım', 'sayaç', 'sayac', 'kaç gün', 'kac gun', 'kalan süre'],
  weather: ['hava'],
  todo: ['yapılacak', 'yapilacak', 'görev', 'gorev', 'todo', 'alışveriş', 'alisveris', 'liste'],
  link: ['link', 'bağlantı', 'baglanti', 'kısayol', 'kisayol', 'http', 'www.', '.com'],
  chart: ['grafik', 'grafiğ', 'chart', 'çizelge', 'tablo'],
  clock: ['saat', 'zaman dilimi', 'saati'],
  note: ['not', 'hatırlat', 'hatirlat', 'yaz:'],
};

const CITY_TZ = {
  'istanbul': ['Europe/Istanbul', 'İstanbul'], 'ankara': ['Europe/Istanbul', 'Ankara'], 'izmir': ['Europe/Istanbul', 'İzmir'],
  'tokyo': ['Asia/Tokyo', 'Tokyo'], 'new york': ['America/New_York', 'New York'], 'londra': ['Europe/London', 'Londra'],
  'london': ['Europe/London', 'Londra'], 'berlin': ['Europe/Berlin', 'Berlin'], 'paris': ['Europe/Paris', 'Paris'],
  'dublin': ['Europe/Dublin', 'Dublin'], 'los angeles': ['America/Los_Angeles', 'Los Angeles'],
  'san francisco': ['America/Los_Angeles', 'San Francisco'], 'dubai': ['Asia/Dubai', 'Dubai'],
  'pekin': ['Asia/Shanghai', 'Pekin'], 'moskova': ['Europe/Moscow', 'Moskova'], 'sidney': ['Australia/Sydney', 'Sidney'],
};

const SITES = {
  youtube: 'https://www.youtube.com', github: 'https://github.com', gmail: 'https://mail.google.com',
  linkedin: 'https://www.linkedin.com', google: 'https://www.google.com', claude: 'https://claude.ai',
  'stack overflow': 'https://stackoverflow.com', wikipedia: 'https://tr.wikipedia.org', drive: 'https://drive.google.com',
  'ders kaydı': 'https://www.youtube.com', obs: 'https://obs.omu.edu.tr', instagram: 'https://www.instagram.com',
};

const COLORS = { sarı: 'yellow', sari: 'yellow', mavi: 'blue', yeşil: 'green', yesil: 'green', pembe: 'pink', gri: 'gray' };

const has = (t, words) => words.some((w) => t.includes(w));
const typeOf = (t) => Object.keys(KEYWORDS).find((k) => has(t, KEYWORDS[k]));

/** Türkçe tarih ifadesini yerel ISO'ya çevirir. Bulamazsa null. */
export function parseTurkishDate(text, now = new Date()) {
  const t = lower(text);
  let d = null;
  let m;
  if ((m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) d = new Date(+m[1], +m[2] - 1, +m[3]);
  else if ((m = t.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    d = new Date(y ?? now.getFullYear(), +m[2] - 1, +m[1]);
    if (!y && d < now) d.setFullYear(d.getFullYear() + 1);
  } else {
    const mi = MONTHS.findIndex((names) => names.some((n) => new RegExp(`(\\d{1,2})\\s*${n}`).test(t)));
    if (mi >= 0) {
      const name = MONTHS[mi].find((n) => new RegExp(`(\\d{1,2})\\s*${n}`).test(t));
      const mm = t.match(new RegExp(`(\\d{1,2})\\s*${name}\\w*(?:\\s+(\\d{4}))?`));
      d = new Date(mm[2] ? +mm[2] : now.getFullYear(), mi, +mm[1]);
      if (!mm[2] && d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setFullYear(d.getFullYear() + 1);
    } else if (/yarın|yarin/.test(t)) {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    } else if (/bugün|bugun|bu akşam|bu aksam/.test(t)) {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if ((m = t.match(/(\d+)\s*(gün|gun|hafta|ay)\s*(sonra|sonraki)/))) {
      const n = +m[1];
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (m[2] === 'hafta') d.setDate(d.getDate() + 7 * n);
      else if (m[2] === 'ay') d.setMonth(d.getMonth() + n);
      else d.setDate(d.getDate() + n);
    } else if (/yılbaşı|yilbasi|yeni yıl|yeni yil/.test(t)) {
      d = new Date(now.getFullYear() + 1, 0, 1);
    }
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  let hh = /yılbaşı|yilbasi|yeni yıl|yeni yil/.test(t) ? 0 : /bu akşam|bu aksam/.test(t) ? 20 : 9;
  let mm = 0;
  if ((m = t.match(/saat\s*(\d{1,2})(?:[:.](\d{2}))?/)) || (m = t.match(/\b(\d{1,2}):(\d{2})\b/))) {
    hh = Math.min(23, +m[1]);
    mm = m[2] ? Math.min(59, +m[2]) : 0;
  }
  d.setHours(hh, mm, 0, 0);
  return iso(d);
}

function cleanTitle(text, words) {
  let s = text;
  for (const w of words) s = s.replace(new RegExp(w, 'giu'), ' ');
  s = s.replace(/\b(koy|ekle|oluştur|olustur|yap|göster|goster|istiyorum|lütfen|lutfen|bir|bana|için|icin)\b/gi, ' ')
    .replace(/[:]+.*$/, '')
    .replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return (s[0].toLocaleUpperCase('tr-TR') + s.slice(1)).slice(0, 40);
}

// "sınavıma" -> "sınavı", "yılbaşına" -> "yılbaşı", "doğum günüme" -> "doğum günü"
function dropDative(title) {
  if (/([ıiuü])[mn][ae]$/u.test(title)) return title.replace(/([ıiuü])[mn][ae]$/u, '$1');
  if (/[aeıioöuü]y[ae]$/u.test(title)) return title.replace(/y[ae]$/u, '');
  const last = title.split(' ').pop();
  if (last.length > 4 && /[^aeıioöuü][ae]$/u.test(last)) return title.slice(0, -1);
  return title;
}

function findCity(t) {
  const m = t.match(/([a-zçğıöşü]+(?:\s[a-zçğıöşü]+)?)(?:'?(?:da|de|ta|te|nın|nin|un|ün|in|ın))?\s+hava/);
  if (m) {
    const words = m[1].split(' ');
    const city = words[words.length - 1].replace(/'.*$/, '').replace(/(da|de|ta|te)$/, (s) => (words[words.length - 1].length > 5 ? '' : s));
    if (!['bugün', 'bugun', 'yarın', 'yarin', 'günlük', 'gunluk', 'şu', 'su', 'anlık'].includes(city)) {
      return city.charAt(0).toLocaleUpperCase('tr-TR') + city.slice(1);
    }
  }
  return 'İstanbul';
}

function findTarget(t, widgets, targetId) {
  if (targetId) return widgets.find((w) => w.id === targetId) || null;
  const type = typeOf(t);
  const byTitle = widgets.find((w) => lower(w.title).split(/\s+/).some((word) => word.length > 3 && t.includes(word)));
  if (byTitle) return byTitle;
  const ofType = type ? widgets.filter((w) => w.type === type) : [];
  return ofType.length ? ofType[ofType.length - 1] : null;
}

function resize(w, dw, dh) {
  return { ...w, w: Math.min(GRID_COLS, Math.max(1, w.w + dw)), h: Math.min(MAX_H, Math.max(1, w.h + dh)) };
}

const def = (type, title, props) => ({ type, title, w: DEFAULT_SIZE[type][0], h: DEFAULT_SIZE[type][1], props });
const strip = ({ type, title, w, h, props }) => ({ type, title, w, h, props: structuredClone(props) });

/**
 * @param {string} text kullanıcının isteği
 * @param {Array} widgets tuvaldeki kutular (+ varsa önizleme, id = PREVIEW_ID)
 * @param {Date} now
 * @param {string|null} targetId kullanıcının seçtiği kutu
 */
export function parseIntentLocally(text, widgets = [], now = new Date(), targetId = null) {
  const raw = String(text || '').trim();
  const t = lower(raw);
  if (!raw) return { action: 'none', message: 'Ne görmek istediğini yazar mısın?' };

  // --- Silme ---
  if (/(^|\s)(sil|kaldır|kaldir|yok et|çıkar|cikar)/.test(t)) {
    const target = findTarget(t, widgets, targetId);
    if (target) return { action: 'delete', targetId: target.id, message: `"${target.title}" kutusunu silmemi ister misin?` };
    return { action: 'none', message: 'Hangi kutuyu sileceğimi bulamadım. Kutunun üstündeki çöp kutusunu da kullanabilirsin.' };
  }

  // --- Güncelleme ---
  const isEdit = targetId || /(büyüt|buyut|küçült|kucult|ilerleme|güncelle|guncelle|değiştir|degistir|renk|rengini|saniye)/.test(t) ||
    (/(ekle)/.test(t) && widgets.some((w) => w.type === 'todo') && /(listeye|yapılacaklara|yapilacaklara|listeme)/.test(t));
  const target = isEdit ? findTarget(t, widgets, targetId) : null;
  if (target) {
    let next = strip(target);
    let changed = false;
    if (/(büyüt|buyut|daha büyük|genişlet)/.test(t)) { next = resize(next, 2, 1); changed = true; }
    if (/(küçült|kucult|daha küçük|daralt)/.test(t)) { next = resize(next, -1, -1); changed = true; }
    if (next.type === 'countdown' && /ilerleme|progress/.test(t)) { next.props.showProgress = !/(kaldır|gizle)/.test(t); changed = true; }
    if (next.type === 'countdown') {
      const nd = parseTurkishDate(raw, now);
      if (nd && /(tarih|değiştir|degistir|güncelle|guncelle)/.test(t)) { next.props.target = nd; changed = true; }
    }
    if (next.type === 'clock' && /saniye/.test(t)) { next.props.showSeconds = !/(kaldır|gizle)/.test(t); changed = true; }
    if (next.type === 'note') {
      const c = Object.keys(COLORS).find((k) => t.includes(k));
      if (c) { next.props.color = COLORS[c]; changed = true; }
    }
    if (next.type === 'weather' && /(fahrenheit)/.test(t)) { next.props.units = 'fahrenheit'; changed = true; }
    if (next.type === 'todo' && /ekle/.test(t)) {
      const item = raw.replace(/(yapılacak\w*|yapilacak\w*|listeye|listeme|listem\w*|ekle\w*|görev\w*|madde\w*)/gi, ' ')
        .replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
      if (item) { next.props.items = [...next.props.items, { text: item.slice(0, 200), done: false }]; changed = true; }
    }
    if (changed) return { action: 'update', targetId: target.id, widget: next, message: `"${target.title}" kutusunu güncelledim, önizlemeye bak.` };
    if (targetId) {
      return { action: 'none', message: 'Yerel modda bunu anlayamadım. "büyüt", "küçült", "ilerleme çubuğu ekle", "mavi yap" gibi deneyebilir ya da Claude anahtarı ekleyebilirsin.' };
    }
  }

  // --- Oluşturma ---
  const type = typeOf(t) || 'note';
  const countdownFirst = has(t, KEYWORDS.countdown) || (/kala|kadar/.test(t) && parseTurkishDate(raw, now));
  const chosen = countdownFirst ? 'countdown' : type;

  switch (chosen) {
    case 'countdown': {
      const target = parseTurkishDate(raw, now);
      const fallback = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 9, 0);
      const title = cleanTitle(raw, [...KEYWORDS.countdown, 'kala', 'kadar', 'kald\\p{L}*', 'kalır', '\\d+\\s*(gün|gun|hafta|ay)\\s*sonra\\p{L}*', '\\d{1,2}[./]\\d{1,2}([./]\\d{2,4})?', '\\d{4}-\\d{1,2}-\\d{1,2}', '\\d{1,2}\\s*\\p{L}+\\s*\\d{0,4}', 'saat\\s*\\d{1,2}([:.]\\d{2})?', 'yarın', 'yarin']) || 'Geri sayım';
      return {
        action: 'create',
        widget: def('countdown', dropDative(title.replace(/\s+'?(da|de|ta|te)$/i, '')), { target: target || iso(fallback), showProgress: /ilerleme/.test(t) }),
        message: target ? 'Geri sayımı hazırladım. Saklayayım mı?' : 'Tarihi anlayamadım, 7 gün sonrasını koydum. Kutuyu seçip tarihi söyleyerek düzeltebilirsin.',
      };
    }
    case 'weather': {
      const city = findCity(t);
      return { action: 'create', widget: def('weather', `${city} hava durumu`, { city, units: /fahrenheit/.test(t) ? 'fahrenheit' : 'celsius' }), message: `${city} için hava durumu kutusu hazır.` };
    }
    case 'todo': {
      const after = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : '';
      const items = after.split(/,|;|\n| ve /).map((s) => s.trim()).filter(Boolean).map((text) => ({ text, done: false }));
      const title = /alışveriş|alisveris/.test(t) ? 'Alışveriş listesi' : /bugün|bugun/.test(t) ? 'Bugünkü yapılacaklar' : cleanTitle(raw, []) || 'Yapılacaklar';
      return { action: 'create', widget: def('todo', title, { items }), message: items.length ? `${items.length} maddelik listeni hazırladım.` : 'Boş bir yapılacaklar listesi hazır; maddeleri kutunun içinden ekleyebilirsin.' };
    }
    case 'link': {
      const urls = [...raw.matchAll(/(https?:\/\/[^\s,]+|www\.[^\s,]+|\b[a-z0-9-]+\.(?:com|org|net|io|dev|ai|edu\.tr|com\.tr)\b[^\s,]*)/gi)].map((m) => m[0]);
      const labelFor = (url) => Object.keys(SITES).find((k) => url.toLowerCase().includes(k.replace(' ', ''))) || '';
      const pretty = { github: 'GitHub', youtube: 'YouTube', linkedin: 'LinkedIn', gmail: 'Gmail', claude: 'Claude' };
      const links = urls.map((url) => ({ label: pretty[labelFor(url)] || '', url }));
      for (const [name, url] of Object.entries(SITES)) if (t.includes(name) && !links.some((l) => l.url.includes(new URL(url).hostname))) links.push({ label: pretty[name] || name[0].toUpperCase() + name.slice(1), url });
      if (!links.length) return { action: 'none', message: 'Hangi bağlantıları ekleyeyim? Örneğin: "github.com ve youtube linklerimi koy".' };
      return { action: 'create', widget: def('link', 'Bağlantılarım', { links }), message: `${links.length} bağlantı içeren bir kısayol kutusu hazır.` };
    }
    case 'chart': {
      const after = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
      const pairs = [...after.matchAll(/([\p{L}][\p{L}.]*)\s*[=:]?\s*(-?\d+(?:[.,]\d+)?)/gu)];
      if (pairs.length < 2) return { action: 'none', message: 'Grafik için veri lazım. Örnek: "çalışma saatlerim grafiği: pzt 2, salı 3, çarşamba 1".' };
      const unit = /saat/.test(t) ? 'saat' : /tl|lira/.test(t) ? 'TL' : undefined;
      return {
        action: 'create',
        widget: def('chart', cleanTitle(raw, ['grafiğ\\w*', 'grafik\\w*', 'chart']) || 'Grafik', { kind: /çizgi|cizgi|line|trend/.test(t) ? 'line' : 'bar', labels: pairs.map((p) => p[1]), values: pairs.map((p) => Number(p[2].replace(',', '.'))), ...(unit ? { unit } : {}) }),
        message: 'Verilerinden bir grafik çizdim.',
      };
    }
    case 'clock': {
      const key = Object.keys(CITY_TZ).find((c) => t.includes(c));
      const [timezone, label] = key ? CITY_TZ[key] : ['Europe/Istanbul', 'İstanbul'];
      return { action: 'create', widget: def('clock', `${label} saati`, { timezone, label, showSeconds: /saniye/.test(t) }), message: `${label} saati hazır.` };
    }
    default: {
      const text = raw.replace(/^(bir not|not al|not ekle|not|hatırlat|hatirlat)\s*:?\s*/i, '') || raw;
      return { action: 'create', widget: def('note', 'Not', { text, color: 'yellow' }), message: 'Bunu bir not olarak hazırladım.' };
    }
  }
}

export { PREVIEW_ID };
