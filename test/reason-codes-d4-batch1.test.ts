// ٩ ديسمبر ٢٠٢٦ (D4 — قاموس الأسباب): كل كود جديد أو نص معدّل في الباتش الأول ليه تست بيثبت إن الحارس
// بيرجّع الكود ده فعلًا في الحالة بتاعته (مش بس إن النص موجود في القاموس).
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { ctx, owner, ulid } from './support/accounting-review-2';

beforeAll(resetFamilies);

describe('draft_not_ready — المسودة لسه بتتجهّز', () => {
  it('إغلاق مسودة pending ← 409 draft_not_ready، وبعد ما تبقى ready بيتقفل', async () => {
    const card = await createCard('+12125556001');
    const id = ulid(), at = new Date().toISOString();
    await env.DB.prepare("INSERT INTO assistant_drafts (id, family_id, kind, status, created_at, created_by, updated_at) VALUES (?1, ?2, 'followup', 'pending', ?3, 'user:u_admin', ?3)")
      .bind(id, card.family.id, at).run();
    const pending = await req('POST', '/assistant/drafts/' + id + '/close', 'admin', { status: 'used' });
    expect(pending.status).toBe(409);
    expect(pending.json.error.reason).toBe('draft_not_ready');
    await env.DB.prepare("UPDATE assistant_drafts SET status = 'ready', body = 'نص المسودة' WHERE id = ?1").bind(id).run();
    const ready = await req('POST', '/assistant/drafts/' + id + '/close', 'admin', { status: 'used' });
    expect(ready.status).toBe(200);
    expect((await env.DB.prepare('SELECT status FROM assistant_drafts WHERE id = ?1').bind(id).first<{ status: string }>())!.status).toBe('used');
  });
});

describe('period_state_changed — سباق حفظ وقت إقفال الشهر', () => {
  // نفس أسلوب test/billing-exchange-rates: بنغيّر حالة الشهر في اللحظة بين القراءة والـ commit.
  const racingCtx = (period: string) => {
    const c = ctx(owner), commit = c.tx.commit.bind(c.tx);
    c.tx.commit = async () => {
      await env.DB.prepare('INSERT INTO period_locks (id, period, created_at, created_by) VALUES (?1, ?2, ?3, ?4)')
        .bind(ulid(), period, new Date().toISOString(), 'user:u_owner').run();
      return commit();
    };
    return c;
  };

  it('الشهر اتقفل من حد تاني بين القراءة والحفظ ← 409 period_state_changed مش «خلّص البنود»', async () => {
    const period = '2031-05';
    await expect(changePeriodLock(racingCtx(period), { period, action: 'close', expected_version: 0, expected_locked: false }))
      .rejects.toMatchObject({ code: 'conflict', reasonCode: 'period_state_changed' });
  });

  it('نفس الإقفال من غير سباق بينجح — الكود مش بيطلع في المسار العادي', async () => {
    const period = '2031-06';
    const r = await changePeriodLock(ctx(owner), { period, action: 'close', expected_version: 0, expected_locked: false });
    expect(r).toMatchObject({ period, locked: true });
  });
});
