import type {Permission,Scope} from './permissions';
export const ENTITY_TYPES = ['invoice', 'invoice_draft', 'family', 'child', 'subscription', 'trial', 'teacher', 'payment', 'credit_note'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];
export const CHATTER_DOMAIN: Record<EntityType, { read: Permission; post: Permission }> = {
  invoice: { read: 'billing.read', post: 'billing.notes' },
  invoice_draft: { read: 'billing.read', post: 'billing.notes' },
  payment: { read: 'billing.read', post: 'billing.notes' },
  credit_note: { read: 'billing.read', post: 'billing.notes' },
  family: { read: 'families.read', post: 'families.write' },
  child: { read: 'families.read', post: 'families.write' },
  subscription: { read: 'subscriptions.read', post: 'subscriptions.write' },
  trial: { read: 'trials.read', post: 'trials.write' },
  teacher: { read: 'teachers.read', post: 'teachers.write' },
};
export function isChatterEntity(value:unknown):value is EntityType{return typeof value==='string'&&(ENTITY_TYPES as readonly string[]).includes(value);}
/** UI capability only; the server still checks the record itself. Unsupported scopes never widen the domain. */
export function chatterCapability(entity:unknown,scope:(permission:Permission)=>Scope|null,write=false):boolean{
  if(!isChatterEntity(entity))return false;
  const domain=CHATTER_DOMAIN[entity],permissions:Permission[]=['chatter.read',domain.read];if(write)permissions.push('chatter.post',domain.post);
  return permissions.every(permission=>{const value=scope(permission);return value==='all'||(value==='own'&&!['invoice','invoice_draft','payment','credit_note'].includes(entity));});
}
