// قياس QA البصري 6 ديسمبر 2026 على 6b464286:
// 390 — رسم لوحة المالك كان 560px جوه كارت 330px (سحب أفقي جوه الكارت، والـsvg بيبدأ من x=-200).
// 768 — جدول الاشتراكات 798px وجدول التجارب 768px جوه 704px، وعمود الإجراء اتقص (x=-33 و-3).
// القاعدتين دول حارس للتخطيط: القياس بالقاعدة نفسها، والأرقام قبل/بعد مقاسة على الستيدج بالبراوزر.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const reports = readFileSync(new NodeURL('../charts/charts.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');
const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');
const dash = readFileSync(new NodeURL('../ownerDashboard.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');

it('الرسم بيدخل في كارت أقل من 600px بدل ما يفرض 560px', () => {
  // القرار بالحاوية مش بالشاشة: فوق 960px لوحة المالك شبكة عمودين فكل كارت ~470px.
  expect(reports).toContain('.chart-line { width: 100%; overflow-x: auto; overflow-y: hidden; min-width: 0; max-width: 100%; container-type: inline-size; }');
  expect(reports).toContain('@container (max-width: 600px) { .chart-line svg { min-width: 100%; } }');
  // الأرضية 560px تفضل للكروت الواسعة بس.
  expect(reports).toContain('.chart-line svg { width: 100%; min-width: 560px; height: auto; display: block; max-height: 260px; }');
});

it('ترويسة كارت اللوحة بتلف بدل ما تعدي عرض الكارت', () => {
  expect(dash).toContain('.dash-panel > header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: .75rem; margin-bottom: .6rem; }');
});

it('عمود الإجراء في جداول الاشتراكات والتجارب بيتثبت على حد الحاوية في المقاسات المتوسطة', () => {
  expect(styles).toContain('.coordination-subscriptions .screen-table-scroll th:last-child, .coordination-subscriptions .screen-table-scroll td:last-child, .coordination-trials .screen-table-scroll th:last-child, .coordination-trials .screen-table-scroll td:last-child { position: sticky; inset-inline-end: 0; z-index: var(--z-head); background: var(--surface); box-shadow: 6px 0 8px -6px color-mix(in srgb, var(--c-text-strong) 20%, transparent); }');
  // بيتلغي في كروت الموبايل: القاعدة محصورة بين 641 و960.
  expect(styles).toContain('@media (min-width: 641px) and (max-width: 960px) { .coordination-subscriptions .screen-table-scroll th:last-child');
});
