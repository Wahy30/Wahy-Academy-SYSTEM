import type { ReactNode } from 'react';
import { DataTable, StatusBadge } from '../../../web/components';
import { formatInstant } from '../../../web/format';
import type { Label } from '../../../web/labels';
import type { FollowUpRow } from './client';
export function Unavailable(){return <span className="followup-unavailable">غير متاح</span>;}
const show=(v:string|null):ReactNode=>v??<Unavailable/>;
const catalogLabel=(labels:readonly Label[],key:string|null):ReactNode=>show(labels.find(l=>l.key===key)?.label??null);
export const reasonLabels={next_step_overdue:'موعد متابعة فات',assignee_inactive:'المسؤول غير فعال'} as const;
function Reason({row}:{row:FollowUpRow}){return row.reason?<span className={'followup-reason followup-'+row.reason}><StatusBadge>{reasonLabels[row.reason]}</StatusBadge></span>:<Unavailable/>;}
export function FollowUpRows({rows,stages,sources,showStep,onOpen}:{rows:readonly FollowUpRow[];stages:readonly Label[];sources:readonly Label[];showStep:boolean;onOpen:(id:string)=>void}){
  const columns=['المرحلة','المصدر','سبب المتابعة','الموعد (القاهرة)','معرّف المسؤول',...(showStep?['الخطوة التالية']:[])];
  const cells=(r:FollowUpRow):ReactNode[]=>{const due=formatInstant(r.due);return [catalogLabel(stages,r.stage),catalogLabel(sources,r.source),<Reason row={r}/>,show(due==='—'?null:due),identifier(r.assignee),...(showStep?[show(r.nextStep)]:[])];};
  const heading=(r:FollowUpRow)=><strong>{show(r.name)}</strong>;
  const identifier=(value:string|null,mobile=false)=>value?<bdi className={'followup-id '+(mobile?'followup-full-id':'followup-truncated-id')} dir="ltr" title={value}>{value}</bdi>:<Unavailable/>;
  const action=(r:FollowUpRow)=><button type="button" className="followup-secondary" onClick={()=>onOpen(r.id)}>فتح كارت الأسرة</button>;
  const view=rows.map(r=>({id:r.id,assignee:r.assignee,heading:heading(r),values:cells(r),action:action(r)}));
  return <><div className="followup-desktop" role="region" aria-label="جدول الأسر المحتاجة متابعة" tabIndex={0}><DataTable label="الأسر المحتاجة متابعة"><thead><tr><th scope="col">الأسرة</th>{columns.map(c=><th scope="col" key={c}>{c}</th>)}<th scope="col">الإجراء</th></tr></thead><tbody>{view.map(r=><tr key={r.id}><td>{r.heading}<small className="followup-subline">{identifier(r.id)}</small></td>{columns.map((c,i)=><td key={c}>{r.values[i]}</td>)}<td>{r.action}</td></tr>)}</tbody></DataTable></div>
    <div className="followup-mobile" role="list" aria-label="الأسر المحتاجة متابعة">{view.map(r=><article key={r.id} className="followup-card" role="listitem"><header>{r.heading}</header><dl>{columns.map((c,i)=>c==='معرّف المسؤول'?null:<div key={c}><dt>{c}</dt><dd>{r.values[i]}</dd></div>)}</dl><details className="followup-row-details"><summary>تفاصيل المعرّفات</summary><div>معرّف الأسرة: {identifier(r.id,true)}</div><div>معرّف المسؤول: {identifier(r.assignee,true)}</div></details><footer>{r.action}</footer></article>)}</div></>;
}
