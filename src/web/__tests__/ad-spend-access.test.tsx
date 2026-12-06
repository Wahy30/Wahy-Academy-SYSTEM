// Phase G: الصرف الإعلاني — المبيعات مستثناة في السياسة (contracts/ad-spend-access) وفي القايمة وفي الشاشة،
// والرابط المباشر لمستخدم مبيعات بيترفض في الشاشة نفسها مش بيتخفي بس.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdSpend } from '../../modules/billing/ui/AdSpend';
import { canOpenPage } from '../access';
import { SECTIONS, visibleItems } from '../shell/sections';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const navLabels = (role: Role) => visibleItems(me(role), SECTIONS.find((s) => s.key === 'accounts')!).flatMap((i) => [i.label, ...(i.children ?? []).map((c) => c.label)]);

describe('الصرف الإعلاني: المبيعات مستثناة', () => {
  it('الصفحة تفتح للمالك والأدمن والمحاسب والتسويق، ومقفولة للمبيعات في الشل والقايمة', () => {
    for (const role of ['owner', 'admin', 'accountant', 'marketing'] as const) expect(canOpenPage(me(role), 'adSpend'), role).toBe(true);
    expect(canOpenPage(me('sales'), 'adSpend')).toBe(false);
    expect(navLabels('sales')).not.toContain('الصرف الإعلاني');
    expect(navLabels('marketing')).toContain('الصرف الإعلاني');
  });
});

describe('شاشة الصرف الإعلاني', () => {
  let host: HTMLDivElement, root: Root, transport: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
  const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).map((b) => b.textContent);
  async function render(actor: Me) { await act(async () => root.render(<AdSpend me={actor} />)); }
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    transport = vi.fn(async () => new Response(JSON.stringify({ entries: [], next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', transport);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('مستخدم مبيعات على الرابط المباشر: الصفحة بترفضه ومفيش أي نداء للسيرفر', async () => {
    await render(me('sales'));
    expect(host.textContent).toContain('الصفحة مش متاحة لحسابك');
    expect(transport).not.toHaveBeenCalled();
  });
  it('التسويق: قراءة بس — مفيش زرار ترحيل ولا تأجيل', async () => {
    await render(me('marketing'));
    expect(host.textContent).toContain('القراءة فقط');
    expect(buttons()).not.toContain('ترحيل');
    expect(buttons()).not.toContain('ترحيل مؤجل');
    expect(transport).toHaveBeenCalled();
  });
});
