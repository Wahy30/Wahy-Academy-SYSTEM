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

describe('report.mjs: تقرير JSON تالف', () => {
  const valid = JSON.stringify({
    numTotalTests: 1,
    numFailedTests: 0,
    testResults: [{ name: '/x/test/a.test.ts', status: 'passed', assertionResults: [{ title: 't', status: 'passed', duration: 1 }] }],
  });

  it('بيفشل البيلد لما تقرير شارد مش JSON صالح', () => {
    const dir = tmpRoot();
    writeFileSync(join(dir, 'worker-1.json'), valid);
    writeFileSync(join(dir, 'web-1.json'), '{ "numTotalTests": 3, "testResults": [');
    const r = run('scripts/ci/report.mjs', [dir, '{"worker":1,"web":1}']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('غير قابلة للقراءة');
    expect(r.out).toContain('web-1.json');
  });

  it('بيعدّي لما كل التقارير سليمة', () => {
    const dir = tmpRoot();
    writeFileSync(join(dir, 'worker-1.json'), valid);
    const r = run('scripts/ci/report.mjs', [dir, '{"worker":1}']);
    expect(r.code).toBe(0);
  });
});
