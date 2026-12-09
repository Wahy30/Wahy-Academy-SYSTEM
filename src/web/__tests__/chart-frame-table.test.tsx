import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChartFrame } from '../charts/Charts';

/**
 * نفس pattern `field-group-markup`: الجدول اللي بيتولّد جوّه `ChartFrame` لازم يكون نفس ماركب
 * `<table aria-label>` المكتوب بإيد بالحرف — عشان تحويل الشاشات التلاتة (DecisionMetrics ·
 * OwnerCharts ×2) مايغيّرش أي بيكسل.
 */
describe('ChartFrame generated table', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('مطابق حرفيًا لجدول مكتوب بإيد', async () => {
    await act(async () => {
      root.render(
        <ChartFrame id="t" label="قمع التحويل" columns={['المرحلة', 'العدد']} rows={[['أ', '١'], ['ب', '٢']]}>
          <div />
        </ChartFrame>,
      );
    });
    const toggle = host.querySelector('button')!;
    await act(async () => { toggle.click(); });
    const generated = host.querySelector('table')!.outerHTML;
    const byHand = renderToStaticMarkup(
      <table aria-label="قمع التحويل">
        <thead><tr><th>المرحلة</th><th>العدد</th></tr></thead>
        <tbody><tr><td>أ</td><td>١</td></tr><tr><td>ب</td><td>٢</td></tr></tbody>
      </table>,
    );
    expect(generated).toBe(byHand);
  });
});
