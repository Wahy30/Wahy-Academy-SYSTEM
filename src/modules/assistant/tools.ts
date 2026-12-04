// أدوات قراءة بس للشات العائم. كل أداة بتتشغل بصلاحية المستخدم نفسه (نفس فلترة الصفوف بتاعة الـ API)،
// ومفيش تليفونات ولا إيميلات ولا SQL حر — الموديل بيختار أداة من القائمة دي وبس.
import type { Authorization, Principal } from '../../contracts/api';
import { scopeFor, type Permission } from '../../contracts/permissions';
import type { Role } from '../../contracts/types';
import { addDays, zonedToUtc, CAIRO_TZ } from '../../shared/time';
import { getLabels } from '../core/labels';
import { scopeWhere, childNames, countByStage, searchFamiliesForAssistant } from '../families/queries';
import { trialCountsForAssistant } from '../trials/queries';
import { subscriptionCountsForAssistant } from '../subscriptions/queries';
import { monthlyRevenueRows, overdueSummaryForAssistant } from '../billing/queries';
import { listTaskRows } from '../tasks/queries';
import { awaitingCount } from '../conversations/queries';
import { overdueInvoicesText } from '../../shared/arabic';
import { readOverdueSettings } from '../billing/overdue-planner';

export const TOOL_LIST = [
  'find_family {"name": "جزء من اسم ولي الأمر"} — حالة أسرة: المرحلة، الأولوية، الخطوة الجاية، الأطفال',
  'stage_counts {} — عدد الكروت في كل مرحلة',
  'trials {"days": عدد الأيام اللي فاتت، "ahead": عدد الأيام الجاية} — عدد التجارب حسب الحالة',
  'subscriptions {} — عدد الاشتراكات النشطة والموقوفة',
  'revenue {"days": عدد الأيام} — الإيراد المحصّل حسب العملة',
  'overdue {} — الفواتير المتأخرة',
  'my_tasks {} — المهام المفتوحة عليك',
  'waiting {} — عدد الأهالي المستنيين رد دلوقتي',
].join('\n');

const auth = (userId: string, role: Role, permission: Permission): Authorization | null => {
  const scope = scopeFor(role, permission);
  if (!scope) return null;
  const principal: Principal = { kind: 'user', userId, role };
  return { principal, permission, scope };
};
const DENIED = 'الدور بتاعك مش مسموحله بالبيانات دي.';
const clampDays = (v: unknown, def: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 365) : def; };
const cairoToday = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TZ }).format(now);
const dayStart = (d: string) => zonedToUtc(d, '00:00', CAIRO_TZ).toISOString();

