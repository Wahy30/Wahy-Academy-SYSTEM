// وحدة core (CLAUDE.md §٨): العقود، outbox، RBAC، audit، settings، jobs،
// + مهمة ٢: الدخول و2FA، المستخدمين، الأسماء المعروضة. النسخ الاحتياطي = D1 Time Travel (docs/BACKUP.md).
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import { PUBLIC, PUBLIC_GUARDED } from '../../contracts/permissions';
import { loginRateLimitGuard, logoutSessionGuard } from './auth';
import * as api from './api';
import { createImport, rejectImportRow, sealImport, completeImport, importReport, importAutoComplete } from './import-api';
import { onTeacherSuspended, onMergeAuditRedaction } from './handlers';
import { authRetentionCleanup } from './auth-cleanup';
import { academyProfileGet, academyProfileSet, academyLogoUpload, academyLogoServe } from './academy-profile';
import { appendSystemNotification } from './notifications';
import { oldChatSettingsGet, oldChatSettingsSet } from './old-chat-settings';
import { rolePermissionsGet, rolePermissionsPut, rolePermissionsReset } from './role-permissions';
import { DRIVE_BACKUP_JOB, driveBackupDaily, runDriveBackup } from './drive-backup';
import { backupStatusGet, backupRunNow } from './backup-api';
import { DRIVE_LINK_JOB, driveClientSave, driveLinkFinish, driveLinkStart, driveUnlink, runDriveLink } from './drive-link';
import { PASSWORD_RESET_EMAIL_JOB, runSendPasswordReset } from './users';
import { notificationsList, notificationsSummary, notificationsMarkRead } from './notifications';

