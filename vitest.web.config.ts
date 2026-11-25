import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Separate from the unchanged workerd/D1 suite and its migration setup.
export default defineConfig({ plugins: [react()], test: { name: 'web', environment: 'jsdom', include: ['src/modules/imports/ui/__tests__/*.test.tsx'] } });
