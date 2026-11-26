// Q15: fixed-clock pure planner, fictional identifiers only.
import { describe, expect, it } from 'vitest';
import { configDefinition } from '../src/config/registry';
import { REVIEW_MARKER_SETTING_KEYS, planReviewMarkers, readReviewMarkerSettings, type ReviewItem, type ReviewMarkerKind, type ReviewMarkerSettings } from '../src/modules/billing/review-markers';

const [R,E,L]=REVIEW_MARKER_SETTING_KEYS,H=3600000,D=24*H,created='2026-01-15T12:00:00.000Z',ms=Date.parse(created);
const defaults:ReviewMarkerSettings={[R]:24,[E]:3,[L]:7};
const clock=(age:number)=>new Date(ms+age);
const item=(over:Partial<ReviewItem>={}):ReviewItem=>({id:'fictional_request',created_at:created,status:'pending',recorded_markers:[],...over});
const marker=(kind:ReviewMarkerKind,age:number,id=item().id)=>({item_id:id,marker:kind,due_at:clock(age).toISOString(),reason_code:'review_'+kind+'_due'});
const plan=(age:number,items:readonly ReviewItem[]=[item()],settings:unknown=defaults)=>planReviewMarkers(items,clock(age),settings);
describe('Q15 pure review-marker planner',()=>{
  it('reuses precisely the three registry keys and their unconfirmed defaults',()=>{
    expect(REVIEW_MARKER_SETTING_KEYS).toEqual(['payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days']);
    expect(REVIEW_MARKER_SETTING_KEYS.map(k=>configDefinition(k).default)).toEqual([24,3,7]);
  });
  it.each([[D-1,[]],[D,[marker('reminder',D)]],[3*D-1,[marker('reminder',D)]],[3*D,[marker('escalation',3*D)]],[7*D-1,[marker('escalation',3*D)]],[7*D,[marker('late',7*D)]]] as const)('UTC boundary at age %s milliseconds', (age,expected)=>{
    expect(plan(age)).toEqual({markers:expected,skipped:[]});
  });
  it('each threshold uses configured hours/days, not hardcoded defaults or local calendar dates',()=>{
    const s:ReviewMarkerSettings={[R]:48,[E]:4,[L]:9};
    for(const [age,expected] of [[2*D-1,[]],[2*D,[marker('reminder',2*D)]],[4*D-1,[marker('reminder',2*D)]],[4*D,[marker('escalation',4*D)]],[9*D-1,[marker('escalation',4*D)]],[9*D,[marker('late',9*D)]]] as const)
      expect(plan(age,[item()],s)).toEqual({markers:expected,skipped:[]});
  });
  it('normal progression emits each kind only once with supplied recorded history',()=>{
    let history:ReviewMarkerKind[]=[];
    for(const [age,kind] of [[D,'reminder'],[3*D,'escalation'],[7*D,'late']] as const){
      const current=item({recorded_markers:history}),result=plan(age,[current]);
      expect(result).toEqual({markers:[marker(kind,age)],skipped:[]});
      history=[...history,kind];
      expect(plan(age,[item({recorded_markers:history})])).toEqual({markers:[],skipped:[]});
      expect(plan(age+1,[item({recorded_markers:history})])).toEqual({markers:[],skipped:[]});
    }
  });
  it('downtime emits only highest due, then never backfills missed lower markers',()=>{
    const escalation=plan(5*D);expect(escalation.markers).toEqual([marker('escalation',3*D)]);
    const history=item({recorded_markers:['escalation']});
    expect(plan(6*D,[history]).markers).toEqual([]);
    expect(plan(7*D,[history]).markers).toEqual([marker('late',7*D)]);
    const veryOld=plan(365*D);expect(veryOld).toEqual({markers:[marker('late',7*D)],skipped:[]});
    expect(plan(366*D,[item({recorded_markers:['late']})]).markers).toEqual([]);
    expect(plan(8*D,[item({recorded_markers:['reminder']})]).markers).toEqual([marker('late',7*D)]);
    expect(plan(8*D,[item({recorded_markers:['late','late']})]).markers).toEqual([]);
  });
  it('higher recorded markers also suppress lower ones after settings changes or clock rollback',()=>{
    expect(plan(D,[item({recorded_markers:['escalation']})])).toEqual({markers:[],skipped:[]});
    expect(plan(3*D,[item({recorded_markers:['late']})])).toEqual({markers:[],skipped:[]});
    expect(plan(8*D,[item({recorded_markers:['late']})],{...defaults,[L]:10})).toEqual({markers:[],skipped:[]});
  });
  it('only pending items; deterministic order, no mutation of frozen inputs, no decision or financial fields',()=>{
    const items=Object.freeze([Object.freeze(item({id:'old',recorded_markers:Object.freeze([])})),Object.freeze(item({id:'new',created_at:clock(6*D).toISOString(),recorded_markers:Object.freeze([])})),item({id:'confirmed',status:'confirmed'}),item({id:'rejected',status:'rejected'}),item({id:'other',status:'unknown'})].map(value=>Object.freeze(value)));
    const now=clock(7*D),s=Object.freeze({...defaults}),before=JSON.stringify(items),first=planReviewMarkers(items,now,s);
    expect(first).toEqual({markers:[marker('late',7*D,'old'),marker('reminder',7*D,'new')],skipped:[]});
    expect(planReviewMarkers(items,now,s)).toEqual(first);expect(JSON.stringify(items)).toBe(before);expect(now.getTime()).toBe(ms+7*D);
    expect(first.markers.every(m=>Object.keys(m).sort().join(',')==='due_at,item_id,marker,reason_code')).toBe(true);
    expect(planReviewMarkers([],now,s)).toEqual({markers:[],skipped:[]});
  });
  it.each([
    null,undefined,[],{}, {[R]:24,[E]:3}, {...defaults,[R]:0},{...defaults,[R]:169},{...defaults,[R]:24.5},{...defaults,[R]:'24'},{...defaults,[R]:NaN},{...defaults,[R]:Infinity},
    {...defaults,[E]:0},{...defaults,[E]:31},{...defaults,[E]:true},{...defaults,[L]:0},{...defaults,[L]:91},{...defaults,[L]:7.5},
    {...defaults,[R]:72},{...defaults,[R]:73},{...defaults,[E]:7},{...defaults,[E]:8},
    Object.create(defaults)
  ].map(settings=>[settings] as const))('invalid or inverted effective settings fail closed: %j',settings=>{
    // Pass explicitly: helper plan's default parameter would turn undefined into valid defaults.
    expect(planReviewMarkers([item()],clock(100*D),settings)).toEqual({markers:[],skipped:[{reason_code:'invalid_settings'}]});
  });
  it('invalid clock, malformed/future timestamp, missing/unknown history and duplicate IDs fail closed',()=>{
    expect(planReviewMarkers([item()],new Date(NaN),defaults)).toEqual({markers:[],skipped:[{reason_code:'invalid_clock'}]});
    const items=[
      item({id:'bad_date',created_at:'not-a-date'}),item({id:'offset',created_at:'2026-01-15T14:00:00+02:00'}),
      item({id:'normalized',created_at:'2026-02-30T12:00:00.000Z'}),item({id:'future',created_at:clock(8*D).toISOString()}),
      item({id:'bad_history',recorded_markers:['unknown'] as unknown as ReviewMarkerKind[]}),item({id:'missing_history',recorded_markers:undefined as unknown as ReviewMarkerKind[]}),
      item({id:'duplicate'}),item({id:'duplicate',status:'confirmed'}),item({id:'duplicate'}),
      item({id:' '}),item({id:'valid'}),
    ];
    expect(plan(7*D,items)).toEqual({markers:[marker('late',7*D,'valid')],skipped:[
      {item_id:'bad_date',reason_code:'invalid_created_at'},{item_id:'offset',reason_code:'invalid_created_at'},{item_id:'normalized',reason_code:'invalid_created_at'},
      {item_id:'future',reason_code:'future_created_at'},{item_id:'bad_history',reason_code:'invalid_marker_history'},{item_id:'missing_history',reason_code:'invalid_marker_history'},
      {item_id:'duplicate',reason_code:'duplicate_item'},{item_id:'',reason_code:'invalid_item'},
    ]});
  });
});
describe('Q15 settings reader (read-only, shared registry semantics)',()=>{
  const reader=(rows:readonly {key:string;value_json:string}[])=>{
    const sql:string[]=[],bindings:unknown[][]=[];
    const db={prepare:(query:string)=>{sql.push(query);return {bind:(...args:unknown[])=>{bindings.push(args);return {all:async()=>({results:rows})};}};}} as unknown as D1Database;
    return {db,sql,bindings};
  };
  it('one registry read for existing keys, resolved values feed the pure planner',async()=>{
    const {db,sql,bindings}=reader([{key:R,value_json:'48'},{key:E,value_json:'4'},{key:L,value_json:'9'}]);
    const s=await readReviewMarkerSettings(db);expect(s).toEqual({[R]:48,[E]:4,[L]:9});
    expect(sql).toHaveLength(1);expect(sql[0]).toMatch(/^SELECT\b/i);expect(bindings).toEqual([[JSON.stringify(REVIEW_MARKER_SETTING_KEYS)]]);
    expect(plan(4*D,[item()],s).markers).toEqual([marker('escalation',4*D)]);
  });
  it('shared reader defaults missing/malformed stored values; inverted effective values still fail closed',async()=>{
    expect(await readReviewMarkerSettings(reader([]).db)).toEqual(defaults);
    expect(await readReviewMarkerSettings(reader([{key:R,value_json:'invalid'}]).db)).toEqual(defaults);
    const s=await readReviewMarkerSettings(reader([{key:R,value_json:'72'}]).db);
    expect(plan(7*D,[item()],s)).toEqual({markers:[],skipped:[{reason_code:'invalid_settings'}]});
  });
  it('propagates database errors; no fabricated settings or markers on read failure',async()=>{
    const db={prepare:()=>{throw new Error('fictional read failure');}} as unknown as D1Database;
    await expect(readReviewMarkerSettings(db)).rejects.toThrow('fictional read failure');
  });
});

