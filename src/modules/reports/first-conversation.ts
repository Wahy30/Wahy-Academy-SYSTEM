// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Operational cohort, not the first-payment acquisition KPI. Only creation dates select members;
// later recorded stage entries count even beyond the selected creation window.
// تراكمي (قرار المالك 2026-12-04): الأسرة بتتحسب في كل مرحلة وصلتها أو عدّتها، والإنشاء نفسه يُحسب new_conversation،
// ومرحلة الكارت الحالية بتُحسب كمان عشان الكروت المستوردة اللي واقفة على مرحلة متقدمة ما تختفيش.
import type { StageKey } from '../../contracts/types';
import { FUNNEL_STAGES, MERGE_ACTOR } from '../pipeline/keys';
import type { FunnelCounts } from '../pipeline/queries';
import { FAMILY_ROOTS_CTE } from './acquisition';

// The earliest created_at across a merged lineage defines its single Cairo cohort.
// Map history to current roots even before the asynchronous history transfer; no synthetic merge entries.
const COHORT_CTE=FAMILY_ROOTS_CTE+`,
  cohort AS (
    SELECT r.family_id FROM family_roots r JOIN families f ON f.id=r.id
    GROUP BY r.family_id HAVING MIN(f.created_at)>=?1 AND MIN(f.created_at)<?2
  )`;
const COHORT_SIZE_SQL=COHORT_CTE+` SELECT COUNT(*) AS n FROM cohort`;
const REACHED_SQL=COHORT_CTE+`,
  reached AS (
    SELECT c.family_id AS family_id, f.stage_key AS stage
      FROM cohort c JOIN family_roots r ON r.family_id=c.family_id JOIN families f ON f.id=r.id AND f.deleted_at IS NULL
    UNION
    SELECT c.family_id, h.to_stage_key
      FROM cohort c JOIN family_roots r ON r.family_id=c.family_id JOIN stage_history h ON h.family_id=r.id
      WHERE h.deleted_at IS NULL AND h.actor<>?3
  )
  SELECT family_id, stage FROM reached`;
export async function firstConversationCounts(db:D1Database,fromIso:string,toIso:string):Promise<FunnelCounts>{
  const cohortSize=(await db.prepare(COHORT_SIZE_SQL).bind(fromIso,toIso).first<{n:number}>())?.n??0;
  const rows=(await db.prepare(REACHED_SQL).bind(fromIso,toIso,MERGE_ACTOR).all<{family_id:string;stage:StageKey}>()).results;
  const index=new Map<string,number>(FUNNEL_STAGES.map((k,i)=>[k,i]));
  const paidIndex=index.get('paid')!;
  // أبعد مرحلة وصلتها كل أسرة (active بتعد بمثابة paid لأن التحويل النهائي = paid أو active).
  const deepest=new Map<string,number>();
  for(const r of rows){
    const i=r.stage==='active'?paidIndex:index.get(r.stage);
    if(i===undefined)continue;
    const prev=deepest.get(r.family_id);
    deepest.set(r.family_id, prev===undefined?i:Math.max(prev,i));
  }
  const untouched=Math.max(0,cohortSize-deepest.size);
  const entered:Partial<Record<StageKey,number>>={};
  for(let i=0;i<FUNNEL_STAGES.length;i++){
    let count=untouched;
    for(const v of deepest.values())if(v>=i)count++;
    if(count>0)entered[FUNNEL_STAGES[i]!]=count;
  }
  let converted=0;
  for(const v of deepest.values())if(v>=paidIndex)converted++;
  return {entered,converted};
}
// تفصيل كل مرحلة (قرار المالك 2026-12-04): مين في المرحلة دي مساره غير موثّق، ومين اشتراكه مباشر مؤكد،
// وكام أسرة ليها دليل حضور فعلي. «فعلي» مش بتتقال من غير دليل تنفيذ (صف حضور أو صف اشتراك/دفع).
const EVIDENCE_SQL=COHORT_CTE+`,
  roots AS (SELECT c.family_id AS family_id, r.id AS root_id FROM cohort c JOIN family_roots r ON r.family_id=c.family_id),
  flags AS (
    SELECT roots.family_id AS family_id, f.stage_key AS stage,
      CASE WHEN EXISTS (SELECT 1 FROM stage_history h WHERE h.family_id=roots.root_id AND h.deleted_at IS NULL AND h.actor<>?3
        AND h.to_stage_key IN ('trial_booked','trial_attended','offer_sent')) THEN 1 ELSE 0 END AS trial_path,
      CASE WHEN EXISTS (SELECT 1 FROM trials t WHERE t.family_id=roots.root_id AND t.deleted_at IS NULL AND t.status='attended') THEN 1 ELSE 0 END AS attended,
      CASE WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.family_id=roots.root_id AND s.deleted_at IS NULL) THEN 1 ELSE 0 END AS subscribed
    FROM roots JOIN families f ON f.id=roots.root_id AND f.deleted_at IS NULL
  )
  SELECT family_id, stage, trial_path, attended, subscribed FROM flags`;
