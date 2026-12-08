/// <reference types="vite/client" />
// مهمة ٤ — معايير التمام (TASKS.md «٤. pipeline»). بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { dispatchEvent } from '../src/worker/outbox';
import { FINAL_CONVERSION_STAGES, MERGE_ACTOR } from '../src/modules/pipeline/keys';
import { furthest } from '../src/modules/pipeline/handlers';
import { computeStage, funnelCounts } from '../src/modules/pipeline/queries';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { STALE_WRITE_MESSAGE } from '../src/shared/messages';

beforeEach(resetFamilies);

type Role = 'owner' | 'admin' | 'sales' | 'marketing' | 'coordinator' | 'teacher';

async function token(id: string, role: Role = 'admin'): Promise<string | null> {
  const r = await req('GET', `/pipeline/families/${id}/history`, role);
  return r.json.current.last_history_id;
}

async function move(id: string, to: string, extra: Record<string, unknown> = {}, role: Role = 'admin') {
  const expected = 'expected_last_history_id' in extra ? extra.expected_last_history_id : await token(id);
  return req('POST', `/pipeline/families/${id}/move`, role, { to_stage_key: to, ...extra, expected_last_history_id: expected });
}

const cache = (id: string) =>
  env.DB.prepare('SELECT stage_key, stage_cached_at, lost_reason_key, disqualify_reason_key, updated_at FROM families WHERE id = ?1').bind(id).first<any>();

describe('كل انتقال سطر في stage_history بتاريخه ومين عمله، والـ cache بيتحدث من الحدث', () => {
  it('النقل بيكتب سطر + حدث family.stageChanged، والـ handler بيحدث families.stage_key', async () => {
    const c = await createCard('+12125550200');
    const r = await move(c.family.id, 'qualified', { note: 'fake note' }, 'sales');
    expect(r.status).toBe(200);
    const h = await env.DB.prepare('SELECT * FROM stage_history WHERE family_id = ?1').bind(c.family.id).all<any>();
    expect(h.results).toHaveLength(1);
    expect(h.results[0]).toMatchObject({ from_stage_key: 'new_conversation', to_stage_key: 'qualified', by_user_id: 'u_sales', actor: 'user:u_sales', prev_id: null });
    expect(Date.parse(h.results[0].at)).toBeGreaterThan(Date.now() - 60_000);
    const ev = await env.DB.prepare("SELECT payload_json, status FROM events WHERE name = 'family.stageChanged'").first<any>();
    expect(JSON.parse(ev.payload_json)).toMatchObject({ familyId: c.family.id, from: 'new_conversation', to: 'qualified' });
    expect(ev.payload_json).not.toContain('fake note');
    expect(ev.status).toBe('done');
    const f = await cache(c.family.id);
    expect(f.stage_key).toBe('qualified');
    expect(f.stage_cached_at).not.toBeNull();
    // الـ cache مش تعديل موظف ← updated_at زي ما هو (مبيكسرش اللي فاتح الكارت).
    expect(f.updated_at).toBe(c.family.updated_at);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'stage_history' AND action = 'create'")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.qualified'")).toBe(1);
  });

  it('سلسلة نقلات: كل سطر بيشاور على اللي قبله، والتاريخ بيرجع بالترتيب', async () => {
    const c = await createCard('+12125550201');
    for (const s of ['qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid']) expect((await move(c.family.id, s)).status).toBe(200);
    const r = await req('GET', `/pipeline/families/${c.family.id}/history`, 'admin');
    const hist = r.json.history as any[];
    expect(hist.map((x) => x.to_stage_key)).toEqual(['qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid']);
    expect(hist.map((x) => x.from_stage_key)).toEqual(['new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent']);
    expect(r.json.current.stage_key).toBe('subscribed_unpaid');
    expect((await cache(c.family.id)).stage_key).toBe('subscribed_unpaid');
  });

  it('stage_history append-only: مفيش مسح ولا تعديل للانتقال', async () => {
    const c = await createCard('+12125550202');
    await move(c.family.id, 'qualified');
    await expect(env.DB.prepare('DELETE FROM stage_history').run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("UPDATE stage_history SET to_stage_key = 'lost', reason_key = 'price'").run()).rejects.toThrow(/append-only/);
  });

  it('family.qualified بيطلع أول مرة بس الكارت يوصل مؤهل', async () => {
    const c = await createCard('+12125550203');
    await move(c.family.id, 'qualified');
    await move(c.family.id, 'new_conversation');
    await move(c.family.id, 'qualified');
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.qualified'")).toBe(1);
  });
});

