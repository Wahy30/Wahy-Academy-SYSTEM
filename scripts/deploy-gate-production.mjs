#!/usr/bin/env node
// بوابة النشر على production — **فوق** scripts/deploy-gate.mjs، مش بدلها.
//
// ليه: deploy-gate.mjs بيتحقق من الكوميت والشجرة والإيصال المحلي والحراس، بس مش بيسأل
// GitHub لو الكوميت ده عدّى CI أصلًا، ومش بيشغّل typecheck. البوابة دي بتضيف الاتنين
// وبعدين بتسلّم لـdeploy-gate.mjs زي ما هو (فالحراس ما اتلمسوش).
//
// مفيش --force ولا أي طريقة تتخطى فحص. لو الإيصال مش مطابق للكوميت: رفض فوري.
//
//   node scripts/deploy-gate-production.mjs [--sha <commit>] [--repo <owner/name>]
//
// بيقرا GITHUB_TOKEN لو موجود (ريبو خاص). على ريبو عام مش محتاج توكن.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

const repo = argValue('--repo') ?? 'Wahy30/Wahy-Academy-SYSTEM';
const resultsDir = process.env.KNOWN_FAILURES_RESULTS ?? join(root, 'suite-results');
const receiptFile = join(resultsDir, 'known-failures.receipt.json');
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '';

const problems = [];
const notes = [];
const problem = (msg) => problems.push(msg);

const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const gitOut = (args) => (git(args).stdout ?? '').trim();
const head = gitOut(['rev-parse', 'HEAD']);
const tree = gitOut(['rev-parse', 'HEAD^{tree}']);
const target = argValue('--sha') ?? head;
const short = (s) => String(s ?? '').slice(0, 12);

// ── ١) الشجرة والكوميت (محلي، فوري) ─────────────────────────────────────────
const dirty = gitOut(['status', '--porcelain', '--untracked-files=no']);
if (dirty) {
  problem('في ملفات متعقَّبة متعدَّلة — اللي هيتنشر مش الكوميت اللي هيتفحص.');
  for (const line of dirty.split('\n').slice(0, 10)) notes.push(`  ${line}`);
}
if (target !== head) {
  problem(`HEAD (${short(head)}) ≠ الكوميت المطلوب (${short(target)}).`);
}
const remoteBranches = gitOut(['branch', '-r', '--contains', target])
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.includes('->'));
if (remoteBranches.length === 0) {
  problem(`الكوميت ${short(target)} مش موجود على أي فرع ريموت — GitHub عمره ما شافه.`);
}

// ── ٢) إيصال CI مربوط بالكوميت (قبل أي حاجة غالية) ─────────────────────────
// الإيصال اللي بيتنشر على أساسه لازم يكون اتعمل على **نفس** الكوميت.
// مصدرين مقبولين: إيصال CI في artifacts الـrun بتاع الكوميت، أو إيصال محلي مطابق
// للكوميت والشجرة والبيسلاين. أي إيصال تاني (قديم) = رفض، مفيش تجاهل ومفيش --force.
const api = async (path) => {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'wahy-deploy-gate-production',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return res.json();
};

let ciReceipt = null;
try {
  const runs = await api(`/repos/${repo}/actions/runs?head_sha=${target}&per_page=30`);
  for (const run of runs.workflow_runs ?? []) {
    if (run.head_sha !== target) continue;
    const arts = await api(`/repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`);
    const hit = (arts.artifacts ?? []).find((a) => a.name === 'known-failures-receipt' && !a.expired && a.size_in_bytes > 0);
    if (hit) {
      ciReceipt = { run: run.id, workflow: run.name, artifact: hit.id, bytes: hit.size_in_bytes, created: hit.created_at };
      break;
    }
  }
} catch (e) {
  problem(`مش قادر أقرا حالة الـCI من GitHub: ${e.message} — والفحص مش هيعدّي على العميان.`);
}

if (!ciReceipt && problems.length === 0) {
  problem(`مفيش إيصال CI للكوميت ${short(target)} — مفيش run على GitHub فيه known-failures-receipt. مفيش نشر.`);
}

