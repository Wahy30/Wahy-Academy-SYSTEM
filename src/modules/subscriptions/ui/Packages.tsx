import { Panel } from '../../../web/ui/Panel';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, LoadingState, UnavailablePage } from '../../../web/ui/components';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { formatDate } from '../../../web/format';
import { labelFor, type Label } from '../../../web/labels';
import { listPackages, readPackages, seeMoney } from './client';
import { MoneyDisplay } from './MoneyDisplay';
import type { Package } from './types';
export function PackageTable({me,rows,labels}:{me:Me;rows:readonly Package[];labels:readonly Label[]}){
  if(!rows.length)return <EmptyState/>;
  const columns: ListColumn<Package>[] = [
    { key: 'package', label: 'الباقة', render: row => labelFor(labels, row.key) },
    { key: 'minutes', label: 'الدقائق', render: row => row.lesson_minutes },
    { key: 'lessons', label: 'الحصص أسبوعيًا', render: row => row.lessons_per_week },
    { key: 'status', label: 'الحالة', render: row => row.active ? 'نشطة' : 'غير نشطة' },
  ];
  if (seeMoney(me)) columns.push({
    key: 'prices',
    label: 'الأسعار الحالية',
    render: row => row.prices?.length ? row.prices.map(price => (
      <div key={price.id}><MoneyDisplay me={me} amount={price.amount} currency={price.currency}/> · {formatDate(price.effective_from)}</div>
    )) : <MoneyDisplay me={me} amount={undefined} currency={undefined}/>,
  });
  return <ListView label="الباقات" rows={rows} rowKey={row=>row.id} columns={columns} tableLayout="responsive"/>;
}
export function Packages({me,labels}:{me:Me;labels:readonly Label[]}){
  const allowed=readPackages(me),{resource,reload}=useResource(allowed?me.user.id+accessKey(me)+':packages':null,s=>listPackages(me,s));
  if(!allowed)return <UnavailablePage variant="section" need="محتاجة صلاحية إدارة الباقات." />;
  return <Panel ><h3>الباقات</h3>{seeMoney(me)&&<p className="hint">الأسعار الحالية للقراءة فقط. مش عرض سعر لاشتراك مستقبلي.</p>}{resource.status==='ready'?<PackageTable me={me} rows={resource.data} labels={labels}/>:resource.status==='error'?<ErrorState message={resource.message} retry={reload}/>:<LoadingState/>}</Panel>;
}
