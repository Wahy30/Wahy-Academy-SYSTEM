// R3-20: independent finalize guard probes; fictional fixtures only.
// A copied finalize trigger permits a historical over-cap line fixture without changing installed guards.
import { it } from 'vitest';
import { env,expect,stmt,run,ulid,active,resetFamilies } from './support/accounting-review-2';
const at='2026-03-15T12:00:00.000Z',actor='user:u_admin',day='2026-03-01';
async function installed(name:string,type='trigger'){
  const r=await stmt('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2',type,name).first<{sql:string}>();
  if(!r?.sql)throw Error('missing installed '+type+' '+name);return r.sql;
}
function rename(s:string,names:Record<string,string>){
  for(const [a,b] of Object.entries(names))s=s.replace(new RegExp('\\b'+a+'\\b','g'),b);
  return s;
}
const header=(table:string,id:string,source:string)=>run('INSERT INTO '+table+"(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'payment',?2,'record',?3,'USD','draft',?4,?5,?4)",id,source,day,at,actor);
const line=(table:string,id:string,j:string,account:string,debit:number,credit:number)=>stmt('INSERT INTO '+table+"(id,entry_id,currency,account_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD',?3,?4,?5,?6,?7)",id,j,account,debit,credit,at,actor);
const finalize=(table:string,j:string,posting=day)=>run('UPDATE '+table+" SET status='posted',posted_at=?2,updated_at=?2,posting_date=?3 WHERE id=?1",j,at,posting);
const state=(table:string,j:string)=>stmt('SELECT status,posting_date,posted_at FROM '+table+' WHERE id=?1',j).first();
it('R3-20a 0033:60 finalize rejects a balanced 21-line journal and accepts 20',async()=>{
  await resetFamilies();await active('payment');
  const entries='r3_20_journal_entries',lines='r3_20_journal_lines',guard='ledger_journal_finalize_guard',names={journal_entries:entries,journal_lines:lines,[guard]:'r3_20_finalize_guard'};
  await run(rename(await installed('journal_entries','table'),names));
  try{
    await run(rename(await installed('journal_lines','table'),names));
    try{
      await run(rename(await installed(guard),names));
      const j=ulid(),debits=Array.from({length:20},()=>ulid()),credit=ulid();
      await header(entries,j,ulid());
      // 0033:46 would prevent the 21st ordinary line. The isolated table retains
      // the installed CHECKs, FKs and uniqueness but has no line insert trigger.
      await env.DB.batch([...debits.map(id=>line(lines,id,j,'la_cash',1,0)),line(lines,credit,j,'la_receivable',0,20)]);
      const totals=()=>stmt('SELECT COUNT(*) AS n,SUM(debit) AS debit,SUM(credit) AS credit FROM '+lines+' WHERE entry_id=?1',j).first();
      expect(await totals()).toEqual({n:21,debit:20,credit:20});
      await expect(finalize(entries,j)).rejects.toThrow(/ledger_finalize_conflict/);
      expect(await state(entries,j)).toEqual({status:'draft',posting_date:day,posted_at:null});
      await run('DELETE FROM '+lines+' WHERE id=?1',debits[0]!);await run('UPDATE '+lines+' SET credit=19 WHERE id=?1',credit);
      expect(await totals()).toEqual({n:20,debit:19,credit:19});
      await finalize(entries,j);
      expect(await state(entries,j)).toEqual({status:'posted',posting_date:day,posted_at:at});
    }finally{await run('DROP TABLE '+lines);}
  }finally{await run('DROP TABLE '+entries);}
});
it('R3-20b 0033:57 finalize rejects changing posting_date within the same open month',async()=>{
  await resetFamilies();await active('payment');
  const j=ulid();await header('journal_entries',j,ulid());
  await env.DB.batch([line('journal_lines',ulid(),j,'la_cash',100,0),line('journal_lines',ulid(),j,'la_receivable',0,100)]);
  const before=await state('journal_entries',j);
  expect(before).toEqual({status:'draft',posting_date:day,posted_at:null});
  await expect(finalize('journal_entries',j,'2026-03-02')).rejects.toThrow(/ledger_finalize_conflict/);
  expect(await state('journal_entries',j)).toEqual(before);
  await finalize('journal_entries',j);
  expect(await state('journal_entries',j)).toEqual({status:'posted',posting_date:day,posted_at:at});
});
