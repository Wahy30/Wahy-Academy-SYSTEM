// R3-19: built-row overlap probes. Only fictional fixtures; no existing guard is disabled.
// DDL variants and copied triggers are confined to disposable tables.
import { it } from 'vitest';
import { env,expect,stmt,run,ulid,active,resetFamilies } from './support/accounting-review-2';
const at='2026-03-15T12:00:00.000Z',actor='user:u_admin',day='2026-03-01';
async function installed(name:string,type='trigger'){
  const r=await stmt('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2',type,name).first<{sql:string}>();
  if(!r?.sql)throw Error('missing installed '+type+' '+name);return r.sql;
}
function replace(s:string,anchor:string,value:string){
  expect(s.split(anchor),'unique DDL anchor '+anchor).toHaveLength(2);return s.replace(anchor,value);
}
function rename(s:string,names:Record<string,string>){
  for(const [a,b] of Object.entries(names))s=s.replace(new RegExp('\\b'+a+'\\b','g'),b);
  return s;
}
async function copyDDL(source:string,table:string){
  return rename((await installed(source,'table')).replace(/\bREFERENCES\s+\w+\s*\(\w+\)/gi,''),{[source]:table});
}
async function disposable(ddl:string,table:string,probe:()=>Promise<void>){
  await run(ddl);try{await probe();}finally{await run('DROP TABLE '+table);}
}
for(const kind of ['payment','refund'] as const){
  const migration=kind==='payment'?'0053':'0059',source=kind+'_posting_deferrals',col=kind+'_id',reason='closed_period_late_'+(kind==='payment'?'receipt':'refund');
  function insert(table:string,id='d',sourceId='s',journalId='j',original='2026-01-15',posting=day,stamp=at){
    return run('INSERT INTO '+table+' (id,'+col+',journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,?8)',id,sourceId,journalId,original,posting,reason,stamp,actor);
  }
  it('R3-19a '+migration+':11 canonical strftime CHECK rejects built timestamp without length operand',async()=>{
    const table='r3_19_'+kind+'_timestamp',ddl=replace(await copyDDL(source,table),'length(created_at)=24 AND ','');
    await disposable(ddl,table,async()=>{
      for(const bad of ['2026-03-15T12:00:00Z','2026-03-15 12:00:00.000Z','invalid']){
        await expect(insert(table,'d','s','j','2026-01-15',day,bad)).rejects.toThrow(/CHECK constraint failed.*strftime/i);
      }
      await insert(table);
      expect(await stmt('SELECT created_at FROM '+table).first()).toEqual({created_at:at});
    });
  });
  it('R3-19b '+migration+':'+(kind==='payment'?'18–20':'19–21')+' no_replace rejects each duplicate without PK/UNIQUE',async()=>{
    const table='r3_19_'+kind+'_duplicates',guard='billing_'+kind+'_deferral_no_replace',ddl=replace(await copyDDL(source,table),'id TEXT PRIMARY KEY NOT NULL','id TEXT NOT NULL').replace(/\bUNIQUE\b/g,'');
    await disposable(ddl,table,async()=>{
      await insert(table);
      // With uniqueness absent, the copied trigger is the only duplicate guard.
      await run(rename(await installed(guard),{[guard]:'r3_19_'+kind+'_no_replace',[source]:table}));
      const error=new RegExp('billing_'+kind+'_deferral_conflict');
      for(const [id,s,j] of [['d','s2','j2'],['d2','s','j2'],['d2','s2','j']]){
        await expect(insert(table,id,s,j)).rejects.toThrow(error);
      }
      await insert(table,'d2','s2','j2');
      expect(await stmt('SELECT COUNT(*) AS n FROM '+table).first()).toEqual({n:2});
    });
  });
  it('R3-19c '+migration+':8 later-month CHECK rejects built zero/negative month-distance row without period trigger',async()=>{
    const table='r3_19_'+kind+'_month';
    await disposable(await copyDDL(source,table),table,async()=>{
      // All other columns valid and no copied period trigger: the CHECK itself rejects.
      for(const posting of ['2026-01-01','2025-12-01']){
        await expect(insert(table,'d','s','j','2026-01-15',posting)).rejects.toThrow(/CHECK constraint failed.*posting_date/i);
      }
      await insert(table,'d','s','j','2026-01-15','2026-02-01');
      expect(await stmt('SELECT posting_date FROM '+table).first()).toEqual({posting_date:'2026-02-01'});
    });
  });
}
it('R3-19d 0035:164–177 managed facts and no_replace reject rows without 0052/0056/0058 guards',async()=>{
  const table='r3_19_invoices',history='r3_19_history',families='r3_19_families';
  await run('CREATE TABLE '+history+' (invoice_id TEXT)');
  try{
    await run('CREATE TABLE '+families+' (id TEXT,deleted_at TEXT,merged_into_id TEXT)');
    try{
      await disposable('CREATE TABLE '+table+' (id TEXT PRIMARY KEY,currency TEXT,period_start TEXT,period_end TEXT,due_date TEXT,subtotal INTEGER,discount_total INTEGER,total INTEGER,created_at TEXT,created_by TEXT,deleted_at TEXT,family_id TEXT)',table,async()=>{
        await run("INSERT INTO "+history+" VALUES('i')");
        await run("INSERT INTO "+families+" VALUES('old',NULL,'target'),('target',NULL,NULL),('other',NULL,NULL)");
        await run("INSERT INTO "+table+" VALUES('i','USD','2026-01-01','2026-02-01','2026-01-10',1000,100,900,?1,?2,NULL,'old')",at,actor);
        for(const name of ['billing_draft_invoice_facts_guard','billing_draft_invoice_facts_guard_2','billing_draft_invoice_facts_guard_3','billing_draft_invoice_no_replace']){
          await run(rename(await installed(name),{[name]:'r3_19_'+name,invoices:table,invoice_draft_history:history,families}));
        }
        const before=await stmt('SELECT * FROM '+table).first();
        for(const assignment of ["id='new'","currency='EGP'","period_start='2026-01-02'","period_end='2026-02-02'","due_date='2026-01-11'",'subtotal=1100','discount_total=101','total=899',"created_at='2026-03-16T12:00:00.000Z'","family_id='other'"]){
          await expect(run('UPDATE '+table+' SET '+assignment)).rejects.toThrow(/billing_draft_immutable/);
          expect(await stmt('SELECT * FROM '+table).first()).toEqual(before);
        }
        await expect(run('INSERT OR REPLACE INTO '+table+' SELECT * FROM '+table)).rejects.toThrow(/billing_draft_immutable/);
        await run('UPDATE '+table+' SET total=total');
        await run("UPDATE "+table+" SET family_id='target'");
        expect(await stmt('SELECT family_id,total FROM '+table).first()).toEqual({family_id:'target',total:900});
      });
    }finally{await run('DROP TABLE '+families);}
  }finally{await run('DROP TABLE '+history);}
});
it('R3-19e 0030:35 UNIQUE tuple and 0030:91–93 no_replace reject same tuple without 0045',async()=>{
  const table='r3_19_journal_tuple',source=ulid(),guard='ledger_journal_entries_no_replace';
  const insert=(id:string,kind:string,verb='INSERT')=>run(verb+' INTO '+table+"(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'payment',?2,?3,?4,'USD','draft',?5,?6,?5)",id,source,kind,day,at,actor);
  await disposable(await copyDDL('journal_entries',table),table,async()=>{
    await insert('j1','record');
    await expect(insert('j2','record')).rejects.toThrow(/UNIQUE constraint failed/i);
    // Another kind is valid under the original tuple policy without the 0045 guard.
    await insert('j2','other');
    await run(rename(await installed(guard),{[guard]:'r3_19_tuple_no_replace',journal_entries:table}));
    await expect(insert('j3','record')).rejects.toThrow(/ledger_duplicate/);
    await expect(insert('j3','record','INSERT OR REPLACE')).rejects.toThrow(/ledger_duplicate/);
    await insert('j3','third');
    expect(await stmt('SELECT COUNT(*) AS n FROM '+table).first()).toEqual({n:3});
  });
});
it('R3-19f 0030:108–142 / 0033:35–end journal guards reject invalid built headers and lines before deferral',async()=>{
  await resetFamilies();await active('payment');
  const header=(id:string,source:string,reversal:string|null=null,status='draft')=>run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'payment',?2,'record',?3,'USD',?4,?5,?6,?7,?8,?7)",id,source,day,reversal,status,status==='posted'?at:null,at,actor);
  const j=ulid(),p=ulid(),cash=ulid();
  await expect(header(ulid(),ulid(),null,'posted')).rejects.toThrow(/ledger_post_conflict/);
  await header(j,p);
  const line=(id:string,account:string,debit:number,credit:number,currency='USD',category:string|null=null,reverses:string|null=null)=>run('INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',id,j,currency,account,category,debit,credit,reverses,at,actor);
  await line(cash,'la_cash',100,0);
  await expect(line(ulid(),'la_receivable',0,100,'EGP')).rejects.toThrow(/ledger_line_conflict/);
  await expect(line(ulid(),'la_receivable',0,100,'USD','fv_returns_1')).rejects.toThrow(/ledger_line_conflict/);
  await expect(line(ulid(),'la_receivable',0,100,'USD',null,cash)).rejects.toThrow(/ledger_line_conflict/);
  await line(ulid(),'la_receivable',0,99);
  const finalize=()=>run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1",j,at);
  await expect(finalize()).rejects.toThrow(/ledger_finalize_conflict/);
  expect(await stmt('SELECT status FROM journal_entries WHERE id=?1',j).first()).toEqual({status:'draft'});
  await line(ulid(),'la_receivable',0,1);await finalize();
  expect(await stmt('SELECT status FROM journal_entries WHERE id=?1',j).first()).toEqual({status:'posted'});
  await expect(header(ulid(),ulid(),j)).rejects.toThrow(/ledger_post_conflict/);
  // The three-line journal is balanced, but a deferral requires exactly two lines.
  // Generic journal constraints are therefore not equivalent to source-specific checks.
  expect(await stmt('SELECT COUNT(*) AS n FROM journal_lines WHERE entry_id=?1',j).first()).toEqual({n:3});
});
