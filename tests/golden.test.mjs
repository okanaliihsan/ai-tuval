// Golden set testi: 10 niyet -> beklenen kutu türü ve kritik alanlar.
// Yerel çözücü her zaman test edilir. ANTHROPIC_API_KEY tanımlıysa Claude da aynı setle test edilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { validateAction } from '../js/schema.js';
import { parseIntentLocally } from '../js/localIntent.js';
import { askClaude, DEFAULT_MODEL } from '../js/llm.js';
import { checkFields } from './helpers.mjs';

const golden = JSON.parse(readFileSync(new URL('../golden.json', import.meta.url)));
const now = new Date(golden.now);
const report = {};

function score(name, results) {
  const passed = results.filter((r) => r.ok).length;
  report[name] = { passed, total: results.length, results };
  console.log(`\n[${name}] ${passed}/${results.length}`);
  for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.intent}${r.ok ? '' : `  -> ${r.why}`}`);
  return passed;
}

async function runCases(resolve) {
  const out = [];
  for (const c of golden.cases) {
    let raw;
    try {
      raw = await resolve(c.intent, []);
    } catch (e) {
      out.push({ intent: c.intent, ok: false, why: e.message });
      continue;
    }
    const v = validateAction(raw, []);
    if (!v.ok) { out.push({ intent: c.intent, ok: false, why: `şema: ${v.errors.join(', ')}` }); continue; }
    if (v.value.action !== 'create') { out.push({ intent: c.intent, ok: false, why: `eylem ${v.value.action}` }); continue; }
    const fails = v.value.widget.type === c.expected.type ? checkFields(v.value.widget, c.check) : [`tür ${v.value.widget.type} (beklenen ${c.expected.type})`];
    out.push({ intent: c.intent, ok: fails.length === 0, type: v.value.widget.type, why: fails.join('; ') });
  }
  for (const e of golden.edits) {
    const ids = e.canvas.map((w) => w.id);
    let raw;
    try { raw = await resolve(e.intent, e.canvas); } catch (err) { out.push({ intent: e.intent, ok: false, why: err.message }); continue; }
    const v = validateAction(raw, ids);
    const fails = !v.ok ? [`şema: ${v.errors.join(', ')}`]
      : v.value.action !== e.expectedAction ? [`eylem ${v.value.action}`]
      : v.value.targetId !== e.targetId ? [`hedef ${v.value.targetId}`]
      : checkFields(v.value, e.check);
    out.push({ intent: e.intent, ok: fails.length === 0, why: fails.join('; ') });
  }
  return out;
}

test('yerel çözücü golden seti geçer', async () => {
  const results = await runCases(async (intent, canvas) => parseIntentLocally(intent, canvas, now));
  const passed = score('yerel', results);
  assert.equal(passed, results.length);
});

test('Claude golden seti geçer (ANTHROPIC_API_KEY gerekir)', { skip: !process.env.ANTHROPIC_API_KEY && 'ANTHROPIC_API_KEY tanımlı değil' }, async () => {
  const model = process.env.TUVAL_MODEL || DEFAULT_MODEL;
  let tokens = { input_tokens: 0, output_tokens: 0 };
  const results = await runCases(async (intent, canvas) => {
    const r = await askClaude({ apiKey: process.env.ANTHROPIC_API_KEY, model, intent, widgets: canvas, now, timeZone: golden.timeZone, timeoutMs: 40000 });
    tokens.input_tokens += r.usage?.input_tokens || 0;
    tokens.output_tokens += r.usage?.output_tokens || 0;
    return r.input;
  });
  const passed = score(`claude:${model}`, results);
  const n = results.length;
  console.log(`  ortalama token/sorgu: girdi ${Math.round(tokens.input_tokens / n)}, çıktı ${Math.round(tokens.output_tokens / n)}`);
  report.tokens = tokens;
  assert.ok(passed >= Math.ceil(n * 0.9), `Claude doğruluğu %90'ın altında: ${passed}/${n}`);
});

test.after(() => {
  mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../test-results/golden-report.json', import.meta.url), JSON.stringify(report, null, 2));
});
