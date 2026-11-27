// Explicit release gate only. Default Vitest discovery does not include *.release.*.
// Failure means the proposed release contract is not satisfied; never skip.
import { defineConfig } from 'vitest/config';
import base from './vitest.web.config';
export default defineConfig({...base,test:{...base.test,name:'web-release',include:['src/web/__tests__/dashboard-contract.release.tsx']}});
