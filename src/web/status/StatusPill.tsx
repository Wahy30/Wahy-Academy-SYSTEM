/**
 * وسم الحالة الموحّد (طلب أحمد 7 ديسمبر 2026): الشكل واللون من الكومبوننت، والنص من بره —
 * أي شاشة تستدعيه بأي نص، ومش مربوط بنص معيّن جوه المستطيل.
 *
 * عائلتان للألوان:
 * - `settlement`: أسماء درجات مكوّن الشريط بتاع كلود ونفس قيمها (`src/web/ribbon/state-ribbon.css`).
 * - `document`: ألوان شارة حالة المستند في أودو 14 (Bootstrap 4 اللي أودو بيشحنه):
 *   draft = info · posted = success · cancel = danger.
 */
import type { ReactNode } from 'react';
import type { RibbonTone } from '../ribbon/StateRibbon';
import './status-pill.css';

export type DocumentTone = 'draft' | 'posted' | 'cancel';
export type StatusTone = RibbonTone | DocumentTone;
const DOCUMENT_TONES: readonly string[] = ['draft', 'posted', 'cancel'];

export function StatusPill({ tone, children, title }: { tone?: StatusTone; children: ReactNode; title?: string }) {
  const family = tone && DOCUMENT_TONES.includes(tone) ? 'document' : 'settlement';
  return <span className="status-pill" data-family={family} data-tone={tone} title={title}>{children}</span>;
}
