// أرقام المستندات المقروءة (SUB/INV/PAY/RINV/CONF): بادئة بسنة القاهرة + تسلسل بالأصفار.
// الدالة المشتركة بتقرأ أعلى رقم **في نطاق البادئة** (يعني السنة محدودة في قراءة MAX نفسها)،
// وبترجّع بلوك متسلسل. الفهرس الفريد الجزئي على العمود هو الضمان الأخير لو اتنين حجزوا في نفس اللحظة.
import { cairoToday } from './time';

export type DocumentNumberSpec = { table: string; column: string; prefix: string; width?: number };

/** البادئة سنة القاهرة: CONF/2026/ — التسلسل بيتصفّر مع أول يوم في السنة. */
export const documentNumberPrefix = (base: string, now: Date) => base + '/' + cairoToday(now).slice(0, 4) + '/';

export const documentNumberText = (prefix: string, seq: number, width = 5) => prefix + String(seq).padStart(width, '0');

/** أعلى رقم متسلسل موجود في نطاق البادئة (صفر لو مفيش). البادئة فيها السنة، فالنطاق سنة واحدة. */
export async function maxDocumentNumber(db: D1Database, spec: DocumentNumberSpec): Promise<number> {
  const row = await db
    .prepare(`SELECT MAX(CAST(SUBSTR(${spec.column}, ${spec.prefix.length + 1}) AS INTEGER)) AS m FROM ${spec.table} WHERE ${spec.column} LIKE ?1 || '%'`)
    .bind(spec.prefix)
    .first<{ m: number | null }>();
  return row?.m ?? 0;
}

export async function reserveDocumentNumbers(db: D1Database, spec: DocumentNumberSpec, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const max = await maxDocumentNumber(db, spec);
  return Array.from({ length: count }, (_, i) => documentNumberText(spec.prefix, max + 1 + i, spec.width));
}

/**
 * موزّع أرقام لمعاملة واحدة: بيقرأ أعلى رقم مرة واحدة (seed) وبعد كده بيزوّد في الذاكرة.
 * كده كل الصفوف اللي بتتكتب في نفس المعاملة بتاخد أرقام متسلسلة ومختلفة من غير قراءة لكل صف.
 */
export async function documentNumberAllocator(db: D1Database, spec: DocumentNumberSpec) {
  let seq: number | null = null;
  return {
    async seed() {
      if (seq === null) seq = (await maxDocumentNumber(db, spec)) + 1;
    },
    next(): string {
      if (seq === null) throw new Error('document number allocator used before seed');
      return documentNumberText(spec.prefix, seq++, spec.width);
    },
  };
}

export type DocumentNumberAllocator = Awaited<ReturnType<typeof documentNumberAllocator>>;

/** تعارض الفهرس الفريد لأرقام المستندات — المسار بيعيد المحاولة، مش بيعتبره فشل دائم. */
export const isDocumentNumberRace = (e: unknown, index: string) => new RegExp('UNIQUE constraint failed.*(' + index + '|' + index.replace(/^uq_/, '') + ')', 'i').test(String(e));
