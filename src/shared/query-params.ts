/**
 * حارس البارامترات المعلنة: أي مفتاح في الرابط مش معلَن عند المسار بيترفض بالاسم،
 * وأي مفتاح معلَن متكرر أكتر من مرة بيترفض كمان — بدل ما الـ handler يتجاهله بصمت
 * ويرجّع أرقام مش مفلترة من غير ما المستخدم يعرف إن فلتره ضاع.
 */
export function strayQueryParam(q: Record<string, unknown>, allowed: readonly string[]): string | null {
  const stray = Object.keys(q).find((key) => !allowed.includes(key) || (Array.isArray(q[key]) && (q[key] as unknown[]).length > 1));
  return stray ?? null;
}