export interface StageEvidence {
  undocumented: Partial<Record<StageKey, number>>;
  direct: Partial<Record<StageKey, number>>;
  attended_documented: number;
}
const LATE_STAGES=new Set<string>(['trial_booked','trial_attended','offer_sent','subscribed_unpaid','paid','active']);
export async function funnelStageEvidence(db:D1Database,fromIso:string,toIso:string):Promise<StageEvidence>{
  const [reached,flags]=await Promise.all([
    db.prepare(REACHED_SQL).bind(fromIso,toIso,MERGE_ACTOR).all<{family_id:string;stage:StageKey}>(),
    db.prepare(EVIDENCE_SQL).bind(fromIso,toIso,MERGE_ACTOR).all<{family_id:string;stage:string;trial_path:number;attended:number;subscribed:number}>(),
  ]);
  const index=new Map<string,number>(FUNNEL_STAGES.map((k,i)=>[k,i]));
  const paidIndex=index.get('paid')!;
  const deepest=new Map<string,number>();
  for(const r of reached.results){
    const i=r.stage==='active'?paidIndex:index.get(r.stage);
    if(i===undefined)continue;
    const prev=deepest.get(r.family_id);
    deepest.set(r.family_id,prev===undefined?i:Math.max(prev,i));
  }
  const undocumented:Partial<Record<StageKey,number>>={},direct:Partial<Record<StageKey,number>>={};
  let attendedDocumented=0;
  for(let i=0;i<FUNNEL_STAGES.length;i++){
    const stage=FUNNEL_STAGES[i]!;
    let undoc=0,directCount=0;
    for(const f of flags.results){
      if((deepest.get(f.family_id)??0)<i)continue;
      const late=LATE_STAGES.has(f.stage);
      if(late&&f.trial_path===0){undoc++;if(i>=paidIndex-1&&f.subscribed===1)directCount++;}
      if(stage==='trial_attended'&&f.attended===1)attendedDocumented++;
    }
    if(undoc>0)undocumented[stage]=undoc;
    if(directCount>0)direct[stage]=directCount;
  }
  return {undocumented,direct,attended_documented:attendedDocumented};
}
// عدّاد الأمانة (قرار المالك 2026-12-04): أسر الكوهورت اللي مرحلتها الحالية متقدمة (من trial_booked وطالع)
// من غير أي transition مسجّل للتجربة أو العرض — يعني مسارها غير موثق أو اشتركت مباشرة من غير تجربة.
const UNDOCUMENTED_SQL=COHORT_CTE+`,
  roots AS (SELECT c.family_id AS family_id, r.id AS root_id FROM cohort c JOIN family_roots r ON r.family_id=c.family_id)
  SELECT COUNT(DISTINCT roots.family_id) AS n
    FROM roots JOIN families f ON f.id=roots.root_id AND f.deleted_at IS NULL
    WHERE f.stage_key IN ('trial_booked','trial_attended','offer_sent','paid','active','subscribed_unpaid')
      AND NOT EXISTS (SELECT 1 FROM stage_history h WHERE h.family_id=roots.root_id AND h.deleted_at IS NULL AND h.actor<>?3
        AND h.to_stage_key IN ('trial_booked','trial_attended','offer_sent'))`;
