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
  const cells=(r:FollowUpRow):ReactNode[]=>{const due=formatInstant(r.due);return [catalogLabel(stages,r.stage),catalogLabel(sources,r.source),<Reason row={r}/>,show(due==='—'?null:due),r.assignee?<bdi className="followup-id">{r.assignee}</bdi>:<Unavailable/>,...(showStep?[show(r.nextStep)]:[])];};
  const heading=(r:FollowUpRow)=><><strong>{show(r.name)}</strong><small className="followup-id followup-subline"><bdi>{r.id}</bdi></small></>;
  const action=(r:FollowUpRow)=><button type="button" className="followup-secondary" onClick={()=>onOpen(r.id)}>فتح كارت الأسرة</button>;
  const view=rows.map(r=>({id:r.id,heading:heading(r),values:cells(r),action:action(r)}));
  return <><div className="followup-desktop"><DataTable label="الأسر المحتاجة متابعة"><thead><tr><th scope="col">الأسرة</th>{columns.map(c=><th scope="col" key={c}>{c}</th>)}<th scope="col">الإجراء</th></tr></thead><tbody>{view.map(r=><tr key={r.id}><td>{r.heading}</td>{columns.map((c,i)=><td key={c}>{r.values[i]}</td>)}<td>{r.action}</td></tr>)}</tbody></DataTable></div>
    <div className="followup-mobile" role="list" aria-label="الأسر المحتاجة متابعة">{view.map(r=><article key={r.id} className="followup-card" role="listitem"><header>{r.heading}</header><dl>{columns.map((c,i)=><div key={c}><dt>{c}</dt><dd>{r.values[i]}</dd></div>)}</dl><footer>{r.action}</footer></article>)}</div></>;
}
