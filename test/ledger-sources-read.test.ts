// قرار 5 ديسمبر 2026 (قرارات دور المحاسب): «قراءة حالة الشهر والعدّادات مسموحة لأي دور عنده الصلاحيات،
// والكتابة بس بشروط». مسار مفاتيح المصادر المالية كان بيعكس القاعدة: GET /billing/ledger/sources كان بيعدّي
// على Gate L (owner only) فالأدمن والمحاسب بياخدوا 403 والشاشة بتطلع بانر خطأ.
// القراءة المسموحة هي تعريفات المصادر بس (code · active · updated_at) — مفيش أي مبالغ أو أرصدة هنا.
import { beforeAll, describe, expect, it } from 'vitest';
import { http, run } from './support/finance-routes';

const ALL_ROLES = ['owner', 'admin', 'accountant', 'sales', 'marketing', 'coordinator', 'teacher'] as const;
const list = (role: string) => http('GET', '/billing/ledger/sources', { role: role as never });
const toggle = (role: string) => http('POST', '/billing/ledger/sources/invoice', { role: role as never, body: { active: false, expected_updated_at: '2026-12-01T00:00:00.000Z' } });

beforeAll(async () => {
  const at = new Date().toISOString();
  // ledgerAuth بيتحقق من صف المستخدم الحقيقي (role_key/role + active)، فلازم كل دور يكون موجود في users.
  // المحاسب مخزّن role='coordinator' + role_key='accountant' (migration 0156/0188) لأن عمود role القديم CHECK مبيسمحش بـaccountant.
  const legacy = (role: string) => (role === 'accountant' ? 'coordinator' : role);
  for (const role of ALL_ROLES) {
    await run('INSERT OR REPLACE INTO users(id,name,username,password_hash,role,role_key,active,created_at,updated_at) VALUES(?1,?2,?1,\'x\',?3,?4,1,?5,?5)', 'u_' + role, 'Fake ' + role, legacy(role), role, at);
  }
  // جدول financial_source_types عنده trigger BEFORE INSERT بيرفض أي تكرار (0030)، والصفوف بتيجي من الـseed —
  // فمفيش إدخال هنا. التست بيتأكد إن فيه صف واحد على الأقل.
});

describe('GET /billing/ledger/sources — قراءة تعريفات المصادر', () => {
  it('المالك والأدمن والمحاسب بيقروا (200)', async () => {
    for (const role of ['owner', 'admin', 'accountant'] as const) {
      const r = await list(role);
      expect(r.status, role).toBe(200);
    }
  });

  it('دور من غير الصلاحية بياخد 403 (own مش all)', async () => {
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      const r = await list(role);
      expect(r.status, role).toBe(403);
    }
  });

  it('القراءة بترجّع تعريفات المصادر بس — code · active · updated_at، مفيش أي مبلغ', async () => {
    const j = await (await list('accountant')).json<{ sources: Record<string, unknown>[] }>();
    expect(j.sources.length).toBeGreaterThan(0);
    for (const s of j.sources) expect(Object.keys(s).sort()).toEqual(['active', 'code', 'updated_at']);
  });
});

describe('POST /billing/ledger/sources/:code — التبديل يفضل للمالك', () => {
  it('الأدمن والمحاسب والمبيعات بياخدوا 403', async () => {
    for (const role of ['admin', 'accountant', 'sales'] as const) {
      const r = await toggle(role);
      expect(r.status, role).toBe(403);
    }
  });

  it('المالك مش مرفوض (بيوصل للخدمة)', async () => {
    expect((await toggle('owner')).status).not.toBe(403);
  });
});
