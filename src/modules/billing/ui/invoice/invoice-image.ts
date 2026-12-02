import { moneyText } from '../money';
import { formatDate } from '../../../../web/format';
import type { Facts, FamilyData } from './types';

/** كل سطر في الصورة. المبالغ كلها جاية جاهزة من facts (سجل الفاتورة)، مفيش حساب جديد هنا إلا صافي البند (مبلغ - الخصمين) زي المعاينة. */
export interface InvoiceImageRow { label: string; sub?: string; value: string; strong?: boolean }
export interface InvoiceImageModel {
  academy: string; title: string; family: string; reference: string;
  period: string; due: string; currency: string;
  lines: InvoiceImageRow[]; totals: InvoiceImageRow[]; footer: string[];
}
export interface InvoiceFooterSettings { contact?: string | null; payment?: string | null }

/** رقم الفاتورة المخزن مفيش غير الـ id؛ بنعرض آخر ٦ بس ('رقم …xxxxxx') والـ id الكامل مش بيتكتب في الصورة. */
export const invoiceReference = (id: string) => 'رقم ' + id.slice(-6);

export function buildInvoiceImageModel(facts: Facts, data: FamilyData, id: string, footer: InvoiceFooterSettings = {}): InvoiceImageModel {
  const m = (n: number) => moneyText(n, facts.currency);
  return {
    academy: 'أكاديمية وحي', title: 'فاتورة اشتراك', family: data.family.name ?? 'غير متاح', reference: invoiceReference(id),
    period: formatDate(facts.period_start) + ' — ' + formatDate(facts.period_end), due: formatDate(facts.due_date), currency: facts.currency,
    lines: facts.lines.map(l => {
      const s = data.subscriptions.find(x => x.id === l.subscription_id);
      return { label: s?.childName ?? 'غير متاح', sub: s?.packageName ?? undefined, value: m(l.amount - l.line_discount - l.invoice_discount) };
    }),
    totals: [
      { label: 'الإجمالي قبل الخصم', value: m(facts.subtotal) },
      { label: 'إجمالي الخصم', value: m(-facts.discount_total) },
      { label: 'صافي المستحق', value: m(facts.total), strong: true },
    ],
    footer: [ 'شكرًا لثقتكم بأكاديمية وحي', ...(footer.contact?.trim() ? [footer.contact.trim()] : []), ...(footer.payment?.trim() ? [footer.payment.trim()] : []) ],
  };
}

const W = 1080, PAD = 56, FONT = '"Cairo","IBM Plex Sans Arabic","Noto Naskh Arabic",Tahoma,sans-serif';
export function invoiceFileName(id: string, ext: 'png' = 'png') { return 'Wahy_INV-' + id.slice(-6) + '.' + ext; }

export async function renderInvoicePng(model: InvoiceImageModel, logo?: HTMLImageElement | null): Promise<Blob> {
  const rows = model.lines.length;
  const H = 560 + rows * 110 + model.totals.length * 80 + model.footer.length * 44;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d'); if (!c) throw new Error('canvas unavailable');
  c.direction = 'rtl'; c.textBaseline = 'alphabetic';
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#004335'; c.fillRect(0, 0, W, 170);
  c.fillStyle = '#B8892F'; c.fillRect(0, 170, W, 8);
  const text = (t: string, x: number, y: number, size: number, color: string, weight = '400', align: CanvasTextAlign = 'right') => { c.font = weight + ' ' + size + 'px ' + FONT; c.fillStyle = color; c.textAlign = align; c.fillText(t, x, y); };
  if (logo) c.drawImage(logo, W - PAD - 100, 35, 100, 100);
  text(model.academy, W - PAD - (logo ? 120 : 0), 100, 54, '#FFFFFF', '700');
  text(model.title, PAD, 100, 40, '#F1D9A0', '700', 'left');
  let y = 250;
  text('الفاتورة صادرة إلى', W - PAD, y, 28, '#5A6B66'); y += 50;
  text(model.family, W - PAD, y, 44, '#172B26', '700');
  text(model.reference, PAD, y, 34, '#172B26', '600', 'left'); y += 60;
  text('الفترة (النهاية غير شاملة): ' + model.period, W - PAD, y, 30, '#172B26'); y += 46;
  text('تاريخ الاستحقاق: ' + model.due, W - PAD, y, 30, '#172B26'); y += 40;
  c.fillStyle = '#E3E8E6'; c.fillRect(PAD, y, W - 2 * PAD, 2); y += 60;
  for (const r of model.lines) {
    text(r.label, W - PAD, y, 34, '#172B26', '700'); text(r.value, PAD, y, 34, '#172B26', '600', 'left');
    if (r.sub) text(r.sub, W - PAD, y + 40, 28, '#5A6B66');
    y += 110;
  }
  c.fillStyle = '#E3E8E6'; c.fillRect(PAD, y - 40, W - 2 * PAD, 2);
  for (const r of model.totals) {
    const big = !!r.strong;
    text(r.label, W - PAD, y + 20, big ? 44 : 32, big ? '#004335' : '#172B26', big ? '700' : '400');
    text(r.value, PAD, y + 20, big ? 48 : 34, big ? '#004335' : '#172B26', big ? '700' : '500', 'left');
    y += 80;
  }
  y += 20;
  for (const f of model.footer) { text(f, W / 2, y, 28, '#5A6B66', '400', 'center'); y += 44; }
  return await new Promise<Blob>((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('encode failed')), 'image/png'));
}

/** مشاركة الملف الفعلي لو المتصفح بيدعمها، وإلا تنزيل. الإلغاء مش خطأ. مفيش ادعاء إن الرسالة اتسلمت. */
export async function shareOrDownload(blob: Blob, name: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return 'shared'; }
    catch (e) { if ((e as DOMException)?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
