// المرحلة ٤ — الإيميل (Gmail من الإعدادات — قاعدة v2.3). متابعة أرقام +1 من يوم ٧، إيميل لينك الدفع، تذكير المتأخرات.
// الوحدة مبتكتبش في الكارت: «إلغاء الاشتراك» = حدث family.optOutRequested ووحدة families هي اللي بتعلّم contact_opt_out.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import { PUBLIC_GUARDED } from '../../contracts/permissions';
import { signedLinkGuard } from '../../worker/signed-links';
import * as api from './api';
import { GMAIL_LINK_JOB, GMAIL_TEST_JOB, runGmailLink, runGmailTest, stagingAllowlistSave } from './connection';
import { EMAIL_SEND_JOB, emailKick, followupDaily, onFamilyAnonymized, onFamilyMerged, onInvoiceOverdue, onPaylinkOpened, runSend } from './service';

export const def: ModuleDef = {
  name: 'email',
  routes: [
    { method: 'GET', path: '/email/connection', handler: 'gmailConnection', permission: 'settings.manage' },
    { method: 'POST', path: '/email/connection/client', handler: 'gmailClientSave', permission: 'settings.manage' },
    { method: 'POST', path: '/email/connection/start', handler: 'gmailLinkStart', permission: 'settings.manage' },
    { method: 'POST', path: '/email/connection/finish', handler: 'gmailLinkFinish', permission: 'settings.manage' },
    { method: 'POST', path: '/email/connection/test', handler: 'gmailTest', permission: 'settings.manage' },
    { method: 'POST', path: '/email/allowlist-extra', handler: 'stagingAllowlistSave', permission: 'settings.manage' },
    { method: 'DELETE', path: '/email/connection', handler: 'gmailUnlink', permission: 'settings.manage' },
    { method: 'GET', path: '/email/templates', handler: 'templatesList', permission: 'settings.manage' },
    { method: 'PATCH', path: '/email/templates/:key', handler: 'templateUpdate', permission: 'settings.manage' },
    { method: 'POST', path: '/email/unsubscribe', handler: 'unsubscribe', permission: PUBLIC_GUARDED, guard: 'signed_link', bodyMedia: 'application/json' },
  ],
  tables: ['gmail_credentials', 'email_templates', 'email_log'],
  emits: ['family.optOutRequested'],
  handles: { 'paylink.opened': 'onPaylinkOpened', 'invoice.overdue': 'onInvoiceOverdue', 'family.merged': 'onFamilyMerged', 'family.anonymized': 'onFamilyAnonymized' },
};

export const module: ModuleImpl = {
  def,
  api: api as unknown as ModuleImpl['api'],
  handlers: { onPaylinkOpened, onInvoiceOverdue, onFamilyMerged, onFamilyAnonymized },
  jobs: { [EMAIL_SEND_JOB]: runSend, [GMAIL_LINK_JOB]: runGmailLink, [GMAIL_TEST_JOB]: runGmailTest },
  daily: { emailFollowup: followupDaily },
  every5m: { emailKick },
  guards: { signed_link: signedLinkGuard },
};
