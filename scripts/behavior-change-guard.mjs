#!/usr/bin/env node
// حارس تغيير السلوك — **تحذير استكشافي، مش بوابة.**
//
// الحكاية كاملة (٨ ديسمبر ٢٠٢٦): كوميت `ca9edb26` («Expenses: نقل حقل المبلغ لـTextField») شال
// بلوك تأكيد تسجيل الصفر اللي `8501c1f8` (0139) ضافه — `blockReason` + `data-zero-spend` +
// `CheckField`. التست اللي بيحرس السلوك ده فضل موجود وأحمر، وهو اللي كشف العيب.
//
// الفكرة الأولانية كانت حارس بيمنع: اعدّ الرموز اللي بتشترط سلوك في الـdiff، واقفل لو اتشالت من
// غير سطر `Behavior-Change:` في رسالة الكوميت. اتقاس على آخر ٣٠٠ كوميت فطلع:
//   • ٧ رموز مع بعض: ٦ تحذيرات، واحد حقيقي = دقة ١٧٪.
//   • `data-*` لوحده: ٤ تحذيرات، ٣ غلط (الرمز بينتقل جوه مكوّن مشترك في موجات تحويل الحقول).
//   • `required` و`min=/max=`: ٠٪. `readOnly` و`validation-call`: صفر تحذيرات.
//   • `blockReason` + `CheckField`: ٣ تحذيرات في ٣٠٠ كوميت، ٢ حقيقي = **٦٧٪ على عيّنة التصميم** — والقياس خارجها طلع صفر عيّنة (٢ كوميت من ٦٢ لمسوا الرمز)، فالدقة غير محددة.
// وبعد استثناء سطور التعليق (سطر تعليق فيه اسم الرمز مش حذف سلوك — `5c5a847` كان تحذير غلط سببه
// تعليق): تحذير واحد على نفس الـ٣٠٠، وهو العيب الحقيقي. الرقم ده مقيس على نفس العيّنة اللي
// الفلتر اتصمّم عليها، فمحتاج مدى كوميتات تاني يتأكد قبل ما نثق فيه.
// فالقرار (أحمد، ٨ ديسمبر): الرمزين دول بس، **تحذير في لوج النشر، ومش بوابة**. السكربت ده بيرجع
// 0 دايمًا. لو حد وصّله بقفل بيوقف البناء، ده غلط وميترجعش.
//
// المرشح التاني اللي اتقاس واتقفل: كوميت بيحذف `expect()` من غير ما يضيف وبيعدّل مصدر في نفس
// الكوميت — ٢ في ٣٠٠، واحد منهم حارس اتوسّع مش سلوك ضاع. مش مستاهل.
//
// الاستخدام:
//   node scripts/behavior-change-guard.mjs                    // آخر ١٠٠ كوميت
//   node scripts/behavior-change-guard.mjs --count 300
//   node scripts/behavior-change-guard.mjs --commit <sha>     // كوميت واحد (اللي بوابة النشر بتناديه)
//   node scripts/behavior-change-guard.mjs --json
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const json = args.includes('--json');
function opt(name, fallback) {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
}
const count = Number(opt('--count', '100'));
const single = opt('--commit', null);

// الرمزين اللي عدّوا القياس. أي رمز تاني بيتضاف هنا بسطر واحد + رقم يقوله ليه.
const TOKENS = [
  { key: 'blockReason', re: /\bblockReason\b/ },
  { key: 'CheckField', re: /\bCheckField\b/ },
];

function git(argv) {
  return execFileSync('git', argv, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function isTestFile(path) {
  return /\.test\.[tj]sx?$/.test(path) || /\.spec\.[tj]sx?$/.test(path) || path.includes('__tests__/');
}
function isStyleFile(path) {
  return path.endsWith('.css');
}

const shas = single
  ? [git(['rev-parse', single]).trim()]
  : git(['log', '--no-merges', '--no-color', `-n${count}`, '--format=%H']).split('\n').filter(Boolean);

const warnings = [];
for (const sha of shas) {
  const subject = git(['log', '-1', '--format=%s', sha]).trim();
  const diff = git(['show', '--no-color', '-M', '-U0', '--format=', sha, '--', 'src']);
  let file = '';
  let oldLine = 0;
  const removed = [];   // { file, line, token, text }
  const added = new Map(); // token -> count
  for (const line of diff.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      continue;
    }
    if (line.startsWith('+++ b/')) {
      file = line.slice(6);
      continue;
    }
    if (line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')) continue;
    if (isTestFile(file) || isStyleFile(file)) continue;
    if (line.startsWith('-')) {
      const body = line.slice(1);
      // سطر تعليق فيه اسم الرمز مش حذف سلوك — `5c5a847` كان تحذير غلط سببه تعليق.
      if (/^\s*(\/\/|\*|\/\*)/.test(body)) { oldLine += 1; continue; }
      for (const { key, re } of TOKENS) {
        if (re.test(body)) removed.push({ file, line: oldLine, token: key, text: body.trim().slice(0, 120) });
      }
      oldLine += 1;
    } else if (line.startsWith('+')) {
      const body = line.slice(1);
      for (const { key, re } of TOKENS) {
        if (re.test(body)) added.set(key, (added.get(key) ?? 0) + 1);
      }
    }
  }
  // الرمز اللي اتشال واتزاد في نفس الكوميت بنفس العدد أو أكتر = اتنقل، مش اتشال.
  const counts = new Map();
  for (const r of removed) counts.set(r.token, (counts.get(r.token) ?? 0) + 1);
  const net = new Map();
  for (const [token, n] of counts) net.set(token, Math.max(0, n - (added.get(token) ?? 0)));
  if ([...net.values()].every((n) => n === 0)) continue;
  const kept = [];
  for (const r of removed) {
    if ((net.get(r.token) ?? 0) > 0) {
      kept.push(r);
      net.set(r.token, net.get(r.token) - 1);
    }
  }
  warnings.push({ sha: sha.slice(0, 12), subject, hits: kept });
}

if (json) {
  console.log(JSON.stringify({ scanned: shas.length, warnings: warnings.length, commits: warnings }, null, 2));
} else {
  console.log('تحذير استكشافي — دقته غير محددة، مش بوابة. بيرجع 0 دايمًا.');
  console.log('(استثناء سطور التعليق من القياس: تحذير واحد على نفس الـ٣٠٠ — نفس العيّنة اللي اتصمّم عليها الفلتر، محتاج مدى تاني.)');
  console.log(`الرموز: ${TOKENS.map((t) => t.key).join(' · ')} · كوميتات مفحوصة: ${shas.length}`);
  console.log('');
  if (warnings.length === 0) console.log('مفيش حذف لرموز السلوك في المدى ده.');
  for (const w of warnings) {
    console.log(`${w.sha}  ${w.subject.slice(0, 90)}`);
    for (const h of w.hits) {
      console.log(`    ${h.file}:${h.line}  [${h.token}]  ${h.text}`);
    }
    console.log('');
  }
  console.log(`كوميتات فيها حذف صافي: ${warnings.length} من ${shas.length} — للمراجعة اليدوية بس.`);
}
process.exit(0);
