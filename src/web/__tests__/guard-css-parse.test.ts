// ٩ ديسمبر ٢٠٢٦: الحراس اللي بتوقف النشر لازم تتجرّب في الاتجاهين — بتفشل على المدخل المكسور،
// وبتعدّي على السليم. قبل كده الحراس كانت بتعدّي على مدخلات مش مفهومة (ملف CSS بقوس ناقص،
// تقرير JSON تالف) وبتدّي إشارة خضرا كدابة.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const repo = process.cwd();
const run = (script: string, args: string[] = []) => {
  const r = spawnSync(process.execPath, [join(repo, script), ...args], { cwd: repo, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

const temps: string[] = [];
const tmpRoot = () => {
  const d = mkdtempSync(join(tmpdir(), 'guard-'));
  temps.push(d);
  return d;
};
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe('css-override-guard: ملف CSS مش قابل للتحليل', () => {
  it('بيفشل بصوت عالي ويقول الملف والسطر لما القوس ناقص', () => {
    const root = tmpRoot();
    mkdirSync(join(root, 'src', 'web'), { recursive: true });
    mkdirSync(join(root, 'scripts'), { recursive: true });
    // القوس بتاع [data-table-density="compact"] مش مقفول — نفس شكل العيب اللي عدّى في #98.
    writeFileSync(join(root, 'src', 'web', 'broken.css'), '[data-table-density="compact"] {\n  --pad: 2px;\n\n.billing-screen .card {\n  padding: var(--pad);\n}\n');
    writeFileSync(join(root, 'scripts', 'css-override-baseline.json'), JSON.stringify({ max: { overrides: 0, important_in_scope: 0, unclassified_root: 0 } }));
    const r = run('scripts/css-override-guard.mjs', ['--root', root]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('broken.css');
    expect(r.out).toMatch(/السطر|قوس/);
  });

  it('بيفشل على ملف مش قابل للتحليل حتى لو الأقواس متوازنة', () => {
    const root = tmpRoot();
    mkdirSync(join(root, 'src', 'web'), { recursive: true });
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'src', 'web', 'broken.css'), '.a { color red; }\n.b { padding: 1px }\n');
    writeFileSync(join(root, 'scripts', 'css-override-baseline.json'), JSON.stringify({ max: { overrides: 0, important_in_scope: 0, unclassified_root: 0 } }));
    const r = run('scripts/css-override-guard.mjs', ['--root', root]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('broken.css');
  });

  it('بيعدّي على ملف سليم', () => {
    const root = tmpRoot();
    mkdirSync(join(root, 'src', 'web'), { recursive: true });
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'src', 'web', 'ok.css'), '.billing-screen .invoice-grid { display: grid; }\n');
    writeFileSync(join(root, 'scripts', 'css-override-baseline.json'), JSON.stringify({ max: { overrides: 0, important_in_scope: 0, unclassified_root: 0 } }));
    const r = run('scripts/css-override-guard.mjs', ['--root', root]);
    expect(r.code).toBe(0);
  });

  it('بيعدّي على شجرة الريبو نفسها', () => {
    expect(run('scripts/css-override-guard.mjs').code).toBe(0);
  });
});