describe('مفيش lost أو disqualified من غير سبب', () => {
  it.each([
    ['lost من غير سبب', 'lost', {}],
    ['lost بسبب من قائمة غير مؤهل', 'lost', { reason_key: 'out_of_market' }],
    ['lost بسبب مش موجود', 'lost', { reason_key: 'السعر' }],
    ['disqualified من غير سبب', 'disqualified', {}],
    ['disqualified بسبب من قائمة الخسارة', 'disqualified', { reason_key: 'price' }],
    ['سبب على مرحلة مش محتاجاه', 'qualified', { reason_key: 'price' }],
  ])('%s ← 400 ومفيش كتابة', async (_l, to, extra) => {
    const c = await createCard('+12125550210');
    const r = await move(c.family.id, to, extra);
    expect(r.status).toBe(400);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history')).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name LIKE 'family.%' AND name <> 'family.created'")).toBe(0);
  });

  it('بالسبب: السطر فيه السبب، family.lost بيطلع، والـ cache فيه lost_reason_key — والرجوع بيفضّيه', async () => {
    const c = await createCard('+12125550211');
    expect((await move(c.family.id, 'lost', { reason_key: 'price' })).status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE reason_key = 'price'")).toBe(1);
    expect(JSON.parse((await env.DB.prepare("SELECT payload_json FROM events WHERE name = 'family.lost'").first<any>()).payload_json)).toEqual({ familyId: c.family.id, reasonKey: 'price' });
    expect(await cache(c.family.id)).toMatchObject({ stage_key: 'lost', lost_reason_key: 'price', disqualify_reason_key: null });
    expect((await move(c.family.id, 'disqualified', { reason_key: 'not_a_customer' })).status).toBe(200);
    expect(await cache(c.family.id)).toMatchObject({ stage_key: 'disqualified', lost_reason_key: null, disqualify_reason_key: 'not_a_customer' });
    expect((await move(c.family.id, 'qualified')).status).toBe(200);
    expect(await cache(c.family.id)).toMatchObject({ stage_key: 'qualified', lost_reason_key: null, disqualify_reason_key: null });
  });

  it('الـ DB نفسها بترفض lost/disqualified من غير سبب (حتى لو حد عدّى الـ service)', async () => {
    const c = await createCard('+12125550212');
    const ins = (to: string, reason: string | null) =>
      env.DB.prepare(
        `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, actor, created_at, updated_at)
         VALUES (?1, ?2, 'new_conversation', ?3, ?4, 'x', 'user:x', 'x', 'x')`,
      ).bind(`h_${to}_${reason}`, c.family.id, to, reason).run();
    await expect(ins('lost', null)).rejects.toThrow(/CHECK/);
    await expect(ins('disqualified', ' ')).rejects.toThrow(/CHECK/);
    await expect(ins('qualified', 'price')).rejects.toThrow(/CHECK/);
  });

  it('أسماء الأسباب من الإعدادات، وتغييرها مبيغيرش المفتاح', async () => {
    const r = await req('PATCH', '/settings/labels/lost_reasons/price', 'admin', { label: 'الفلوس' });
    expect(r.status).toBe(200);
    const l = await req('GET', '/settings/labels/lost_reasons', 'sales');
    expect(l.json.labels.find((x: any) => x.key === 'price')).toMatchObject({ label: 'الفلوس', default_label: 'السعر' });
    const c = await createCard('+12125550213');
    expect((await move(c.family.id, 'lost', { reason_key: 'price' })).status).toBe(200);
    expect((await move(c.family.id, 'qualified')).status).toBe(200);
    expect((await move(c.family.id, 'lost', { reason_key: 'الفلوس' })).status).toBe(400);
  });
});

describe('إعادة حساب الـ cache من stage_history بتطلع نفس القيمة', () => {
  it('بعد نقلات كتير (ورجوع) على كذا كارت: الـ cache = المحسوب، و cache-check فاضي', async () => {
    const a = await createCard('+12125550220');
    const b = await createCard('+12125550221');
    const c = await createCard('+12125550222');
    await move(a.family.id, 'qualified');
    await move(a.family.id, 'trial_booked');
    await move(a.family.id, 'lost', { reason_key: 'schedule' });
    await move(a.family.id, 'trial_booked');
    await move(b.family.id, 'disqualified', { reason_key: 'abusive_spam' });
    for (const f of [a, b, c]) {
      const computed = await computeStage(env.DB, f.family.id);
      const cached = await cache(f.family.id);
      expect(cached.stage_key).toBe(computed.stage_key);
      expect(cached.lost_reason_key).toBe(computed.lost_reason_key);
      expect(cached.disqualify_reason_key).toBe(computed.disqualify_reason_key);
    }
    expect((await cache(c.family.id)).stage_key).toBe('new_conversation');
    const chk = await req('GET', '/pipeline/cache-check', 'admin');
    expect(chk.status).toBe(200);
    expect(chk.json).toMatchObject({ checked: 3, drift: [] });
  });

  it('cache اتبوظ ← cache-check بيلاقيه، وإعادة تشغيل الحدث (حتى قديم) بترجّعه للمحسوب', async () => {
    const a = await createCard('+12125550223');
    await move(a.family.id, 'qualified');
    await move(a.family.id, 'trial_booked');
    await env.DB.prepare("UPDATE families SET stage_key = 'paid' WHERE id = ?1").bind(a.family.id).run();
    const chk = await req('GET', '/pipeline/cache-check', 'admin');
    expect(chk.json.drift).toEqual([
      { family_id: a.family.id, cached: expect.objectContaining({ stage_key: 'paid' }), computed: expect.objectContaining({ stage_key: 'trial_booked' }) },
    ]);
    // أقدم حدث (qualified) يتعاد ← الـ handler بيحسب من stage_history مش من الحمولة ← trial_booked.
    const first = await env.DB.prepare("SELECT id FROM events WHERE name = 'family.stageChanged' ORDER BY at, id LIMIT 1").first<{ id: string }>();
    await env.DB.prepare("UPDATE events SET status = 'pending' WHERE id = ?1").bind(first!.id).run();
    await env.DB.prepare("DELETE FROM event_handlers_done WHERE event_id = ?1").bind(first!.id).run();
    expect(await dispatchEvent(env, frt, first!.id)).toBe('done');
    expect((await cache(a.family.id)).stage_key).toBe('trial_booked');
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  });

  it('الـ handler لو اتنفذ مرتين ميكررش الأثر', async () => {
    const a = await createCard('+12125550224');
    await move(a.family.id, 'qualified');
    const ev = await env.DB.prepare("SELECT id FROM events WHERE name = 'family.stageChanged'").first<{ id: string }>();
    const audits = await n("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'stage_cache'");
    await env.DB.prepare("UPDATE events SET status = 'pending' WHERE id = ?1").bind(ev!.id).run();
    expect(await dispatchEvent(env, frt, ev!.id)).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'stage_cache'")).toBe(audits);
  });

  it('cache-check للإدارة بس (system.health)', async () => {
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await req('GET', '/pipeline/cache-check', role)).status).toBe(403);
    }
  });
});

