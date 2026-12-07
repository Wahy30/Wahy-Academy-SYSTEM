// R3-11: fictional, local D1 only; no production migration/code or existing test changes.
// Paths checked at ffa546d:
// src/modules/billing/ledger-reconciliation.ts:8,11-20,25-32 (11 views, binary tuple order, page limit+1).
// src/modules/billing/ledger-close-checklist.ts:7-19 (global counts, advisory readiness).
// src/modules/billing/ledger-periods.ts:13-18,23-38 (global preflight, atomic action and audit).
// src/modules/billing/ledger-reports.ts:51-65 (currency-specific selection and full totals).
// Commit guards: 0033_ledger_period_actions.sql:27-29; 0037_credit_notes.sql:190-192;
// 0038_credit_settlement.sql:414-435; 0040_ad_spend_posting.sql:59-64;
// 0042_expense_posting.sql:82-87; 0044_payroll_posting.sql:79-84.
// R3-11A separates detector predicates from output-stream stress fixtures.
// Each exact installed detector SELECT is evaluated on isolated source relations
// backed by a test-only table populated in batches of at most 50 single-row INSERTs.
// The paging/close fixture temporarily projects fictional issue rows through each
// view name using one SELECT (no appended UNION ALL); original views are verified
// empty before replacement and restored exactly in finally. All installed close
// triggers remain unchanged and active. This avoids fixture-only compound expansion.
// These are not 501 actual posted/corrupted financial documents per source.
// no trigger is disabled, no actual financial fact is forged or edited.
// R3-11B exercises original unmodified views with real historical invoice facts,
// actual backfill, late commit race and USD/EGP report totals.
// No CPU / free-tier claim: test wall-clock and page output bounds do not bound DB scans.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,stmt,run,rows,snapshot,ulid,ctx,owner,admin,active,jan,mar } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { RECONCILIATION_VIEWS,reconcileLedger,backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { changePeriodLock,readPeriodState } from '../src/modules/billing/ledger-periods';
import { readLedgerReport } from '../src/modules/billing/ledger-reports';
import type { LegacyIssue } from '../src/modules/billing/ledger-legacy';
const at=jan.toISOString(),period='2026-03',timeout=600000,feed='r3_reconciliation_issue_feed',detectorFeed='r3_reconciliation_detector_feed',fixtureBatch=50;
const views=[
  ['ledger_legacy_issues','invoice','missing'],
  ['ledger_credit_note_issues','credit_note','invalid_source'],
  ['ledger_payment_reversal_issues','payment_reversal','invalid_source'],
  ['ledger_payment_reversal_original_issues','payment_reversal','orphan'],
  ['ledger_credit_application_issues','credit_application','invalid_source'],
  ['ledger_credit_ledger_issues','credit_ledger','invalid_source'],
  ['ledger_ad_spend_issues','ad_spend','missing'],
  ['ledger_ad_spend_observation_issues','ad_spend_observation','invalid_source'],
  ['ledger_expense_issues','expense','invalid_source'],
  ['ledger_expense_payment_issues','expense_payment','amount_mismatch'],
  ['ledger_payroll_accrual_issues','payroll_accrual','invalid_source'],
  ['ledger_payroll_payment_issues','payroll_payment','amount_mismatch'],
  ['refund_cancellation_issues','refund_cancellation','cancellation_without_receipt']
] as const satisfies readonly (readonly [string,string,LegacyIssue['issue']])[];
type View=(typeof views)[number];
type Fixture=LegacyIssue&{view_name:string;currency:'USD'|'EGP';amount:number;ordinal:number};
const sizes=[99,100,101,500,501] as const,pageSizes=[1,10,50,100] as const;
const compare=(a:LegacyIssue,b:LegacyIssue)=>{for(const k of ['source_type','source_id','issue'] as const){if(a[k]<b[k])return -1;if(a[k]>b[k])return 1;}return 0;};
const project=(r:Fixture):LegacyIssue=>({source_type:r.source_type,source_id:r.source_id,issue:r.issue});
// عقد ٧ ديسمبر ٢٠٢٦: صف البند بقى شايل document_ref + document_day + journal_posting_date للعرض،
// والهوية (source_type,source_id,issue) هي اللي بتحكم الترتيب والـcursor — بنقارن بالهوية بس.
const ident=(r:LegacyIssue):LegacyIssue=>({source_type:r.source_type,source_id:r.source_id,issue:r.issue});
const state=()=>readPeriodState(ctx(owner),period);
const close=(db=env.DB)=>changePeriodLock(ctx(owner,db,mar),{period,action:'close',expected_version:0,expected_locked:false});
const check=(limit:number,after:LegacyIssue|null=null)=>readPeriodCloseChecklist(ctx(owner),{period,limit,after});
const stable=()=>Promise.all([snapshot(),...['invoice_draft_lines','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_applications','ad_spend_observations','ad_spend_accounts','ad_spend_account_history','period_locks','jobs','tasks'].map(rows)]);
const installed=async(name:string,type:'view'|'trigger')=>(await stmt('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2',type,name).first<{sql:string}>())?.sql;
const rawClose=()=>run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,?2,1,'close',?3,'user:u_owner')",ulid(),period,mar.toISOString());
beforeAll(async()=>{await resetFamilies();},timeout);
function fixtures(v:View,n:number):Fixture[]{
  return Array.from({length:n},(_,i)=>({
    view_name:v[0],source_type:v[1],source_id:'000000000000000000'+i.toString().padStart(8,'0'),
    issue:v[2],currency:i%2?'EGP':'USD',amount:i%2?2000+i:100+i,ordinal:i+1
  }));
}
// Each fixture uses an issue the actual source detector can emit. A separate
// mixed-source case adds two distinct issue codes for the same source/id.
async function addFeed(data:Fixture[]){
  for(let i=0;i<data.length;i+=fixtureBatch)await env.DB.batch(data.slice(i,i+fixtureBatch).map(x=>stmt("INSERT INTO "+feed+"(view_name,source_type,source_id,issue,currency,amount,ordinal) VALUES(?1,?2,?3,?4,?5,?6,?7)",x.view_name,x.source_type,x.source_id,x.issue,x.currency,x.amount,x.ordinal)));
  // قرار الأب ٧ ديسمبر ٢٠٢٦ (أ): الشاشة بقت بتقرا من جدول `reconciliation_issues`، والفيكستشر بيزرع في جدول `feed`
  // مش في جداول المصدر الحقيقية — فأي بصمة على المصادر مش هتشوفه. الزرع هنا بيمثّل «الجدول محدّث»،
  // فبنعيد الحساب صريح بعد كل زرع. الهوك على الكتابة الحقيقية ليه تست لوحده.
  await recomputeAll(env.DB);
}
const readFeed=async()=> (await stmt('SELECT * FROM '+feed+' ORDER BY view_name,source_type,source_id,issue').all<Fixture>()).results;
const triggerDefs=()=>stmt("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='period_lock_actions' ORDER BY name").all();
async function withFeed(fn:()=>Promise<void>){
  expect([...RECONCILIATION_VIEWS]).toEqual(views.map(v=>v[0]));
  expect((await reconcileLedger(ctx(owner),{limit:100,after:null})).issues).toEqual([]);
  const originals=await Promise.all(views.map(async v=>({name:v[0],sql:await installed(v[0],'view')})));
  for(const v of originals)if(!v.sql)throw Error('missing installed view '+v.name);
  const guards=(await triggerDefs()).results;
  // عقد سلوكي بدل عقد شكل النص (قرار المنسق ٧ ديسمبر ٢٠٢٦): كل view لازم يكون عليها حارس إقفال،
  // والحارس بقى بيقرأ الـview نفسه + الاستثناءات وفلتر الفترة (ميجريشن 0185) فشكل النص القديم اتغيّر.
  // الحارس بيتحقق منه سلوكيًا في accounting-review-3-invariants (R3-03/R3-05/R3-06).
  for(const v of originals)expect(guards.some(g=>new RegExp('FROM\\s+'+v.name+'\\b').test(String(g.sql))),'installed close guard '+v.name).toBe(true);
  await run("CREATE TABLE "+feed+"(view_name TEXT NOT NULL,source_type TEXT NOT NULL,source_id TEXT NOT NULL,issue TEXT NOT NULL,currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),amount INTEGER NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(view_name,source_type,source_id,issue))");
  try{
    await env.DB.batch(originals.flatMap(v=>[
      env.DB.prepare('DROP VIEW '+v.name),
      env.DB.prepare("CREATE VIEW "+v.name+" AS SELECT source_type,source_id,issue FROM "+feed+" WHERE view_name='"+v.name+"'")
    ]));
    expect((await triggerDefs()).results).toEqual(guards);
    await fn();
  }finally{
    await env.DB.batch([...originals.flatMap(v=>[env.DB.prepare('DROP VIEW IF EXISTS '+v.name),env.DB.prepare(v.sql!)]),env.DB.prepare('DROP TABLE IF EXISTS '+feed)]);
    // الجدول مصدر الشاشة: بعد رجوع تعريفات الـviews الحقيقية لازم يتعاد حسابه، وإلا بيفضل شايل بنود الفيكستشر
    // والاختبار اللي بعده بيفتح على قايمة مش فاضية.
    await recomputeAll(env.DB);
    for(const v of originals)expect(await installed(v.name,'view')).toBe(v.sql);
    expect((await triggerDefs()).results).toEqual(guards);
    expect(await installed(feed,'view')).toBeUndefined();
    expect(await stmt("SELECT name FROM sqlite_master WHERE name=?1",feed).first()).toBeNull();
  }
}
// Evaluate the installed detector body, not a handwritten replacement predicate.
// Only the input relations are isolated CTEs over a bounded-batch fixture table;
// one clean control per scenario must be excluded. Legacy exercises the installed invoice issue detector plus
// the top-level union; its invoice-facts and posting-mismatch inputs are precomputed.
function body(sql:string|undefined,name:string){
  const m=sql?.match(/\bAS\s+([\s\S]+)$/i);if(!m)throw Error('missing view SELECT '+name);
  return m[1]!.trim().replace(/;$/,'');
}
const empty=(name:string,cols:string)=>name+' AS (SELECT '+cols.split(',').map(c=>'NULL AS '+c).join(',')+' WHERE 0)';
const cte=(name:string,select:string)=>name+' AS ('+select+')';
async function detector(v:View,data:Fixture[],extraIssue=false,asIssue?:LegacyIssue['issue']){
  const definition=body(await installed(v[0],'view'),v[0]),type=v[1];
  const clean={...data[0]!,source_id:'00000000000000000000999999',ordinal:0};
  const manifest=[...data.map(x=>({...x,bad:1})),{...clean,bad:0}];
  const input="fixture AS (SELECT id,currency,amount,bad FROM "+detectorFeed+")";
  const journal=(kind:string,where='',date="'2026-01-15'")=>cte('journal_entries',"SELECT id,id AS source_id,'"+type+"' AS source_type,'"+kind+"' AS posting_kind,currency,'posted' AS status,"+date+" AS posting_date,NULL AS reversal_of FROM fixture "+where);
  let relations:string[]=[];
  switch(type){
    case 'invoice':
      // عقد ٧ ديسمبر ٢٠٢٦ (0192): view الفاتورة بقى بيقرا شروط المطابقة الستة من `invoices` نفسها (عملة + تاريخ إصدار)
      // بدل ما يستخدّم view المطابقات المجمّعة، فالفيكستشر لازم يوفّر نفس الأعمدة اللي الـview بيقراها.
      relations=[cte('invoices',"SELECT id,'USD' AS currency,'2026-01-15' AS invoice_date,'2026-01-15T00:00:00.000Z' AS created_at FROM fixture"),cte('ledger_legacy_invoice_facts','SELECT id AS source_id,'+(extraIssue?'CASE WHEN bad=1 THEN 0 ELSE 1 END':'1')+' AS valid FROM fixture'),
        journal('issue','WHERE bad=0'),empty('ledger_legacy_invoice_posting_mismatches','source_id'),
        cte('ledger_legacy_invoice_issues',body(await installed('ledger_legacy_invoice_issues','view'),'ledger_legacy_invoice_issues')),
        ...['ledger_legacy_payment_issues','ledger_legacy_refund_issues','ledger_legacy_journal_issues'].map(n=>empty(n,'source_type,source_id,issue')),
        empty('payment_allocations','id,payment_id,invoice_id'),empty('payments','id')];break;
    case 'credit_note':
      relations=[cte('credit_notes','SELECT id,currency FROM fixture'),cte('credit_ledger',"SELECT id AS source_id,'credit_note' AS source_type,amount FROM fixture"),
        cte('credit_note_history',"SELECT id AS note_id,'confirmed' AS status,amount AS credit_amount,id AS journal_id FROM fixture WHERE bad=0"),journal('confirm')];break;
    case 'payment_reversal':
      relations=[cte('payment_reversals',"SELECT id,id AS payment_id,id AS journal_id,currency,'cash_correction' AS mode FROM fixture"),cte('payment_reversal_receipts','SELECT id FROM fixture WHERE bad=0'),
        cte('journal_entries',"SELECT id,id AS source_id,'payment_reversal' AS source_type,'cash_correction' AS posting_kind,currency,'posted' AS status,'2026-01-15' AS posting_date,NULL AS reversal_of FROM fixture UNION ALL SELECT id||'_o',id,'payment','record',currency,'posted','2026-01-15',NULL FROM fixture WHERE bad=0")];break;
    case 'credit_application':
      relations=[cte('credit_applications',"SELECT id,id AS journal_id,currency,amount,'origin' AS origin_id FROM fixture"),
        cte('credit_ledger',"SELECT 'credit_application' AS source_type,id AS source_id,'origin' AS origin_id,-amount AS amount,currency FROM fixture WHERE bad=0"),journal('apply')];break;
    case 'credit_ledger':
      relations=[cte('credit_ledger',"SELECT id,'credit_application' AS source_type,id AS source_id,'origin' AS origin_id,-amount AS amount,currency FROM fixture"),
        cte('credit_applications',"SELECT id,'origin' AS origin_id,amount,currency FROM fixture WHERE bad=0"),empty('payment_reversal_receipts','id'),empty('refunds','id,credit_lot_id,amount,currency')];break;
    case 'ad_spend':
      relations=[cte('ad_spend_entries','SELECT id,amount,currency FROM fixture'),cte('ad_spend_postings',"SELECT id,id AS journal_id,'2026-01-15' AS posting_date FROM fixture WHERE bad=0"),journal('spend')];break;
    case 'ad_spend_observation':
      relations=[cte('ad_spend_observations','SELECT id,NULL AS previous_id,amount AS delta,currency FROM fixture'),cte('ad_spend_entries','SELECT id AS observation_id,amount,currency FROM fixture WHERE bad=0')];break;
    case 'expense':case 'payroll_accrual':{
      const root=type==='expense'?'expenses':'payroll_documents',history=type==='expense'?'expense_history':'payroll_history',foreign=type==='expense'?'expense_id':'payroll_id';
      relations=[cte(root,'SELECT id FROM fixture'),cte(history,"SELECT id AS "+foreign+",1 AS version,'draft' AS status,NULL AS journal_id,currency,NULL AS posting_date,NULL AS category_version_id FROM fixture WHERE bad=0"),journal('confirm')];break;
    }
    case 'expense_payment':case 'payroll_payment':{
      const root=type==='expense_payment'?'expense_payments':'payroll_payments',history=type==='expense_payment'?'expense_history':'payroll_history',foreign=type==='expense_payment'?'expense_id':'payroll_id';
      relations=[cte(root,"SELECT id,id AS "+foreign+",id AS journal_id,currency,'2026-01-15' AS payment_date FROM fixture"),
        cte(history,"SELECT id AS "+foreign+",'confirmed' AS status,currency,'2026-01-14' AS posting_date FROM fixture"),journal('pay','','CASE WHEN bad=1 THEN \'2026-01-14\' ELSE \'2026-01-15\' END')];break;
    }
    case 'refund_cancellation':
      // الكودان التانيان للعرض نفسه (round70/QA 6.4): الإيصال بلا استرجاع والاسترجاع بلا إيصال — الحالة التانية مستحيلة بالإدخال العادي (تريجر الاسترجاع يشترط الإيصال) فبتتولّد بالعزل هنا.
      if(asIssue==='receipt_without_restore')relations=[empty('refund_cancellations','refund_id'),cte('refund_cancellation_receipts','SELECT id AS refund_id FROM fixture'),cte('refunds',"SELECT id,'lot' AS credit_lot_id FROM fixture"),cte('credit_lot_restores','SELECT id AS refund_id FROM fixture WHERE bad=0')];
      else if(asIssue==='restore_without_receipt')relations=[empty('refund_cancellations','refund_id'),cte('refund_cancellation_receipts','SELECT id AS refund_id FROM fixture WHERE bad=0'),empty('refunds','id,credit_lot_id'),cte('credit_lot_restores','SELECT id AS refund_id FROM fixture')];
      else relations=[cte('refund_cancellations','SELECT id AS refund_id FROM fixture'),cte('refund_cancellation_receipts','SELECT id AS refund_id FROM fixture WHERE bad=0'),
        empty('refunds','id,credit_lot_id'),empty('credit_lot_restores','refund_id')];break;
    default:throw Error('unhandled installed detector '+type);
  }
  await run("CREATE TABLE "+detectorFeed+"(id TEXT PRIMARY KEY,currency TEXT NOT NULL,amount INTEGER NOT NULL,bad INTEGER NOT NULL)");
  let actual:LegacyIssue[];
  try{
    for(let i=0;i<manifest.length;i+=fixtureBatch)await env.DB.batch(manifest.slice(i,i+fixtureBatch).map(x=>stmt("INSERT INTO "+detectorFeed+"(id,currency,amount,bad) VALUES(?1,?2,?3,?4)",x.source_id,x.currency,x.amount,x.bad)));
    actual=(await stmt('WITH '+[input,...relations].join(',')+' SELECT source_type,source_id,issue FROM ('+definition+') ORDER BY source_type,source_id,issue').all<LegacyIssue>()).results;
  }finally{await run('DROP TABLE '+detectorFeed);}
  const expected=data.map(x=>({...project(x),issue:asIssue??x.issue}));if(extraIssue)expected.push(...data.map(x=>({...project(x),issue:'invalid_source' as const})));
  expect(actual,v[0]+' actual detector fixture '+data.length).toEqual(expected.sort(compare));
}
async function sweep(expected:LegacyIssue[],limit:number,label:string){
  let after:LegacyIssue|null=null,offset=0,pages=0;
  const collected:LegacyIssue[]=[];
  do{
    const page:Awaited<ReturnType<typeof reconcileLedger>>=await reconcileLedger(ctx(owner),{limit,after});
    const want=expected.slice(offset,offset+limit),rows=page.issues.map(ident);
    expect(rows,label+' page '+pages).toEqual(want);
    expect(page.issues.length).toBeLessThanOrEqual(limit);
    for(const item of rows){expect(Object.keys(item).sort()).toEqual(['issue','source_id','source_type']);if(after)expect(compare(after,item)).toBeLessThan(0);after=item;collected.push(item);}
    offset+=want.length;pages++;
    const cursor=offset<expected.length?want[want.length-1]!:null;
    expect(page.next_cursor,label+' cursor '+pages).toEqual(cursor);
    after=page.next_cursor;
    if(pages>Math.ceil(expected.length/limit)+1)throw Error(label+' cursor did not terminate');
  }while(after!==null);
  expect(collected).toEqual(expected);expect(new Set(collected.map(r=>JSON.stringify(r))).size).toBe(expected.length);
  expect(pages).toBe(Math.max(1,Math.ceil(expected.length/limit)));
}
async function counts(data:Fixture[],label:string){
  const x=await check(1),expected=data.map(project).sort(compare);
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: scope بقى على الفترة زي ready/can_close؛ العدّاد العام فضل في issue_count/counts/global_ready.
  expect(x.scope).toBe('period');expect(x.issue_count,label).toBe(data.length);
  expect(x.counts).toEqual(views.map(v=>({view:v[0],count:data.filter(r=>r.view_name===v[0]).length})));
  expect(x.issues.map(ident)).toEqual(expected.slice(0,1));expect(x.next_cursor).toEqual(expected.length>1?expected[0]:null);
  expect(x.draft_journal_count).toBe(0);expect(x.ready).toBe(data.length===0);expect(x.can_close).toBe(data.length===0);
  // Currency is intentionally absent from issue tuples. Preserve both lanes as
  // separate source facts, never sum USD and EGP minor-unit amounts.
  const byCurrency=(await stmt('SELECT currency,COUNT(*) AS n,SUM(amount) AS amount FROM '+feed+' GROUP BY currency ORDER BY currency').all()).results;
  expect(byCurrency).toEqual((['EGP','USD'] as const).flatMap(cur=>{const r=data.filter(x=>x.currency===cur);return r.length?[{currency:cur,n:r.length,amount:r.reduce((s,x)=>s+x.amount,0)}]:[];}));
}
async function rejectedClose(label:string){
  const before=await stable(),input=await readFeed();
  await expect(close(),label).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
  expect(await stable()).toEqual(before);expect(await readFeed()).toEqual(input);
  await expect(rawClose(),label+' raw DB fence').rejects.toThrow(/ledger_reconciliation_conflict/);
  expect(await stable()).toEqual(before);expect(await readFeed()).toEqual(input);
  expect(await state()).toEqual({period,version:0,locked:false,closed_issue_count:null});
}
for(const v of views)it('R3-11A '+v[0]+' exact 99/100/101/500/501 issue paging and close fences',async()=>{
  const manifest=fixtures(v,501);
  for(const n of sizes)await detector(v,manifest.slice(0,n));
  await withFeed(async()=>{
    const original=await stable();let previous=0;
    for(const n of sizes){
      await addFeed(manifest.slice(previous,n));previous=n;
      const data=manifest.slice(0,n),expected=data.map(project).sort(compare),label=v[0]+' n='+n;
      await counts(data,label);
      for(const limit of pageSizes)await sweep(expected,limit,label+' limit='+limit);
      expect(await stable(),label+' read-only').toEqual(original);
      await rejectedClose(label);
    }
    // Remove only fictional feed rows, not financial data. All views clean before race.
    await run('DELETE FROM '+feed);await recomputeAll(env.DB);await counts([],v[0]+' clean');
    const real=env.DB,proxy=Object.create(real) as D1Database,late=manifest[0]!;
    proxy.prepare=real.prepare.bind(real);
    let batches=0,winner:Awaited<ReturnType<typeof stable>>|undefined;
    // قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): مسار الإقفال بقى بيعمل batch لإعادة حساب جدول البنود قبل الـcommit.
    // الكتابة المنافسة بتحصل مرة واحدة على أول batch (مرحلة الفحص)، وبعدها العدّاد بيقرا الجدول المحدّث
    // فبيرفض قبل الـcommit — نفس النية القديمة: المنافس بيوصل بين الفحص والحفظ.
    proxy.batch=async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{
      if(!winner){expect(++batches).toBe(1);await addFeed([late]);winner=await stable();}
      return real.batch<T>(statements);
    };
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: الفحص بقى على فترة الشهر ومكتوب في رحلة D1 واحدة، فالكتابة المنافسة
    // بتظهر في نفس اللقطة ويرفضها الفحص قبل الـcommit (بدل ما توصل لحارس الداتابيز). الحارس لسه شبكة الأمان.
    await expect(close(proxy),v[0]+' race').rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
    expect(batches).toBe(1);expect(winner).toBeDefined();expect(await stable()).toEqual(winner);
    expect(await readFeed()).toEqual([late]);expect(await state()).toEqual({period,version:0,locked:false,closed_issue_count:null});
    await counts([late],v[0]+' late');
    await run('DELETE FROM '+feed);await recomputeAll(env.DB);await counts([],v[0]+' restored');
    expect(await stable()).toEqual(original);
  });
},timeout);

