/**
 * وسم الحالة الموحّد (طلب أحمد 7 ديسمبر 2026): الشكل واللون من الكومبوننت، والنص من بره —
 * أي شاشة تستدعيه بأي نص، ومش مربوط بنص معيّن جوه المستطيل.
 *
 * عائلتان للألوان:
 * - `settlement`: أسماء درجات مكوّن الشريط بتاع كلود ونفس قيمها (`src/web/ribbon/state-ribbon.css`).
 * - `document`: ألوان شارة حالة المستند في أودو 14 (Bootstrap 4 اللي أودو بيشحنه):
 *   draft = info · posted = success · cancel = danger.
 * - `request`: حالات طلب الدفع (قيد المراجعة/مؤكدة/مرفوضة) بنفس ألوان الشاشة قبل التوحيد.
 * - `subscription`: حالات الاشتراك — لون محايد واحد للكل، والفرق في الكلمة.
 */
import type { ReactNode } from 'react';
import type { RibbonTone } from '../ribbon/StateRibbon';
import './status-pill.css';

export type DocumentTone = 'draft' | 'posted' | 'cancel';
// طلبات الدفع: نفس ألوان الشاشة القديمة (تحذير/نجاح/خطر) — الكومبوننت بس، مفيش لون جديد.
export type RequestTone = 'pending' | 'confirmed' | 'rejected';
// الاشتراكات (قرار أحمد 7 ديسمبر 2026): «نشط» و«موقوف» نفس الخلفية ونفس الإطار ونفس لون النص —
// الفرق كلمة النص بس. الدرجتين مختلفتين في الاسم عشان الكود يفرّق، والشكل واحد في الـCSS.
import type { SubscriptionTone } from './tones';
export type { SubscriptionTone };
// «warning» = الأصفر في مقياس الخمسة (نفس قيم `.screen-badge[data-tone=warning]`) — اتضاف 7 ديسمبر 2026
// لحالة واحدة بس: «تسوية مختلطة»، عشان تفرق عن «غير مسددة» الرمادي (قرار أحمد).
export type StatusTone = RibbonTone | DocumentTone | RequestTone | SubscriptionTone | 'warning';
const FAMILY: Record<string, string> = {
  draft: 'document', posted: 'document', cancel: 'document',
  pending: 'request', confirmed: 'request', rejected: 'request',
  active: 'subscription', paused: 'subscription', stopped: 'subscription',
};

export function StatusPill({ tone, children, title }: { tone?: StatusTone; children: ReactNode; title?: string }) {
  const family = (tone && FAMILY[tone]) || 'settlement';
  return <span className="status-pill" data-family={family} data-tone={tone} title={title}>{children}</span>;
}