describe('subscribed_unpaid عمره ما يتحسب تحويل نهائي', () => {
  it('قائمة التحويل النهائي = paid و active بس', () => {
    expect([...FINAL_CONVERSION_STAGES].sort()).toEqual(['active', 'paid']);
    expect(FINAL_CONVERSION_STAGES as readonly string[]).not.toContain('subscribed_unpaid');
  });

  it('الفانل: أسرة مشتركة مستنية الدفع مبتتعدش تحويل، والمدفوعة بتتعد مرة واحدة', async () => {
    const from = new Date(Date.now() - 60_000).toISOString();
    const unpaid = await createCard('+12125550230');
    const payer = await createCard('+12125550231');
    for (const f of [unpaid, payer]) for (const s of ['qualified', 'offer_sent', 'subscribed_unpaid']) await move(f.family.id, s);
    // paid بييجي من الأحداث (billing — مهمة ٩)؛ هنا سطر مباشر عشان نختبر الاستعلام بس.
    const last = await token(payer.family.id);
    const at = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
       VALUES ('h_paid', ?1, 'subscribed_unpaid', 'paid', ?2, 'handler:test', ?3, ?2, ?2)`,
    ).bind(payer.family.id, at, last).run();
    await env.DB.prepare(
      `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
       VALUES ('h_active', ?1, 'paid', 'active', ?2, 'handler:test', 'h_paid', ?2, ?2)`,
    ).bind(payer.family.id, at).run();
    const f = await funnelCounts(env.DB, from, new Date(Date.now() + 60_000).toISOString());
    expect(f.entered.subscribed_unpaid).toBe(2);
    expect(f.converted).toBe(1);
  });

  it('حارس دلالي: subscribed_unpaid عمره ما بيأثر على converted، وactive بيتحسب جوّه paid', async () => {
    const from = new Date(Date.now() - 60_000).toISOString(), to = new Date(Date.now() + 60_000).toISOString();
    const unpaid = await createCard('+12125550233'), payer = await createCard('+12125550234'), renewer = await createCard('+12125550235'), idle = await createCard('+12125550236');
    for (const s of ['qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid']) await move(unpaid.family.id, s);
    await move(payer.family.id, 'qualified');
    const at = new Date().toISOString(), lastPaid = await token(payer.family.id), lastRenew = await token(renewer.family.id);
    await env.DB.prepare(
      `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
       VALUES ('h_paid_sem', ?1, 'qualified', 'paid', ?2, 'handler:test', ?3, ?2, ?2)`,
    ).bind(payer.family.id, at, lastPaid).run();
    await env.DB.prepare(
      `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
       VALUES ('h_active_sem', ?1, 'new_conversation', 'active', ?2, 'handler:test', ?3, ?2, ?2)`,
    ).bind(renewer.family.id, at, lastRenew).run();
    const f = await funnelCounts(env.DB, from, to);
    // التحويل = وصل paid أو active. المشتركة المستنية الدفع واللي لسه في الأول مش تحويل.
    expect(f.converted).toBe(2);
    expect(f.entered.subscribed_unpaid).toBe(1);
    expect(f.entered.paid).toBe(1);
    void idle;
  });

  it('النقل اليدوي لـ paid أو active مرفوض (بييجوا من الأحداث)', async () => {
    const c = await createCard('+12125550232');
    await move(c.family.id, 'subscribed_unpaid');
    expect((await move(c.family.id, 'paid')).status).toBe(400);
    expect((await move(c.family.id, 'active')).status).toBe(400);
    expect((await cache(c.family.id)).stage_key).toBe('subscribed_unpaid');
  });
});

describe('Kanban — القراءة', () => {
  it('كل المراحل بترتيب المفاتيح، الاسم من الإعدادات، العدد والكروت من غير أرقام', async () => {
    const a = await createCard('+12125550240');
    await createCard('+12125550241');
    await move(a.family.id, 'qualified');
    await req('PATCH', '/settings/labels/stages/qualified', 'admin', { label: 'مؤهل ✓' });
    const r = await req('GET', '/pipeline/board', 'admin');
    expect(r.status).toBe(200);
    const cols = r.json.columns as any[];
    expect(cols.map((c) => c.stage_key)).toEqual(['new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid', 'paid', 'active', 'lost', 'disqualified']);
    const q = cols.find((c) => c.stage_key === 'qualified');
    expect(q).toMatchObject({ label: 'مؤهل ✓', count: 1 });
    expect(q.cards[0]).toMatchObject({ id: a.family.id, expected_last_history_id: expect.any(String) });
    expect(cols[0].cards[0].expected_last_history_id).toBeNull();
    expect(JSON.stringify(r.json)).not.toMatch(/\+1212|phone|email/);
  });

  it('الكارت في الـ board بياخد stage_key المحسوب، و cache_pending لو الـ cache لسه متحدثش', async () => {
    const a = await createCard('+12125550242');
    await move(a.family.id, 'qualified');
    // محاكاة: الحدث لسه متنفذش (الـ cache قديم).
    await env.DB.prepare("UPDATE families SET stage_key = 'new_conversation' WHERE id = ?1").bind(a.family.id).run();
    const r = await req('GET', '/pipeline/board?stage=new_conversation', 'admin');
    expect(r.json.columns[0].cards[0]).toMatchObject({ id: a.family.id, stage_key: 'qualified', cache_pending: true });
    const ok = await createCard('+12125550243');
    const r2 = await req('GET', '/pipeline/board?stage=new_conversation', 'admin');
    expect(r2.json.columns[0].cards.find((c: any) => c.id === ok.family.id)).toMatchObject({ stage_key: 'new_conversation', cache_pending: false });
  });

  it('رد النقل فيه المرحلة الجديدة والتوكن الجديد (مرجع الواجهة)', async () => {
    const a = await createCard('+12125550244');
    const r = await move(a.family.id, 'qualified');
    expect(r.json).toMatchObject({ family_id: a.family.id, stage_key: 'qualified', expected_last_history_id: await token(a.family.id) });
  });

  it('صفحات: limit + cursor لمرحلة واحدة', async () => {
    for (let i = 0; i < 5; i++) await createCard(`+1212555025${i}`);
    const p1 = await req('GET', '/pipeline/board?stage=new_conversation&limit=2', 'admin');
    expect(p1.json.columns).toHaveLength(1);
    expect(p1.json.columns[0].cards).toHaveLength(2);
    const seen = new Set(p1.json.columns[0].cards.map((c: any) => c.id));
    let cursor = p1.json.columns[0].next_cursor;
    while (cursor) {
      const p = await req('GET', `/pipeline/board?stage=new_conversation&limit=2&cursor=${encodeURIComponent(cursor)}`, 'admin');
      for (const c of p.json.columns[0].cards) {
        expect(seen.has(c.id)).toBe(false);
        seen.add(c.id);
      }
      cursor = p.json.columns[0].next_cursor;
    }
    expect(seen.size).toBe(5);
    expect((await req('GET', '/pipeline/board?stage=nope', 'admin')).status).toBe(400);
    expect((await req('GET', '/pipeline/board?limit=500', 'admin')).status).toBe(400);
  });

  it('المبيعات بتشوف كروتها بس (في الـ query)، التسويق والتنسيق قراءة، المدرس ممنوع', async () => {
    await createCard('+12125550260', { assignee_id: 'u_sales' });
    await createCard('+12125550261', { assignee_id: 'u_sales2' });
    const ids = (r: any) => (r.json.columns as any[]).flatMap((c) => c.cards.map((x: any) => x.assignee_id));
    const s = await req('GET', '/pipeline/board', 'sales');
    expect(ids(s)).toEqual(['u_sales']);
    expect(s.json.columns[0].count).toBe(1);
    expect(ids(await req('GET', '/pipeline/board', 'marketing'))).toHaveLength(2);
    expect(ids(await req('GET', '/pipeline/board', 'coordinator'))).toHaveLength(2);
    expect((await req('GET', '/pipeline/board', 'teacher')).status).toBe(403);
  });
});

describe('Kanban — نقل الكارت (صلاحيات + optimistic check)', () => {
  it('التسويق والتنسيق والمدرس ميقدروش ينقلوا؛ المبيعات متقدرش تنقل كارت مش بتاعها', async () => {
    const mine = await createCard('+12125550270', { assignee_id: 'u_sales' });
    const other = await createCard('+12125550271', { assignee_id: 'u_sales2' });
    for (const role of ['marketing', 'coordinator', 'teacher'] as const) {
      expect((await move(mine.family.id, 'qualified', { expected_last_history_id: null }, role)).status).toBe(403);
    }
    expect((await move(other.family.id, 'qualified', { expected_last_history_id: null }, 'sales')).status).toBe(404);
    expect((await req('GET', `/pipeline/families/${other.family.id}/history`, 'sales')).status).toBe(404);
    expect((await move(mine.family.id, 'qualified', { expected_last_history_id: null }, 'sales')).status).toBe(200);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history')).toBe(1);
  });

  it('توكن قديم ← 409 ومفيش سطر ولا حدث ولا audit', async () => {
    const c = await createCard('+12125550272');
    const t0 = await token(c.family.id);
    expect((await move(c.family.id, 'qualified', { expected_last_history_id: t0 })).status).toBe(200);
    const before = { h: await n('SELECT COUNT(*) AS n FROM stage_history'), e: await n('SELECT COUNT(*) AS n FROM events'), a: await n('SELECT COUNT(*) AS n FROM audit_log') };
    const r = await move(c.family.id, 'trial_booked', { expected_last_history_id: t0 });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('conflict');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history')).toBe(before.h);
    expect(await n('SELECT COUNT(*) AS n FROM events')).toBe(before.e);
    expect(await n('SELECT COUNT(*) AS n FROM audit_log')).toBe(before.a);
    expect((await move(c.family.id, 'trial_booked', { expected_last_history_id: 'x' })).status).toBe(409);
    expect((await req('POST', `/pipeline/families/${c.family.id}/move`, 'admin', { to_stage_key: 'trial_booked' })).status).toBe(400);
  });

  it('اتنين بينقلوا نفس الكارت في نفس اللحظة بنفس التوكن ← واحد بس بينجح والتاني 409', async () => {
    const c = await createCard('+12125550273');
    for (const tok of [null, 'second']) {
      const t = tok === null ? null : await token(c.family.id);
      const [a, b] = await Promise.all([
        move(c.family.id, tok === null ? 'qualified' : 'lost', { expected_last_history_id: t, reason_key: tok === null ? undefined : 'price' }),
        move(c.family.id, tok === null ? 'disqualified' : 'trial_booked', { expected_last_history_id: t, reason_key: tok === null ? 'not_a_customer' : undefined }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
    }
    expect(await n('SELECT COUNT(*) AS n FROM stage_history')).toBe(2);
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  });

  it('الـ DB بترفض فرعين من نفس الحالة (حتى لو حد عدّى فحص الـ service)', async () => {
    const c = await createCard('+12125550274');
    const ins = (id: string) =>
      env.DB.prepare(
        `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
         VALUES (?1, ?2, 'new_conversation', 'qualified', 'x', 'user:x', NULL, 'x', 'x')`,
      ).bind(id, c.family.id).run();
    await ins('h1');
    await expect(ins('h2')).rejects.toThrow(/UNIQUE|core_stage_history_immutable/);
  });

  it('نفس المرحلة أو مرحلة مش موجودة ← 400', async () => {
    const c = await createCard('+12125550275');
    expect((await move(c.family.id, 'new_conversation')).status).toBe(400);
    expect((await move(c.family.id, 'مؤهل')).status).toBe(400);
  });
});

describe('الدمج والإخفاء', () => {
  it('Gemini 134 (البورد): كارت الأسرة المخفية مفيهوش «[REDACTED]» خام — next_step بيتعرض «مخفي بطلب صاحبه»', async () => {
    const a = await createCard('+12125550285');
    await req('POST', `/families/${a.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: a.family.updated_at });
    const r = await req('GET', '/pipeline/board?stage=new_conversation', 'admin');
    expect(r.status).toBe(200);
    const card = (r.json.columns as any[]).flatMap((c) => c.cards).find((c: any) => c.id === a.family.id);
    expect(card).toBeDefined();
    expect(card.next_step).toBe('مخفي بطلب صاحبه');
    expect(JSON.stringify(card)).not.toContain('[REDACTED]');
  });

  it('family.merged ← انتقالات source بتتنقل لـ target (مرة واحدة)، و target بياخد المرحلة الأبعد بسطر دمج', async () => {
    const t = await createCard('+12125550280');
    const s = await createCard('+12125550281');
    await move(t.family.id, 'qualified');
    await move(s.family.id, 'qualified');
    await move(s.family.id, 'offer_sent');
    const tf = await cache(t.family.id);
    const sf = await cache(s.family.id);
    const r = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: tf.updated_at, source_expected_updated_at: sf.updated_at,
    });
    expect(r.status).toBe(200);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1', s.family.id)).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', t.family.id, s.family.id)).toBe(2);
    const cur = await computeStage(env.DB, t.family.id);
    expect(cur.stage_key).toBe('offer_sent');
    expect((await cache(t.family.id)).stage_key).toBe('offer_sent');
    const mr = await env.DB.prepare('SELECT * FROM stage_history WHERE actor = ?1').bind(MERGE_ACTOR).all<any>();
    expect(mr.results).toHaveLength(1);
    expect(mr.results[0]).toMatchObject({ family_id: t.family.id, from_stage_key: 'qualified', to_stage_key: 'offer_sent', reason_key: null, by_user_id: null, merged_from_family_id: null });
    // الحدث يتعاد ← مفيش أثر جديد.
    const ev = await env.DB.prepare("SELECT id FROM events WHERE name = 'family.merged'").first<{ id: string }>();
    await env.DB.prepare("UPDATE events SET status = 'pending' WHERE id = ?1").bind(ev!.id).run();
    await env.DB.prepare("DELETE FROM event_handlers_done WHERE event_id = ?1").bind(ev!.id).run();
    const audits = await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'stage_history'");
    expect(await dispatchEvent(env, frt, ev!.id)).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'stage_history'")).toBe(audits);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE actor = ?1', MERGE_ACTOR)).toBe(1);
    // الكارت المدموج لسه بيتنقل عادي (السلسلة بتاعته بس).
    expect((await move(t.family.id, 'subscribed_unpaid')).status).toBe(200);
    // الفانل: الأسرة بتتعد مرة واحدة، وسطر الدمج مش متعد (offer_sent اتعد مرة من الانتقال الأصلي بس).
    const f = await funnelCounts(env.DB, new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 60_000).toISOString());
    expect(f.entered.qualified).toBe(1);
    expect(f.entered.offer_sent).toBe(1);
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  });

  it('family.merged ← target من غير أي انتقالات: سطر الدمج (prev NULL) مش تكرار للسطر المنقول', async () => {
    const t = await createCard('+12125550284');
    const s = await createCard('+12125550285');
    await move(s.family.id, 'qualified');
    const [tf, sf] = [await cache(t.family.id), await cache(s.family.id)];
    const r = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: tf.updated_at, source_expected_updated_at: sf.updated_at,
    });
    expect(r.status).toBe(200);
    const ev = await env.DB.prepare("SELECT id, status FROM events WHERE name = 'family.merged'").first<{ id: string; status: string }>();
    expect(ev!.status).toBe('done');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', t.family.id, s.family.id)).toBe(1);
    const mr = await env.DB.prepare('SELECT * FROM stage_history WHERE actor = ?1').bind(MERGE_ACTOR).all<any>();
    expect(mr.results).toHaveLength(1);
    expect(mr.results[0]).toMatchObject({ family_id: t.family.id, from_stage_key: 'new_conversation', to_stage_key: 'qualified', prev_id: null, merged_from_family_id: null });
    expect((await cache(t.family.id)).stage_key).toBe('qualified');
  });

  it('المرحلة الأبعد: المفتوحة تكسب على المقفولة، والأبعد بين المفتوحتين، والمقفولتين ← target', () => {
    expect(furthest('qualified', 'paid')).toBe('paid');
    expect(furthest('active', 'trial_booked')).toBe('active');
    expect(furthest('lost', 'qualified')).toBe('qualified');
    expect(furthest('new_conversation', 'lost')).toBe('new_conversation');
    expect(furthest('lost', 'disqualified')).toBe('lost');
    expect(furthest('disqualified', 'lost')).toBe('disqualified');
  });

  async function mergeInto(t: string, s: string) {
    const [tf, sf] = [await cache(t), await cache(s)];
    return req('POST', `/families/${t}/merge`, 'admin', { source_family_id: s, expected_updated_at: tf.updated_at, source_expected_updated_at: sf.updated_at });
  }

  it('دمج: target مقفول (lost) و source مفتوح ← target بيتفتح بمرحلة source، والسبب بيتصفّر', async () => {
    const t = await createCard('+12125550283');
    const s = await createCard('+12125550284');
    await move(t.family.id, 'lost', { reason_key: 'price' });
    await move(s.family.id, 'trial_booked');
    expect((await mergeInto(t.family.id, s.family.id)).status).toBe(200);
    expect(await cache(t.family.id)).toMatchObject({ stage_key: 'trial_booked', lost_reason_key: null });
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  });

  it('دمج: source مقفول ← target بيفضل (ومفيش سطر دمج)', async () => {
    const t = await createCard('+12125550285');
    const s = await createCard('+12125550286');
    await move(s.family.id, 'disqualified', { reason_key: 'abusive_spam' });
    expect((await mergeInto(t.family.id, s.family.id)).status).toBe(200);
    expect((await cache(t.family.id)).stage_key).toBe('new_conversation');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE actor = ?1', MERGE_ACTOR)).toBe(0);
  });

  it('دمج متسلسل X ← S ← T: سطور X بتفضل متعلّمة بـ X، والـ trigger بيرفض نقل لكارت مش اللي اتدمج فيه', async () => {
    const x = await createCard('+12125550287');
    const s = await createCard('+12125550288');
    const t = await createCard('+12125550289');
    await move(x.family.id, 'qualified');
    await move(s.family.id, 'trial_booked');
    expect((await mergeInto(s.family.id, x.family.id)).status).toBe(200);
    expect((await mergeInto(t.family.id, s.family.id)).status).toBe(200);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', t.family.id, x.family.id)).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', t.family.id, s.family.id)).toBe(1);
    expect((await cache(t.family.id)).stage_key).toBe('trial_booked');
    const other = await createCard('+12125550290');
    await move(other.family.id, 'qualified');
    // نقل لأي كارت تاني (مش المدموج فيه) ← مرفوض، حتى مع merged_from.
    await expect(
      env.DB.prepare('UPDATE stage_history SET family_id = ?1, merged_from_family_id = ?2 WHERE family_id = ?2').bind(t.family.id, other.family.id).run(),
    ).rejects.toThrow(/append-only/);
    await expect(
      env.DB.prepare('UPDATE stage_history SET family_id = ?1, merged_from_family_id = ?3 WHERE family_id = ?2').bind(other.family.id, t.family.id, x.family.id).run(),
    ).rejects.toThrow(/append-only/);
  });

  it('family.anonymized ← ملاحظات الانتقالات بتتمسح هنا وفي audit_log، والمفاتيح والتواريخ بتفضل', async () => {
    const c = await createCard('+12125550282');
    await move(c.family.id, 'lost', { reason_key: 'price', note: 'Fake Parent said call later' });
    const f = await cache(c.family.id);
    const r = await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: f.updated_at });
    expect(r.status).toBe(200);
    const h = await env.DB.prepare('SELECT note, reason_key, to_stage_key, at FROM stage_history WHERE family_id = ?1').bind(c.family.id).first<any>();
    expect(h).toMatchObject({ note: null, reason_key: 'price', to_stage_key: 'lost' });
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%Fake Parent said%'")).toBe(0);
    expect((await move(c.family.id, 'qualified')).status).toBe(409);
  });
});