export async function runTool(db: D1Database, user: { id: string; role: Role }, tool: string, args: Record<string, unknown>, now: Date): Promise<string> {
  const today = cairoToday(now);
  switch (tool) {
    case 'find_family': {
      const a = auth(user.id, user.role, 'families.read'); if (!a) return DENIED;
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 60) : '';
      if (name.length < 2) return 'محتاج جزء من الاسم (حرفين على الأقل).';
      const rows = await searchFamiliesForAssistant(db, a, name, 5);
      if (!rows.length) return 'مفيش كارت بالاسم ده في الكروت اللي تقدر تشوفها.'; // تدقيق ٣١ High 1: ممنوع صدى مصطلح البحث — ممكن يكون اسم مش مسجل
      const stages = await getLabels(db, 'stages');
      const out: string[] = [];
      const firstOnly = (n: string | null) => (n ?? '').trim().split(/\s+/)[0] ?? ''; // تدقيق ٣١ High 2: مفيش قص قبل الترميز — الاسم الكامل بيتحول لرمز [اسم…] في طبقة الستر
      for (const f of rows) {
        const kids = (await childNames(db, f.id)).map(firstOnly).filter(Boolean);
        out.push(`- ${firstOnly(f.parent_name) || 'بدون اسم'} | المرحلة: ${stages.find((l) => l.key === f.stage_key)?.label ?? f.stage_key} | الأولوية: ${f.priority ?? 'غير محدد'} | الخطوة الجاية: ${f.next_step ?? 'غير محدد'} (${f.next_step_at ? f.next_step_at.slice(0, 16).replace('T', ' ') + ' UTC' : 'من غير ميعاد'}) | الأطفال: ${kids.join('، ') || 'غير محدد'} | المسؤول: ${f.assignee_id === user.id ? 'أنت' : 'حد تاني'}${f.contact_opt_out ? ' | طالبة عدم التواصل' : ''}`);
      }
      return out.join('\n');
    }
    case 'stage_counts': {
      const a = auth(user.id, user.role, 'families.read'); if (!a) return DENIED;
      const counts = await countByStage(db, a), stages = await getLabels(db, 'stages');
      return stages.map((l) => `${l.label}: ${counts[l.key] ?? 0}`).join('\n') + (a.scope === 'own' ? '\n(الكروت اللي عليك بس)' : '');
    }
    case 'trials': {
      const a = auth(user.id, user.role, 'trials.read'); if (!a) return DENIED;
      const back = clampDays(args.days, 7), ahead = clampDays(args.ahead, 0);
      const c = await trialCountsForAssistant(db, a, dayStart(addDays(today, -back)), dayStart(addDays(today, ahead + 1)));
      const L: Record<string, string> = { booked: 'محجوزة', attended: 'حضرت', no_show: 'محضرتش', rescheduled: 'اتأجلت', cancelled: 'اتلغت' };
      return `التجارب من ${addDays(today, -back)} لحد ${addDays(today, ahead)}: ` + (Object.entries(c).map(([k, n]) => `${L[k] ?? k} ${n}`).join('، ') || 'مفيش');
    }
    case 'subscriptions': {
      const a = auth(user.id, user.role, 'subscriptions.read'); if (!a) return DENIED;
      const c = await subscriptionCountsForAssistant(db, a);
      return `اشتراكات نشطة: ${c.active ?? 0}، موقوفة مؤقتًا: ${c.paused ?? 0}`;
    }
    case 'revenue': {
      if (scopeFor(user.role, 'billing.read') !== 'all') return DENIED;
      const days = clampDays(args.days, 30) || 30;
      const rows = await monthlyRevenueRows(db, dayStart(addDays(today, -days + 1)), dayStart(addDays(today, 1)));
      return `الإيراد آخر ${days} يوم (بتاريخ الدفع): ` + (rows.map((r) => `${(Number(r.net) / 100).toFixed(2)} ${r.currency} (مرتجعات ${(Number(r.refunded) / 100).toFixed(2)})`).join('، ') || 'مفيش دفعات');
    }
    case 'overdue': {
      if (scopeFor(user.role, 'billing.read') !== 'all') return DENIED;
      // نفس تعريف كارت المتأخرات: السماح من إعدادات الحسابات (افتراضي 7) بيتخصم من اليوم قبل المقارنة.
      const grace = (await readOverdueSettings(db))['finance.overdue_grace_days'];
      const rows = await overdueSummaryForAssistant(db, addDays(today, -grace));
      return rows.length ? rows.map((r) => `${overdueInvoicesText(r.n)} بإجمالي ${(Number(r.total) / 100).toFixed(2)} ${r.currency}`).join('، ') : 'مفيش فواتير متأخرة.';
    }
    case 'my_tasks': {
      const a = auth(user.id, user.role, 'tasks.read'); if (!a) return DENIED;
      const rows = await listTaskRows(db, a, { status: 'open', assignee: user.id }, 10);
      return rows.length ? `${rows.length}${rows.length === 10 ? '+' : ''} مهمة مفتوحة عليك:\n` + rows.map((t) => `- ${t.type_key} — ميعادها ${t.due_at.slice(0, 16).replace('T', ' ')} UTC`).join('\n') : 'مفيش مهام مفتوحة عليك.';
    }
    case 'waiting': {
      const a = auth(user.id, user.role, 'families.read'); if (!a) return DENIED;
      return `أهالي مستنيين رد دلوقتي: ${await awaitingCount(db, scopeWhere(a, 'f.assignee_id'))}`; // بنطاق صلاحية المستخدم (عملاؤه بس لو نطاقه own)
    }
    default: return '';
  }
}
