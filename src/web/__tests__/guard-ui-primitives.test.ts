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

describe('ui-primitives-report: على كل PR مش على بوابة النشر بس', () => {
  it('بيفشل لما يتكتب fieldset خام جديد فوق السقف', () => {
    const root = tmpRoot();
    mkdirSync(join(root, 'src', 'web'), { recursive: true });
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'src', 'web', 'Broken.tsx'), 'export function Broken({ label }: { label: string }) {\n  return <fieldset><legend>{label}</legend><p>حالي</p></fieldset>;\n}\n');
    writeFileSync(join(root, 'scripts', 'ui-primitives-baseline.json'), JSON.stringify({ max: { raw_fieldset: 0 }, files: {}, max_state_text_exceptions: 0, state_text_exceptions: [] }));
    const r = run('scripts/ui-primitives-report.mjs', ['--root', root]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('raw_fieldset');
  });

  it('بيعدّي على شجرة الريبو نفسها', () => {
    expect(run('scripts/ui-primitives-report.mjs').code).toBe(0);
  });
});

