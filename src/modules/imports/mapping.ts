// Unconfirmed, owner to confirm: workbook layout, column aliases and legacy IDs.
// Only this adapter knows column headings. 8b can feed Excel cells through it.
export const COLUMN_MAPPING = {
  teachers: { name: ['name'], gender: ['gender'], user_id: ['user_id'], max_weekly_minutes: ['max_weekly_minutes'], subjects: ['subjects'], languages: ['languages'], active: ['active'] },
  families: { parent_name: ['parent_name'], email: ['email'], phone: ['phone'], phone2: ['phone2'], phone3: ['phone3'], phone4: ['phone4'], phone5: ['phone5'], source_key: ['source_key'], assignee_id: ['assignee_id'], next_step: ['next_step'], next_step_at: ['next_step_at'], timezone: ['timezone'] },
  children: { family_row_number: ['family_row_number'], name: ['name'], birth_year: ['birth_year'], level_key: ['level_key'], goal_key: ['goal_key'], teacher_gender_pref: ['teacher_gender_pref'] },
} as const;
export type ImportKind = keyof typeof COLUMN_MAPPING;
// Unconfirmed, owner to confirm. The last two policies are for 8b only.
export const IMPORT_POLICIES = { existingFamily: 'reuse_without_overwriting', overCapacity: 'reject', priceMatchDate: 'subscription_start_date' } as const;
