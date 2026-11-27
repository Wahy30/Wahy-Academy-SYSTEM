import type { AudienceSupport } from '../families/audience-eligibility-queries';
import { AUDIENCE_MIN_DEFAULT,AUDIENCE_MIN_MAX } from './audience-settings';
import { conflict } from './audience-validation';
export function audienceRelease(r:AudienceSupport){
 const k=r.minimum;if(k===null||!Number.isSafeInteger(k)||k<AUDIENCE_MIN_DEFAULT||k>AUDIENCE_MIN_MAX)return conflict('audience privacy setting unavailable');
 // Every allowed filter is a union of disjoint atoms. If ANY occupied atom is small, suppress ALL counts.
 // Never expose a zero/small count, excluded count, margin, raw IDs or atom size to the caller.
 if(r.min_cell===null||r.min_cell<k||!Number.isSafeInteger(r.candidate_count)||r.candidate_count<k)return {audience_suppressed:true as const};
 return {audience_suppressed:false as const,audience_member_count:r.candidate_count};
}
