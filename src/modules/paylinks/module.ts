// المرحلة ٤ — لينكات الدفع (PayPal). الربط من الإعدادات (قاعدة v2.3)، كل اتصال بـ PayPal في jobs بعد الطلب.
// الوحدة متعرفش تكتب في الفلوس: الدفع المؤكد = حدث `paylink.paid` ← billing بتعمل طلب دفعة مستني تأكيد الإدارة.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import {
  onFamilyAnonymized, onFamilyMerged, onInvoiceIssued, paylinkKick, runCreate, runPoll, runTest,
  PAYLINK_CANCEL_JOB, PAYLINK_CREATE_JOB, PAYLINK_POLL_JOB, PAYLINK_TEST_JOB,
} from './service';

export const def: ModuleDef = {
  name: 'paylinks',
  routes: [
    { method: 'GET', path: '/paylinks/connection', handler: 'connectionGet', permission: 'settings.manage' },
    { method: 'POST', path: '/paylinks/connection', handler: 'connectionSave', permission: 'settings.manage' },
    { method: 'POST', path: '/paylinks/connection/test', handler: 'connectionTest', permission: 'settings.manage' },
    { method: 'DELETE', path: '/paylinks/connection', handler: 'connectionDisconnect', permission: 'settings.manage' },
    { method: 'GET', path: '/paylinks/families/:familyId', handler: 'familyLinks', permission: 'billing.recordPayment' },
    { method: 'POST', path: '/paylinks', handler: 'create', permission: 'billing.recordPayment' },
    { method: 'POST', path: '/paylinks/:id/cancel', handler: 'cancel', permission: 'billing.recordPayment' },
    { method: 'POST', path: '/paylinks/:id/force-close', handler: 'forceClose', permission: 'billing.paylinkForceClose' }, // قرار ٩ ديسمبر: صلاحية صريحة — مالك/أدمن/محاسب
  ],
  tables: ['paypal_credentials', 'payment_links'],
  emits: ['paylink.opened', 'paylink.paid'],
  handles: { 'invoice.issued': 'onInvoiceIssued', 'family.merged': 'onFamilyMerged', 'family.anonymized': 'onFamilyAnonymized' },
};

export const module: ModuleImpl = {
  def,
  api: api as unknown as ModuleImpl['api'],
  handlers: { onInvoiceIssued, onFamilyMerged, onFamilyAnonymized },
  jobs: { [PAYLINK_TEST_JOB]: runTest, [PAYLINK_CREATE_JOB]: runCreate, [PAYLINK_POLL_JOB]: runPoll, [PAYLINK_CANCEL_JOB]: runPoll },
  every5m: { paylinkKick },
};
