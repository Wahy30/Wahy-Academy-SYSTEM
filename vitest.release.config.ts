// Explicit release gate only. Default Vitest discovery does not include *.release.*.
// Failure means the proposed release contract is not satisfied; never skip.
import { defineConfig } from 'vitest/config';
import base from './vitest.config';
export default defineConfig({...base,test:{...base.test,name:'worker-release',include:['test/dashboard-phase1-release-contract.release.ts']}});
