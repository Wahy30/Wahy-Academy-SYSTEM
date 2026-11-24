import { createApp } from './app';
import type { Env } from './env';
import { buildRuntime } from './registry';
import { handleScheduled } from './cron';
import { MODULES } from './modules';
import { resolvePrincipal } from '../modules/core/auth';

// التسجيل بيتحقق من عقد كل وحدة؛ أي مخالفة (route من غير permission مثلًا) بتوقع الـ Worker وقت التحميل.
const runtime = buildRuntime(MODULES);
const app = createApp(runtime, { resolvePrincipal });

export default {
  fetch: app.fetch,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(handleScheduled(controller.cron, env, runtime, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