describe('Q15 mutation hardening: independent registry bounds and runtime clock type',()=>{
  it.each([
    ['reminder below minimum',{[R]:0,[E]:8,[L]:90}],
    ['reminder above maximum',{[R]:169,[E]:8,[L]:90}],
    ['escalation above maximum',{[R]:24,[E]:31,[L]:90}],
    ['late above maximum',{[R]:24,[E]:30,[L]:91}],
  ] as const)('rejects %s even with strictly increasing elapsed thresholds',(_label,s)=>{
    expect(s[R]*H).toBeLessThan(s[E]*D);expect(s[E]*D).toBeLessThan(s[L]*D);
    expect(plan(100*D,[item()],s)).toEqual({markers:[],skipped:[{reason_code:'invalid_settings'}]});
  });
  it('accepts registry endpoints when ordering permits, rejects zero-day escalation and late',()=>{
    expect(plan(100*D,[item()],{[R]:168,[E]:30,[L]:90})).toEqual({markers:[marker('late',90*D)],skipped:[]});
    expect(plan(100*D,[item()],{[R]:1,[E]:1,[L]:2})).toEqual({markers:[marker('late',2*D)],skipped:[]});
    // Zero-day escalation/late cannot also satisfy strict ordering with the other positive bounds.
    for(const s of [{[R]:24,[E]:0,[L]:90},{[R]:24,[E]:30,[L]:0}])
      expect(plan(100*D,[item()],s)).toEqual({markers:[],skipped:[{reason_code:'invalid_settings'}]});
  });
  it.each([
    ['ISO string',clock(100*D).toISOString()],['null',null],['undefined',undefined],
    ['plain object',{}],['date-like object',{getTime:()=>ms+100*D}],
    ['numeric timestamp',ms+100*D],
  ] as const)('rejects non-Date clock (%s) without throwing',(_label,now)=>{
    expect(planReviewMarkers([item()],now as unknown as Date,defaults)).toEqual({markers:[],skipped:[{reason_code:'invalid_clock'}]});
  });
});
