import { useEffect,useState,useSyncExternalStore } from 'react';
import { ListView,useDefaultView,type ListColumn } from '../../../web/list/ListView';
import { listPageSize } from '../../../web/list/page-size';
import { useToolbar,type Facet } from '../../../web/shell/ControlPanel';
import { EmptyState,ErrorState,LoadingState,StatusBadge } from '../../../web/components';
import { useResource } from '../../../web/useResource';
import { useDebouncedValue } from '../../../web/search';
import { accessKey } from '../../../web/access';
import { formatDate } from '../../../web/format';
import type { Me } from '../../../web/api';
import { expenseDocuments,expenseGrant,expenseStates,emptyExpenseFilters,optionLabel,payees,descriptions,type ExpenseDocumentRow,type ExpenseFilters } from './expense-client';
import { Money } from './parts';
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
 useToolbar({actions:writable?<button type="button" className="primary-action" onClick={onNew}>جديد</button>:undefined,
  search:{label:'بحث المصروفات',value:filters.q,onChange:v=>change('q',v.slice(0,64)),placeholder:'رقم المصروف أو كود التصنيف'},
  filters:<><label>الحالة<select value={filters.status} onChange={e=>change('status',e.target.value)}><option value="">الكل</option>{Object.entries(expenseStates).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>العملة<select value={filters.currency} onChange={e=>change('currency',e.target.value)}><option value="">الكل</option><option>USD</option><option>EGP</option></select></label><label>كود التصنيف<input dir="ltr" maxLength={64} value={filters.category} onChange={e=>change('category',e.target.value)}/></label><label>الجهة المستفيدة<select value={filters.payee} onChange={e=>change('payee',e.target.value)}><option value="">الكل</option>{Object.entries(payees).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>الوصف<select value={filters.description} onChange={e=>change('description',e.target.value)}><option value="">الكل</option>{Object.entries(descriptions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>من تاريخ<input type="date" value={filters.from} onChange={e=>change('from',e.target.value)}/></label><label>إلى تاريخ<input type="date" value={filters.to} onChange={e=>change('to',e.target.value)}/></label><button type="button" className="secondary" onClick={()=>onState(initialExpenseList())}>مسح الفلاتر</button></>,
  facets,view:{mode:view,available:['list','kanban'],onChange:m=>{if(m!=='form')setView(m);}},
  pager:data&&!needsPage?{from:data.total?offset+1:0,to:offset+data.rows.length,total:data.total,canPrev:page>0,canNext:offset+data.rows.length<data.total,onPrev:()=>onState({...state,page:Math.max(0,page-1)}),onNext:()=>onState({...state,page:page+1}),}:undefined
 },JSON.stringify([state,limit,view,data?.total,data?.rows.length,needsPage,writable]));
 return <div className="expense-documents">
  {!invalid&&data&&data.totals.length>0?<div className="billing-summary" data-expense-totals><div><span>إجمالي المصروفات (بنفس الفلاتر)</span><strong><bdi dir="ltr">{data.totals.map(t=>moneyText(t.amount,t.currency)).join(' + ')}</bdi></strong><small>{data.totals.map(t=>`${t.count.toLocaleString('ar-EG-u-nu-latn')} ${t.currency}`).join(' · ')}</small><small data-expense-totals-rows>على {data.totals.reduce((s,t)=>s+t.count,0).toLocaleString('ar-EG-u-nu-latn')} صف من {data.total.toLocaleString('ar-EG-u-nu-latn')}</small></div></div>:null}
  {invalid?<ErrorState message="الفلاتر مش صحيحة. راجع ترتيب التواريخ واستخدم كود تصنيف صحيح."/>:waiting||needsPage||resource.resource.status==='idle'||resource.resource.status==='loading'?<LoadingState/>:resource.resource.status==='error'?<ErrorState message={resource.resource.message+' أعد تحميل القائمة، ولو المشكلة مستمرة كلّم الإدارة.'} retry={resource.reload}/>:data?<ListView label="قائمة المصروفات" rows={data.rows} rowKey={r=>r.expense_id} columns={columns} onRowClick={onOpen} onOpen={onOpen} view={view} kanban={r=>({title:r.category_label,date:formatDate(r.expense_date),amount:moneyText(r.amount,r.currency),badge:<StatusBadge tone={EXPENSE_TONES[r.status]}>{expenseStates[r.status]}</StatusBadge>,sub:optionLabel(descriptions,r.description)})} empty={<EmptyState message="مفيش مصروفات مطابقة للفلاتر. غيّر الفلاتر أو سجّل مصروف جديد لو عندك الصلاحية."/>}/>:null}
 </div>;
}
