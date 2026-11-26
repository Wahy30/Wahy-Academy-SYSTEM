// Q3 advisory planner: synthetic IDs, fixed dates, local D1 config reader.
import { env } from 'cloudflare:test';
import { describe,expect,it } from 'vitest';
import { configDefinition } from '../src/config/registry';
import { ulid } from '../src/shared/ulid';
import { OVERDUE_SETTING_KEYS,planOverdueMarkers,readOverdueSettings,type OverdueItem,type OverdueSettings } from '../src/modules/billing/overdue-planner';

const [K]=OVERDUE_SETTING_KEYS,defaults:OverdueSettings={[K]:7},at='2026-01-22T22:00:00.000Z',ms=Date.parse(at),D=86400000;
const item=(over:Partial<OverdueItem>={}):OverdueItem=>({id:'fictional_invoice',due_date:'2026-01-15',status:'open',recorded_markers:[],...over});
const marker=(due_at=at,item_id=item().id)=>({item_id,marker:'overdue',due_at,reason_code:'invoice_overdue_due'});
const empty={markers:[],skipped:[]};
const plan=(stamp:number|string,items:readonly OverdueItem[]=[item()],settings:unknown=defaults)=>planOverdueMarkers(items,new Date(stamp),settings);
describe('Q3 pure overdue planner',()=>{
  it('uses the existing Q3 registry bounds and default',()=>{
    expect(OVERDUE_SETTING_KEYS).toEqual(['finance.overdue_grace_days']);
    expect(configDefinition(K)).toMatchObject({type:'int',min:0,max:30,default:7,approval:true,decision:'Q3'});
  });
  it.each([[-D,false],[-1,false],[0,true],[1,true],[D,true]] as const)('Cairo threshold offset %i ms, due date plus seven full grace days', (offset,due)=>{
    expect(plan(ms+offset)).toEqual({markers:due?[marker()]:[],skipped:[]});
    expect(plan(ms+offset,[item({status:'partial'})])).toEqual({markers:due?[marker()]:[],skipped:[]});
  });
  it('zero grace allows the full due date, and the maximum grace is honored',()=>{
    const zero='2026-01-15T22:00:00.000Z',max='2026-02-14T22:00:00.000Z';
    for(const [grace,threshold] of [[0,zero],[30,max]] as const){
      expect(plan(Date.parse(threshold)-1,[item()],{[K]:grace})).toEqual(empty);
      expect(plan(threshold,[item()],{[K]:grace})).toEqual({markers:[marker(threshold)],skipped:[]});
    }
  });
  it.each([
    ['2026-04-23',0,'2026-04-23T22:00:00.000Z'], // midnight gap -> 01:00 Cairo
    ['2026-04-24',0,'2026-04-24T21:00:00.000Z'], // summer UTC+3
    ['2026-04-22',2,'2026-04-24T21:00:00.000Z'], // calendar grace crosses spring DST
    ['2026-10-29',0,'2026-10-29T22:00:00.000Z'], // winter UTC+2
    ['2026-10-28',2,'2026-10-30T22:00:00.000Z'], // calendar grace crosses autumn DST
    ['2028-02-28',1,'2028-02-29T22:00:00.000Z'], // leap day
    ['2026-12-31',0,'2026-12-31T22:00:00.000Z'], // year boundary
  ] as const)('calendar boundary for %s + %i grace days', (due_date,grace,threshold)=>{
    const items=[item({due_date})],settings={[K]:grace};
    expect(plan(Date.parse(threshold)-1,items,settings)).toEqual(empty);
    expect(plan(threshold,items,settings)).toEqual({markers:[marker(threshold)],skipped:[]});
  });
  it('ignores paid/void/unknown and future invoices, keeps original threshold on catch-up',()=>{
    const items=[item({id:'paid',status:'paid'}),item({id:'void',status:'void'}),item({id:'unknown',status:'other'}),item({id:'future',due_date:'2026-02-01'}),item({id:'partial',status:'partial'})];
    expect(plan(ms+2*D,items)).toEqual({markers:[marker(at,'partial')],skipped:[]});
    expect(plan(ms+100*D,items.slice(0,3))).toEqual(empty);
  });
  it('same inputs yield same plan, recorded history suppresses replay across time, grace and status changes',()=>{
    const history=Object.freeze([]) as readonly 'overdue'[],items=Object.freeze([Object.freeze(item({recorded_markers:history}))]),settings=Object.freeze({...defaults}),now=new Date(ms);
    const first=planOverdueMarkers(items,now,settings);
    expect(first).toEqual({markers:[marker()],skipped:[]});expect(planOverdueMarkers(items,now,settings)).toEqual(first);
    expect(now.getTime()).toBe(ms);expect(items[0]!.recorded_markers).toEqual([]);
    const recorded=Object.freeze([Object.freeze(item({status:'partial',recorded_markers:Object.freeze(['overdue'] as const)}))]);
    for(const grace of [0,7,30])expect(plan(ms+100*D,recorded,{[K]:grace})).toEqual(empty);
    expect(plan(ms-D,recorded)).toEqual(empty);
  });
  it('invalid effective settings and clocks fail closed without throwing',()=>{
    for(const settings of [undefined,null,{},[],{[K]:-1},{[K]:31},{[K]:1.5},{[K]:NaN},{[K]:Infinity},{[K]:'7'},{[K]:true},Object.create(defaults)])
      expect(planOverdueMarkers([item()],new Date(ms),settings)).toEqual({markers:[],skipped:[{reason_code:'invalid_settings'}]});
    for(const clock of [new Date(NaN),null,undefined,ms,at,{getTime:()=>ms}])
      expect(planOverdueMarkers([item()],clock as Date,defaults)).toEqual({markers:[],skipped:[{reason_code:'invalid_clock'}]});
  });
  it('invalid dates and marker history, duplicate IDs and blank IDs fail closed; valid rows still plan',()=>{
    const items=[item({id:'bad',due_date:'2026-02-30'}),item({id:'timestamp',due_date:at}),item({id:'overflow',due_date:'9999-12-31'}),item({id:'history',recorded_markers:['other'] as unknown as readonly 'overdue'[]}),item({id:'missing',recorded_markers:undefined as unknown as readonly 'overdue'[]}),item({id:'duplicate'}),item({id:'duplicate',status:'paid'}),item({id:'duplicate'}),item({id:' '}),item({id:'valid'})];
    expect(plan(ms,items)).toEqual({markers:[marker(at,'valid')],skipped:[
      {item_id:'bad',reason_code:'invalid_due_date'},{item_id:'timestamp',reason_code:'invalid_due_date'},{item_id:'overflow',reason_code:'invalid_due_date'},
      {item_id:'history',reason_code:'invalid_marker_history'},{item_id:'missing',reason_code:'invalid_marker_history'},{item_id:'duplicate',reason_code:'duplicate_item'},{item_id:'',reason_code:'invalid_item'},
    ]});
  });
  it('uses the actual shared settings reader without mutating settings, events, money or tasks',async()=>{
    const db=env.DB,stamp='2026-01-15T12:00:00.000Z',clear=()=>db.prepare('DELETE FROM settings WHERE key=?1').bind(K).run();
    const set=async(raw:string,deleted=false)=>{await clear();await db.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?4,?5)').bind(ulid(),K,raw,stamp,deleted?stamp:null).run();};
    const snapshot=()=>Promise.all(['settings','invoices','invoice_lines','invoice_issuances','payments','payment_allocations','payment_requests','tasks','events','audit_log'].map(async t=>(await db.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results));
    await clear();
    try{
      for(const [raw,expected,deleted] of [[null,7,false],['0',0,false],['30',30,false],['31',7,false],['"3"',7,false],['{',7,false],['2',7,true]] as const){
        if(raw!==null)await set(raw,deleted);
        const before=await snapshot(),settings=await readOverdueSettings(db);
        expect(settings).toEqual({[K]:expected});expect(plan(ms+100*D,[item()],settings).markers).toHaveLength(1);
        expect(await snapshot()).toEqual(before);
      }
    }finally{await clear();}
  });
  it('DB read failure propagates rather than inventing a plan',async()=>{
    const db={prepare:()=>{throw new Error('fictional read failure');}} as unknown as D1Database;
    await expect(readOverdueSettings(db)).rejects.toThrow('fictional read failure');
  });
});