describe('مراجعة الأمان نقطة ٣ — دمج متأخر أو متسلسل، وكارت مقفول', () => {
  const nowIso = () => new Date().toISOString();
  /** حدث family.merged «متأخر»: بنعلّم الدمج في families مباشرة ونبعت الحدث بإيدينا بالترتيب اللي عايزينه. */
  async function markMerged(src: string, tgt: string) {
    await env.DB.prepare('UPDATE families SET deleted_at = ?3, merged_into_id = ?2, updated_at = ?3 WHERE id = ?1').bind(src, tgt, nowIso()).run();
  }
  async function lateMergedEvent(tgt: string, src: string) {
    const id = `01LATE${Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(20, '0')}`.slice(0, 26);
    await env.DB.prepare(
      `INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, 'family.merged', ?2, 'test', ?3, 'pending', 0, ?3)`,
    ).bind(id, JSON.stringify({ targetFamilyId: tgt, sourceFamilyId: src }), nowIso()).run();
    return dispatchEvent(env, frt, id);
  }

  it('family.merged متأخر بعد إخفاء target ← الملاحظات بتتمسح وهي بتتنقل (وفي audit)، ومفيش سطر «أبعد مرحلة»', async () => {
    const t = await createCard('+12125550300');
    const s = await createCard('+12125550301');
    await move(s.family.id, 'qualified', { note: 'Fake late merge note' });
    await move(s.family.id, 'offer_sent');
    const tf = await cache(t.family.id);
    expect((await req('POST', `/families/${t.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: tf.updated_at })).status).toBe(200);
    await markMerged(s.family.id, t.family.id);
    expect(await lateMergedEvent(t.family.id, s.family.id)).toBe('done');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1', s.family.id)).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', t.family.id, s.family.id)).toBe(2);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND note IS NOT NULL', t.family.id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%Fake late merge%' OR before_json LIKE '%Fake late merge%'")).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE actor = ?1', MERGE_ACTOR)).toBe(0);
    expect((await cache(t.family.id)).stage_key).toBe('new_conversation');
  });

  it('دمج متسلسل خارج الترتيب: S→T بيتعالج بعد T→U ← سطور S بتوصل U (خطوة بخطوة) و U بياخد المرحلة الأبعد', async () => {
    const s = await createCard('+12125550302');
    const t = await createCard('+12125550303');
    const u = await createCard('+12125550304');
    await move(s.family.id, 'offer_sent');
    await move(t.family.id, 'qualified');
    await markMerged(s.family.id, t.family.id);
    await markMerged(t.family.id, u.family.id);
    expect(await lateMergedEvent(u.family.id, t.family.id)).toBe('done');
    expect((await cache(u.family.id)).stage_key).toBe('qualified');
    expect(await lateMergedEvent(t.family.id, s.family.id)).toBe('done');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id IN (?1, ?2)', s.family.id, t.family.id)).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', u.family.id, s.family.id)).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', u.family.id, t.family.id)).toBe(1);
    expect((await computeStage(env.DB, u.family.id)).stage_key).toBe('offer_sent');
    expect((await cache(u.family.id)).stage_key).toBe('offer_sent');
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  });

  it('انتقال جديد على كارت ممسوح أو متخفي ← الـ trigger بيرفض (family_closed)، والـ API بيرجع 409', async () => {
    const d = await createCard('+12125550305');
    const a = await createCard('+12125550306');
    const ins = (fam: string) =>
      env.DB.prepare(
        `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
         VALUES (?1, ?2, 'new_conversation', 'qualified', ?3, 'test', NULL, ?3, ?3)`,
      ).bind(`01CLOSED${fam.slice(-18)}`, fam, nowIso()).run();
    const tokD = await token(d.family.id);
    await env.DB.prepare('UPDATE families SET deleted_at = ?2 WHERE id = ?1').bind(d.family.id, nowIso()).run();
    await expect(ins(d.family.id)).rejects.toThrow(/family_closed/);
    const af = await cache(a.family.id);
    expect((await req('POST', `/families/${a.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: af.updated_at })).status).toBe(200);
    await expect(ins(a.family.id)).rejects.toThrow(/family_closed/);
    expect((await move(a.family.id, 'qualified')).status).toBe(409);
    expect((await move(d.family.id, 'qualified', { expected_last_history_id: tokD })).status).toBeGreaterThanOrEqual(400);
  });

  it('نقل سطور بملاحظة لكارت متخفي من غير ما الملاحظة تتمسح ← مرفوض (family_anonymized)', async () => {
    const t = await createCard('+12125550307');
    const s = await createCard('+12125550308');
    await move(s.family.id, 'qualified', { note: 'Fake raw move note' });
    const tf = await cache(t.family.id);
    expect((await req('POST', `/families/${t.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: tf.updated_at })).status).toBe(200);
    await markMerged(s.family.id, t.family.id);
    await expect(
      env.DB.prepare('UPDATE stage_history SET family_id = ?1, merged_from_family_id = ?2 WHERE family_id = ?2').bind(t.family.id, s.family.id).run(),
    ).rejects.toThrow(/family_anonymized/);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND note IS NOT NULL', s.family.id)).toBe(1);
  });
});

describe('مراجعة ChatGPT (ب) — الكارت النهائي لازم يفضل نهائي لحد الـ commit، وسلسلة دمج غلط بتفشل صراحة', () => {
  const nowIso = () => new Date().toISOString();
  const markMerged = (src: string, tgt: string) =>
    env.DB.prepare('UPDATE families SET deleted_at = ?3, merged_into_id = ?2, updated_at = ?3 WHERE id = ?1').bind(src, tgt, nowIso()).run();
  async function mergedEvent(tgt: string, src: string) {
    const id = `01CGB${Math.random().toString(36).slice(2, 12).toUpperCase()}`.padEnd(26, '0').slice(0, 26);
    await env.DB.prepare(
      `INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, 'family.merged', ?2, 'test', ?3, 'pending', 0, ?3)`,
    ).bind(id, JSON.stringify({ targetFamilyId: tgt, sourceFamilyId: src }), nowIso()).run();
    return id;
  }
  const rearm = (id: string) => env.DB.prepare("UPDATE events SET status = 'pending', locked_until = NULL WHERE id = ?1").bind(id).run();

  it('A→B بيتعالج و B اتدمج في C قبل الـ commit ← الـ batch بيترفض (tx.assert)، والإعادة بتوصّل السطور لـ C', async () => {
    const a = await createCard('+12125550310');
    const b = await createCard('+12125550311');
    const c = await createCard('+12125550312');
    // B أبعد من A ← مفيش سطر «أبعد مرحلة» (يعني trigger 0011 مش هيمسك) — الحماية هنا من tx.assert بس.
    await move(a.family.id, 'qualified');
    await move(b.family.id, 'offer_sent');
    await markMerged(a.family.id, b.family.id);
    const ev = await mergedEvent(b.family.id, a.family.id);
    // DB بيدمج B في C أول ما الـ handler يعمل commit (بعد ما حسب المسار A → B).
    let fired = false;
    const proxy = Object.create(env.DB) as D1Database;
    proxy.prepare = env.DB.prepare.bind(env.DB);
    proxy.batch = async (stmts) => {
      if (!fired) {
        fired = true;
        await markMerged(b.family.id, c.family.id);
      }
      return env.DB.batch(stmts);
    };
    expect(await dispatchEvent({ ...env, DB: proxy }, frt, ev)).not.toBe('done');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', b.family.id, a.family.id)).toBe(0); // مفيش سطور اتحبست على B
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1', a.family.id)).toBe(1);
    await rearm(ev);
    expect(await dispatchEvent(env, frt, ev, new Date(Date.now()+6*60_000))).toBe('done');
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND merged_from_family_id = ?2', c.family.id, a.family.id)).toBe(1);
    expect((await cache(c.family.id)).stage_key).toBe('qualified');
  });

  it('سلسلة دمج فيها لفّة أو أعمق من 50 ← الحدث بيفشل صراحة ومفيش سطور اتنقلت لكارت وسيط', async () => {
    const a = await createCard('+12125550313');
    const b = await createCard('+12125550314');
    await move(a.family.id, 'qualified');
    await markMerged(a.family.id, b.family.id);
    await markMerged(b.family.id, a.family.id); // لفّة (بيانات بايظة)
    const ev = await mergedEvent(b.family.id, a.family.id);
    expect(await dispatchEvent(env, frt, ev)).not.toBe('done');
    expect(await env.DB.prepare('SELECT last_error FROM events WHERE id = ?1').bind(ev).first<any>()).toMatchObject({ last_error: expect.stringMatching(/merge chain/) });
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1', a.family.id)).toBe(1);

    // عمق 52: كروت وهمية متسلسلة.
    const at = nowIso();
    const ids = Array.from({ length: 52 }, (_, i) => `01DEEP${String(i).padStart(20, '0')}`);
    await env.DB.batch(ids.map((id) =>
      env.DB.prepare(`INSERT INTO families (id, source_key, next_step, next_step_at, assignee_id, created_at, updated_at) VALUES (?1, 'other', 'x', ?2, 'u_admin', ?2, ?2)`).bind(id, at)));
    for (let i = 0; i + 1 < ids.length; i++) await markMerged(ids[i]!, ids[i + 1]!);
    const { mergePath } = await import('../src/modules/families/queries');
    await expect(mergePath(env.DB, ids[0]!)).rejects.toThrow(/merge chain/);
    expect(await mergePath(env.DB, ids[10]!)).toHaveLength(42);
  });

  it('family.anonymized بيمسح ملاحظات سطور لسه على كارت وسيط (حدث الدمج متعالجش)', async () => {
    const t = await createCard('+12125550315');
    const s = await createCard('+12125550316');
    await move(s.family.id, 'qualified', { note: 'Fake pending merge note' });
    await markMerged(s.family.id, t.family.id); // من غير ما pipeline ينقل السطور
    const tf = await cache(t.family.id);
    expect((await req('POST', `/families/${t.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: tf.updated_at })).status).toBe(200);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND note IS NOT NULL', s.family.id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%Fake pending merge%'")).toBe(0);
  });
});

