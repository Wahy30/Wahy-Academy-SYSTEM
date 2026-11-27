import { existsSync,readFileSync } from 'node:fs';
import { describe,it,expect,vi,afterEach } from 'vitest';
import { api,errorText } from '../api';
import { CREDIT_CONFLICTS } from '../../modules/billing/ui/credit-note/client';
const root='src/modules/billing/',integrated=existsSync(root+'finance-api.ts')||existsSync(root+'finance-credit.ts');
const cases=[["finance-credit.ts","preview changed; preview again","تغيرت بيانات المعاينة. أعد المعاينة قبل التأكيد."],["finance-credit.ts","preview expired; preview again","انتهت صلاحية المعاينة. أعد المعاينة قبل التأكيد."],["finance-credit.ts","correction accounting period locked","الفترة المحاسبية مغلقة. لا يمكن ترحيل التصحيح."],["finance-credit.ts","accounting period locked or original missing","تعذر عكس القيد. تحقق من الفترة المحاسبية والقيد الأصلي."],["finance-credit.ts","creditable balance exceeded","المبلغ يتجاوز الرصيد المتاح للإشعار الدائن أو تعذر التحقق من الرصيد. راجع الفاتورة."],["credit-notes.ts","credit note replay differs","تختلف بيانات إعادة الطلب عن الطلب الأصلي. راجع السجل المحاسبي قبل إنشاء طلب آخر."],["finance-credit.ts","invoice void replay differs","تختلف بيانات إعادة طلب الإلغاء عن الطلب الأصلي. راجع السجل المحاسبي."],["finance-credit.ts","invoice has a credit dependency","لا يمكن إلغاء الفاتورة لوجود إشعار دائن أو استخدام لرصيد مرتبط بها."],["finance-credit.ts","invoice already refunded","لا يمكن إصدار الإشعار الدائن لوجود رد نقدي سابق للفاتورة."],["finance-credit.ts","credit note facts differ","تغيرت بيانات الإشعار الدائن أو حالته. أعد تحميل البيانات."]] as const;
afterEach(()=>vi.unstubAllGlobals());
describe('credit conflict message contract',()=>{
  it.each(cases)('maps %s / %s to fixed Arabic only',async(_file,detail,copy)=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:{code:'conflict',message:detail}}),{status:409})));
    try{await api('POST','/billing/credit-notes',{},undefined,CREDIT_CONFLICTS);throw Error('expected rejection');}catch(e){expect(errorText(e)).toBe(copy);}
  });
  it.skipIf(!integrated).each(cases)('pins server source %s / %s (integration only)',(file,detail,copy)=>{
    expect(CREDIT_CONFLICTS[detail]).toBe(copy);expect(readFileSync(root+file,'utf8')).toContain("conflict('"+detail+"')");
  });
});
