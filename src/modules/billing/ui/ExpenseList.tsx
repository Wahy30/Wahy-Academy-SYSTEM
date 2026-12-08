import { useEffect,useState,useSyncExternalStore } from 'react';
import { ListView,useDefaultView,type ListColumn } from '../../../web/list/ListView';
import { listPageSize } from '../../../web/list/page-size';
import { useToolbar,type Facet } from '../../../web/shell/ControlPanel';
import { DateField,EmptyState,ErrorState,LoadingState,StatusBadge } from '../../../web/components';
import { FilterSelect } from '../../../web/control-panel/FilterControls';
import { FilterInput } from '../../../web/control-panel/FilterControls';
import { ActionButton,LOCAL_ACTION } from '../../../web/actions';
import { useResource } from '../../../web/useResource';
import { useDebouncedValue } from '../../../web/search';
import { accessKey } from '../../../web/access';
import { formatDate } from '../../../web/format';
import type { Me } from '../../../web/api';
import { expenseDocuments,expenseGrant,expenseStates,emptyExpenseFilters,optionLabel,payees,descriptions,type ExpenseDocumentRow,type ExpenseFilters } from './expense-client';
import { currencyName } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { moneyText } from './money';
// مقياس 7 ديسمبر: مسودة محايد · مؤكد أخضر · ملغاة أحمر · معكوس تيل.
const EXPENSE_TONES: Record<string, 'neutral' | 'success' | 'danger' | 'info'> = { draft: 'neutral', confirmed: 'success', cancelled: 'danger', voided: 'info' };
export type ExpenseListState={filters:ExpenseFilters;page:number};
export const initialExpenseList=():ExpenseListState=>({filters:{...emptyExpenseFilters},page:0});
const subscribe=(notify:()=>void)=>{window.addEventListener('resize',notify);return ()=>window.removeEventListener('resize',notify);};
export function ExpenseList({me,state,onState,onNew,onOpen}:{me:Me;state:ExpenseListState;onState:(s:ExpenseListState)=>void;onNew:()=>void;onOpen:(r:ExpenseDocumentRow)=>void}){
 const {filters,page}=state,limit=useSyncExternalStore(subscribe,listPageSize,listPageSize),offset=page*limit,defaultView=useDefaultView(),[chosenView,setView]=useState<'list'|'kanban'|null>(null),view=chosenView??defaultView;
 const settled=useDebouncedValue(filters.q),waiting=settled!==filters.q;
 const invalid=!!(filters.from&&filters.to&&filters.from>filters.to)||!!(filters.category&&!/^[a-z0-9_]{1,64}$/.test(filters.category));
 const query={...filters,q:settled};
 const resource=useResource(waiting||invalid?null:JSON.stringify(['expense-documents',me.user.id,accessKey(me),query,offset,limit]),s=>expenseDocuments(me,query,offset,limit,s));
 const data=resource.resource.status==='ready'?resource.resource.data:null;
 const total=data?.total,needsPage=total!==undefined&&page>0&&offset>=total;
 useEffect(()=>{if(needsPage&&total!==undefined)onState({...state,page:Math.max(0,Math.ceil(total/limit)-1)});},[needsPage,total,limit,page,state,onState]);
 const change=(key:keyof ExpenseFilters,value:string)=>onState({filters:{...filters,[key]:value},page:0});
 const writable=expenseGrant(me);
 const columns:ListColumn<ExpenseDocumentRow>[]=[
  {key:'date',label:'تاريخ المصروف',render:r=>formatDate(r.expense_date)},
  {key:'category',label:'التصنيف',render:r=>r.category_label},
  {key:'payee',label:'الجهة المستفيدة',render:r=>optionLabel(payees,r.payee_label)},
  {key:'description',label:'الوصف',render:r=>optionLabel(descriptions,r.description)},
  {key:'amount',label:'المبلغ',align:'end',dir:'ltr',render:r=><Money amount={r.amount} currency={r.currency}/>},
  {key:'posting',label:'تاريخ الترحيل',render:r=>r.posting_date?formatDate(r.posting_date):'مش متاح'},
  {key:'status',label:'الحالة',render:r=><StatusBadge tone={EXPENSE_TONES[r.status]}>{expenseStates[r.status]}</StatusBadge>},
 ];
 const names:Record<keyof ExpenseFilters,string>={q:'البحث',status:'الحالة',currency:'العملة',category:'كود التصنيف',payee:'الجهة المستفيدة',description:'الوصف',from:'من تاريخ',to:'إلى تاريخ'};
 const facets:Facet[]=Object.entries(filters).filter(([k,v])=>k!=='q'&&v).map(([k,v])=>({id:k,label:names[k as keyof ExpenseFilters],value:k==='status'?expenseStates[v as keyof typeof expenseStates]:k==='payee'?optionLabel(payees,v):k==='description'?optionLabel(descriptions,v):v,onRemove:()=>change(k as keyof ExpenseFilters,'')}));
 // 7 ديسمبر 2026: الزراير على الكومبوننت الموحّد (ActionButton) والفلاتر على الكومبوننت المشترك — مفيش select مكتوب بالإيد.
 const hasFilters=Object.entries(filters).some(([k,v])=>k!=='q'&&v);
 useToolbar({actions:writable?<ActionButton action={LOCAL_ACTION} tone="primary" label="جديد" onClick={onNew}/>:undefined,
  search:{label:'بحث المصروفات',value:filters.q,onChange:v=>change('q',v.slice(0,64)),placeholder:'رقم المصروف أو كود التصنيف'},
  filters:<>
    <FilterSelect label="الحالة" value={filters.status} allLabel="الكل" options={Object.entries(expenseStates).map(([value,label])=>({value,label}))} onChange={v=>change('status',v)}/>
    <FilterSelect label="العملة" value={filters.currency} allLabel="الكل" options={[{value:'USD',label:'USD'},{value:'EGP',label:'EGP'}]} onChange={v=>change('currency',v)}/>
    <FilterInput label="كود التصنيف" dir="ltr" maxLength={64} value={filters.category} onChange={v=>change('category',v)}/>
    <FilterSelect label="الجهة المستفيدة" value={filters.payee} allLabel="الكل" options={Object.entries(payees).map(([value,label])=>({value,label}))} onChange={v=>change('payee',v)}/>
    <FilterSelect label="الوصف" value={filters.description} allLabel="الكل" options={Object.entries(descriptions).map(([value,label])=>({value,label}))} onChange={v=>change('description',v)}/>
    <DateField label="من تاريخ" value={filters.from} max={filters.to||undefined} onChange={v=>change('from',v)}/>
    <DateField label="إلى تاريخ" value={filters.to} min={filters.from||undefined} onChange={v=>change('to',v)}/>
    {hasFilters&&<ActionButton action={LOCAL_ACTION} tone="utility" label="مسح الفلاتر" onClick={()=>onState(initialExpenseList())}/>}
  </>,
  facets,view:{mode:view,available:['list','kanban'],onChange:m=>{if(m!=='form')setView(m);}},
  pager:data&&!needsPage?{from:data.total?offset+1:0,to:offset+data.rows.length,total:data.total,canPrev:page>0,canNext:offset+data.rows.length<data.total,onPrev:()=>onState({...state,page:Math.max(0,page-1)}),onNext:()=>onState({...state,page:page+1}),}:undefined
 },JSON.stringify([state,limit,view,data?.total,data?.rows.length,needsPage,writable]));
 return <div className="expense-documents">
  {!invalid&&data&&data.totals.length>0?<div className="billing-summary" data-expense-totals><div><span>إجمالي المصروفات (بنفس الفلاتر){data.totals.length>1?' — كل عملة لوحدها':''}</span><ul className="expense-currency-totals">{data.totals.map(t=><li key={t.currency} data-expense-total={t.currency}><span>{currencyName(t.currency)} <bdi dir="ltr">{t.currency}</bdi></span><strong><Money amount={t.amount} currency={t.currency}/></strong><small>{t.count.toLocaleString('ar-EG-u-nu-latn')} صف</small></li>)}</ul><small data-expense-totals-rows>على {data.totals.reduce((s,t)=>s+t.count,0).toLocaleString('ar-EG-u-nu-latn')} صف من {data.total.toLocaleString('ar-EG-u-nu-latn')}{data.total>data.totals.reduce((s,t)=>s+t.count,0)?<> · <span data-expense-totals-excluded>{(data.total-data.totals.reduce((s,t)=>s+t.count,0)).toLocaleString('ar-EG-u-nu-latn')} مستندات مش داخلين في الإجمالي (مسودة ملغاة أو مصروف معكوس)</span></>:null}</small></div></div>:null}
  {invalid?<ErrorState message="الفلاتر مش صحيحة. راجع ترتيب التواريخ واستخدم كود تصنيف صحيح."/>:waiting||needsPage||resource.resource.status==='idle'||resource.resource.status==='loading'?<LoadingState/>:resource.resource.status==='error'?<ErrorState message={resource.resource.message+' أعد تحميل القائمة، ولو المشكلة مستمرة كلّم الإدارة.'} retry={resource.reload}/>:data?<ListView label="قائمة المصروفات" rows={data.rows} rowKey={r=>r.expense_id} columns={columns} onRowClick={onOpen} onOpen={onOpen} view={view} kanban={r=>({title:r.category_label,date:formatDate(r.expense_date),amount:moneyText(r.amount,r.currency),badge:<StatusBadge tone={EXPENSE_TONES[r.status]}>{expenseStates[r.status]}</StatusBadge>,sub:optionLabel(descriptions,r.description)})} empty={<EmptyState message="مفيش مصروفات مطابقة للفلاتر. غيّر الفلاتر أو سجّل مصروف جديد لو عندك الصلاحية."/>}/>:null}
 </div>;
}
