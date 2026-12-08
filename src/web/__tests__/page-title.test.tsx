// م٤: عنوان الصفحة — اسم المسار من الشريط، ولما المسار يبقى سجل الشاشة بتحط اسم السجل من الداتا.
// القاعدة اللي اتفقنا عليها لصفحة تقرير التقدم: الاسم من الداتا لما تبقى موجودة، ونص عام لما لأ.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PageHeader } from '../ui/components';
import { PageTitleProvider, useRecordTitle } from '../page-title';

function RecordScreen({ title }: { title: string | null }) {
  useRecordTitle(title);
  return <PageHeader />;
}

describe('عنوان الصفحة ملك المسار، واسم السجل من الداتا', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
  const heading = () => host.querySelector('h2')?.textContent ?? null;

  it('من غير داتا: العنوان هو اسم المسار', async () => {
    await act(async () => { root.render(<PageTitleProvider route="تقرير تقدم"><RecordScreen title={null} /></PageTitleProvider>); });
    expect(heading()).toBe('تقرير تقدم');
  });

  it('مع الداتا: اسم السجل هو العنوان، ولما الداتا تقفل بيرجع لاسم المسار', async () => {
    await act(async () => { root.render(<PageTitleProvider route="تقرير تقدم"><RecordScreen title="تقرير سلمى · 2026-12" /></PageTitleProvider>); });
    expect(heading()).toBe('تقرير سلمى · 2026-12');
    await act(async () => { root.render(<PageTitleProvider route="تقرير تقدم"><RecordScreen title={null} /></PageTitleProvider>); });
    expect(heading()).toBe('تقرير تقدم');
  });

  it('اسم سجل قديم ما بيلزقش على مسار جديد', async () => {
    await act(async () => { root.render(<PageTitleProvider route="تقرير تقدم"><RecordScreen title="تقرير سلمى · 2026-12" /></PageTitleProvider>); });
    expect(heading()).toBe('تقرير سلمى · 2026-12');
    await act(async () => { root.render(<PageTitleProvider route="تقارير التقدم"><RecordScreen title={null} /></PageTitleProvider>); });
    expect(heading()).toBe('تقارير التقدم');
  });
});
