// localStorage sarmalayıcıları. Her kullanıcının tuvali ve ayarları ayrı anahtarda tutulur (Z1, Z7).
// Okuma/yazma hataları (gizli sekme, kota dolu, bozuk JSON) uygulamayı çökertmez.

import { validateStoredWidget } from './schema.js';

const canvasKey = (user) => `tuval.canvas.${user}`;
const settingsKey = (user) => `tuval.settings.${user}`;

export function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** @returns {{widgets: Array, dropped: number}} */
export function loadCanvas(user) {
  const data = readJson(canvasKey(user), { widgets: [] });
  const list = Array.isArray(data?.widgets) ? data.widgets : [];
  const widgets = list.map(validateStoredWidget).filter(Boolean);
  return { widgets, dropped: list.length - widgets.length };
}

export function saveCanvas(user, widgets) {
  return writeJson(canvasKey(user), { version: 1, savedAt: Date.now(), widgets });
}

export function loadSettings(user) {
  const s = readJson(settingsKey(user), {});
  return {
    apiKey: typeof s.apiKey === 'string' ? s.apiKey : '',
    model: typeof s.model === 'string' ? s.model : 'claude-haiku-5-5',
    mode: s.mode === 'local' ? 'local' : 'claude',
  };
}

export function saveSettings(user, settings) {
  return writeJson(settingsKey(user), settings);
}

export function clearUserData(user) {
  try {
    localStorage.removeItem(canvasKey(user));
  } catch { /* yok say */ }
}
