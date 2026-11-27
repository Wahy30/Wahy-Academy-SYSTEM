import type { ReactNode } from 'react';
import type { StageKey } from '../../../contracts/types';
import { DataTable,StatusBadge } from '../../../web/components';
import { formatInstant } from '../../../web/format';
import { PRIORITY_LABELS } from '../../families/ui/client';
import type { FunnelCard } from './funnel-client';
export function Unavailable(){return <span className="funnel-unavailable">غير متاح</span>;}
const show=(s:string|null|undefined):ReactNode=>s??<Unavailable/>;
export function priorityLabel(value:string|null):string|null{return value&&Object.hasOwn(PRIORITY_LABELS,value)?PRIORITY_LABELS[value]??null:null;}
function instant(s:string|null){const value=formatInstant(s);return show(value==='—'?null:value);}
function Field({label,children}:{label:string;children:ReactNode}){return <div><dt>{label}</dt><dd>{children}</dd></div>;}
export function FunnelRows({cards,stageName,showStep,showPriority}:{cards:readonly FunnelCard[];stageName:(key:StageKey)=>string;showStep:boolean;showPriority:boolean}){
  const columns=[...(showPriority?['الأولوية']:[]),'المرحلة الحالية','دخول المرحلة (القاهرة)','موعد المتابعة (القاهرة)',...(showStep?['الخطوة التالية']:[])];
  const priority=(c:FunnelCard)=>show(priorityLabel(c.priority));
  const name=(c:FunnelCard)=><strong>{show(c.parent_name)}</strong>;
  const secondary=(c:FunnelCard)=><dl className="funnel-secondary-fields"><Field label="معرّف الأسرة"><bdi dir="ltr" className="funnel-id">{c.id}</bdi></Field><Field label="معرّف المسؤول">{c.assignee_id?<bdi dir="ltr" className="funnel-id">{c.assignee_id}</bdi>:<Unavailable/>}</Field></dl>;
  const current=(c:FunnelCard)=><div className="funnel-stage-cell">{c.stage_key?<span className="funnel-stage-pill" data-stage={c.stage_key}><StatusBadge>{stageName(c.stage_key)}</StatusBadge></span>:<Unavailable/>}{c.cache_pending===true&&<small className="funnel-pending">في انتظار تحديث المرحلة</small>}{c.cache_pending===null&&<small>حالة التحديث: <Unavailable/></small>}{c.contact_opt_out===true&&<small>عدم التواصل</small>}{c.out_of_market===true&&<small>خارج السوق</small>}</div>;
  const values=(c:FunnelCard):ReactNode[]=>[...(showPriority?[priority(c)]:[]),current(c),instant(c.stage_since),instant(c.next_step_at),...(showStep?[show(c.next_step)]:[])];
  return <><div className="funnel-desktop"><DataTable label="قائمة الأسر"><thead><tr><th scope="col">الأسرة</th>{columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead><tbody>{cards.map(c=><tr key={c.id}><td>{name(c)}<details className="funnel-row-details"><summary>تفاصيل الأسرة</summary>{secondary(c)}</details></td>{values(c).map((v,i)=><td key={columns[i]}>{v}</td>)}</tr>)}</tbody></DataTable></div>
    <div className="funnel-mobile" role="list" aria-label="قائمة الأسر">{cards.map(c=><article key={c.id} role="listitem" className="funnel-card"><header>{name(c)}{current(c)}</header><dl>{showStep&&<Field label="الخطوة التالية">{show(c.next_step)}</Field>}<Field label="موعد المتابعة (القاهرة)">{instant(c.next_step_at)}</Field></dl><details className="funnel-row-details"><summary>تفاصيل</summary><dl>{showPriority&&<Field label="الأولوية">{priority(c)}</Field>}<Field label="دخول المرحلة (القاهرة)">{instant(c.stage_since)}</Field></dl>{secondary(c)}</details></article>)}</div></>;
}
