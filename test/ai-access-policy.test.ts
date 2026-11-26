// AI-A0: conceptual field keys and fictional opaque subjects only.
import { describe, expect, it } from 'vitest';
import { ROLES, type Role } from '../src/contracts/types';
import { ACCESS_LEVELS, FIELD_POLICY, MIN_AGGREGATE_GROUP_SIZE, isFieldKey, type AccessLevel, type FieldKey } from '../src/modules/assistant/field-policy';
import { resolveFieldAccess, evaluateAggregateRelease, type FieldAccessInput, type FieldAccessMatrix } from '../src/modules/assistant/access-policy';

const input=(field:FieldKey,role:Role='owner',level:AccessLevel='full',settings?:FieldAccessMatrix):FieldAccessInput=>({role,field,rbac:{role,field,scopeAllowed:true,level},settings,processing:{role,field,level:'full'}});
const deny={level:'denied',projection:'none'};
const members=(from:number,to:number)=>Array.from({length:to-from+1},(_,i)=>'fictional_'+(i+from));
const cell=(releaseKey:string,subjects:readonly string[])=>({releaseKey,subjects});
describe('AI-A0 field policy: independent ceilings and projections',()=>{
  it('pins all levels and immutable field defaults',()=>{
    expect(ACCESS_LEVELS).toEqual(['denied','aggregate','redacted','full']);
    expect(Object.isFrozen(FIELD_POLICY)).toBe(true);expect(Object.values(FIELD_POLICY).every(Object.isFrozen)).toBe(true);
    expect(resolveFieldAccess(input('report.period'))).toEqual({level:'full',projection:'full_value'});
    expect(resolveFieldAccess(input('report.revenue_total'))).toEqual({level:'aggregate',projection:'aggregate_only'});
  });
  it.each(['family.name','student.name','teacher.name','staff.name'] as const)('%s defaults to first name only, even when settings request full',field=>{
    expect(resolveFieldAccess(input(field))).toEqual({level:'redacted',projection:'first_name_only'});
    expect(resolveFieldAccess(input(field,'owner','full',{owner:{[field]:'full'}}))).toEqual({level:'redacted',projection:'first_name_only'});
    expect(resolveFieldAccess(input(field,'owner','aggregate'))).toEqual({level:'aggregate',projection:'aggregate_only'});
    expect(resolveFieldAccess(input(field,'owner','denied'))).toEqual(deny);
  });
  it.each([
    'family.phone','family.email','student.phone','student.email','teacher.phone','teacher.email','staff.phone','staff.email',
    'family.personal_notes','student.personal_notes','teacher.personal_notes','staff.personal_notes','security.password','security.secret',
  ] as const)('%s is hard denied even with all other layers full',field=>{
    for(const role of ROLES)expect(resolveFieldAccess(input(field,role,'full',{[role]:{[field]:'full'}}))).toEqual(deny);
  });
  it.each(ROLES)('never widens RBAC for %s, exhaustively across levels',role=>{
    for(const rbac of ACCESS_LEVELS)for(const configured of ACCESS_LEVELS)for(const processing of ACCESS_LEVELS){
      const field='report.period',v=input(field,role,rbac,{[role]:{[field]:configured}});
      v.processing={role,field,level:processing};
      const expected=ACCESS_LEVELS[Math.min(ACCESS_LEVELS.indexOf(rbac),ACCESS_LEVELS.indexOf(configured),ACCESS_LEVELS.indexOf(processing))];
      expect(resolveFieldAccess(v).level).toBe(expected);
    }
  });
  it('processing can deny or narrow even owner access; settings cannot widen the hard ceiling',()=>{
    const v=input('family.name','owner','full',{owner:{'family.name':'full'}});
    expect(resolveFieldAccess({...v,processing:{role:'owner',field:'family.name',level:'denied'}})).toEqual(deny);
    expect(resolveFieldAccess({...v,processing:{role:'owner',field:'family.name',level:'aggregate'}})).toEqual({level:'aggregate',projection:'aggregate_only'});
    expect(resolveFieldAccess(v)).toEqual({level:'redacted',projection:'first_name_only'});
    const period=input('report.period','owner','redacted',{owner:{'report.period':'full'}});
    expect(resolveFieldAccess(period)).toEqual({level:'redacted',projection:'redacted_value'});
  });
  it('staff and teacher pay/performance are independent fields and settings are role-specific',()=>{
    const matrix:FieldAccessMatrix={owner:{'staff.pay':'denied','teacher.performance':'denied'},admin:{'staff.performance':'denied','teacher.pay':'denied'}};
    for(const [role,field,level] of [
      ['owner','staff.pay','denied'],['owner','staff.performance','aggregate'],['owner','teacher.pay','aggregate'],['owner','teacher.performance','denied'],
      ['admin','staff.pay','aggregate'],['admin','staff.performance','denied'],['admin','teacher.pay','denied'],['admin','teacher.performance','aggregate'],
    ] as const)expect(resolveFieldAccess(input(field,role,'full',matrix)).level).toBe(level);
    for(const field of ['staff.pay','staff.performance','teacher.pay','teacher.performance'] as const)expect(resolveFieldAccess(input(field,'owner','full',{owner:{[field]:'full'}}))).toEqual({level:'aggregate',projection:'aggregate_only'});
  });
  it('missing, mismatched and invalid authorization or scope decisions fail closed',()=>{
    const v=input('report.period','sales');
    for(const rbac of [null,{}, {role:'owner',field:v.field,scopeAllowed:true,level:'full'}, {role:v.role,field:'family.name',scopeAllowed:true,level:'full'},
      {role:v.role,field:v.field,scopeAllowed:false,level:'full'}, {role:v.role,field:v.field,scopeAllowed:1,level:'full'}, {role:v.role,field:v.field,scopeAllowed:true,level:'unknown'}])
      expect(resolveFieldAccess({...v,rbac})).toEqual(deny);
    for(const processing of [undefined,null,{}, {role:'owner',field:v.field,level:'full'}, {role:v.role,field:'family.name',level:'full'}, {role:v.role,field:v.field,level:'unknown'}])
      expect(resolveFieldAccess({...v,processing})).toEqual(deny);
    for(const role of [undefined,'service','constructor'])expect(resolveFieldAccess({...v,role})).toEqual(deny);
    for(const field of ['unknown','constructor','__proto__','family.full_name'])expect(resolveFieldAccess({...v,field})).toEqual(deny);
  });
  it('uses defaults for absent settings, denies malformed settings and does not accept inherited grants',()=>{
    const v=input('report.period','owner');
    for(const settings of [undefined,{}, {sales:{'report.period':'denied'}}, {owner:{}}])expect(resolveFieldAccess({...v,settings}).level).toBe('full');
    for(const settings of [null,[],false,{owner:null},{owner:[]},{owner:{'report.period':'FULL'}},{owner:{'report.period':true}},Object.create({owner:{'report.period':'full'}}),{owner:Object.create({'report.period':'full'})}])
      expect(resolveFieldAccess({...v,settings})).toEqual(deny);
    expect(resolveFieldAccess({...v,settings:{owner:{'report.period':'denied'}}})).toEqual(deny);
  });
});
describe('AI-A0 aggregate release: suppression and conservative anti-differencing',()=>{
  it('requires five distinct privacy units and never returns suppressed counts or subject IDs',()=>{
    expect(MIN_AGGREGATE_GROUP_SIZE).toBe(5);
    for(const n of [0,1,2,3,4])expect(evaluateAggregateRelease(cell('small',members(1,n)),[])).toEqual({allowed:false,reason:'small_cell'});
    expect(evaluateAggregateRelease(cell('duplicates',['fictional_1','fictional_2','fictional_3','fictional_4','fictional_4']),[])).toEqual({allowed:false,reason:'small_cell'});
    expect(evaluateAggregateRelease(cell('five',members(1,5)),[])).toEqual({allowed:true,replay:false});
  });
  it('rejects overlapping reports even if both cells pass minimum size, including totals and subtraction by one',()=>{
    const prior=cell('prior',members(1,6));
    for(const subjects of [members(1,5),members(2,7),members(6,10),members(1,6),members(1,12)])
      expect(evaluateAggregateRelease(cell('different',subjects),[prior])).toEqual({allowed:false,reason:'overlap'});
    expect(evaluateAggregateRelease(cell('disjoint',members(7,11)),[prior])).toEqual({allowed:true,replay:false});
    expect(evaluateAggregateRelease(cell('total',members(1,12)),[cell('part_a',members(1,6)),cell('part_b',members(7,12))])).toEqual({allowed:false,reason:'overlap'});
  });
  it('permits exact repeat only with same release key and identical distinct subject set',()=>{
    const prior=cell('same_result',members(1,6)),reordered=cell('same_result',[...members(1,6)].reverse());
    expect(evaluateAggregateRelease(reordered,[prior])).toEqual({allowed:true,replay:true});
    expect(evaluateAggregateRelease(cell('same_result',members(2,7)),[prior])).toEqual({allowed:false,reason:'release_conflict'});
    expect(evaluateAggregateRelease(cell('same_result',members(7,12)),[prior])).toEqual({allowed:false,reason:'release_conflict'});
    expect(evaluateAggregateRelease(reordered,[prior,cell('other',members(6,11))])).toEqual({allowed:false,reason:'overlap'});
  });
  it('fails closed for invalid release descriptors and missing or corrupt history',()=>{
    const c=cell('valid',members(1,5));
    for(const candidate of [null,{},cell('',members(1,5)),cell('bad key',members(1,5)),cell('key',['bad subject']),{releaseKey:'key',subjects:[1,2,3,4,5]}])
      expect(evaluateAggregateRelease(candidate,[])).toEqual({allowed:false,reason:'invalid_release'});
    for(const history of [undefined,null,{},[{}],[cell('small_prior',members(10,13))]])
      expect(evaluateAggregateRelease(c,history)).toEqual({allowed:false,reason:'history_unavailable'});
  });
});

