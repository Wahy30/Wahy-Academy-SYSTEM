// Shared QA settings. Tokens are synthetic and only valid in the throwaway local DB (qa/.state).
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const STATE_DIR = resolve(ROOT, 'qa/.state');
export const OUT_DIR = resolve(ROOT, 'qa/out');
export const API_PORT = Number(process.env.QA_API_PORT ?? 8787);
export const WEB_PORT = Number(process.env.QA_WEB_PORT ?? 5173);
export const BASE = process.env.QA_BASE ?? `http://localhost:${WEB_PORT}`;
export const QA_ROLES = ['owner', 'admin', 'accountant', 'marketing', 'sales', 'coordinator', 'teacher'];
export const tokenFor = (role) => `qa-local-${role}-session-token-not-a-secret`;
// Valid ULIDs (Crockford base32: no I, L, O, U), one per role.
const IDS = { owner: '01QA0000000000000000000WNR', admin: '01QA00000000000000000ADMN0', accountant: '01QA0000000000000000ACCNT0', marketing: '01QA00000000000000000MKTG0', sales: '01QA00000000000000000SA1ES', coordinator: '01QA00000000000000000C00RD', teacher: '01QA00000000000000000TCHR0' };
export const userIdFor = (role) => IDS[role];
