import { moneyText } from '../money';
import type { Facts, FamilyData } from './types';

/** كل سطر في الصورة. المبالغ كلها جاية جاهزة من facts (سجل الفاتورة)، مفيش حساب جديد هنا إلا صافي البند (مبلغ - الخصمين) زي المعاينة. */
export interface InvoiceImageRow { label: string; sub?: string; price?: string; discount?: string; value: string; strong?: boolean }
export interface InvoiceImageModel {
  academy: string; title: string; family: string; reference: string; issued: string;
  period: string; due: string; currency: string;
  lines: InvoiceImageRow[]; totals: InvoiceImageRow[]; footer: string[];
}
/** بيانات التواصل في أسفل الفاتورة (من أحمد). مكان واحد للتعديل. */
export const INVOICE_FOOTER: InvoiceFooterSettings = { contact: null, payment: null, lines: ['واتساب: \u2066+20 104 3183391\u2069', 'admin@wahyacademy.online · www.wahyacademy.online'] };
export interface InvoiceFooterSettings { contact?: string | null; payment?: string | null; lines?: string[] }

/** رقم الفاتورة المخزن مفيش غير الـ id؛ بنعرض آخر ٦ بس ('رقم …xxxxxx') والـ id الكامل مش بيتكتب في الصورة. */
export const invoiceReference = (id: string) => 'INV-' + id.slice(-8);
const pad2 = (n: number) => String(n).padStart(2, '0');
/** DD/MM/YYYY بأرقام غربية من تاريخ yyyy-mm-dd. */
export const dmy = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : 'غير متاح';
const addDay = (d: string, n: number) => { const t = new Date(d + 'T00:00:00.000Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** وقت الإصدار من الـ ULID المخزن (أول ١٠ حروف = ميلي ثانية)؛ بيتعرض بتوقيت القاهرة. مفيش حقل تاريخ إصدار منفصل متخزن. */
export function issueDate(id: string): string {
  let ms = 0; for (const ch of id.slice(0, 10).toUpperCase()) { const v = B32.indexOf(ch); if (v < 0) return 'غير متاح'; ms = ms * 32 + v; }
  if (!Number.isFinite(ms) || ms < 1e12 || ms > 4e12) return 'غير متاح';
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(ms));
  const g = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return g('day') + '/' + g('month') + '/' + g('year');
}
const iso = (t: string) => '\u2068' + t + '\u2069'; // الأسماء: اتجاه تلقائي
const ltr = (t: string) => '\u2066' + t + '\u2069'; // الأرقام والمبالغ: LTR معزول (علشان علامة الناقص تفضل قبل الرقم) // عزل اتجاه الاسم/الرقم عن باقي السطر (RTL/LTR مختلط)
export const MAX_IMAGE_LINES = 40;

/** الصورة بتتبني من facts اللي اتأكدت + دليل الأسرة. أي عدم اتساق ← رفض (مفيش صورة بمبلغ أسرة واسم أسرة تانية). */
export function validateInvoiceExport(facts: Facts, data: FamilyData): void {
  const ok = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n);
  if (facts.family_id !== data.family.id) throw new Error('family mismatch');
  if (!facts.lines.length || facts.lines.length > MAX_IMAGE_LINES) throw new Error('line count');
  let net = 0, gross = 0;
  for (const l of facts.lines) {
    if (l.currency !== facts.currency || !ok(l.amount) || !ok(l.line_discount) || !ok(l.invoice_discount)) throw new Error('line invalid');
    if (!data.subscriptions.some(x => x.id === l.subscription_id)) throw new Error('subscription not in family');
    net += l.amount - l.line_discount - l.invoice_discount; gross += l.amount;
  }
  if (!ok(facts.total) || !ok(facts.subtotal) || net !== facts.total || gross !== facts.subtotal || facts.subtotal - facts.total !== facts.discount_total) throw new Error('totals do not reconcile');
}