let localReceipt = null;
if (existsSync(receiptFile)) {
  try {
    localReceipt = JSON.parse(readFileSync(receiptFile, 'utf8'));
  } catch (e) {
    problem(`إيصال محلي مش مقروء (${receiptFile}): ${e.message}`);
  }
  if (localReceipt) {
    const baselinePath = join(root, 'scripts', 'known-failures.json');
    const baselineHash = existsSync(baselinePath)
      ? createHash('sha256').update(readFileSync(baselinePath)).digest('hex')
      : null;
    const stale = [];
    if (localReceipt.commit !== target) stale.push(`الكوميت ${short(localReceipt.commit)} ≠ ${short(target)}`);
    if (localReceipt.tree !== tree) stale.push(`الشجرة ${short(localReceipt.tree)} ≠ ${short(tree)}`);
    if (baselineHash && localReceipt.baseline_sha256 !== baselineHash) stale.push('بصمة البيسلاين اتغيّرت بعد الإيصال');
    if (stale.length) {
      if (ciReceipt) {
        notes.push(`إيصال محلي قديم اتجاهل (${stale.join(' · ')}) — الاعتماد على إيصال CI للـrun ${ciReceipt.run}.`);
      } else {
        problem(`الإيصال المحلي مش مطابق: ${stale.join(' · ')}.`);
      }
    }
  }
} else if (!ciReceipt) {
  problem(`مفيش إيصال محلي في ${receiptFile} ومفيش إيصال CI — مفيش دليل إن السويت عدّت على الكوميت ده.`);
}

// ── ٣) check-runs على GitHub للكوميت نفسه ───────────────────────────────────
const REQUIRED = ['typecheck', 'known-failures', 'report'];
let checkSummary = null;
if (problems.length === 0) {
  try {
    const cr = await api(`/repos/${repo}/commits/${target}/check-runs?per_page=100`);
    const runs = cr.check_runs ?? [];
    if (runs.length === 0) {
      problem(`الكوميت ${short(target)} عليه صفر check على GitHub — CI عمره ما شاف الكوميت ده.`);
    } else {
      const bad = runs.filter((r) => r.status !== 'completed' || r.conclusion !== 'success');
      const names = new Set(runs.map((r) => r.name));
      const missing = REQUIRED.filter((n) => !names.has(n));
      if (bad.length) {
        problem(`${bad.length} check مش أخضر: ${bad.slice(0, 6).map((r) => `${r.name}=${r.conclusion ?? r.status}`).join(' · ')}`);
      }
      if (missing.length) {
        problem(`مفيش check بالاسم: ${missing.join(' · ')} (لازم CI كامل، مش حراس بس).`);
      }
      checkSummary = `${runs.length} check — كلهم success`;
    }
  } catch (e) {
    problem(`مش قادر أقرا check-runs: ${e.message}`);
  }
}

if (problems.length) {
  console.error('✖ بوابة الإنتاج رفضت:');
  for (const p of problems) console.error(`  - ${p}`);
  for (const n of notes) console.error(n);
  console.error('مفيش نشر. (مفيش --force في البوابة دي.)');
  process.exit(1);
}

console.log(`✔ الكوميت ${short(target)} على فرع ريموت: ${remoteBranches[0]}`);
console.log(`✔ إيصال CI: ${ciReceipt ? `run ${ciReceipt.run} (${ciReceipt.workflow}) — artifact ${ciReceipt.artifact} (${ciReceipt.bytes} بايت)` : 'مفيش (اعتماد على الإيصال المحلي المطابق)'}`);
console.log(`✔ ${checkSummary}`);
for (const n of notes) console.log(`  ${n}`);

// ── ٤) typecheck (نفس أمر الـCI: التلاتة) ───────────────────────────────────
const tc = spawnSync('npm', ['run', 'typecheck'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
if (tc.status !== 0) {
  const out = `${tc.stdout ?? ''}${tc.stderr ?? ''}`.trim().split('\n');
  console.error(`✖ typecheck فشل (exit=${tc.status ?? 1}):`);
  for (const line of out.slice(-15)) console.error(`  ${line}`);
  console.error('مفيش نشر.');
  process.exit(1);
}
console.log('✔ typecheck صفر أخطاء (worker + web + test).');

// ── ٥) تسليم لبوابة الريبو نفسها: الحراس + الفاشل المعروف + الإيصال ─────────
const gate = spawnSync(process.execPath, [join(root, 'scripts', 'deploy-gate.mjs')], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, KNOWN_FAILURES_RESULTS: resultsDir },
});
const gateOut = `${gate.stdout ?? ''}${gate.stderr ?? ''}`.trim();
if (gate.status !== 0) {
  console.error('✖ بوابة الريبو (deploy-gate.mjs) فشلت:');
  console.error(gateOut.split('\n').slice(-20).join('\n'));
  console.error('مفيش نشر.');
  process.exit(1);
}
console.log(gateOut.split('\n').slice(-1)[0] ?? '');

console.log('✔ كل بوابات الإنتاج خضرا — النشر مسموح.');
