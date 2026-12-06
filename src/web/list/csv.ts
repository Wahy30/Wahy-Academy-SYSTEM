import { downloadBlob } from '../documents/download';
// تصدير CSV للنطاق المفلتر (مواصفة أودو 14 §6 و§7: أرخص ميزة وأكثرها استخدامًا في الإدارة المدرسية).
// التصدير بياخد نفس صفوف الشاشة المفلترة — مش كل السجلات في قاعدة البيانات.
export type CsvColumn<T> = { key: string; label: string; value: (row: T) => string };

const cell = (v: string) => {
  const s = v.replace(/\r?\n/g, ' ');
  return /[",;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function toCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  const head = columns.map(c => cell(c.label)).join(',');
  const body = rows.map(r => columns.map(c => cell(c.value(r))).join(','));
  return [head, ...body].join('\r\n');
}

/** BOM (U+FEFF) في أول الملف عشان إكسل ويندوز يقرأ العربي صح بدل رموز. */
export const csvText = (csv: string): string => '\uFEFF' + csv;

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csvText(csv)], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob,filename);
}

/** تنزيل ملف جاهز من السيرفر (تصدير كامل بكل المطابق للفلتر، مش الصفحة الظاهرة). */
export async function downloadServerFile(url: string, fallbackName: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'text/csv' } });
    if (!res.ok) return res.status === 403 ? 'التصدير محتاج صلاحية «تصدير البيانات كاملة».' : 'التصدير ماقدرش يجهّز الملف، حاول تاني.';
    const blob = await res.blob();
    const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '');
    downloadBlob(blob,name ? decodeURIComponent(name[1]!) : fallbackName);
    return null;
  } catch { return 'التصدير ماقدرش يجهّز الملف، حاول تاني.'; }
}

export const csvFilename = (base: string, at = new Date()): string => {
  const y = at.getFullYear(), m = String(at.getMonth() + 1).padStart(2, '0'), d = String(at.getDate()).padStart(2, '0');
  return `${base}-${y}-${m}-${d}.csv`;
};
