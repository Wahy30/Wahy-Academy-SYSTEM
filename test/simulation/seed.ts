import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { createApp } from '../../src/worker/app';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { DUMMY_PASSWORD_HASH, randomToken } from '../../src/shared/crypto';

export const SEED = 20261126;
export const OWNER_ID = 'sim_bootstrap_owner';
const ORIGIN = 'https://wahy.test';
type Identified = { id: string };
type Staff = Identified & { role: Role };
type Card = { family: Identified; children: (Identified & { name: string })[] };
type Teacher = { teacher: Identified };
type FamilySpec = { index: number; timezone: 'America/New_York' | 'Africa/Cairo'; salesIndex: number; children: { name: string; birth_year: number; level_key: string; goal_key: string }[] };

/** Seeded inputs, not seeded production cryptography or ULIDs. */
export function seedPlan(seed = SEED) {
  let state = seed >>> 0;
  const next = () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state; };
  const shuffle = <T>(items: T[]) => { for (let i = items.length - 1; i > 0; i--) { const j = next() % (i + 1); [items[i], items[j]] = [items[j]!, items[i]!]; } return items; };
  const order = Array.from({ length: 100 }, (_, i) => i);
  const cairo = new Set(shuffle([...order]).slice(0, 30)), siblings = new Set(shuffle([...order]).slice(0, 50));
  const families: FamilySpec[] = order.map(index => ({
    index, timezone: cairo.has(index) ? 'Africa/Cairo' : 'America/New_York', salesIndex: index % 4,
    children: Array.from({ length: siblings.has(index) ? 2 : 1 }, (_, j) => ({
      name: `SIM Child ${index + 1}-${j + 1}`, birth_year: 2012 + next() % 9,
      level_key: ['beginner', 'intermediate', 'advanced'][next() % 3]!, goal_key: ['recitation', 'tajweed', 'memorization'][next() % 3]!,
    })),
  }));
  const teachers = Array.from({ length: 20 }, (_, i) => ({ name: `SIM Teacher ${i + 1}`, gender: i % 2 ? 'female' : 'male', max_weekly_minutes: 1200 + (next() % 3) * 300 }));
  return { families, teachers };
}

export function createSimulationApi(now: () => Date) {
  if (env.APP_ENV !== 'local') throw new Error('simulation requires local test D1');
  const app = createApp(buildRuntime(MODULES), {
    now,
    // Test-only identity boundary. Roles come from real users; all route authorization, scope, Tx and handlers remain real.
    resolvePrincipal: async (req, bindings) => {
      const id = req.headers.get('x-simulation-user');
      if (!id) return null;
      const user = await bindings.DB.prepare('SELECT id, role FROM users WHERE id = ? AND active = 1 AND deleted_at IS NULL').bind(id).first<Staff>();
      return user ? { kind: 'user', userId: user.id, role: user.role } : null;
    },
  });
  return async function request<T>(method: string, path: string, actorId: string, body?: unknown) {
    const ctx = createExecutionContext();
    const res = await app.fetch(new Request(ORIGIN + '/api' + path, { method, headers: { 'content-type': 'application/json', Origin: ORIGIN, 'x-simulation-user': actorId }, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    await waitOnExecutionContext(ctx);
    return { status: res.status, body: await res.json() as T };
  };
}
export type SimulationApi = ReturnType<typeof createSimulationApi>;

async function create<T>(api: SimulationApi, path: string, actor: string, body: unknown): Promise<T> {
  const r = await api<T>('POST', path, actor, body);
  if (r.status !== 201) throw new Error(`POST ${path}: expected 201, got ${r.status}; ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function seedAcademy(api: SimulationApi, now: () => Date, seed = SEED) {
  if (env.APP_ENV !== 'local') throw new Error('simulation requires local test D1');
  // No unauthenticated owner creation endpoint; one explicit bootstrap fixture on freshly migrated D1.
  const at = now().toISOString();
  await env.DB.prepare("INSERT INTO users (id,name,username,password_hash,role,active,created_at,updated_at) VALUES (?,'SIM Owner','sim.owner',?,'owner',1,?,?)").bind(OWNER_ID, DUMMY_PASSWORD_HASH, at, at).run();
  const staff: Staff[] = [{ id: OWNER_ID, role: 'owner' }];
  for (const [role, count] of [['admin', 1], ['marketing', 1], ['sales', 4], ['coordinator', 2], ['teacher', 20]] as const) {
    for (let i = 0; i < count; i++) {
      const { user } = await create<{ user: Staff }>(api, '/users', OWNER_ID, { name: `SIM ${role} ${i + 1}`, username: `sim.${role}.${i + 1}`, role, password: randomToken() });
      staff.push(user);
    }
  }
  const plan = seedPlan(seed), teacherUsers = staff.filter(s => s.role === 'teacher'), sales = staff.filter(s => s.role === 'sales'), admin = staff.find(s => s.role === 'admin')!.id;
  const teachers: Identified[] = [];
  for (const [i, spec] of plan.teachers.entries()) {
    const { teacher } = await create<Teacher>(api, '/teachers', admin, { ...spec, user_id: teacherUsers[i]!.id, subjects: ['recitation', 'tajweed', 'memorization'], languages: ['ar', 'en'] });
    teachers.push(teacher);
    for (let weekday = 0; weekday < 5; weekday++) await create(api, `/teachers/${teacher.id}/availability`, admin, { weekday, start_local: '14:00', end_local: '22:00', tz: 'Africa/Cairo' });
  }
  const families: { id: string; children: Identified[]; salesId: string }[] = [];
  for (const spec of plan.families) {
    const salesId = sales[spec.salesIndex]!.id, suffix = String(100 + spec.index).padStart(4, '0');
    const { family } = await create<Card>(api, '/families', salesId, {
      parent_name: `SIM Family ${spec.index + 1}`, email: `family-${spec.index + 1}@example.test`,
      contacts: [{ phone: `+1212555${suffix}`, relation: 'guardian' }], timezone: spec.timezone,
      source_key: 'whatsapp_ad', next_step: 'SIM follow-up', next_step_at: new Date(now().getTime() + 86_400_000).toISOString(), assignee_id: salesId,
    });
    const children: Identified[] = [];
    for (const child of spec.children) {
      const card = await create<Card>(api, `/families/${family.id}/children`, salesId, child);
      const created = card.children.find(c => c.name === child.name);
      if (!created) throw new Error(`child not returned for seed family ${spec.index + 1}`);
      children.push({ id: created.id });
    }
    families.push({ id: family.id, children, salesId });
  }
  return { staff, teachers, families, admin };
}
export type Academy = Awaited<ReturnType<typeof seedAcademy>>;