describe('tx.assertAfter (الحالة بعد الكتابة)', () => {
  it('بيتنفذ بعد كتابات الـ batch: حالة نهائية صح ← ينجح، حالة غلط ← الـ batch كله يترفض', async () => {
    const { TxImpl } = await import('../src/worker/tx');
    const c = await createCard('+12125550318');
    const mk = () => new TxImpl({ db: env.DB, module: { name: 'pipeline', tables: ['stage_history'], emits: [] }, actor: 'cron:test' });
    const ins = (t: InstanceType<typeof TxImpl>, id: string) => t.run(`INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at) VALUES (?2, ?1, 'new_conversation', 'qualified', 'x', 'test', NULL, 'x', 'x')`, [c.family.id, id], { entity: 'stage_history', entityId: id, action: 'create' });
    expect(() => mk().assertAfter('DELETE FROM families', [])).toThrow(/read-only SELECT/);
    const ok = mk(); ins(ok, 'sh_after_1'); ok.assertAfter("SELECT 1 FROM stage_history WHERE id = ?1", ['sh_after_1']);
    await ok.commit();
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE id = 'sh_after_1'")).toBe(1);
    const bad = mk(); ins(bad, 'sh_after_2'); bad.assertAfter("SELECT 1 FROM stage_history WHERE id = ?1", ['not_there']);
    await expect(bad.commit()).rejects.toBeTruthy();
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE id = 'sh_after_2'")).toBe(0);
  });
});

