// Explicit accounting release gate only; proposals remain red until reviewed.
// Reuse local Workers/D1 migrations; do not alter default test discovery.
import { defineConfig } from 'vitest/config';
import base from './vitest.config';
export default defineConfig({...base,test:{...base.test,name:'accounting-release',include:['test/accounting-contract.release.ts','test/owner-decisions-extended.release.ts']}});
