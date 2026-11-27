import { ApiError } from '../../contracts/api';
import type { PrioritySignal } from './priority-policy';
// Closed immutable synthetic cases only. Never accept actual family IDs or caller-supplied signals at the service boundary.
const FIXTURES={
 demo_hot:['schedule_confirmed','trial_requested','price_inquiry'],
 demo_warm:['price_inquiry','quick_response'],
 demo_cold:['followup_unanswered'],
 demo_optout:['schedule_confirmed','trial_requested','contact_opt_out'],
 demo_refused:['schedule_confirmed','trial_requested','contact_refused'],
 demo_conflict:['schedule_confirmed','price_objection'],
 demo_empty:[],
 demo_declined:['interest_declined']
} as const satisfies Record<string,readonly PrioritySignal[]>;
for(const f of Object.values(FIXTURES))Object.freeze(f);Object.freeze(FIXTURES);
export type PriorityFixture=keyof typeof FIXTURES;
export function priorityFixture(input:unknown):{key:PriorityFixture;signals:readonly PrioritySignal[]}{
 if(typeof input!=='string'||!Object.prototype.hasOwnProperty.call(FIXTURES,input))throw new ApiError('validation','unsupported synthetic priority fixture');
 const key=input as PriorityFixture;return {key,signals:FIXTURES[key]};
}