describe('AI-A0 mutation hardening: field membership and hard privacy ceiling',()=>{
  const matching=(field:string):FieldAccessInput=>({
    role:'owner',field,rbac:{role:'owner',field,scopeAllowed:true,level:'full'},
    settings:{owner:{[field]:'full'}},processing:{role:'owner',field,level:'full'},
  });
  it('unknown field with matching authorization and settings is denied, not thrown',()=>{
    const field='fictional.unknown_field';
    expect(isFieldKey(field)).toBe(false);
    expect(resolveFieldAccess(matching(field))).toEqual(deny);
  });
  it.each(['toString','constructor','__proto__','hasOwnProperty','valueOf'])('rejects inherited field %s even with matching decisions',field=>{
    expect(isFieldKey(field)).toBe(false);
    expect(resolveFieldAccess(matching(field))).toEqual(deny);
  });
  it('pins every hard-denied key independently of the policy under test, then checks every denied default across roles',()=>{
    const expected=[
      'family.phone','family.email','student.phone','student.email','teacher.phone','teacher.email','staff.phone','staff.email',
      'family.personal_notes','student.personal_notes','teacher.personal_notes','staff.personal_notes','security.password','security.secret',
    ] as const;
    const blocked=Object.keys(FIELD_POLICY).filter(isFieldKey).filter(key=>FIELD_POLICY[key].default==='denied');
    expect([...blocked].sort()).toEqual([...expected].sort());
    for(const field of expected){
      expect(isFieldKey(field)).toBe(true);
      expect(FIELD_POLICY[field]).toMatchObject({default:'denied',ceiling:'denied'});
    }
    for(const field of blocked)for(const role of ROLES){
      const v=input(field,role,'full',{[role]:{[field]:'full'}});
      expect(resolveFieldAccess(v)).toEqual(deny);
    }
  });
});
describe('AI-A0 mutation hardening: exact release membership and opaque boundaries',()=>{
  it('same release key cannot replay a strict subset or superset, even with five or more distinct subjects',()=>{
    const prior=cell('same_release',members(1,10));
    expect(evaluateAggregateRelease(cell(prior.releaseKey,members(1,5)),[prior])).toEqual({allowed:false,reason:'release_conflict'});
    expect(evaluateAggregateRelease(cell(prior.releaseKey,members(1,15)),[prior])).toEqual({allowed:false,reason:'release_conflict'});
    expect(evaluateAggregateRelease(cell(prior.releaseKey,[...prior.subjects].reverse()),[prior])).toEqual({allowed:true,replay:true});
  });
  it('opaque release keys and subject identifiers accept 128 characters and reject 129 independently',()=>{
    const key128='a'.repeat(128),key129='a'.repeat(129),subject128='b'.repeat(128),subject129='b'.repeat(129);
    const valid=cell(key128,[...members(1,4),subject128]);
    expect(evaluateAggregateRelease(valid,[])).toEqual({allowed:true,replay:false});
    expect(evaluateAggregateRelease(valid,[valid])).toEqual({allowed:true,replay:true});
    expect(evaluateAggregateRelease(cell(key129,valid.subjects),[])).toEqual({allowed:false,reason:'invalid_release'});
    expect(evaluateAggregateRelease(cell(key128,[...members(1,4),subject129]),[])).toEqual({allowed:false,reason:'invalid_release'});
    expect(evaluateAggregateRelease(valid,[cell(key129,members(6,10))])).toEqual({allowed:false,reason:'history_unavailable'});
    expect(evaluateAggregateRelease(valid,[cell('prior',[...members(6,9),subject129])])).toEqual({allowed:false,reason:'history_unavailable'});
  });
  it('strict pilot overlap fence prevents three-report differencing despite every pairwise difference passing the threshold',()=>{
    const a=cell('report_a',members(1,10)),b=cell('report_b',members(11,20)),c=cell('report_c',members(1,21));
    expect(evaluateAggregateRelease(a,[])).toEqual({allowed:true,replay:false});
    expect(evaluateAggregateRelease(b,[a])).toEqual({allowed:true,replay:false});
    // A and B are disjoint; C includes both plus one. Pairwise differences are large,
    // but C - A - B would expose the contribution of fictional_21 alone.
    for(const [left,right] of [[a,b],[a,c],[b,c]] as const){
      const l=new Set(left.subjects),r=new Set(right.subjects);
      const differences=[[...l].filter(id=>!r.has(id)).length,[...r].filter(id=>!l.has(id)).length];
      expect(differences.every(n=>n===0||n>=MIN_AGGREGATE_GROUP_SIZE)).toBe(true);
      expect(differences[0]!+differences[1]!).toBeGreaterThanOrEqual(MIN_AGGREGATE_GROUP_SIZE);
    }
    expect(evaluateAggregateRelease(c,[a,b])).toEqual({allowed:false,reason:'overlap'});
  });
});
