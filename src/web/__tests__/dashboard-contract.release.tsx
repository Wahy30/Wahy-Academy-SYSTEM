// Explicit release gate only: npx vitest run --config vitest.web.release.config.ts
// Missing implementation must fail, never skip. Not discovered by default web suite.
import { expect,it } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { DEFAULT_FILTERS,loadDashboardDemo } from '../../modules/reports/ui/dashboard/demo';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'Fictional reviewer',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const common=['metric_key','period','as_of','currency','n','n_unit','small_sample','availability','reason_code','source'];
const coverage=['eligible_families','matched_first_touch_families','organic_families','referral_families','manual_families','ambiguous_families','unknown_families','coverage_percent'];
const reasons=['missing_source','incomplete_period','zero_denominator','incomplete_attribution','missing_fx','unreconciled','insufficient_history','invalid_source','unsupported_basis','privacy_suppressed'];
it('DC-T01 release: acquisition coverage must use the corrected schema, never a paid-family denominator',async()=>{
 for(const role of ['owner','admin'] as const)for(const scenario of ['sample','unavailable'] as const){
  const rows=await loadDashboardDemo(actor(role),DEFAULT_FILTERS,scenario,new AbortController().signal),row=rows.find(r=>r.metric_key==='attribution_coverage');
  expect(row).toBeDefined();const v=row as unknown as Record<string,unknown>;
  expect(Object.keys(v).sort(),'corrected acquisition DTO not yet implemented').toEqual([...common,...coverage].sort());
  expect(v.source).toBe('attribution_acquisition');expect(v.n_unit).toBe('family');expect(v.currency).toBeNull();expect(Object.hasOwn(v,'eligible_paid_families')).toBe(false);
  if(v.availability==='unavailable'){expect(reasons).toContain(v.reason_code);for(const k of ['n','small_sample',...coverage])expect(v[k],k).toBeNull();}
 }
});