it('R3-11A refund_cancellation_issues: the two completion-gap codes are detected, paged, counted and close-fenced',async()=>{
  const v=views[12]!;
  const manifest=fixtures(v,101);
  for(const code of ['receipt_without_restore','restore_without_receipt'] as const)await detector(v,manifest,false,code);
  await withFeed(async()=>{
    const original=await stable();
    const data=manifest.flatMap(x=>[
      {...x,issue:'receipt_without_restore' as const},
      {...x,source_id:x.source_id+'r',issue:'restore_without_receipt' as const}
    ]);
    await addFeed(data.slice().reverse());
    const expected=data.map(project).sort(compare);
    await counts(data,'refund_cancellation completion codes');
    for(const limit of pageSizes)await sweep(expected,limit,'completion codes limit='+limit);
    expect(await stable(),'completion codes read-only').toEqual(original);
    await rejectedClose('completion codes');
    await run('DELETE FROM '+feed);await recomputeAll(env.DB);await counts([],'completion codes clean');
  });
},timeout);
it('R3-11A mixed all 12 sources: stable global tuple order, complete counts and live cursor restart',async()=>{
  // The actual legacy detector can return missing and invalid_source for one ID.
  // Verify the pair independently before adding it to the mixed paging manifest.
  const tie=fixtures(views[0],1)[0]!;await detector(views[0],[tie],true);
  await withFeed(async()=>{
    const data=[...views.flatMap(v=>fixtures(v,101)),{...tie,issue:'invalid_source' as const}],before=await stable();
    await addFeed(data.slice().reverse());
    const expected=data.map(project).sort(compare);
    await counts(data,'mixed');
    for(const limit of pageSizes)await sweep(expected,limit,'mixed '+limit);
    const first=await reconcileLedger(ctx(owner),{limit:100,after:null});
    expect(first.next_cursor).not.toBeNull();expect(expected.length).toBe(views.length*101+1);
    // An issue in the final source is not on the first page. It independently
    // blocks close when all other output rows have been resolved.
    const last=data.find(x=>compare(project(x),expected[expected.length-1]!)===0)!;
    expect(first.issues.map(ident)).not.toContainEqual(project(last));
    await run('DELETE FROM '+feed+' WHERE NOT (view_name=?1 AND source_type=?2 AND source_id=?3 AND issue=?4)',last.view_name,last.source_type,last.source_id,last.issue);await recomputeAll(env.DB);
    await counts([last],'only final issue');await rejectedClose('final source outside original first page');
    // Cursor is live, not a snapshot. An earlier issue may appear behind it;
    // a restart must find both. No claim of stable pagination under mutation.
    const earlier=data.find(x=>compare(project(x),first.next_cursor!)<0)!;await addFeed([earlier]);
    const tail=await reconcileLedger(ctx(owner),{limit:100,after:first.next_cursor});
    expect(tail.issues.map(ident)).toEqual([project(last)]);await sweep([earlier,last].map(project).sort(compare),1,'restart');
    expect(await stable()).toEqual(before);
  });
},timeout);

