// H-01 acceptance matrix: chatter read/post/remove are bound to the parent record's own policy for every
// registered entity type and actor kind. Synthetic data only; denial must leave entity_messages untouched.
import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCard, resetFamilies } from './support/families-harness';
import type { Authorization, Principal } from '../src/contracts/api';
import { ROLE_GRANTS, type Permission, type Scope } from '../src/contracts/permissions';
import { CHATTER_DOMAIN, chatterCapability } from '../src/contracts/chatter-access';
import { TxImpl } from '../src/worker/tx';
import { def as chatterDef } from '../src/modules/chatter/module';
import { list, post, remove, ENTITY_TYPES, type EntityType } from '../src/modules/chatter/service';
import { effectiveScope } from '../src/contracts/effective-grants';

const AT = '2026-12-06T10:00:00.000Z';
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
const messages = async () => (await env.DB.prepare('SELECT id,entity_type,entity_id,kind,body,deleted_at,deleted_by FROM entity_messages ORDER BY id').all()).results;

async function clearMessages() {
  const trgs = (await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name IN ('entity_messages_no_update','entity_messages_no_delete')").all<{ sql: string }>()).results;
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_update'),
    env.DB.prepare('DROP TRIGGER IF EXISTS entity_messages_no_delete'),
    env.DB.prepare('DELETE FROM entity_messages'),
    ...trgs.map((t) => env.DB.prepare(t.sql)),
  ]);
}
/** Credit notes are normally created only from a confirmed managed invoice; the fixture bypasses those insert guards and restores them. */
async function insertCreditNote(id: string, invoice: string, hash: string) {
  const trgs = (await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='credit_notes' AND sql LIKE '%BEFORE INSERT%'").all<{ name: string; sql: string }>()).results;
  await env.DB.batch([
    ...trgs.map((t) => env.DB.prepare(`DROP TRIGGER ${t.name}`)),
    env.DB.prepare("INSERT INTO credit_notes(id,invoice_id,amount,currency,reason_code,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,100,'USD','fixture',?3,?4,'user:u_owner')").bind(id, invoice, hash, AT),
    ...trgs.map((t) => env.DB.prepare(t.sql)),
  ]);
}

/** الأنواع التسعة اللي ليها fixtures هنا؛ الأنواع المضافة ٨ ديسمبر بتتغطى في chatter-entity-scopes.test.ts. */
const LEGACY: EntityType[] = ['invoice', 'invoice_draft', 'family', 'child', 'subscription', 'trial', 'teacher', 'payment', 'credit_note'];
type Side = 'in' | 'out';
type Ids = Record<string, Record<Side, string>>;
/** Two isolated copies of every chatter parent: "in" belongs to u_sales / u_teacher, "out" to u_sales2 / u_teacher2. */
async function fixtures(): Promise<Ids> {
  const ids = {} as Ids;
  for (const [side, sales, teacherUser, phone] of [['in', 'u_sales', 'u_teacher', '+12025550161'], ['out', 'u_sales2', 'u_teacher2', '+12025550162']] as const) {
    const fam = (await createCard(phone, { assignee_id: sales })).family.id;
    const s = (k: string) => `fx_${k}_${side}`;
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,user_id,active,created_at,updated_at) VALUES(?1,'Fixture teacher','male',600,?2,1,?3,?3)", s('teacher'), teacherUser, AT);
    await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fixture child',?3,?3)", s('child'), fam, AT);
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-11-01','Africa/Cairo',?5,?5)", s('sub'), s('child'), fam, s('teacher'), AT);
    await run('INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?5,?5)', s('trial'), s('child'), fam, s('teacher'), AT);
    await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-05','USD',1000,0,1000,'open',?3,?3)", s('inv'), fam, AT);
    await run("INSERT INTO invoice_drafts(id,family_id,root_id,period_start,period_end,due_date,currency,subtotal,discount_mode,discount_value,invoice_discount,discount_total,total,cap_bps,created_at,created_by,updated_at) VALUES(?1,?2,?1,'2026-12-01','2027-01-01','2026-12-05','USD',1000,'amount',0,0,0,1000,0,?3,'user:u_owner',?3)", s('draft'), fam, AT);
    await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at) VALUES(?1,?2,'payment',1000,'USD',?3,?4,?4,?3,?3)", s('pay'), fam, AT, (side === 'in' ? 'a' : 'b').repeat(64));
    await insertCreditNote(s('cn'), s('inv'), (side === 'in' ? 'c' : 'd').repeat(64));
    const map: Record<string, string> = { family: fam, child: s('child'), subscription: s('sub'), trial: s('trial'), teacher: s('teacher'), invoice: s('inv'), invoice_draft: s('draft'), payment: s('pay'), credit_note: s('cn') };
    for (const t of LEGACY) (ids[t] ??= {} as Record<Side, string>)[side] = map[t]!;
  }
  return ids;
}

