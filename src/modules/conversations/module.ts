// المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦): المحادثات وrespond.io. الربط من شاشة الإعدادات (قاعدة v2.3)، الاتصال الخارجي في jobs بس.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import * as h from './handlers';
import { replyOverdueScan } from './service';
import { runSend } from './service';
import { runTest } from './connection';
import { runBroadcast } from './broadcasts';
import { webhookSignatureGuard } from './webhook';
import { BROADCAST_JOB, LIFECYCLE_JOB, SEND_JOB, TEST_JOB } from './keys';

export const def: ModuleDef = {
  name: 'conversations',
  routes: [
    { method: 'POST', path: '/webhooks/respondio', handler: 'webhook', permission: 'public_guarded', guard: 'webhook_signature' },
    { method: 'GET', path: '/conversations', handler: 'inbox', permission: 'families.read' },
    { method: 'GET', path: '/conversations/templates', handler: 'templates', permission: 'families.read' },
    { method: 'POST', path: '/conversations/templates', handler: 'templateCreate', permission: 'settings.manage' },
    { method: 'PATCH', path: '/conversations/templates/:id', handler: 'templateUpdate', permission: 'settings.manage' },
    { method: 'GET', path: '/conversations/connection', handler: 'connectionGet', permission: 'settings.manage' },
    { method: 'POST', path: '/conversations/connection', handler: 'connectionSave', permission: 'settings.manage' },
    { method: 'POST', path: '/conversations/connection/test', handler: 'connectionTest', permission: 'settings.manage' },
    { method: 'DELETE', path: '/conversations/connection', handler: 'connectionDisconnect', permission: 'settings.manage' },
    { method: 'GET', path: '/conversations/segments', handler: 'segments', permission: 'broadcasts.draft' },
    { method: 'POST', path: '/conversations/segments', handler: 'segmentCreate', permission: 'broadcasts.draft' },
    { method: 'DELETE', path: '/conversations/segments/:id', handler: 'segmentDelete', permission: 'broadcasts.approve' },
    { method: 'POST', path: '/conversations/segments/:id/preview', handler: 'segmentPreview', permission: 'broadcasts.draft' },
    { method: 'GET', path: '/conversations/broadcasts', handler: 'broadcasts', permission: 'broadcasts.draft' },
    { method: 'POST', path: '/conversations/broadcasts', handler: 'broadcastCreate', permission: 'broadcasts.draft' },
    { method: 'GET', path: '/conversations/broadcasts/:id', handler: 'broadcastGet', permission: 'broadcasts.draft' },
    { method: 'POST', path: '/conversations/broadcasts/:id/approve', handler: 'broadcastApprove', permission: 'broadcasts.approve' },
    { method: 'POST', path: '/conversations/broadcasts/:id/cancel', handler: 'broadcastCancel', permission: 'broadcasts.approve' },
    { method: 'GET', path: '/conversations/:familyId', handler: 'thread', permission: 'families.read' },
    { method: 'POST', path: '/conversations/:familyId/messages', handler: 'send', permission: 'families.write' },
  ],
  tables: ['respondio_credentials', 'message_templates', 'segments', 'broadcasts', 'message_log', 'whatsapp_windows', 'broadcast_recipients'],
  emits: ['whatsapp.messageReceived', 'whatsapp.replyOverdue', 'whatsapp.replied', 'whatsapp.lifecycleChanged', 'progressReport.delivery'],
  handles: {
    'whatsapp.familyResolved': 'onFamilyResolved',
    'family.merged': 'onFamilyMerged',
    'family.anonymized': 'onFamilyAnonymized',
    'family.updated': 'onFamilyUpdated',
    'family.stageChanged': 'onStageChanged',
    'progressReport.sent': 'onProgressReportSent',
  },
};

export const module: ModuleImpl = {
  def,
  api: api as unknown as ModuleImpl['api'],
  handlers: { onFamilyResolved: h.onFamilyResolved, onFamilyMerged: h.onFamilyMerged, onFamilyAnonymized: h.onFamilyAnonymized, onFamilyUpdated: h.onFamilyUpdated, onStageChanged: h.onStageChanged, onProgressReportSent: h.onProgressReportSent },
  jobs: { [SEND_JOB]: runSend, [TEST_JOB]: runTest, [BROADCAST_JOB]: runBroadcast, [LIFECYCLE_JOB]: h.runLifecycle },
  every5m: { replyOverdueScan },
  guards: { webhook_signature: webhookSignatureGuard },
};