// Original views/guards, actual unreceipted historical invoices in two currencies.
// These rows are missing journals by design, not corrupted audit proof or fake posting.
it('R3-11B real historical issues, late close race, authorized backfill and separated currency totals',async()=>{
  const f=(await createCard('+12025550198')).family.id;
  await active('invoice');expect((await check(100)).ready).toBe(true);
  const insert=async(currency:'USD'|'EGP',amount:number)=>{
    const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,?4,0,?4,'open',?5,?5,'user:u_admin')",id,f,currency,amount,at);return id;
  };
  const usd=await insert('USD',123),egp=await insert('EGP',456);
  // قرار الأب ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب (ممنوع write على GET). الكتابة المباشرة دي مش بتعدّي
  // على هوك المعاملة، فبنعمل الفعل الصريح اللي بيعمله المالك — نفس اللي بيعمله الـcron كل ٥ دقايق.
  await recomputeAll(env.DB);
  const expected:LegacyIssue[]=[{source_type:'invoice',source_id:usd,issue:'missing'},{source_type:'invoice',source_id:egp,issue:'missing'}];expected.sort(compare);
  const before=await stable();for(const limit of pageSizes)await sweep(expected,limit,'actual historical');
  expect(await stable()).toEqual(before);expect((await check(1)).issue_count).toBe(2);
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: الفيتو على شهر المستند. الفواتير دي مستندات يناير، فإقفال يناير هو اللي يترفض
  // (سيرفر + حارس داتابيز)، وإقفال مارس مش من حقه يتوقف بسببها.
  await expect(changePeriodLock(ctx(owner),{period:'2026-01',action:'close',expected_version:0,expected_locked:false})).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
  await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,'2026-01',1,'close',?2,'user:u_owner')",ulid(),mar.toISOString())).rejects.toThrow(/ledger_reconciliation_conflict/);
  expect(await stable()).toEqual(before);
  for(const id of [usd,egp])await backfillLedgerSource(ctx(owner,env.DB,jan),{source_type:'invoice',source_id:id});
  // الترحيل بيحلّ البند، بس هوك المعاملة مش بيمسك `journal_entries` (مصدره في صفّه)، فالتحديث بيجي من الفعل الصريح/الـcron.
  await recomputeAll(env.DB);
  expect((await check(100)).ready).toBe(true);
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let late='',winner:Awaited<ReturnType<typeof stable>>|undefined,batches=0;
  proxy.batch=async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{
    if(batches++===0){late=await insert('EGP',789);winner=await stable();}return real.batch<T>(statements);
  };
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: الفيتو على شهر المستند. الفاتورة المتأخرة مستند يناير، فإقفال يناير هو اللي
  // لازم يترفض — والفحص بقى بيفتح أول batch بنفسه فبيشوف الكتابة المتأخرة قبل الـcommit.
  await expect(changePeriodLock(ctx(owner,proxy,mar),{period:'2026-01',action:'close',expected_version:0,expected_locked:false})).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
  expect(batches).toBeGreaterThanOrEqual(1);expect(winner).toBeDefined();expect(await stable()).toEqual(winner);
  expect(await state()).toEqual({period,version:0,locked:false,closed_issue_count:null});
  // قرار ٧ ديسمبر ٢٠٢٦ (عيب الشاشة): تقرير الفروق بقى مفلتر على شهر الشهر المختار بنفس فلتر العدّاد.
  // الفاتورة المتأخرة مستندها يناير، فمينفعش تظهر في قايمة شهر تاني (كانت بتظهر — وده اللي الشاشة كانت بتعرضه)،
  // وبتفضل ظاهرة في قايمة المطابقة العامة اللي مش مربوطة بشهر.
  expect((await check(100)).issues).toEqual([]);
  expect((await reconcileLedger(ctx(owner),{limit:100,after:null})).issues).toContainEqual(expect.objectContaining({source_type:'invoice',source_id:late,issue:'missing'}));
  await backfillLedgerSource(ctx(owner,env.DB,jan),{source_type:'invoice',source_id:late});
  expect((await check(100)).ready).toBe(true);
  for(const [currency,total] of [['USD',123],['EGP',1245]] as const){
    const report=await readLedgerReport(ctx(admin),{kind:'trial_balance',currency,period_start:'2026-01-01',period_end:'2026-01-31',limit:100,after:null});
    expect(report.currency).toBe(currency);expect(report.balanced).toBe(true);expect(report.total).toMatchObject({debit:total,credit:total});expect(report.line_count).toBe(currency==='USD'?2:4);
  }
  expect(await close()).toEqual({period,version:1,locked:true});
  expect(await state()).toEqual({period,version:1,locked:true,closed_issue_count:0});
},timeout);