describe('tx.assert (عقد الـ Tx)', () => {
  it('SELECT بس، والشرط اللي مرجعش صفوف بيرفض الـ batch كله', async () => {
    const { TxImpl } = await import('../src/worker/tx');
    const c = await createCard('+12125550317');
    const mk = () => new TxImpl({ db: env.DB, module: { name: 'pipeline', tables: ['stage_history'], emits: [] }, actor: 'cron:test' });
    expect(() => mk().assert('UPDATE families SET notes = NULL', [])).toThrow(/read-only SELECT/);
    expect(() => mk().assert('SELECT 1; DELETE FROM families', [])).toThrow(/read-only SELECT/);
    const ok = mk().assert('SELECT 1 FROM families WHERE id = ?1', [c.family.id]);
    ok.run(`INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at) VALUES ('sh_assert_1', ?1, 'new_conversation', 'qualified', 'x', 'test', NULL, 'x', 'x')`, [c.family.id], { entity: 'stage_history', entityId: 'sh_assert_1', action: 'create' });
    const bad = mk().assert('SELECT 1 FROM families WHERE id = ?1', ['missing']);
    bad.run(`INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at) VALUES ('sh_assert_2', ?1, 'new_conversation', 'qualified', 'x', 'test', NULL, 'x', 'x')`, [c.family.id], { entity: 'stage_history', entityId: 'sh_assert_2', action: 'create' });
    const err = await bad.commit().then(() => null, (e) => e);
    // 7 ديسمبر 2026: رسالة التعارض بقت عربي في shared/messages.ts — التست بيقفل على المصدر مش على نص إنجليزي قديم.
    expect(String(err?.message ?? err)).toBe(STALE_WRITE_MESSAGE);
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE id = 'sh_assert_2'")).toBe(0);
    await ok.commit();
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE id = 'sh_assert_1'")).toBe(1);
  });
});
describe('QA-I04: the stage history names who moved the card', () => {
  it('shows the user name, not an id', async () => {
    const c = await createCard('+12125550209');
    expect((await move(c.family.id, 'qualified', {}, 'sales')).status).toBe(200);
    const name = (await env.DB.prepare("SELECT name FROM users WHERE id='u_sales'").first<{ name: string }>())!.name;
    const h = (await req('GET', `/pipeline/families/${c.family.id}/history`, 'sales')).json;
    expect(h.history[0].by_name).toBe(name);
    expect(JSON.stringify(h.history[0].by_name)).not.toMatch(/^"u_/);
  });
});
