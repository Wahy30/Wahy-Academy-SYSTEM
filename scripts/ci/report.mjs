#!/usr/bin/env node
// يجمّع تقارير الشاردز في تقرير واحد: كام ملف، كام عدّى، كام فشل، واسم كل فاشل.
import { readdirSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'reports';
const expected = JSON.parse(process.argv[3] || '{"worker":16,"web":4}');

let entries = [];
try {
  entries = readdirSync(dir);
} catch {
  entries = [];
}

const shards = new Map(); // key -> {files:[], meta}
// ٩ ديسمبر ٢٠٢٦: تقرير JSON تالف = فشل صريح. قبل كده كان بيتسجل في الشارد وبيعدّي،
// فبيلد كامل كان ممكن يبقى أخضر ونتايج شارد مش مقروءة أصلًا.
const badReports = [];
for (const name of entries) {
  if (!name.endsWith('.json') || name.endsWith('.meta.json')) continue;
  const key = name.replace(/\.json$/, '');
  let data;
  try {
    data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  } catch (e) {
    badReports.push(`${name}: ${e.message}`);
    shards.set(key, { error: `تقرير غير صالح: ${e.message}`, files: [] });
    continue;
  }
  const files = (data.testResults || []).map((f) => ({
    path: f.name.replace(/^.*\/wahy-academy-system\//, ''),
    status: f.status,
    tests: f.assertionResults?.length ?? 0,
    failedTests: (f.assertionResults || []).filter((a) => a.status === 'failed').map((a) => a.title),
    ms: Math.round((f.endTime || 0) - (f.startTime || 0)),
  }));
  shards.set(key, { files, numTests: data.numTotalTests ?? 0, numFailedTests: data.numFailedTests ?? 0 });
}
for (const name of entries) {
  if (!name.endsWith('.meta.json')) continue;
  const key = name.replace(/\.meta\.json$/, '');
  const meta = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const s = shards.get(key) || { files: [] };
  s.meta = meta;
  shards.set(key, s);
}

const lines = [];
const allFiles = [];
const failedFiles = [];
const failedTests = [];
for (const [key, s] of [...shards.entries()].sort()) {
  for (const f of s.files || []) {
    allFiles.push(f);
    if (f.status !== 'passed') {
      failedFiles.push(f.path);
      for (const t of f.failedTests) failedTests.push(`${f.path} :: ${t}`);
    }
  }
}

const missing = [];
for (const [suite, n] of Object.entries(expected)) {
  for (let i = 1; i <= n; i++) {
    if (!shards.has(`${suite}-${i}`)) missing.push(`${suite}-${i}`);
  }
}

const wallMs = [...shards.values()].map((s) => s.meta?.wallMs || 0);
const slowest = [...shards.entries()]
  .map(([k, s]) => [k, s.meta?.wallMs || 0, (s.files || []).length])
  .sort((a, b) => b[1] - a[1]);

lines.push('## تقرير السويت الكاملة');
lines.push('');
lines.push(`- الملفات: **${allFiles.length}** — عدّت: **${allFiles.filter((f) => f.status === 'passed').length}** — فشلت: **${failedFiles.length}**`);
lines.push(`- الشاردز: ${shards.size} (متوقع ${Object.values(expected).reduce((a, b) => a + b, 0)})${missing.length ? ` — ناقص: ${missing.join(', ')}` : ''}`);
lines.push(`- أبطأ شارد: ${slowest[0] ? `${slowest[0][0]} ${Math.round(slowest[0][1] / 1000)}s` : '—'} — إجمالي زمن الشاردز: ${Math.round(wallMs.reduce((a, b) => a + b, 0) / 1000)}s`);
lines.push('');
lines.push('| شارد | ملفات | زمن | فشل |');
lines.push('|---|---|---|---|');
for (const [k, ms, n] of slowest) {
  const s = shards.get(k);
  const fails = (s.files || []).filter((f) => f.status !== 'passed').length;
  lines.push(`| ${k} | ${n} | ${Math.round(ms / 1000)}s | ${fails} |`);
}
lines.push('');
if (failedFiles.length) {
  lines.push('### ملفات فاشلة');
  lines.push('');
  for (const p of [...new Set(failedFiles)].sort()) lines.push(`- \`${p}\``);
  lines.push('');
  lines.push('### تستات فاشلة');
  lines.push('');
  for (const t of failedTests) lines.push(`- ${t}`);
} else {
  lines.push('لا يوجد فاشل.');
}
if (badReports.length) {
  lines.push('');
  lines.push('### تقارير غير قابلة للقراءة (فشل صريح)');
  lines.push('');
  for (const b of badReports) lines.push(`- ${b}`);
}

const text = lines.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
if (failedFiles.length || missing.length || badReports.length) process.exit(1);