export function buildInvoiceImageModel(facts: Facts, data: FamilyData, id: string, footer: InvoiceFooterSettings = INVOICE_FOOTER): InvoiceImageModel {
  validateInvoiceExport(facts, data);
  const m = (n: number) => moneyText(n, facts.currency);
  return {
    academy: 'أكاديمية وحي', title: 'فاتورة اشتراك', family: data.family.name ?? 'غير متاح', reference: invoiceReference(id), issued: issueDate(id),
    period: 'من ' + dmy(facts.period_start) + ' إلى ' + dmy(addDay(facts.period_end, -1)), due: dmy(facts.due_date), currency: facts.currency,
    lines: facts.lines.map(l => {
      const s = data.subscriptions.find(x => x.id === l.subscription_id);
      const disc = l.line_discount + l.invoice_discount;
      return { label: s?.childName ?? 'غير متاح', sub: s?.packageName ?? undefined, price: m(l.amount), discount: disc > 0 ? m(-disc) : '—', value: m(l.amount - l.line_discount - l.invoice_discount) };
    }),
    totals: [
      { label: 'إجمالي البنود', value: m(facts.subtotal) },
      { label: 'إجمالي الخصومات', value: facts.discount_total > 0 ? m(-facts.discount_total) : '—' },
      { label: 'إجمالي الفاتورة بعد الخصم', value: m(facts.total), strong: true },
    ],
    footer: [ 'هذه فاتورة اشتراك وليست إيصال سداد', 'شكرًا لثقتكم بأكاديمية وحي', ...(footer.lines ?? []), ...(footer.contact?.trim() ? [footer.contact.trim()] : []), ...(footer.payment?.trim() ? [footer.payment.trim()] : []) ],
  };
}

/** نفس شكل الصورة بعد الإصدار، لكن من سجل الفاتورة المخزن (فواتير قديمة). خصم البند المخزن = خصم البند + نصيبه من خصم الفاتورة. */
export interface StoredInvoice { id: string; period_start: string; period_end: string; due_date: string; currency: 'USD' | 'EGP'; subtotal: number; discount_total: number; total: number;
  family_name: string | null; lines: { amount: number; discount_amount: number; child_name: string | null; package_key: string | null }[] }
export function buildStoredInvoiceModel(inv: StoredInvoice, packageLabels: Record<string, string>, footer: InvoiceFooterSettings = INVOICE_FOOTER): InvoiceImageModel {
  const ok = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n);
  if (!inv.lines.length || inv.lines.length > MAX_IMAGE_LINES) throw new Error('line count');
  let net = 0, gross = 0;
  for (const l of inv.lines) { if (!ok(l.amount) || !ok(l.discount_amount) || l.discount_amount > l.amount) throw new Error('line invalid'); net += l.amount - l.discount_amount; gross += l.amount; }
  if (net !== inv.total || gross !== inv.subtotal || inv.subtotal - inv.total !== inv.discount_total) throw new Error('totals do not reconcile');
  const m = (n: number) => moneyText(n, inv.currency);
  return {
    academy: 'أكاديمية وحي', title: 'فاتورة اشتراك', family: inv.family_name ?? 'غير متاح', reference: invoiceReference(inv.id), issued: issueDate(inv.id),
    period: 'من ' + dmy(inv.period_start) + ' إلى ' + dmy(addDay(inv.period_end, -1)), due: dmy(inv.due_date), currency: inv.currency,
    lines: inv.lines.map(l => ({ label: l.child_name ?? 'غير متاح', sub: l.package_key && Object.hasOwn(packageLabels, l.package_key) ? packageLabels[l.package_key] : undefined, price: m(l.amount), discount: l.discount_amount > 0 ? m(-l.discount_amount) : '—', value: m(l.amount - l.discount_amount) })),
    totals: [
      { label: 'إجمالي البنود', value: m(inv.subtotal) },
      { label: 'إجمالي الخصومات', value: inv.discount_total > 0 ? m(-inv.discount_total) : '—' },
      { label: 'إجمالي الفاتورة بعد الخصم', value: m(inv.total), strong: true },
    ],
    footer: [ 'هذه فاتورة اشتراك وليست إيصال سداد', 'شكرًا لثقتكم بأكاديمية وحي', ...(footer.lines ?? []), ...(footer.contact?.trim() ? [footer.contact.trim()] : []), ...(footer.payment?.trim() ? [footer.payment.trim()] : []) ],
  };
}

const W = 1080, PAD = 56, FONT = '"Cairo","IBM Plex Sans Arabic","Noto Naskh Arabic",Tahoma,sans-serif';
export function invoiceFileName(id: string, ext: 'png' | 'pdf' = 'png') { return 'Wahy_INV-' + id.slice(-8) + '.' + ext; }

