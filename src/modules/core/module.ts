// وحدة core (CLAUDE.md §٨): العقود، outbox، RBAC، audit، settings، jobs.
// auth + 2FA + المستخدمين + settings UI + backup — مهمة ٢.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import { PUBLIC } from '../../contracts/permissions';
import * as api from './api';

export const def: ModuleDef = {
  name: 'core',
  routes: [
    { method: 'GET', path: '/health', handler: 'health', permission: PUBLIC },
    { method: 'POST', path: '/system/health-check', handler: 'healthCheck', permission: 'system.health' },
  ],
  // events / event_handlers_done / audit_log: بنية تحتية بتكتبها الـ Tx والـ dispatcher بس.
  // TODO(task 2): users, user_sessions, api_tokens, imports.
  tables: ['settings', 'jobs', 'events', 'event_handlers_done', 'audit_log', 'audit_redactions'],
  emits: [],
  handles: {},
};

export const module: ModuleImpl = { def, api };
