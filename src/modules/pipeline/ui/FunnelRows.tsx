import type { ReactNode } from 'react';
import type { StageKey } from '../../../contracts/types';
import { DataTable,StatusBadge } from '../../../web/components';
import { formatInstant } from '../../../web/format';
import { PRIORITY_LABELS } from '../../families/ui/client';
import type { FunnelCard } from './funnel-client';
export function Unavailable(){return <span className="funnel-unavailable">غير متاح</span>;}
const show=(s:string|null|undefined):ReactNode=>s??<Unavailable/>;
function instant(s:string|null){const value=formatInstant(s);return show(value==='—'?null:value);}
export function FunnelRows({cards,stageName,showStep}:{cards:readonly FunnelCard[];stageName:(key:StageKey)=>string;showStep:boolean}){
  const columns=['الأولوية','المرحلة الحالية','دخول المرحلة (القاهرة)','معرّف المسؤول','موعد المتابعة (القاهرة)',...(showStep?['الخطوة التالية']:[])];
  const heading=(c:FunnelCard)=><><strong>{show(c.parent_name)}</strong><small className="funnel-id"><bdi>{c.id}</bdi></small></>;
  const current=(c:FunnelCard)=><div className="funnel-stage-cell">{c.stage_key?<StatusBadge>{stageName(c.stage_key)}</StatusBadge>:<Unavailable/>}{c.cache_pending===true&&<small className="funnel-pending">في انتظار تحديث المرحلة</small>}{c.cache_pending===null&&<small>حالة التحديث: <Unavailable/></small>}{c.contact_opt_out===true&&<small>عدم التواصل</small>}{c.out_of_market===true&&<small>خارج السوق</small>}</div>;
  const values=(c:FunnelCard):ReactNode[]=>[show(c.priority&&Object.hasOwn(PRIORITY_LABELS,c.priority)?PRIORITY_LABELS[c.priority]:null),current(c),instant(c.stage_since),c.assignee_id?<bdi className="funnel-id">{c.assignee_id}</bdi>:<Unavailable/>,instant(c.next_step_at),...(showStep?[show(c.next_step)]:[])];
  const rows=cards.map(c=>({id:c.id,heading:heading(c),cells:values(c)}));
  return <><div className="funnel-desktop"><DataTable label="كروت مراحل المبيعات"><thead><tr><th scope="col">الأسرة</th>{columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.heading}</td>{r.cells.map((v,i)=><td key={columns[i]}>{v}</td>)}</tr>)}</tbody></DataTable></div>
    <div className="funnel-mobile" role="list" aria-label="كروت مراحل المبيعات">{rows.map(r=><article key={r.id} role="listitem" className="funnel-card"><header>{r.heading}</header><dl>{r.cells.map((v,i)=><div key={columns[i]}><dt>{columns[i]}</dt><dd>{v}</dd></div>)}</dl></article>)}</div></>;
}
