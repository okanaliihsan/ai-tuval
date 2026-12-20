// Basit yerel oturum (Z1): kullanıcı adı + parola, parola tuzlu SHA-256 özetiyle saklanır.
// Not: Bu bir sunucu tarafı kimlik doğrulama değildir; aynı tarayıcıdaki kullanıcıların
// tuvallerini birbirinden ayırır. Gerçek çok cihazlı kullanım için Firebase/Supabase Auth gerekir.

import { readJson, writeJson } from './storage.js';

const USERS_KEY = 'tuval.users';
const SESSION_KEY = 'tuval.session';
const USERNAME_RE = /^[a-z0-9_.\-çğıöşü]{3,24}$/;

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function digest(salt, password) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

export function normalizeUsername(u) {
  return String(u || '').trim().toLocaleLowerCase('tr-TR');
}

function check(username, password) {
  if (!USERNAME_RE.test(username)) return 'Kullanıcı adı 3-24 karakter olmalı (harf, rakam, _ . -).';
  if (String(password).length < 4) return 'Parola en az 4 karakter olmalı.';
  if (!globalThis.crypto?.subtle) return 'Bu tarayıcı güvenli bağlamda değil (https gerekli).';
  return null;
}

export async function register(rawUser, password) {
  const username = normalizeUsername(rawUser);
  const err = check(username, password);
  if (err) return { ok: false, error: err };
  const users = readJson(USERS_KEY, {});
  if (users[username]) return { ok: false, error: 'Bu kullanıcı adı alınmış. Giriş yapmayı dene.' };
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  users[username] = { salt, hash: await digest(salt, password), createdAt: Date.now() };
  if (!writeJson(USERS_KEY, users)) return { ok: false, error: 'Tarayıcı depolaması kullanılamıyor (gizli sekme olabilir).' };
  writeJson(SESSION_KEY, { username });
  return { ok: true, username };
}

export async function login(rawUser, password) {
  const username = normalizeUsername(rawUser);
  const err = check(username, password);
  if (err) return { ok: false, error: err };
  const user = readJson(USERS_KEY, {})[username];
  if (!user) return { ok: false, error: 'Böyle bir kullanıcı yok. "Hesap oluştur" ile başlayabilirsin.' };
  if ((await digest(user.salt, password)) !== user.hash) return { ok: false, error: 'Parola yanlış.' };
  writeJson(SESSION_KEY, { username });
  return { ok: true, username };
}

export function currentUser() {
  const s = readJson(SESSION_KEY, null);
  const users = readJson(USERS_KEY, {});
  return s && typeof s.username === 'string' && users[s.username] ? s.username : null;
}

export function logout() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch { /* yok say */ }
}
