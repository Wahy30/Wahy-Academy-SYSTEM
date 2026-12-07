// قرار 7 ديسمبر 2026: التقرير الشهري كان بيعرض ٣ مراحل بس، فمراحل فيها حركة (مشترك مستني الدفع، خسارة)
// كانت بتختفي والشهر يبان أحسن من حقيقته. التست بيثبت إن كل مرحلة فيها حركة بتظهر على الشاشة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FunnelSummary } from '../PeriodReports';
import type { PeriodFunnel } from '../client';

const ratio = { percent: null, numerator: 0, denominator: null, smallSample: null } as const;
const funnel = (entered: Record<string, number>): PeriodFunnel => ({
  funnel: { available: true, entered, converted: 6, stageSamples: {} } as never,
  perAttended: ratio as never,
  perNewConversation: ratio as never,
});
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('كل مرحلة فيها حركة بتظهر — مش ٣ مراحل بس', async () => {
  await act(async () => root.render(<FunnelSummary p={funnel({ new_conversation: 40, qualified: 25, trial_booked: 10, trial_attended: 8, offer_sent: 5, subscribed_unpaid: 21, paid: 6, lost: 2 })} />));
  const text = host.textContent ?? '';
  for (const label of ['محادثة جديدة', 'أسرة مؤهلة', 'تجربة محجوزة', 'تجربة حضرت', 'عرض اتقدم', 'مشترك (مستني الدفع)', 'مدفوع', 'خسارة']) {
    expect(text, `مفقود: ${label}`).toContain(label);
  }
  expect(text).toContain('21');
  expect(text).toContain('2');
});

it('لما المراحل قليلة بتظهر مفتوحة، ولما تكتر بتفضل مطوية برقم العدد', async () => {
  await act(async () => root.render(<FunnelSummary p={funnel({ trial_booked: 3, trial_attended: 2, paid: 1 })} />));
  expect(host.querySelector('details.reports-all-stages')?.hasAttribute('open')).toBe(true);
  await act(async () => root.render(<FunnelSummary p={funnel({ new_conversation: 40, qualified: 25, trial_booked: 10, trial_attended: 8, offer_sent: 5, subscribed_unpaid: 21, paid: 6 })} />));
  expect(host.querySelector('details.reports-all-stages')?.hasAttribute('open')).toBe(false);
  expect(host.textContent).toContain('كل المراحل اللي فيها حركة (7)');
});