export async function renderInvoicePng(model: InvoiceImageModel, logo?: HTMLImageElement | null): Promise<Blob> {
  if (model.lines.length > MAX_IMAGE_LINES) throw new Error('too many lines');
  try { await Promise.all(['700 32px Cairo', '400 32px Cairo'].map(f => document.fonts?.load(f))); await document.fonts?.ready; } catch { /* خط النظام */ }
  const rows = model.lines.length;
  const H = 640 + rows * 150 + model.totals.length * 80 + model.footer.length * 44;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d'); if (!c) throw new Error('canvas unavailable');
  c.direction = 'rtl'; c.textBaseline = 'alphabetic';
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#004335'; c.fillRect(0, 0, W, 170);
  c.fillStyle = '#B8892F'; c.fillRect(0, 170, W, 8);
  const text = (t: string, x: number, y: number, size: number, color: string, weight = '400', align: CanvasTextAlign = 'right', max = W - 2 * PAD) => { let sz = size; c.font = weight + ' ' + sz + 'px ' + FONT; while (sz > 18 && c.measureText(t).width > max) { sz -= 2; c.font = weight + ' ' + sz + 'px ' + FONT; } c.fillStyle = color; c.textAlign = align; c.fillText(t, x, y); };
  // اللوجو شفاف (كريمي وذهبي): بيترسم مباشرة على الشريط الأخضر بنسبته الأصلية، من غير مربع أبيض
  const LH = 136, LW = logo ? Math.round(LH * (logo.naturalWidth || 1) / (logo.naturalHeight || 1)) : 0;
  if (logo) c.drawImage(logo, W - PAD - LW, 17, LW, LH);
  text(model.academy, W - PAD - (logo ? LW + 16 : 0), 100, 50, '#FFFFFF', '700');
  text(model.title, PAD, 100, 40, '#F1D9A0', '700', 'left');
  let y = 250;
  text('الفاتورة صادرة إلى', W - PAD, y, 28, '#5A6B66'); y += 50;
  text(iso(model.family), W - PAD, y, 44, '#172B26', '700', 'right', 960); y += 56;
  text('رقم الفاتورة', W - PAD, y, 28, '#5A6B66'); text(ltr(model.reference), W - PAD - 220, y, 32, '#172B26', '700', 'right', 600); y += 44;
  text('تاريخ الإصدار', W - PAD, y, 28, '#5A6B66'); text(ltr(model.issued), W - PAD - 220, y, 30, '#172B26', '600', 'right', 600); y += 44;
  text('تاريخ الاستحقاق', W - PAD, y, 28, '#5A6B66'); text(ltr(model.due), W - PAD - 220, y, 30, '#172B26', '600', 'right', 600); y += 44;
  text('فترة الاشتراك', W - PAD, y, 28, '#5A6B66'); text(model.period.replace(/\d{2}\/\d{2}\/\d{4}/g, d => ltr(d)), W - PAD - 220, y, 30, '#172B26', '600', 'right', 700); y += 30;
  c.fillStyle = '#E3E8E6'; c.fillRect(PAD, y, W - 2 * PAD, 2); y += 60;
  for (const r of model.lines) {
    text(iso(r.label), W - PAD, y, 34, '#172B26', '700', 'right', 640); text(ltr(r.value), PAD, y, 34, '#172B26', '700', 'left', 340);
    if (r.sub) text(iso(r.sub), W - PAD, y + 40, 28, '#5A6B66', '400', 'right', 700);
    text('السعر', W - PAD, y + 84, 26, '#5A6B66'); text(ltr(r.price ?? ''), W - PAD - 90, y + 84, 26, '#172B26', '500', 'right', 260);
    text('الخصم', W - PAD - 400, y + 84, 26, '#5A6B66'); text(ltr(r.discount ?? '—'), W - PAD - 490, y + 84, 26, '#172B26', '500', 'right', 260);
    y += 150;
  }
  c.fillStyle = '#E3E8E6'; c.fillRect(PAD, y - 60, W - 2 * PAD, 2);
  for (const r of model.totals) {
    const big = !!r.strong;
    if (big) { c.fillStyle = '#E6F3EE'; c.beginPath(); c.roundRect(PAD - 16, y - 34, W - 2 * PAD + 32, 84, 14); c.fill(); }
    text(r.label, W - PAD, y + 20, big ? 40 : 32, big ? '#004335' : '#172B26', big ? '700' : '400', 'right', 600);
    text(ltr(r.value), PAD, y + 20, big ? 48 : 34, big ? '#004335' : '#172B26', big ? '700' : '500', 'left', 400);
    y += 80;
  }
  y += 20;
  for (const f of model.footer) { text(iso(f), W / 2, y, 26, '#5A6B66', '400', 'center'); y += 44; }
  return await new Promise<Blob>((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('encode failed')), 'image/png'));
}

/** مشاركة الملف الفعلي لو المتصفح بيدعمها، وإلا تنزيل. الإلغاء مش خطأ. مفيش ادعاء إن الرسالة اتسلمت. */
export async function shareOrDownload(blob: Blob, name: string, mime = 'image/png'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], name, { type: mime });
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
