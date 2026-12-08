// قرار أحمد ٨ ديسمبر ٢٠٢٦: «اعمل wrap variant على StatusBadge، بس متحطهاش على أي شارة دلوقتي.
// الكابابيليتي تبقى موجودة، والربط أول ما يظهر نص طويل حقيقي.»
// الاختبار بيحرس الحاجتين: إن الشارة الافتراضية مابتاخدش السمة (يعني مفيش ربط صامت)،
// وإن القاعدة نفسها موجودة في status-pill.css — لو اتشالت، الـvariant بيبقى اسم من غير سلوك.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { StatusBadge } from '../ui/components';
import { StatusPill } from '../ui/status/StatusPill';

const css = readFileSync('src/web/ui/status/status-pill.css', 'utf8');

it('wrap بتحط data-wrap على العيلتين، والشارة العادية من غيرها', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => { root.render(<><StatusBadge wrap>طويل</StatusBadge><StatusBadge>قصير</StatusBadge><StatusPill wrap tone="success">طويل</StatusPill><StatusPill tone="success">قصير</StatusPill></>); });
  const badges = [...host.querySelectorAll<HTMLElement>('.screen-badge,.status-pill')];
  expect(badges.map(b => b.getAttribute('data-wrap'))).toEqual(['true', null, 'true', null]);
  // الافتراضي ما اتغيّرش: الدرجة والمقاس زي ما هما.
  expect(badges[1]!.getAttribute('data-tone')).toBe('neutral');
  expect(badges[1]!.getAttribute('data-size')).toBe('sm');
  act(() => root.unmount()); host.remove();
});

it('القاعدة بتلف النص بدل ما تطلّعه بره الحبة، ومحدش رابطها في شاشة', () => {
  expect(css).toContain('.status-pill[data-wrap], .screen-badge[data-wrap]');
  expect(css).toMatch(/\.screen-badge\[data-wrap\][^{]*\{[^}]*white-space:\s*normal/);
  expect(css).toMatch(/\.screen-badge\[data-wrap\][^{]*\{[^}]*overflow-wrap:\s*anywhere/);
});
