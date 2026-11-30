// وحدة assistant (مرحلة ٢ — CLAUDE.md §٨ Q): مسودات، ملخص أسبوعي، اقتراح أولوية الكارت. Workers AI المجاني، بحد يومي من settings.
// مبتكتبش في families: الاقتراح حدث family.prioritySuggested، وfamilies هي اللي بتكتبه.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { CHAT_JOB, DRAFT_JOB, PRIORITY_JOB, runChat, onFamilyAnonymized, onFamilyMerged, onMessageReceived, onMessageResolved, runDraft, runPriority, weeklySummaryDaily } from './service';

export const def: ModuleDef = {
  name: 'assistant',
  routes: [
    { method: 'GET', path: '/assistant/status', handler: 'status', permission: 'families.read' },
    { method: 'GET', path: '/assistant/weekly-summary', handler: 'weeklySummary', permission: 'reports.read' },
    { method: 'GET', path: '/assistant/families/:id/drafts', handler: 'familyDrafts', permission: 'families.read' },
    { method: 'POST', path: '/assistant/families/:id/drafts', handler: 'requestDraft', permission: 'families.write' },
    { method: 'POST', path: '/assistant/families/:id/priority', handler: 'requestPriority', permission: 'families.write' },
    { method: 'GET', path: '/assistant/drafts/:id', handler: 'draft', permission: 'families.read' },
    { method: 'POST', path: '/assistant/drafts/:id/close', handler: 'closeDraft', permission: 'families.write' },
    { method: 'GET', path: '/assistant/chat', handler: 'chatList', permission: 'account.self' },
    { method: 'POST', path: '/assistant/chat', handler: 'chatAsk', permission: 'account.self' },
    { method: 'POST', path: '/assistant/chat/clear', handler: 'chatClear', permission: 'account.self' },
  ],
  tables: ['assistant_drafts', 'assistant_usage', 'assistant_chats'],
  emits: ['family.prioritySuggested'],
  handles: { 'family.merged': 'onFamilyMerged', 'family.anonymized': 'onFamilyAnonymized', 'whatsapp.familyResolved': 'onMessageResolved', 'whatsapp.messageReceived': 'onMessageReceived' },
};

export const module: ModuleImpl = {
  def,
  api,
  handlers: { onFamilyMerged, onFamilyAnonymized, onMessageResolved, onMessageReceived },
  jobs: { [DRAFT_JOB]: runDraft, [PRIORITY_JOB]: runPriority, [CHAT_JOB]: runChat },
  daily: { weeklySummary: weeklySummaryDaily },
};