export async function undocumentedPathFamilies(db:D1Database,fromIso:string,toIso:string):Promise<number>{
  return (await db.prepare(UNDOCUMENTED_SQL).bind(fromIso,toIso,MERGE_ACTOR).first<{n:number}>())?.n??0;
}

// قايمة الأسر ورا كل رقم (قرار الأربعة ٣:٤٤ م): العدّ والقايمة من نفس الاستعلام بالحرف — نفس الفوج ونفس المراحل.
// المصدر: event = فيه دليل تنفيذ (حضور تجربة أو اشتراك)، direct = الموظف رحّل المرحلة من محادثة، import = كارت مستورد واقف على مرحلته.
export const STAGE_FAMILIES_LIMIT = 200;
export type StageEntrySource = 'event' | 'direct' | 'import';
export interface StageFamilyRow { id: string; name: string | null; current_stage: string; entry_source: StageEntrySource }
// نسخة بلا أرقام بارامترات: بتتركب جوه استعلام أكبر، فالترتيب هو ترتيب النص.
const REACHED_PLAIN = REACHED_SQL.replace(/\?\d/g, '?');
export async function funnelStageFamilies(db: D1Database, fromIso: string, toIso: string, stage: StageKey): Promise<{ count: number; families: StageFamilyRow[]; limit: number }> {
  const index = new Map<string, number>(FUNNEL_STAGES.map((k, i) => [k, i]));
  const target = index.get(stage);
  if (target === undefined) return { count: 0, families: [], limit: STAGE_FAMILIES_LIMIT };
  const paidIndex = index.get('paid')!;
  // المراحل اللي بتحقق المطلوب: هي وكل اللي بعدها، و«active» بتعد بمثابة «paid».
  const stages: string[] = FUNNEL_STAGES.filter((_, i) => i >= target);
  if (paidIndex >= target) stages.push('active');
  const holes = stages.map(() => '?').join(',');
  // الفلترة في SQL مش بقايمة ids: الفوج أكبر من حد بارامترات D1 (١٠٠)، والقايمة كانت بتعدّيه فيرجع ٥٠٠.
  const reached = `SELECT family_id FROM (${REACHED_PLAIN}) rr WHERE rr.stage IN (${holes})`;
  const count = (await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT DISTINCT family_id FROM (${reached}))`)
    .bind(fromIso, toIso, MERGE_ACTOR, ...stages)
    .first<{ n: number }>())?.n ?? 0;
  if (!count) return { count: 0, families: [], limit: STAGE_FAMILIES_LIMIT };
  // ترتيب البارامترات = ترتيب النص: فاعل الدمج في SELECT، بعده بارامترات الفوج في IN.
  const fams = await db.prepare(`SELECT f.id, f.parent_name, f.stage_key,
      EXISTS(SELECT 1 FROM stage_history h WHERE h.family_id = f.id AND h.deleted_at IS NULL AND h.actor <> ?) AS has_history,
      EXISTS(SELECT 1 FROM trials t WHERE t.family_id = f.id AND t.deleted_at IS NULL AND t.status = 'attended') AS attended,
      EXISTS(SELECT 1 FROM subscriptions s WHERE s.family_id = f.id AND s.deleted_at IS NULL) AS subscribed
    FROM families f WHERE f.deleted_at IS NULL AND f.id IN (${reached})
    ORDER BY f.created_at DESC, f.id DESC LIMIT ${STAGE_FAMILIES_LIMIT}`)
    .bind(MERGE_ACTOR, fromIso, toIso, MERGE_ACTOR, ...stages)
    .all<{ id: string; parent_name: string | null; stage_key: string; has_history: number; attended: number; subscribed: number }>();
  const families: StageFamilyRow[] = fams.results.map((f) => ({
    id: f.id,
    name: f.parent_name,
    current_stage: f.stage_key,
    entry_source: f.attended || f.subscribed ? 'event' : f.has_history ? 'direct' : 'import',
  }));
  return { count, families, limit: STAGE_FAMILIES_LIMIT };
}
