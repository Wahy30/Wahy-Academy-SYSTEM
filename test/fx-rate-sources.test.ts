import { describe,expect,it } from 'vitest';
import { FX_SOURCES,scaleRate,decideRate,isStale,isFutureDate,pctDiff } from '../src/modules/billing/fx-rate-sources';
const [er,jd,pg]=FX_SOURCES;
describe('M42/M43 fx rate sources and validation',()=>{
  it('has a fixed list with the required attribution and no mutable entries',()=>{
    expect(FX_SOURCES.map(s=>s.code)).toEqual(['open_er_api','fawaz_jsdelivr','fawaz_pages']);
    expect(er!.attribution!.url).toBe('https://www.exchangerate-api.com');
    expect(Object.isFrozen(FX_SOURCES)).toBe(true);
  });
  it('parses each source payload shape and rejects bad shapes',()=>{
    expect(er!.parse({result:'success',rates:{EGP:48.5}})).toBe(48.5);
    expect(er!.parse({result:'error',rates:{EGP:48.5}})).toBeNull();
    expect(jd!.parse({usd:{egp:48.4}})).toBe(48.4);
    expect(pg!.parse({usd:{egp:'48'}})).toBeNull();
    expect(pg!.parse(null)).toBeNull();
  });
  it('scales to 1e6 and rejects zero, negative, non-numeric and outside 5-500',()=>{
    expect(scaleRate(48.123456)).toBe(48_123_456);
    for(const bad of [0,-1,'48',NaN,Infinity,4.99,500.01,null,undefined])expect(scaleRate(bad)).toBeNull();
    expect(scaleRate(5)).toBe(5_000_000);expect(scaleRate(500)).toBe(500_000_000);
  });
  it('accepts two sources within 1%, holds on disagreement or a single source',()=>{
    expect(decideRate([{code:'a',rate_scaled:48_000_000},{code:'b',rate_scaled:48_400_000}],null)).toEqual({status:'accepted',rate_scaled:48_000_000,sources:['a','b']});
    expect(decideRate([{code:'a',rate_scaled:48_000_000},{code:'b',rate_scaled:48_600_000}],null)).toMatchObject({status:'held',reason:'sources_disagree',alert:true});
    expect(decideRate([{code:'a',rate_scaled:48_000_000}],null)).toMatchObject({status:'held',reason:'no_valid_source'});
    expect(decideRate([],null)).toMatchObject({status:'held'});
  });
  it('uses the backup when the second source disagrees but the third agrees',()=>{
    expect(decideRate([{code:'a',rate_scaled:48_000_000},{code:'b',rate_scaled:60_000_000},{code:'c',rate_scaled:48_100_000}],null)).toMatchObject({status:'accepted',sources:['a','c']});
  });
  it('holds a jump over 3% until the owner confirms, accepts exactly 3%',()=>{
    const v=[{code:'a',rate_scaled:103_000_000},{code:'b',rate_scaled:103_000_000}];
    expect(decideRate(v,100_000_000)).toMatchObject({status:'accepted'});
    expect(decideRate(v,99_999_999)).toMatchObject({status:'held',reason:'jump_over_3pct_needs_owner'});
    expect(pctDiff(103,100)).toBeCloseTo(3);
  });
  it('is stale after 5 days and rejects future dates',()=>{
    expect(isStale(null,'2026-12-10')).toBe(true);
    expect(isStale('2026-12-05','2026-12-10')).toBe(false);
    expect(isStale('2026-12-04','2026-12-10')).toBe(true);
    expect(isFutureDate('2026-12-11','2026-12-10')).toBe(true);expect(isFutureDate('2026-12-10','2026-12-10')).toBe(false);
  });
});
