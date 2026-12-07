// كشف حساب الأسرة كشاشة مستقلة (طلب أحمد 5 ديسمبر: «شاشة كاملة»): نفس محتوى القسم على بطاقة الأسرة،
// بمسار خاص #/billing/families/:id/statement ومسار تنقّل «الحسابات › فواتير الأسر › اسم الأسرة › كشف الحساب».
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { pageLabel, routeLabel } from '../../../web/routes';
import { canOpenPage } from '../../../web/access';
import { FamilyStatement } from './FamilyStatement';

export function FamilyStatementScreen({ me, familyId, onOpenInvoice, onBack }: {
  me: Me; familyId?: string; onOpenInvoice?: (invoiceId: string) => void; onBack: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  // نفس شرط الشاشة في access.ts — لو الحساب مش مسموح له، الشل نفسه بيرفض قبل ما نوصل هنا.
  const allowed = !!familyId && canOpenPage(me, 'billingStatement');
  // م٤: الأسماء من جدول المسارات — «فواتير الأسر» اسم صفحة الفواتير، و«كشف الحساب» اسم مسار الكشف.
  // اسم الأسرة هو السجل (داتا)، وبيبقى في نص المسار: فواتير الأسر › اسم الأسرة › كشف الحساب.
  useToolbar({
    crumbs: [
      { label: pageLabel('billing'), page: 'billing' },
      ...(name ? [{ label: name }] : []),
      { label: routeLabel('billingStatement') },
    ],
    view: { mode: 'form', available: ['form', 'list'], onChange: m => { if (m === 'list') onBack(); } },
  }, 'statement:' + (familyId ?? '') + ':' + (name ?? ''));
  if (!allowed) return <section className="card"><p className="hint">كشف الحساب متاح للمحاسبة.</p></section>;
  return <section className="statement-screen">
    <div className="screen-actions"><button className="link" type="button" onClick={onBack}>رجوع لفواتير الأسر</button></div>
    <FamilyStatement me={me} familyId={familyId!} onOpenInvoice={onOpenInvoice} onLoaded={setName} />
  </section>;
}
