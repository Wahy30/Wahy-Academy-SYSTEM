import type {Permission,Scope} from './permissions';
// طلب أحمد ٧ ديسمبر ٢٠٢٦: الساتر لكل النظام مش الفواتير بس. النوع مش موجود هنا = مفيش ساتر خالص (رفض من أول لحظة).
export const ENTITY_TYPES = ['invoice', 'invoice_draft', 'family', 'child', 'subscription', 'trial', 'teacher', 'payment', 'credit_note',
  'expense', 'payroll_payment', 'staff_member', 'user', 'settings', 'period_lock', 'reconciliation_item', 'journal_entry', 'lesson', 'old_chat',
  // المجموعة الأولى اللي اتقررت ٨ ديسمبر ٢٠٢٦: أحداث يومية على الفلوس والعلاقة
  'payment_link', 'family_contact', 'task'] as const;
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
  // الصلاحيات دي كلها موجودة في contracts/permissions.ts ومسجلة في ROLE_GRANTS — مفيش صلاحية مخترعة هنا.
  expense: { read: 'billing.read', post: 'billing.notes' },
  journal_entry: { read: 'billing.read', post: 'billing.notes' },
  period_lock: { read: 'billing.read', post: 'billing.notes' },
  reconciliation_item: { read: 'billing.read', post: 'billing.notes' },
  // المرتبات والموظفين بره billing.read بقصد: قراءة الفواتير مش بتفتح ملف موظف.
  payroll_payment: { read: 'payroll.read', post: 'payroll.manage' },
  staff_member: { read: 'payroll.read', post: 'payroll.manage' },
  user: { read: 'users.manage', post: 'users.manage' },
  settings: { read: 'settings.manage', post: 'settings.manage' },
  lesson: { read: 'subscriptions.read', post: 'subscriptions.write' },
  old_chat: { read: 'imports.oldChats.manage', post: 'imports.oldChats.manage' },
  payment_link: { read: 'billing.read', post: 'billing.notes' },
  family_contact: { read: 'families.read', post: 'families.write' },
  task: { read: 'tasks.read', post: 'tasks.write' },
};
/** أنواع مالهاش نطاق «own»: القراءة والكتابة على مستوى الصلاحية كلها، مش صفوف مسندة لصاحبها. */
export const ALL_ONLY_ENTITIES: readonly EntityType[] = ['invoice', 'invoice_draft', 'payment', 'credit_note',
  'expense', 'payroll_payment', 'staff_member', 'user', 'settings', 'period_lock', 'reconciliation_item', 'journal_entry', 'old_chat', 'payment_link', 'task'];
export function isChatterEntity(value:unknown):value is EntityType{return typeof value==='string'&&(ENTITY_TYPES as readonly string[]).includes(value);}
/** UI capability only; the server still checks the record itself. Unsupported scopes never widen the domain. */
export function chatterCapability(entity:unknown,scope:(permission:Permission)=>Scope|null,write=false):boolean{
  if(!isChatterEntity(entity))return false;
  const domain=CHATTER_DOMAIN[entity],permissions:Permission[]=['chatter.read',domain.read];if(write)permissions.push('chatter.post',domain.post);
  return permissions.every(permission=>{const value=scope(permission);return value==='all'||(value==='own'&&!ALL_ONLY_ENTITIES.includes(entity));});
}
