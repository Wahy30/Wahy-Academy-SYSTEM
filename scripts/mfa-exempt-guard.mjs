#!/usr/bin/env node
// حارس ٩ ديسمبر ٢٠٢٦: إعفاء التحقق بخطوتين (2FA) مايقدرش يبقى نشط برّه ستيدجنج.
//
// ليه حارس مش تعليق: الإعفاء كان قايمة أسماء في كود الإنتاج (`MFA_STAGING_EXEMPT_USERNAMES`) وفيها `mona`
// و`hisham`. اتشال وبقى إعداد بيئة في `wrangler.toml` تحت `[env.staging.vars]` بس. الخطر الباقي مش الكود،
// هو النشر: `APP_ENV` غلط أو إعداد اتنسخ للبرودكشن بيفتح حسابات بلا تحقق بخطوتين على نظام فيه فلوس وأسر.
// الحارس ده بيفشل البناء (exit 1) قبل أي نشر فيه الإعفاء في غير مكانه.
//
// الاستخدام: node scripts/mfa-exempt-guard.mjs [--toml <path>]... [--no-src]
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = process.cwd();
const problems = [];
const checked = [];

/** أقسام wrangler.toml: اسم القسم → { key: value } (القيم كنصوص). */
function parseToml(text) {
  const sections = new Map();
  let current = '';
  sections.set(current, new Map());
  for (const line of text.split('\n')) {
    const head = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (head) { current = head[1].trim(); if (!sections.has(current)) sections.set(current, new Map()); continue; }
    const kv = /^\s*([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(line);
    if (kv) sections.get(current).set(kv[1], kv[2] ?? kv[3] ?? '');
  }
  return sections;
}

const tomls = [];
const srcScans = !process.argv.includes('--no-src');
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--toml') tomls.push(resolve(root, process.argv[++i]));
}
if (!tomls.length) {
  tomls.push(join(root, 'wrangler.toml'));
  for (const f of readdirSync(root)) {
    if (/^wrangler\..+\.toml$/.test(f)) tomls.push(join(root, f));
  }
  for (const f of ['.dev.vars', '.env']) {
    if (existsSync(join(root, f))) tomls.push(join(root, f));
  }
}

const EXEMPT_KEY = 'MFA_STAGING_EXEMPT';
const STAGING_SECTION = 'env.staging.vars';

for (const path of tomls) {
  if (!existsSync(path)) { problems.push(`${relative(root, path) || path}: الملف مش موجود`); continue; }
  const label = relative(root, path) || path;
  const text = readFileSync(path, 'utf8');
  if (!text.includes('[') || !text.includes('=')) {
    // .dev.vars / .env: صيغة KEY=VALUE من غير أقسام — قسمها الفعلي هو الجذر.
    const sections = new Map([['', new Map()]]);
    for (const line of text.split('\n')) {
      const kv = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (kv) sections.get('').set(kv[1], kv[2].replace(/^["']|["']$/g, ''));
    }
    if (sections.get('').has(EXEMPT_KEY)) problems.push(`${label}: ${EXEMPT_KEY} موجود في ملف بيئة محلي — الإعفاء مكانه [${STAGING_SECTION}] بس`);
    checked.push(label);
    continue;
  }
  const sections = parseToml(text);
  checked.push(label);
  for (const [section, kv] of sections) {
    if (section === STAGING_SECTION) continue;
    if (kv.has(EXEMPT_KEY)) {
      problems.push(`${label}: ${EXEMPT_KEY} في [${section || 'جذر الملف'}] — مسموح في [${STAGING_SECTION}] بس. أي بيئة تانية هتفتح الإعفاء غلط.`);
    }
  }
  const prod = sections.get('env.production.vars');
  const staging = sections.get(STAGING_SECTION);
  if (prod) {
    const appEnv = prod.get('APP_ENV');
    if (appEnv !== 'production') problems.push(`${label}: [env.production.vars] APP_ENV = ${appEnv === undefined ? '(مش موجود)' : `"${appEnv}"`} — لازم "production" بالحرف، وإلا الإعفاء بيفتح على البرودكشن.`);
  }
  if (staging) {
    const appEnv = staging.get('APP_ENV');
    if (appEnv !== 'staging') problems.push(`${label}: [${STAGING_SECTION}] APP_ENV = ${appEnv === undefined ? '(مش موجود)' : `"${appEnv}"`} — لازم "staging" بالحرف.`);
  }
}

// الإعفاء مش قايمة أسماء في الكود: الاسم القديم أو أسماء الفحص مش مسموحين في ملفات المصدر (التستات مستثناة).
const SRC = join(root, 'src');
const BANNED = ['MFA_STAGING_EXEMPT_USERNAMES'];
const bannedNameHits = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (!/\.(ts|tsx|mjs|js)$/.test(entry)) continue;
    const rel = relative(root, full).split('\\').join('/');
    if (/\/__tests__\/|\.test\./.test(rel)) continue;
    const body = readFileSync(full, 'utf8');
    for (const key of BANNED) if (body.includes(key)) bannedNameHits.push(`${rel}: ${key}`);
    // اسم إعفاء مكتوب في الكود (مش في التست) = رجوع للقايمة القديمة.
    if (/['"`]qa_acct1['"`]/.test(body) && !rel.startsWith('src/seed')) bannedNameHits.push(`${rel}: اسم إعفاء مكتوب في الكود`);
  }
}
if (srcScans && existsSync(SRC)) {
  walk(SRC);
  checked.push('src/');
  for (const hit of bannedNameHits) problems.push(`إعفاء في الكود: ${hit}`);
  // الشرط في الكود لازم يفضل صريح: ستيدج **و** مش إنتاج.
  const auth = join(SRC, 'modules/core/auth.ts');
  if (!existsSync(auth)) problems.push('src/modules/core/auth.ts مش موجود — مفيش مكان لشرط الإعفاء');
  else {
    const body = readFileSync(auth, 'utf8');
    const fn = /export const mfaStagingExempt[\s\S]*?\n};/.exec(body)?.[0] ?? '';
    if (!fn) problems.push('mfaStagingExempt مش موجود في auth.ts — الحارس مش عارف يتحقق من الشرط');
    else {
      if (!/appEnv\s*!==\s*'staging'/.test(fn)) problems.push("mfaStagingExempt: شرط `appEnv !== 'staging'` مش موجود — الإعفاء ممكن يشتغل على بيئة تانية");
      if (!/isProductionEnv\(/.test(fn)) problems.push('mfaStagingExempt: شرط `!isProductionEnv(appEnv)` مش موجود — الشرط لازم يبقى صريح مش `=== \'staging\'` لوحده');
    }
  }
}

if (problems.length) {
  console.error('فشل حارس إعفاء 2FA — الإعفاء ممكن يبقى نشط برّه ستيدجنج:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`حارس إعفاء 2FA: تمام — الإعفاء في [${STAGING_SECTION}] بس، و[env.production.vars] APP_ENV="production".`);
console.log(`اتفحص: ${[...new Set(checked)].join(' · ')}`);
