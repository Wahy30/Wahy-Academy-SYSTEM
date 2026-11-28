// وحدة families (CLAUDE.md §٨): كارت العميل — الكارت، الأرقام والدمج، المصدر وخريطة الرسائل الجاهزة،
// التأهيل، الاعتراضات، الترشيحات، «عملاء ضايعين»، opt-out، وإخفاء الهوية.
// (referral_asks و testimonial_consents مرحلة ٢ — بيتضافوا هنا لما ييجوا.)
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { stageFamily, stageChild, familyImportStatus, childImportStatus, importFamily, importChild, familyImportCleanup } from './import-service';
import { stageOldChats, classifyOldChat, convertOldChat, oldChatStatus, oldChatCleanup, stageUploadedOldChats, uploadedOldChatProgress, uploadedOldChatReview, convertUploadedOldChat } from './old-chat-service';
import { onStageChanged } from './handlers';

export const def: ModuleDef = {
  name: 'families',
  routes: [
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'POST', path: '/imports/old-chats/upload', handler: 'stageUploadedOldChats', permission: 'imports.oldChats.manage' },
    { method: 'GET', path: '/imports/old-chats/upload', handler: 'uploadedOldChatProgress', permission: 'imports.oldChats.manage' },
    { method: 'GET', path: '/imports/old-chats/upload/review', handler: 'uploadedOldChatReview', permission: 'imports.oldChats.manage' },
    { method: 'POST', path: '/imports/old-chats/upload/:id/convert', handler: 'convertUploadedOldChat', permission: 'imports.oldChats.manage' },
    { method: 'POST', path: '/imports/old-chats/fake-batches', handler: 'stageOldChats', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/old-chats/:id', handler: 'oldChatStatus', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/old-chats/:id/convert', handler: 'convertOldChat', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/:importId/families', handler: 'stageFamily', permission: 'imports.manage' },
    { method: 'POST', path: '/imports/:importId/children', handler: 'stageChild', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/families/:id', handler: 'familyImportStatus', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/children/:id', handler: 'childImportStatus', permission: 'imports.manage' },
    { method: 'GET', path: '/families', handler: 'list', permission: 'families.read' },
    { method: 'GET', path: '/families/lost', handler: 'lost', permission: 'families.read' },
    { method: 'GET', path: '/families/lookup', handler: 'lookup', permission: 'families.phones.read' },
    { method: 'GET', path: '/families/:id', handler: 'get', permission: 'families.read' },
    { method: 'POST', path: '/families', handler: 'create', permission: 'families.write' },
    { method: 'PATCH', path: '/families/:id', handler: 'update', permission: 'families.write' },
    { method: 'POST', path: '/families/:id/opt-out', handler: 'optOut', permission: 'families.write' },
    { method: 'POST', path: '/families/:id/contacts', handler: 'addContact', permission: 'families.write' },
    { method: 'PATCH', path: '/families/:id/contacts/:contactId', handler: 'updateContact', permission: 'families.write' },
    { method: 'DELETE', path: '/families/:id/contacts/:contactId', handler: 'removeContact', permission: 'families.write' },
    { method: 'POST', path: '/families/:id/children', handler: 'addChild', permission: 'families.write' },
    { method: 'PATCH', path: '/families/:id/children/:childId', handler: 'updateChild', permission: 'families.write' },
    { method: 'DELETE', path: '/families/:id/children/:childId', handler: 'removeChild', permission: 'families.write' },
    { method: 'POST', path: '/families/:id/qualification', handler: 'answer', permission: 'families.write' },
    { method: 'POST', path: '/families/:id/objections', handler: 'objection', permission: 'families.write' },
    { method: 'POST', path: '/referrals', handler: 'createReferral', permission: 'families.write' },
    { method: 'PATCH', path: '/referrals/:id/reward', handler: 'rewardReferral', permission: 'referrals.approveReward' },
    { method: 'GET', path: '/preapproved-messages', handler: 'preapprovedList', permission: 'families.read' },
    { method: 'POST', path: '/preapproved-messages', handler: 'preapprovedCreate', permission: 'settings.manage' },
    { method: 'PATCH', path: '/preapproved-messages/:id', handler: 'preapprovedUpdate', permission: 'settings.manage' },
    // الإدارة بس (المالك + الإدارة)
    { method: 'POST', path: '/families/:id/merge', handler: 'merge', permission: 'families.merge' },
    { method: 'POST', path: '/families/:id/anonymize', handler: 'anonymize', permission: 'families.anonymize' },
  ],
  tables: [
    'families', 'family_contacts', 'children', 'qualification_answers', 'family_objections',
    'ads_attribution', 'preapproved_map', 'referrals', 'import_family_rows', 'import_child_rows', 'old_chat_batches', 'old_chats',
  ],
  emits: ['family.created', 'family.updated', 'family.merged', 'family.anonymized'],
  // cache المرحلة (مهمة ٤): pipeline بتكتب stage_history وتطلّع الحدث، وfamilies بتحدّث stage_key.
  handles: { 'family.stageChanged': 'onStageChanged' },
};

export const module: ModuleImpl = { def, api: { ...api, stageFamily, stageChild, familyImportStatus, childImportStatus, stageOldChats, oldChatStatus, convertOldChat, stageUploadedOldChats, uploadedOldChatProgress, uploadedOldChatReview, convertUploadedOldChat }, handlers: { onStageChanged }, jobs: { 'imports.family': importFamily, 'imports.child': importChild, 'imports.oldChatClassify': classifyOldChat }, every5m: { importCleanup: familyImportCleanup, oldChatCleanup } };
