// قاعدة أحمد 7 ديسمبر 2026: سبب الزرار المقفول نص ظاهر، مش tooltip — وقاعدة واحدة في المكان المشترك.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReasonedButton } from '../ui/disabled-reason';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('سبب الزرار المقفول', () => {
  it('بيتعرض كنص ظاهر تحت الزرار، ومربوط بيه بـaria-describedby', async () => {
    await act(async () => root.render(<ReasonedButton reason="مفيش متبقي ومفيش مبلغ مدفوع." reasonId="inv-credit-note" disabled>إضافة إشعار دائن</ReasonedButton>));
    const button = host.querySelector('button')!;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBe('inv-credit-note');
    const line = host.querySelector('#inv-credit-note')!;
    expect(line.tagName).toBe('P');
    expect(line.textContent).toBe('مفيش متبقي ومفيش مبلغ مدفوع.');
    expect(line.getAttribute('role')).toBe('status');
  });

  it('من غير سبب مفيش سطر فاضي', async () => {
    await act(async () => root.render(<ReasonedButton reason={null} reasonId="x">حفظ</ReasonedButton>));
    expect(host.querySelector('#x')).toBeNull();
    expect(host.textContent).toBe('حفظ');
  });
});
// الحارس: أي ملف بيربط زرار مقفول بسبب لازم يعرض السطر الظاهر كمان (مش title بس).
it('كل شاشة بتستخدم reasonAttrs بترندر السبب الظاهر', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name) && !full.includes('__tests__') && !full.endsWith('disabled-reason.tsx')) files.push(full);
    }
  };
  walk('src');
  const offenders = files.filter(f => {
    const text = readFileSync(f, 'utf8');
    // الملفات اللي بترجّع props بس بتعلن استثنائها صراحةً، والمكان اللي بيرندر بيسجّل السطر الظاهر.
    if (text.includes('disabled-reason: props factory')) return false;
    // السطر الظاهر ممكن يكون `DisabledReason` أو `ReasonedButton` أو بلوك الأسباب الموحّد في الشاشة.
    return text.includes('reasonAttrs(') && !text.includes('<DisabledReason') && !text.includes('<ReasonedButton') && !text.includes('className="disabled-reason"');
  });
  expect(offenders).toEqual([]);
});
