// حارس `--update` في سكريبت اللايرينج (٩ ديسمبر ٢٠٢٦): البيسلاين بينزل بس، والزيادة مسار صريح بسبب مكتوب.
//
// ليه تست مش «إثبات بالتشغيل»: قبل كده الحارس ده اتأكد بتشغيل يدوي على الشجرة الحقيقية — يعني حارس
// من غير تست، وأي تعديل جاي ممكن يرجّع السلوك القديم في السكوت. السكريبت مالوش `--root` فمقدرش
// يتشغّل على شجرة مؤقتة؛ `--root` اتضاف في نفس الكوميت عشان التستات دي تشتغل على شجرة صغيرة
// فيها مخالفة واحدة محسوبة (web→domain = 1) بدل ما تعتمد على أرقام الشجرة الحقيقية.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new NodeURL('../', import.meta.url));
const scriptPath = join(repoRoot, 'scripts', 'layering-report.mjs');

const ZERO_COUNTS = {
  'web→domain': 0, 'domain→web': 0, 'core→web': 0, 'core→domain': 0, 'domain→domain': 0,
  'domain→web:app': 0, 'core→web:app': 0, 'domain→web:layer1': 0, 'core→web:layer1': 0,
};

function baselineWith(counts: Record<string, number> = {}) {
  return {
    measured_at: 'test', provisional: false, schema: 2, note: 'تست',
    counts: { ...ZERO_COUNTS, ...counts },
    totals: { modulesToWeb: 0, modulesToWebApp: 0, modulesToWebLayer1: 0, webToModules: 0, coreToModules: 0, domainToDomain: 0 },
  };
}

/** شجرة صغيرة فيها مخالفة واحدة محسوبة: شاشة في src/web بتستورد من موديول ← web→domain = 1. */
function makeTree(counts?: Record<string, number>) {
  const dir = mkdtempSync(join(tmpdir(), 'layering-guard-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'src', 'web'), { recursive: true });
  mkdirSync(join(dir, 'src', 'modules', 'subscriptions'), { recursive: true });
  writeFileSync(join(dir, 'scripts', 'layering-report.mjs'), readFileSync(scriptPath, 'utf8'));
  writeFileSync(join(dir, 'src', 'modules', 'subscriptions', 'queries.ts'), 'export const q = 1;\n');
  writeFileSync(join(dir, 'src', 'web', 'Screen.tsx'), "import { q } from '../modules/subscriptions/queries';\nexport const s = q;\n");
  writeFileSync(join(dir, 'scripts', 'layering-baseline.json'), `${JSON.stringify(baselineWith(counts), null, 2)}\n`);
  return dir;
}

function run(dir: string, extra: string[] = []) {
  const r = spawnSync(process.execPath, [join(dir, 'scripts', 'layering-report.mjs'), '--root', dir, ...extra], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

const readCounts = (dir: string) => JSON.parse(readFileSync(join(dir, 'scripts', 'layering-baseline.json'), 'utf8')).counts;

describe('حارس --update: البيسلاين بينزل بس', () => {
  it('يرفض الزيادة ويخرج بـ1 ويسمّي الرقم اللي زاد', () => {
    const dir = makeTree(); // البيسلاين 0 والشجرة 1
    const r = run(dir, ['--update']);
    expect(r.status).toBe(1);
    expect(r.err).toContain('ده تدهور مش تحديث');
    expect(r.err).toContain('web→domain 0→1');
  });

  it('يرفض الزيادة ومبيكتبش البيسلاين خالص', () => {
    const dir = makeTree();
    run(dir, ['--update']);
    expect(readCounts(dir)['web→domain']).toBe(0);
  });

  it('--allow-increase من غير --reason مرفوض', () => {
    const dir = makeTree();
    const r = run(dir, ['--update', '--allow-increase']);
    expect(r.status).toBe(1);
    expect(r.err).toContain('من غير --reason');
    expect(readCounts(dir)['web→domain']).toBe(0);
  });

  it('--allow-increase مع --reason بيكتب البيسلاين والسبب جوّاه', () => {
    const dir = makeTree();
    const r = run(dir, ['--update', '--allow-increase', '--reason', 'سبب اختباري مكتوب']);
    expect(r.status).toBe(0);
    expect(readCounts(dir)['web→domain']).toBe(1);
    const note = JSON.parse(readFileSync(join(dir, 'scripts', 'layering-baseline.json'), 'utf8')).note as string;
    expect(note).toContain('ترخية صريحة');
    expect(note).toContain('سبب اختباري مكتوب');
  });

  it('النزول مسموح من غير أي علم', () => {
    const dir = makeTree({ 'web→domain': 5 });
    const r = run(dir, ['--update']);
    expect(r.status).toBe(0);
    expect(readCounts(dir)['web→domain']).toBe(1);
  });

  it('مفيش تغيير = مفيش فشل', () => {
    const dir = makeTree({ 'web→domain': 1 });
    const r = run(dir, ['--update']);
    expect(r.status).toBe(0);
    expect(readCounts(dir)['web→domain']).toBe(1);
  });
});
