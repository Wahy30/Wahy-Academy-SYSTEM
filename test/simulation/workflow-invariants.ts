import type { Finding } from './invariants';
import type { WorkflowResult } from './workflow';
const STAGES = ['new_conversation','qualified','trial_booked','trial_attended','offer_sent','subscribed_unpaid'] as const;
type StageRow = { id:string; family_id:string; from_stage_key:string; to_stage_key:string; prev_id:string|null; at:string; actor:string };
type Interval = { source:string; id:string; teacher_id:string; starts_at:string; duration_min:number };
export async function workflowMetrics(db:D1Database):Promise<{counts:Record<string,number>;current:Record<string,number>;reached:Record<string,number>}> {
  const current=(await db.prepare('SELECT stage_key AS stage, COUNT(*) AS n FROM families WHERE deleted_at IS NULL GROUP BY stage_key ORDER BY stage_key').all<{stage:string;n:number}>()).results;
  const reached=(await db.prepare('SELECT to_stage_key AS stage, COUNT(DISTINCT family_id) AS n FROM stage_history WHERE deleted_at IS NULL AND merged_from_family_id IS NULL GROUP BY to_stage_key ORDER BY to_stage_key').all<{stage:string;n:number}>()).results;
  const counts=await db.prepare(`SELECT
    (SELECT COUNT(*) FROM families WHERE deleted_at IS NULL) AS leads,
    (SELECT COUNT(*) FROM qualification_answers WHERE deleted_at IS NULL) AS qualification_answers,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL) AS trials,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND status='attended') AS attended,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND status='no_show') AS no_show,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND status='rescheduled') AS rescheduled,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND group_joined_at IS NOT NULL) AS groups_joined,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND report_submitted_at IS NOT NULL) AS reports,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND offer_sent_at IS NOT NULL) AS offers,
    (SELECT COUNT(*) FROM subscriptions WHERE deleted_at IS NULL) AS enrollments,
    (SELECT COUNT(*) FROM subscriptions WHERE deleted_at IS NULL AND status='active') AS active_enrollments,
    (SELECT COUNT(*) FROM subscriptions WHERE deleted_at IS NULL AND status='stopped') AS stopped,
    (SELECT COUNT(*) FROM lessons WHERE deleted_at IS NULL AND status='scheduled') AS lessons,
    (SELECT COUNT(*) FROM stage_history WHERE deleted_at IS NULL) AS transitions,
    (SELECT COUNT(*) FROM events WHERE status<>'done') AS unfinished_events,
    (SELECT COUNT(*) FROM payments WHERE deleted_at IS NULL) AS payments`).first<Record<string,number>>();
  if(!counts)throw new Error('workflow metrics missing');
  return {counts,current:{...Object.fromEntries(STAGES.map(s=>[s,0])),...Object.fromEntries(current.map(r=>[r.stage,r.n]))},
    reached:{...Object.fromEntries(STAGES.map(s=>[s,0])),new_conversation:counts.leads,...Object.fromEntries(reached.map(r=>[r.stage,r.n]))}};
}
type Metrics=Awaited<ReturnType<typeof workflowMetrics>>;
export async function checkWorkflow(db:D1Database,result:WorkflowResult,metrics:Metrics) {
  const findings:Finding[]=[], check=(ok:boolean,id:string,label:string,evidence:unknown)=>{if(!ok)findings.push({id,check:label,evidence});};
  const c=metrics.counts, expected=[100,100,100,99,99,99];
  check(c.leads===100&&c.qualification_answers===700&&c.trials===101&&c.attended===99&&c.no_show===1&&c.rescheduled===1&&c.groups_joined===100&&c.reports===99&&c.offers===99&&c.enrollments===99&&c.active_enrollments===98&&c.stopped===1&&c.lessons===392&&c.transitions===497&&c.payments===0&&c.unfinished_events===0&&STAGES.every((s,i)=>metrics.reached[s]===expected[i])&&metrics.current.subscribed_unpaid===99&&metrics.current.trial_booked===1,
    'SIM-F-011','normal funnel totals and unpaid conversion boundary',metrics);
  const intervals=(await db.prepare(`SELECT 'trial' AS source,id,teacher_id,starts_at,duration_min FROM trials WHERE deleted_at IS NULL AND status IN ('booked','attended','no_show')
    UNION ALL SELECT 'lesson',id,teacher_id,starts_at,duration_min FROM lessons WHERE deleted_at IS NULL AND status IN ('scheduled','held','student_absent','teacher_absent')
    ORDER BY teacher_id,starts_at,id`).all<Interval>()).results;
  const overlaps:{a:Interval;b:Interval}[]=[];
  for(let i=0;i<intervals.length;i++){const a=intervals[i]!,end=Date.parse(a.starts_at)+a.duration_min*60_000;
    for(let j=i+1;j<intervals.length;j++){const b=intervals[j]!;if(a.teacher_id!==b.teacher_id||Date.parse(b.starts_at)>=end)break;overlaps.push({a,b});}}
  const weekly=(await db.prepare(`SELECT s.id,u.teacher_id,s.weekday,s.start_local,s.tz,p.lesson_minutes AS duration_min FROM schedules s JOIN subscriptions u ON u.id=s.subscription_id JOIN packages p ON p.id=u.package_id
    WHERE s.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status='active' ORDER BY u.teacher_id,s.weekday,s.start_local,s.id`).all<{id:string;teacher_id:string;weekday:number;start_local:string;tz:string;duration_min:number}>()).results;
  const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
  const weeklyOverlaps=weekly.flatMap((a,i)=>weekly.slice(i+1).filter(b=>a.teacher_id===b.teacher_id&&a.weekday===b.weekday&&minutes(a.start_local)<minutes(b.start_local)+b.duration_min&&minutes(b.start_local)<minutes(a.start_local)+a.duration_min).map(b=>({a,b})));
  check(overlaps.length===0&&weeklyOverlaps.length===0&&weekly.every(s=>s.tz==='Africa/Cairo'),'SIM-F-012','no teacher double-booking in actual UTC intervals or Cairo weekly schedules',{overlaps,weeklyOverlaps,unexpectedZones:weekly.filter(s=>s.tz!=='Africa/Cairo')});
  const history=(await db.prepare('SELECT id,family_id,from_stage_key,to_stage_key,prev_id,at,actor FROM stage_history WHERE deleted_at IS NULL AND merged_from_family_id IS NULL').all<StageRow>()).results;
  const cards=(await db.prepare('SELECT id,stage_key FROM families WHERE deleted_at IS NULL').all<{id:string;stage_key:string}>()).results;
  const chains:unknown[]=[];
  for(const r of result.rows){const h=history.filter(x=>x.family_id===r.familyId), expectedLength=r.index===2?2:5;let prev:string|null=null, at='', stage:string=STAGES[0];const seen=new Set<string>();
    for(let i=0;i<expectedLength;i++){const next=h.filter(x=>x.prev_id===prev);const n=next[0];if(next.length!==1||!n||n.from_stage_key!==stage||n.to_stage_key!==STAGES[i+1]||n.at<at||seen.has(n.id)){chains.push({family:r.index,step:i,history:h});break;}seen.add(n.id);prev=n.id;at=n.at;stage=n.to_stage_key;}
    if(h.length!==expectedLength||seen.size!==h.length||cards.find(f=>f.id===r.familyId)?.stage_key!==stage)chains.push({family:r.index,history:h,cached:cards.find(f=>f.id===r.familyId)?.stage_key,expectedLength});}
  check(chains.length===0,'SIM-F-013','valid exact forward stage chains and cache',chains);
  const missing=(await db.prepare(`SELECT h.id,h.family_id,h.to_stage_key,
    (SELECT COUNT(*) FROM audit_log a WHERE a.entity='stage_history' AND a.entity_id=h.id AND a.action='create' AND a.actor=h.actor AND json_extract(a.after_json,'$.to_stage_key')=h.to_stage_key AND json_extract(a.after_json,'$.from_stage_key')=h.from_stage_key) AS audits,
    (SELECT COUNT(*) FROM events e WHERE e.name='family.stageChanged' AND e.status='done' AND json_extract(e.payload_json,'$.familyId')=h.family_id AND json_extract(e.payload_json,'$.from')=h.from_stage_key AND json_extract(e.payload_json,'$.to')=h.to_stage_key AND json_extract(e.payload_json,'$.at')=h.at
      AND EXISTS(SELECT 1 FROM event_handlers_done d WHERE d.event_id=e.id AND d.handler='families.onStageChanged')) AS events
    FROM stage_history h WHERE h.deleted_at IS NULL AND h.merged_from_family_id IS NULL AND (audits<>1 OR events<>1)`).all()).results;
  const taskIssues=(await db.prepare(`SELECT t.id,t.status,
    (SELECT COUNT(*) FROM tasks k WHERE k.dedupe_key='trial_reminder_24h:'||t.id AND k.family_id=t.family_id AND k.status='cancelled') AS reminder24,
    (SELECT COUNT(*) FROM tasks k WHERE k.dedupe_key='trial_reminder_1h:'||t.id AND k.family_id=t.family_id AND k.status='cancelled') AS reminder1,
    (SELECT COUNT(*) FROM tasks k WHERE k.dedupe_key='trial_offer:'||t.id AND k.family_id=t.family_id AND k.status='done') AS offer,
    (SELECT COUNT(*) FROM tasks k WHERE k.dedupe_key='rebook_trial:'||t.id AND k.family_id=t.family_id AND k.status='open') AS rebook
    FROM trials t WHERE t.deleted_at IS NULL AND (reminder24<>1 OR reminder1<>1 OR (t.status='attended' AND offer<>1) OR (t.status='no_show' AND rebook<>1))`).all()).results;
  check(missing.length===0&&taskIssues.length===0,'SIM-F-014','each stage transition has audit and completed outbox; trial task lifecycle matches actual handlers',{missing,taskIssues});
  return findings;
}
