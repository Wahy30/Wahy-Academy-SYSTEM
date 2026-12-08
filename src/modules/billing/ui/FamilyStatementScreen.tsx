// كشف حساب الأسرة كشاشة مستقلة (طلب أحمد 5 ديسمبر: «شاشة كاملة»): نفس محتوى القسم على بطاقة الأسرة،
// بمسار خاص #/billing/families/:id/statement ومسار تنقّل «الحسابات › فواتير الأسر › كشف حساب الأسرة».
import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { canOpenPage } from '../../../web/access';
import { FamilyStatement } from './FamilyStatement';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { PageHeader } from '../../../web/ui/components';
import { LinkButton } from '../../../web/ui/actions';

export function FamilyStatementScreen({ me, familyId, onOpenInvoice, onBack }: {
  me: Me; familyId?: string; onOpenInvoice?: (invoiceId: string) => void; onBack: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  // نفس شرط الشاشة في access.ts — لو الحساب مش مسموح له، الشل نفسه بيرفض قبل ما نوصل هنا.
  const allowed = !!familyId && canOpenPage(me, 'billingStatement');
  // قرار أحمد 7 ديسمبر 2026 (8:28 م): المسار من الراوتر مش من الشاشة. المصفوفة المكتوبة بالإيد اتشالت —
  // «الحسابات › فواتير الأسر › كشف حساب الأسرة» بتتولد من جدول المسارات زي باقي الشاشات، وآخر جزء
  // هو نفسه عنوان الصفحة (كان «كشف الحساب» ومش مطابق للعنوان).
  // اسم الأسرة داتا مش هوية مسار، فمكانه سطر الوصف تحت الشريط — مش آخر جزء في المسار.
  useToolbar({
    description: name ?? undefined,
    view: { mode: 'form', available: ['form', 'list'], onChange: m => { if (m === 'list') onBack(); } },
  }, 'statement:' + (familyId ?? '') + ':' + (name ?? ''));
  if (!allowed) return <Panel ><p className="hint">كشف الحساب متاح للمحاسبة.</p></Panel>;
  return <ScreenContainer className="statement-screen" width="wide">
    <PageHeader/>
    <div className="screen-actions"><LinkButton type="button" onClick={onBack}>رجوع لفواتير الأسر</LinkButton></div>
    <FamilyStatement me={me} familyId={familyId!} onOpenInvoice={onOpenInvoice} onLoaded={setName} />
  </ScreenContainer>;
}
