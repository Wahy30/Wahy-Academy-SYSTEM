// بحث مشترك (قرار المالك 2026-12-04): طبقة واحدة للسيرفر — أي endpoint قايمة بيستخدم الدوال دي،
// ومفيش SQL من نص المستخدم: الحقول من whitelist والعمليات ثابتة والقيم parameterized.
import { normalizePhone } from './phone';
import { likeContains, searchNameKey, searchNameSql } from './text';

/** أرقام عربية-هندية (٠-٩) وفارسية (۰-۹) ← لاتينية. بحث فقط، مش بيتخزن. */
export const normalizeDigits = (value: string): string =>
  value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

export interface Clause { sql: string; params: unknown[] }

/** بحث الاسم: مطابقة جزئية في أي موضع بعد تطبيع الحروف والمسافات. */
export function nameSearchClause(column: string, query: string): Clause | null {
  const key = searchNameKey(query);
  if (!key) return null;
  return { sql: `${searchNameSql(column)} LIKE ? ESCAPE '\\'`, params: [likeContains(key)] };
}

/** بحث الرقم: تطبيع لأقرب صيغة قانونية الأول (010/0020/+20)، وبعدها مطابقة جزئية على الأرقام. */
export function phoneSearchClause(column: string, query: string): Clause | null {
  const raw = normalizeDigits(String(query));
  let digits: string;
  try { digits = normalizePhone(raw).replace(/\D/g, ''); } catch { digits = raw.replace(/\D/g, ''); }
  if (digits.length < 3) return null;
  return { sql: `${column} LIKE ?`, params: ['%' + digits + '%'] };
}

/** مفتاح بحث موحد للفلترة في المتصفح (نفس تطبيع السيرفر). */
export const browserSearchKey = (value: string): string => searchNameKey(normalizeDigits(value));