export const def: ModuleDef = {
  name: 'core',
  routes: [
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/settings/old-chats', handler: 'oldChatSettingsGet', permission: 'settings.manage' },
    { method: 'PATCH', path: '/settings/old-chats', handler: 'oldChatSettingsSet', permission: 'settings.manage' },
    { method: 'GET', path: '/settings/academy', handler: 'academyProfileGet', permission: 'account.self' },
    { method: 'POST', path: '/settings/academy/logo', handler: 'academyLogoUpload', permission: 'settings.manage', bodyMedia: 'application/json' },
    { method: 'GET', path: '/assets/academy-logo/:id', handler: 'academyLogoServe', permission: PUBLIC },
    { method: 'PATCH', path: '/settings/academy', handler: 'academyProfileSet', permission: 'settings.manage' },
    { method: 'POST', path: '/imports', handler: 'createImport', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/:importId/rejections', handler: 'rejectImportRow', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/:importId/seal', handler: 'sealImport', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/:importId/complete', handler: 'completeImport', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/:importId/report', handler: 'importReport', permission: 'imports.manage' },
    { method: 'GET', path: '/health', handler: 'health', permission: PUBLIC },
    // فحص خارجي للـcron والجوبز: عام، قراءة بس، ومن غير أسماء hooks أو نصوص أخطاء.
    { method: 'GET', path: '/system/jobs-status', handler: 'jobsStatus', permission: PUBLIC },
    { method: 'POST', path: '/system/health-check', handler: 'healthCheck', permission: 'system.health' },
    // QA-I38: تفريغ يدوي لطابور الـ jobs على staging لما الـ cron الخمس دقايق مقفول — staging بس ومالك بس (الفحص جوه الـ handler).
    { method: 'POST', path: '/system/jobs/run-once', handler: 'jobsRunOnce', permission: 'system.health' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'POST', path: '/system/outbox/:id/requeue', handler: 'outboxRequeue', permission: 'system.health' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/system/outbox/dead', handler: 'outboxDead', permission: 'system.health' },
    // جرس إشعارات السيستم (0173): للمالك والإدارة بس — نفس بوابة صحة السيستم جوه الـ handler.
    { method: 'GET', path: '/system/notifications', handler: 'notificationsList', permission: 'system.health' },
    { method: 'GET', path: '/system/notifications/summary', handler: 'notificationsSummary', permission: 'system.health' },
    { method: 'POST', path: '/system/notifications/read', handler: 'notificationsMarkRead', permission: 'system.health', bodyMedia: 'application/json' },
    // الدخول (عام بكتابة ← public_guarded + rate limit؛ الـ CSRF same-origin شغال عليها)
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'POST', path: '/auth/login', handler: 'authLogin', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    { method: 'POST', path: '/auth/2fa/verify', handler: 'authVerify2fa', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    { method: 'POST', path: '/auth/2fa/enroll', handler: 'authEnrollStart', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    { method: 'POST', path: '/auth/2fa/enroll/confirm', handler: 'authEnrollConfirm', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    // حسابي
    { method: 'GET', path: '/auth/me', handler: 'authMe', permission: 'account.self' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Former account.self route (base line 32): allow revocation before MFA completes, not access to account.self.
    { method: 'POST', path: '/auth/logout', handler: 'authLogout', permission: PUBLIC_GUARDED, guard: 'logout_session', bodyMedia: 'application/json' },
    { method: 'POST', path: '/auth/password', handler: 'authChangePassword', permission: 'account.self' },
    // استرداد كود استعادة كلمة السر (عام بنفس rate limit الدخول — التخمين قفل مش كشف)
    { method: 'POST', path: '/auth/password-reset/redeem', handler: 'authRedeemResetCode', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    { method: 'POST', path: '/auth/password-reset/request', handler: 'authRequestPasswordReset', permission: PUBLIC_GUARDED, guard: 'login_rate_limit', bodyMedia: 'application/json' },
    // المستخدمين (المالك بس)
    // شاشة صلاحيات الأدوار (أحمد 6 ديسمبر): قراءة المصفوفة وتعديلها للمالك بس — نفس صلاحية المستخدمين.
    { method: 'GET', path: '/permissions/roles', handler: 'rolePermissionsGet', permission: 'users.manage' },
    { method: 'PATCH', path: '/permissions/roles/:role', handler: 'rolePermissionsPut', permission: 'users.manage', bodyMedia: 'application/json' },
    { method: 'POST', path: '/permissions/roles/:role/reset', handler: 'rolePermissionsReset', permission: 'users.manage' },
    { method: 'GET', path: '/users', handler: 'usersList', permission: 'users.manage' },
    { method: 'POST', path: '/users', handler: 'usersCreate', permission: 'users.manage' },
    { method: 'PATCH', path: '/users/:id', handler: 'usersUpdate', permission: 'users.manage' },
    { method: 'POST', path: '/users/:id/password-reset-code', handler: 'usersIssueResetCode', permission: 'users.manage' },
    { method: 'POST', path: '/users/:id/2fa/reset', handler: 'usersReset2fa', permission: 'users.manage' },
    // الأسماء المعروضة (المفاتيح ثابتة في الكود)
    { method: 'GET', path: '/settings/labels', handler: 'labelsBatch', permission: 'account.self' },
    { method: 'GET', path: '/settings/labels/:catalog', handler: 'labelsGet', permission: 'account.self' },
    { method: 'PATCH', path: '/settings/labels/:catalog/:key', handler: 'labelsSet', permission: 'settings.manage' },
    { method: 'GET', path: '/settings/config', handler: 'configList', permission: 'settings.manage' },
    // QA-I39: قراءة إعدادات النسخ الاحتياطي للمالك بس (الفحص جوه الـ handler)؛ التشغيل اليدوي owner/admin.
    { method: 'GET', path: '/settings/backup', handler: 'backupStatusGet', permission: 'settings.manage' },
    { method: 'POST', path: '/settings/backup/run', handler: 'backupRunNow', permission: 'settings.manage' },
    // Ahmed 29 Nov 2026: link Google Drive from the screen (owner only, checked in the handler).
    { method: 'POST', path: '/settings/backup/google/client', handler: 'driveClientSave', permission: 'settings.manage' },
    { method: 'POST', path: '/settings/backup/google/start', handler: 'driveLinkStart', permission: 'settings.manage' },
    { method: 'POST', path: '/settings/backup/google/finish', handler: 'driveLinkFinish', permission: 'settings.manage' },
    { method: 'POST', path: '/settings/backup/google/unlink', handler: 'driveUnlink', permission: 'settings.manage' },
    { method: 'PATCH', path: '/settings/config/:key', handler: 'configSet', permission: 'settings.manage' },
  ],
  // events / event_handlers_done / audit_log: بنية تحتية بتكتبها الـ Tx والـ dispatcher بس.
  tables: [
    'settings', 'settings_change_history', 'jobs', 'events', 'event_handlers_done', 'audit_log', 'audit_redactions',
    'users', 'user_sessions', 'api_tokens', 'login_attempts', 'imports', 'import_rejections', 'drive_credentials', 'password_reset_codes', 'academy_assets',
    // جرس الإشعارات (0173): الإشعار بيتكتب من systemAlertStatements (بنية تحتية) والقراءة لكل مستخدم من هنا.
    'system_notifications', 'system_notification_reads',
  ],
  emits: ['auth.resetCodeIssued', 'auth.resetCodeFlagged'],
  handles: {
    'teacher.suspended': 'onTeacherSuspended',
    'family.mergeAuditRedaction': 'onMergeAuditRedaction',
  },
};

export const module: ModuleImpl = { def, appenders: { systemNotification: { table: 'system_notifications', fn: appendSystemNotification } }, api: { ...api, notificationsList, notificationsSummary, notificationsMarkRead, rolePermissionsGet, rolePermissionsPut, rolePermissionsReset, createImport, rejectImportRow, sealImport, completeImport, importReport, oldChatSettingsGet, oldChatSettingsSet, academyProfileGet, academyProfileSet, academyLogoUpload, academyLogoServe, backupStatusGet, backupRunNow, driveClientSave, driveLinkStart, driveLinkFinish, driveUnlink }, handlers: { onTeacherSuspended, onMergeAuditRedaction }, guards: { login_rate_limit: loginRateLimitGuard, logout_session: logoutSessionGuard },
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  every5m: { importAutoComplete }, daily: { authRetention: authRetentionCleanup, driveBackup: driveBackupDaily }, jobs: { [DRIVE_BACKUP_JOB]: runDriveBackup, [DRIVE_LINK_JOB]: runDriveLink, [PASSWORD_RESET_EMAIL_JOB]: runSendPasswordReset } };
