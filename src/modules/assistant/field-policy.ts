// AI-A0: conceptual field keys, not database columns. Unknown fields are always denied.
export const ACCESS_LEVELS=['denied','aggregate','redacted','full'] as const;
export type AccessLevel=(typeof ACCESS_LEVELS)[number];
type FieldRule={readonly default:AccessLevel;readonly ceiling:AccessLevel;readonly firstNameOnly?:true};
const name={default:'redacted',ceiling:'redacted',firstNameOnly:true} as const;
const blocked={default:'denied',ceiling:'denied'} as const;
const aggregate={default:'aggregate',ceiling:'aggregate'} as const;
export const FIELD_POLICY=Object.freeze({
  'report.family_count':aggregate,'report.student_count':aggregate,'report.lesson_hours':aggregate,'report.revenue_total':aggregate,
  'report.period':{default:'full',ceiling:'full'},
  'family.name':name,'student.name':name,'teacher.name':name,'staff.name':name,
  'staff.pay':{default:'aggregate',ceiling:'aggregate'},'staff.performance':{default:'aggregate',ceiling:'aggregate'},
  'teacher.pay':{default:'aggregate',ceiling:'aggregate'},'teacher.performance':{default:'aggregate',ceiling:'aggregate'},
  'family.phone':blocked,'family.email':blocked,'student.phone':blocked,'student.email':blocked,
  'teacher.phone':blocked,'teacher.email':blocked,'staff.phone':blocked,'staff.email':blocked,
  'family.personal_notes':blocked,'student.personal_notes':blocked,'teacher.personal_notes':blocked,'staff.personal_notes':blocked,
  'security.password':blocked,'security.secret':blocked,
  'family.conversation':{default:'redacted',ceiling:'redacted'},'family.next_step':{default:'redacted',ceiling:'redacted'},
  'family.stage':{default:'full',ceiling:'full'},'staff.role_label':{default:'full',ceiling:'full'},'staff.chat_text':{default:'redacted',ceiling:'redacted'},
  'system.page':{default:'redacted',ceiling:'redacted'},'system.tool_result':{default:'redacted',ceiling:'redacted'},
  'report.summary':{default:'full',ceiling:'full'},
} as const satisfies Record<string,FieldRule>);
for(const rule of Object.values(FIELD_POLICY))Object.freeze(rule);
export type FieldKey=keyof typeof FIELD_POLICY;
export const MIN_AGGREGATE_GROUP_SIZE=5; // Unconfirmed test default; not user-overridable.
export const isAccessLevel=(value:unknown):value is AccessLevel=>typeof value==='string'&&(ACCESS_LEVELS as readonly string[]).includes(value);
export const isFieldKey=(value:unknown):value is FieldKey=>typeof value==='string'&&Object.prototype.hasOwnProperty.call(FIELD_POLICY,value);
export function fieldRule(field:FieldKey):FieldRule{return FIELD_POLICY[field];}
