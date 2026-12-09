// حارس ٩ ديسمبر ٢٠٢٦: الإعفاء من التحقق بخطوتين مايقدرش يبقى نشط برّه ستيدجنج.
// الحارس نفسه سكربت في guards.yml (`node scripts/mfa-exempt-guard.mjs`) — والتستات دي بتثبت إنه بيفشل فعلًا
// على الإعدادات الغلط، مش بيطبع تحذير. الشجرة بتتبني في مجلد مؤقت، فالتست مش معتمد على wrangler.toml الحقيقي.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = process.cwd();
const script = join(repoRoot, 'scripts', 'mfa-exempt-guard.mjs');

/** يشغّل الحارس على toml مؤقت (من غير فحص src، اللي ليه حالته الخاصة). */
function run(toml: string) {
  const dir = mkdtempSync(join(tmpdir(), 'mfa-guard-'));
  const path = join(dir, 'wrangler.toml');
  writeFileSync(path, toml, 'utf8');
  const r = spawnSync(process.execPath, [script, '--toml', path, '--no-src'], { encoding: 'utf8', cwd: repoRoot });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const PROD = `[env.production.vars]\nAPP_ENV = "production"\n`;
const STAGING = `[env.staging.vars]\nAPP_ENV = "staging"\nMFA_STAGING_EXEMPT = "qa_acct1,qa_role_admin"\n`;

describe('حارس إعفاء 2FA — إعداد البيئة', () => {
  it('الإعداد في [env.staging.vars] بس → بيعدّي (exit 0)', () => {
    const r = run(PROD + STAGING);
    expect(r.out).toContain('تمام');
    expect(r.status).toBe(0);
  });

  it('الإعداد منسوخ في [env.production.vars] → بيفشل (exit 1) وبيسمّي القسم', () => {
    const bad = `[env.production.vars]\nAPP_ENV = "production"\nMFA_STAGING_EXEMPT = "qa_acct1"\n` + STAGING;
    const r = run(bad);
    expect(r.status).toBe(1);
    expect(r.out).toContain('env.production.vars');
    expect(r.out).toContain('MFA_STAGING_EXEMPT');
  });

  it('الإعداد في [vars] الافتراضية → بيفشل', () => {
    const r = run(`[vars]\nAPP_ENV = "local"\nMFA_STAGING_EXEMPT = "qa_acct1"\n` + PROD + STAGING);
    expect(r.status).toBe(1);
    expect(r.out).toContain('[vars]');
  });

  it('APP_ENV على الإنتاج مش "production" → بيفشل (ده الغلط اللي بيفتح الإعفاء)', () => {
    const r = run(`[env.production.vars]\nAPP_ENV = "staging"\n` + STAGING);
    expect(r.status).toBe(1);
    expect(r.out).toContain('APP_ENV');
    expect(r.out).toContain('production');
  });

  it('APP_ENV ناقص خالص في قسم الإنتاج → بيفشل', () => {
    const r = run(`[env.production.vars]\nDB = "x"\n` + STAGING);
    expect(r.status).toBe(1);
    expect(r.out).toContain('(مش موجود)');
  });

  it('APP_ENV على الستيدج مش "staging" → بيفشل', () => {
    const r = run(PROD + `[env.staging.vars]\nAPP_ENV = "prod"\nMFA_STAGING_EXEMPT = "qa_acct1"\n`);
    expect(r.status).toBe(1);
  });
});

describe('حارس إعفاء 2FA — الشجرة الحقيقية', () => {
  it('wrangler.toml و src/ في المستودع بيعدّوا', () => {
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: repoRoot });
    expect(`${r.stdout}${r.stderr}`).toContain('تمام');
    expect(r.status).toBe(0);
  });
});
