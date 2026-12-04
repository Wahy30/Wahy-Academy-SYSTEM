import { existsSync,readFileSync } from 'node:fs';
import { describe,it,expect,vi,afterEach } from 'vitest';
import { api,errorText } from '../api';
import { PAYROLL_CONFLICTS } from '../../modules/billing/ui/payroll-client';
const root='src/modules/billing/',integrated=existsSync(root+'finance-api.ts')||existsSync(root+'finance-payroll.ts');
const cases=[["payroll.ts","payroll replay differs","تختلف بيانات إعادة الطلب عن الطلب الأصلي. راجع السجل المحاسبي قبل إنشاء طلب آخر."],["payroll.ts","payroll draft changed","تغيرت بيانات المسودة. أعد تحميل البيانات قبل المحاولة."],["payroll-ledger.ts","payroll period locked; explicit deferral required","الفترة المحاسبية مغلقة. لا يمكن اعتماد الاستحقاق؛ الترحيل المؤجل غير متاح."],["payroll-ledger.ts","payroll period overlaps confirmed document","الفترة متداخلة مع استحقاق معتمد لنفس المدرس. راجع الفترة قبل الاعتماد."],["correction-common.ts","correction ledger source disabled","الترحيل لدفتر الحسابات مقفول لنوع العملية دي، فمفيش حاجة اتسجلت. المالك يقدر يشغّله من «إعدادات الفلوس» ← «مصادر دفتر الحسابات»."],["correction-common.ts","payroll_accrual ledger source disabled","مصدر «استحقاق المرتبات» مقفول في دفتر الحسابات، فمفيش حاجة اتسجلت. المالك يقدر يشغّله من «إعدادات الفلوس» ← «مصادر دفتر الحسابات»."],["correction-common.ts","payroll_payment ledger source disabled","مصدر «دفع المرتبات» مقفول في دفتر الحسابات، فمفيش حاجة اتسجلت. المالك يقدر يشغّله من «إعدادات الفلوس» ← «مصادر دفتر الحسابات»."],["correction-common.ts","journal_reversal ledger source disabled","مصدر «عكس القيود» مقفول في دفتر الحسابات، فمفيش حاجة اتسجلت. المالك يقدر يشغّله من «إعدادات الفلوس» ← «مصادر دفتر الحسابات»."]] as const;
afterEach(()=>vi.unstubAllGlobals());
describe('payroll conflict message contract',()=>{
  it.each(cases)('maps %s / %s to fixed Arabic only',async(_file,detail,copy)=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:{code:'conflict',message:detail}}),{status:409})));
    try{await api('POST','/billing/payroll',{},undefined,PAYROLL_CONFLICTS);throw Error('expected rejection');}catch(e){expect(errorText(e)).toBe(copy);}
  });
  it.skipIf(!integrated).each(cases)('pins server source %s / %s (integration only)',(file,detail,copy)=>{
    expect(PAYROLL_CONFLICTS[detail]).toBe(copy);// العقد الجديد: الشرط بيرمي نفس الرسالة + كود سبب (record_changed للحالة دي)
    expect(readFileSync(root+file,'utf8')).toMatch(new RegExp("conflict\\('"+detail.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+"','record_changed'\\)"));
  });
});
