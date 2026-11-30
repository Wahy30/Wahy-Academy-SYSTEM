// وحدة pipeline (CLAUDE.md §٨): المراحل، الـ Kanban، الأسباب. الكاتب الوحيد لـ stage_history.
// families.stage_key cache بيتحدث في وحدة families من الحدث family.stageChanged.
// (مزامنة respond.io Lifecycle مرحلة ٢ — Claude.)
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { onFamilyAnonymized, onFamilyMerged, onLifecycleChanged, onPaymentRecorded, onSubscriptionCreated, onTrialAttended, onTrialBooked, onTrialOfferSent } from './handlers';

export const def: ModuleDef = {
  name: 'pipeline',
  routes: [
    // الـ Kanban: قراءة = نفس صلاحية الكروت (المبيعات ← كروتها بس)، والنقل = تعديل الكارت.
    { method: 'GET', path: '/pipeline/board', handler: 'board', permission: 'families.read' },
    { method: 'GET', path: '/pipeline/families/:id/history', handler: 'history', permission: 'families.read' },
    { method: 'POST', path: '/pipeline/families/:id/move', handler: 'move', permission: 'families.write' },
    // تشخيص: الـ cache = المحسوب من stage_history؟
    { method: 'GET', path: '/pipeline/cache-check', handler: 'cacheCheck', permission: 'system.health' },
  ],
  tables: ['stage_history'],
  emits: ['family.mergeAuditRedaction', 'family.stageChanged', 'family.lost', 'family.disqualified', 'family.qualified'],
  handles: {
    'family.merged': 'onFamilyMerged',
    'family.anonymized': 'onFamilyAnonymized',
    // مهمة ٦: التجربة بتقدّم المرحلة (trial_booked / trial_attended).
    'trial.booked': 'onTrialBooked',
    'trial.attended': 'onTrialAttended',
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    'trial.offerSent': 'onTrialOfferSent',
    // مهمة ٧ (L-01): الاشتراك بيقدّم المرحلة لـ subscribed_unpaid (مش تحويل — الدفع هو التحويل).
    'subscription.created': 'onSubscriptionCreated',
    'payment.recorded': 'onPaymentRecorded',
    // المرحلة ٢: مزامنة Lifecycle من respond.io (للأمام بس).
    'whatsapp.lifecycleChanged': 'onLifecycleChanged',
  },
};

export const module: ModuleImpl = { def, api, handlers: { onFamilyMerged, onFamilyAnonymized, onTrialBooked, onTrialAttended, onTrialOfferSent, onSubscriptionCreated, onPaymentRecorded, onLifecycleChanged } };
