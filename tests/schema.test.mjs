// Şema doğrulama testleri: LLM ne üretirse üretsin, yalnızca güvenli ve geçerli kutular tuvale ulaşır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateWidget, validateAction, validateStoredWidget, safeUrl } from '../js/schema.js';
import { buildRequest, TOOL } from '../js/llm.js';

const golden = JSON.parse(readFileSync(new URL('../golden.json', import.meta.url)));

test('golden setteki her beklenen kutu şemadan geçer', () => {
  assert.equal(golden.cases.length, 10);
  for (const c of golden.cases) {
    const r = validateWidget(c.expected);
    assert.ok(r.ok, `${c.intent}: ${r.errors?.join(', ')}`);
    assert.equal(r.value.type, c.expected.type);
  }
});

test('bilinmeyen tür reddedilir', () => {
  assert.equal(validateWidget({ type: 'iframe', title: 'x', props: {} }).ok, false);
  assert.equal(validateWidget(null).ok, false);
  assert.equal(validateWidget('countdown').ok, false);
});

test('javascript: ve data: bağlantıları reddedilir (XSS)', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeUrl('github.com'), 'https://github.com/');
  const r = validateWidget({ type: 'link', title: 'x', props: { links: [{ label: 'kötü', url: 'javascript:alert(1)' }] } });
  assert.equal(r.ok, false);
});

test('bozuk tarih, saat dilimi ve grafik verisi reddedilir', () => {
  assert.equal(validateWidget({ type: 'countdown', title: 'x', props: { target: 'yarın bir ara' } }).ok, false);
  assert.equal(validateWidget({ type: 'clock', title: 'x', props: { timezone: 'Mars/Olympus' } }).ok, false);
  assert.equal(validateWidget({ type: 'chart', title: 'x', props: { labels: ['a', 'b'], values: [1] } }).ok, false);
  assert.equal(validateWidget({ type: 'chart', title: 'x', props: { labels: ['a'], values: ['çok'] } }).ok, false);
  assert.equal(validateWidget({ type: 'todo', title: 'x', props: { items: 'süt' } }).ok, false);
});

test('boyutlar ızgaraya sıkıştırılır, başlık kısaltılır', () => {
  const r = validateWidget({ type: 'note', title: 'a'.repeat(200), w: 99, h: -3, props: { text: 'x' } });
  assert.ok(r.ok);
  assert.equal(r.value.w, 12);
  assert.equal(r.value.h, 1);
  assert.equal(r.value.title.length, 60);
});

test('eylem doğrulama: olmayan kutuyu güncelleme/silme reddedilir', () => {
  const widget = { type: 'note', title: 'x', props: { text: 'y' } };
  assert.equal(validateAction({ action: 'update', targetId: 'yok', widget, message: '' }, ['w1']).ok, false);
  assert.equal(validateAction({ action: 'delete', targetId: 'yok', message: '' }, ['w1']).ok, false);
  assert.equal(validateAction({ action: 'explode', message: '' }).ok, false);
  assert.ok(validateAction({ action: 'delete', targetId: 'w1', message: '' }, ['w1']).ok);
  assert.ok(validateAction({ action: 'none', message: 'Bunu yapamam' }).ok);
  assert.ok(validateAction({ action: 'create', widget, message: '' }).ok);
});

test('kayıtlı kutu konumu ızgara dışına taşamaz', () => {
  const w = validateStoredWidget({ id: 'a', type: 'note', title: 'x', x: 50, y: -2, w: 4, h: 2, props: { text: '' } });
  assert.equal(w.x, 8);
  assert.equal(w.y, 0);
  assert.equal(validateStoredWidget({ type: 'note' }), null);
});

test('LLM isteği deterministik: temperature 0, sabit model ve zorunlu araç', () => {
  const req = buildRequest({ intent: 'Tokyo saati', widgets: [], now: new Date('2026-12-19T12:00:00'), timeZone: 'Europe/Istanbul' });
  assert.equal(req.temperature, 0);
  assert.equal(req.model, 'claude-haiku-5-5');
  assert.deepEqual(req.tool_choice, { type: 'tool', name: 'canvas_action' });
  assert.equal(req.tools[0], TOOL);
  const again = buildRequest({ intent: 'Tokyo saati', widgets: [], now: new Date('2026-12-19T12:00:00'), timeZone: 'Europe/Istanbul' });
  assert.deepEqual(req, again);
});