const actorOf = (p: Principal) => (p.kind === 'user' ? `user:${p.userId}` : `service:${p.tokenId}`) as `user:${string}`;
function ctx(p: Principal, permission: Permission = 'chatter.read', now = new Date(AT)) {
  const scope = effectiveScope(p, permission);
  const auth: Authorization = { principal: p, permission, scope: scope ?? 'all' };
  return { db: env.DB, auth, now, tx: new TxImpl({ db: env.DB, module: chatterDef, actor: actorOf(p), now: () => now }) };
}
/** Seed one human message per parent directly, so read/remove can be tested independently of the caller's post right. */
async function seed(ids: Ids, author = 'user:u_owner') {
  const out = {} as Record<string, Record<Side, string>>;
  for (const t of LEGACY) for (const side of ['in', 'out'] as const) {
    const id = `msg_${t}_${side}`;
    await run("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at) VALUES(?1,?2,?3,'message','fixture body',?4,?5)", id, t, ids[t][side], author, AT);
    (out[t] ??= {} as Record<Side, string>)[side] = id;
  }
  return out;
}
async function outcome(f: () => Promise<unknown>): Promise<'ok' | string> {
  try { await f(); return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}

const full = (role: keyof typeof ROLE_GRANTS): Partial<Record<Permission, Scope>> => ({ ...(ROLE_GRANTS[role] as Partial<Record<Permission, Scope>>) });
const SALES_OWN: Principal = { kind: 'user', userId: 'u_sales', role: 'sales', grants: { 'chatter.read': 'own', 'chatter.post': 'own', 'families.read': 'own', 'families.write': 'own', 'subscriptions.read': 'own', 'subscriptions.write': 'own', 'trials.read': 'own', 'trials.write': 'own', 'teachers.read': 'own', 'teachers.write': 'own', 'billing.read': 'own', 'billing.notes': 'own' } };
const TEACHER_OWN: Principal = { kind: 'user', userId: 'u_teacher', role: 'teacher', grants: { 'chatter.read': 'own', 'chatter.post': 'own', 'families.read': 'own', 'families.write': 'own', 'subscriptions.read': 'own', 'subscriptions.write': 'own', 'trials.read': 'own', 'trials.write': 'own', 'teachers.read': 'own', 'teachers.write': 'own', 'billing.read': 'own', 'billing.notes': 'own' } };
const OWNER: Principal = { kind: 'user', userId: 'u_owner', role: 'owner', grants: full('owner') };
const ADMIN: Principal = { kind: 'user', userId: 'u_admin', role: 'admin', grants: { ...full('admin'), 'chatter.read': 'all', 'chatter.post': 'all', 'billing.notes': 'all', 'billing.read': 'all' } };

// Expected visibility of the "in"/"out" copy per actor. Finance parents never accept an own scope.
const EXPECT: Record<string, Partial<Record<EntityType, [boolean, boolean]>>> = {
  owner: Object.fromEntries(LEGACY.map((t) => [t, [true, true]])) as Partial<Record<EntityType, [boolean, boolean]>>,
  sales_own: { family: [true, false], child: [true, false], subscription: [true, false], trial: [true, false], teacher: [false, false], invoice: [false, false], invoice_draft: [false, false], payment: [false, false], credit_note: [false, false] },
  teacher_own: { family: [false, false], child: [false, false], subscription: [true, false], trial: [true, false], teacher: [true, false], invoice: [false, false], invoice_draft: [false, false], payment: [false, false], credit_note: [false, false] },
};
const ACTORS: [string, Principal][] = [['owner', OWNER], ['sales_own', SALES_OWN], ['teacher_own', TEACHER_OWN]];

let ids: Ids;
beforeAll(async () => { await resetFamilies(); ids = await fixtures(); });
beforeEach(clearMessages);

describe('H-01 chatter record scope matrix', () => {
  for (const [name, p] of ACTORS) {
    it(`${name}: read, post and remove follow the parent record policy for every entity type`, async () => {
      const msg = await seed(ids);
      for (const t of LEGACY) for (const [i, side] of (['in', 'out'] as const).entries()) {
        const allowed = EXPECT[name]![t]![i], want = allowed ? 'ok' : 'not_found', label = `${name} ${t} ${side}`;
        const before = await messages();
        const read = await outcome(() => list(ctx(p), t, ids[t][side]));
        expect(read, label + ' read').toBe(want);
        // الشاتر بيدمج سجل المراجعة مع الرسايل: هنا بنتأكد من الرسايل، وقواعد ظهور السجل ليها تست لوحدها تحت.
        if (allowed) expect((await list(ctx(p), t, ids[t][side])).rows.map((r) => r.id).filter((id) => !id.startsWith('audit:')), label).toEqual([msg[t][side]]);
        expect(await outcome(() => post(ctx(p, 'chatter.post'), t, ids[t][side], { body: 'probe' })), label + ' post').toBe(want);
        if (!allowed) {
          // Owner-authored message: out-of-scope removal is hidden as not_found before any authorship decision.
          expect(await outcome(() => remove(ctx(p, 'chatter.post'), t, ids[t][side], msg[t][side])), label + ' remove').toBe('not_found');
          expect(await messages(), label + ' no write on denial').toEqual(before);
        }
      }
    });
  }

  // قرار 7 ديسمبر 2026: سجل الأسرة بيوري أحداث المستندات التابعة بس للي عنده قراءة نوع المستند، وبنطاقه.
  it('family audit rows follow the document type read scope, not the family scope', async () => {
    const fam = ids.family.in, other = ids.family.out;
    const audit = (id: string, entity: string, entityId: string, actor: string) =>
      run("INSERT INTO audit_log(id,at,actor,entity,entity_id,action,before_json,after_json) VALUES(?1,?2,?3,?4,?5,'update',NULL,NULL)", id, AT, actor, entity, entityId);
    await audit('aud_own_inv', 'invoices', ids.invoice.in, 'user:u_sales');
    await audit('aud_other_inv', 'invoices', ids.invoice.out, 'user:u_sales2');
    await audit('aud_own_pay', 'payments', ids.payment.in, 'user:u_sales');
    await audit('aud_fam', 'families', fam, 'user:u_owner');
    const rows = async (p: Principal) => (await list(ctx(p), 'family', fam)).rows.map((r) => r.id);
    const owner = await rows(OWNER);
    expect(owner, 'owner sees every audit row of the family and its documents').toEqual(expect.arrayContaining(['audit:aud_own_inv', 'audit:aud_own_pay', 'audit:aud_fam']));
    const sales = await rows(SALES_OWN);
    expect(sales, 'sales sees the family row and only the invoices it recorded').toEqual(expect.arrayContaining(['audit:aud_own_inv', 'audit:aud_fam']));
    expect(sales, 'sales never sees another user\'s invoice audit').not.toContain('audit:aud_other_inv');
    // تسريب اتقفل: الحدث اللي عمله السيلز بنفسه على مستند في أسرة تانية مايظهرش في تايم لاين أسرته.
    await audit('aud_sales_other_fam', 'invoices', ids.invoice.out, 'user:u_sales');
    await audit('aud_sales_own_fam', 'invoices', ids.invoice.in, 'user:u_sales');
    const salesAfter = await rows(SALES_OWN);
    expect(salesAfter, 'sales actor rows outside this family stay hidden').not.toContain('audit:aud_sales_other_fam');
    expect(salesAfter, 'sales actor rows inside this family still show').toContain('audit:aud_sales_own_fam');

    expect(sales, 'sales sees the payment it recorded').toContain('audit:aud_own_pay');
    // مدرس مالوش chatter.read: مفيش وصول للسجل من أصله
    // المدرس مالوش chatter.read: الطلب بيترفض من غير ما يبان وجود السجل (نفس سلوك الكيانات التانية في المصفوفة).
    expect(await outcome(() => list(ctx(TEACHER_OWN), 'family', fam))).toBe('not_found');
  });

  it('the UI capability contract never widens the server decision for own scopes on finance parents', () => {
    for (const t of LEGACY) {
      const finance = CHATTER_DOMAIN[t].read === 'billing.read';
      expect(chatterCapability(t, (perm) => effectiveScope(SALES_OWN, perm)), t).toBe(!finance);
      expect(chatterCapability(t, (perm) => effectiveScope(OWNER, perm), true), t).toBe(true);
      expect(chatterCapability(t, () => null), t).toBe(false);
    }
  });

  it('revoking either the chatter grant or the owning domain grant denies every operation without side effects', async () => {
    const msg = await seed(ids);
    for (const t of LEGACY) {
      const d = CHATTER_DOMAIN[t];
      for (const revoked of ['chatter.read', d.read, 'chatter.post', d.post] as Permission[]) {
        const grants = full('owner'); delete grants[revoked];
        const p: Principal = { ...OWNER, grants } as Principal, before = await messages();
        const readExpected = revoked === 'chatter.read' || revoked === d.read ? 'forbidden' : 'ok';
        expect(await outcome(() => list(ctx(p), t, ids[t].in)), `${t} -${revoked} read`).toBe(readExpected);
        expect(await outcome(() => post(ctx(p, 'chatter.post'), t, ids[t].in, { body: 'probe' })), `${t} -${revoked} post`).toBe('forbidden');
        expect(await outcome(() => remove(ctx(p, 'chatter.post'), t, ids[t].in, msg[t].in)), `${t} -${revoked} remove`).toBe('forbidden');
        expect(await messages()).toEqual(before);
      }
    }
  });

  it('service principals are limited to their token scopes and cannot moderate human messages', async () => {
    const msg = await seed(ids);
    const reader: Principal = { kind: 'service', tokenId: 'tok_fixture', scopes: ['chatter.read', 'billing.read'] };
    expect(await outcome(() => list(ctx(reader), 'invoice', ids.invoice.in))).toBe('ok');
    expect(await outcome(() => list(ctx(reader), 'family', ids.family.in))).toBe('forbidden');
    expect(await outcome(() => post(ctx(reader, 'chatter.post'), 'invoice', ids.invoice.in, { body: 'probe' }))).toBe('forbidden');
    const writer: Principal = { kind: 'service', tokenId: 'tok_fixture', scopes: ['chatter.read', 'chatter.post', 'billing.read', 'billing.notes'] };
    const before = await messages();
    expect(await outcome(() => remove(ctx(writer, 'chatter.post'), 'invoice', ids.invoice.in, msg.invoice.in))).toBe('forbidden');
    expect(await messages()).toEqual(before);
  });

  it('message ownership: a peer cannot remove another author\'s message; author and admin can; system rows never', async () => {
    const fam = ids.family.in;
    const peer: Principal = { kind: 'user', userId: 'u_sales2', role: 'sales', grants: { 'chatter.read': 'all', 'chatter.post': 'all', 'families.read': 'all', 'families.write': 'all' } };
    const mine = await post(ctx(SALES_OWN, 'chatter.post'), 'family', fam, { body: 'author fixture' });
    const before = await messages();
    expect(await outcome(() => remove(ctx(peer, 'chatter.post'), 'family', fam, mine.id))).toBe('forbidden');
    expect(await messages()).toEqual(before);
    // A message id from another parent is not reachable through this parent.
    const other = await post(ctx(OWNER, 'chatter.post'), 'family', ids.family.out, { body: 'other parent' });
    expect(await outcome(() => remove(ctx(OWNER, 'chatter.post'), 'family', fam, other.id))).toBe('not_found');
    expect(await outcome(() => remove(ctx(SALES_OWN, 'chatter.post'), 'family', fam, mine.id))).toBe('ok');
    const second = await post(ctx(SALES_OWN, 'chatter.post'), 'family', fam, { body: 'author fixture 2' });
    expect(await outcome(() => remove(ctx(ADMIN, 'chatter.post'), 'family', fam, second.id))).toBe('ok');
    await run("INSERT INTO entity_messages(id,entity_type,entity_id,kind,body,created_by,created_at) VALUES('msg_sys','family',?1,'system','x','module:billing',?2)", fam, AT);
    expect(await outcome(() => remove(ctx(OWNER, 'chatter.post'), 'family', fam, 'msg_sys'))).toBe('forbidden');
    const rows = await messages();
    expect(rows.find((r) => r.id === mine.id)).toMatchObject({ deleted_by: 'user:u_sales' });
    expect(rows.find((r) => r.id === second.id)).toMatchObject({ deleted_by: 'user:u_admin' });
    expect(rows.find((r) => r.id === 'msg_sys')).toMatchObject({ deleted_at: null });
  });

  it('a reassignment between the check and the commit aborts remove and subscription posts atomically', async () => {
    const mine = await post(ctx(SALES_OWN, 'chatter.post'), 'family', ids.family.in, { body: 'author fixture' });
    const before = await messages();
    const raced = (move: () => Promise<unknown>) => {
      const c = ctx(SALES_OWN, 'chatter.post'), commit = c.tx.commit.bind(c.tx);
      c.tx.commit = async () => { await move(); return commit(); };
      return c;
    };
    await expect(remove(raced(() => run('UPDATE families SET assignee_id=?1 WHERE id=?2', 'u_sales2', ids.family.in)), 'family', ids.family.in, mine.id)).rejects.toMatchObject({ code: 'conflict' });
    expect(await messages()).toEqual(before);
    await run('UPDATE families SET assignee_id=?1 WHERE id=?2', 'u_sales', ids.family.in);
    await expect(post(raced(() => run('UPDATE families SET assignee_id=?1 WHERE id=?2', 'u_sales2', ids.family.in)), 'subscription', ids.subscription.in, { body: 'probe' })).rejects.toMatchObject({ code: 'conflict' });
    await run('UPDATE families SET assignee_id=?1 WHERE id=?2', 'u_sales', ids.family.in);
    expect(await messages()).toEqual(before);
    const tc = ctx(TEACHER_OWN, 'chatter.post'), tcommit = tc.tx.commit.bind(tc.tx);
    tc.tx.commit = async () => { await run("UPDATE subscriptions SET teacher_id='fx_teacher_out' WHERE id=?1", ids.subscription.in); return tcommit(); };
    const count = (await messages()).length;
    await expect(post(tc, 'subscription', ids.subscription.in, { body: 'probe' })).rejects.toMatchObject({ code: 'conflict' });
    expect((await messages()).length).toBe(count);
    await run("UPDATE subscriptions SET teacher_id='fx_teacher_in' WHERE id=?1", ids.subscription.in);
  });
  // Runs last: anonymization is irreversible by design (trigger), so the "out" family stays anonymized.
  it('soft-deleted or anonymized parents expose nothing and accept no writes, even for the owner', async () => {
    const msg = await seed(ids);
    await run("UPDATE teachers SET deleted_at=?1 WHERE id='fx_teacher_in'", AT);
    await run("UPDATE subscriptions SET deleted_at=?1 WHERE id='fx_sub_in'", AT);
    await run("UPDATE trials SET deleted_at=?1 WHERE id='fx_trial_in'", AT);
    await run("UPDATE children SET deleted_at=?1 WHERE id='fx_child_in'", AT);
    await run('UPDATE families SET anonymized_at=?1 WHERE id=?2', AT, ids.family.out);
    const before = await messages();
    const gone: [EntityType, Side][] = [['teacher', 'in'], ['subscription', 'in'], ['trial', 'in'], ['child', 'in'], ...(['family', 'child', 'subscription', 'trial', 'invoice', 'invoice_draft', 'payment', 'credit_note'] as EntityType[]).map((t): [EntityType, Side] => [t, 'out'])];
    for (const [t, side] of gone) {
      expect(await outcome(() => list(ctx(OWNER), t, ids[t][side])), `${t} ${side}`).toBe('not_found');
      expect(await outcome(() => post(ctx(OWNER, 'chatter.post'), t, ids[t][side], { body: 'probe' })), `${t} ${side}`).toBe('not_found');
      expect(await outcome(() => remove(ctx(OWNER, 'chatter.post'), t, ids[t][side], msg[t][side])), `${t} ${side}`).toBe('not_found');
    }
    expect(await messages()).toEqual(before);
    // The live in-scope family itself stays readable.
    expect(await outcome(() => list(ctx(OWNER), 'family', ids.family.in))).toBe('ok');
    for (const t of ['teachers', 'subscriptions', 'trials', 'children']) await run(`UPDATE ${t} SET deleted_at=NULL WHERE id LIKE 'fx_%_in'`);
  });

});
