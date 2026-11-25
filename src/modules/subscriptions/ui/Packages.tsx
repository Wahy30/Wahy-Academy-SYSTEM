import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { DataTable, EmptyState, ErrorState, LoadingState } from '../../../web/components';
import { formatDate } from '../../../web/format';
import { labelFor, type Label } from '../../../web/labels';
import { listPackages, readSubscriptions, seeMoney } from './client';
import { MoneyDisplay } from './MoneyDisplay';
import type { Package } from './types';
export function PackageTable({me,rows,labels}:{me:Me;rows:readonly Package[];labels:readonly Label[]}){
  if(!rows.length)return <EmptyState/>;
  return <DataTable label="الباقات"><thead><tr><th>الباقة</th><th>الدقائق</th><th>الحصص أسبوعيًا</th><th>الحالة</th>{seeMoney(me)&&<th>الأسعار الحالية</th>}</tr></thead><tbody>{rows.map(p=><tr key={p.id}><td>{labelFor(labels,p.key)}</td><td>{p.lesson_minutes}</td><td>{p.lessons_per_week}</td><td>{p.active?'نشطة':'غير نشطة'}</td>{seeMoney(me)&&<td>{p.prices?.length?p.prices.map(price=><div key={price.id}><MoneyDisplay me={me} amount={price.amount} currency={price.currency}/> · {formatDate(price.effective_from)}</div>):<MoneyDisplay me={me} amount={undefined} currency={undefined}/>}</td>}</tr>)}</tbody></DataTable>;
}
export function Packages({me,labels}:{me:Me;labels:readonly Label[]}){
  const allowed=readSubscriptions(me),{resource,reload}=useResource(allowed?me.user.id+accessKey(me)+':packages':null,s=>listPackages(me,s));
  if(!allowed)return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <section className="card"><h3>الباقات</h3>{seeMoney(me)&&<p className="hint">الأسعار الحالية للقراءة فقط، غير مؤكد، المالك يأكد. مش عرض سعر لاشتراك مستقبلي.</p>}{resource.status==='ready'?<PackageTable me={me} rows={resource.data} labels={labels}/>:resource.status==='error'?<ErrorState message={resource.message} retry={reload}/>:<LoadingState/>}</section>;
}
