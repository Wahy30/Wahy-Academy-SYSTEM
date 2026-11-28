// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T02-07: daily Google Drive backup export module (no routes; cron + jobs only).
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import { driveBackupReady, driveConfig, liveDriveClient, type GoogleDriveClient } from '../../integrations/google-drive';
import { runDriveExport, scheduleDriveExport, type DriveExportConfig } from './handlers';
import { BACKUP_EXPORT_JOB } from './keys';

export const def: ModuleDef = {
  name: 'backup',
  routes: [],
  tables: ['backup_exports'],
  emits: [],
  handles: {},
};
export interface BackupModuleConfig { drive?: { client: GoogleDriveClient } }
// Local tests inject a fake Drive client; staging/production resolve live env-gated config, never an injected fake.
const resolve = (env: Parameters<typeof driveConfig>[0], config?: BackupModuleConfig): DriveExportConfig | undefined => {
  if (env.APP_ENV === 'local') return config?.drive;
  if (driveBackupReady(env)) { const c = driveConfig(env); if (c) return { client: liveDriveClient(c) }; }
  return undefined;
};
export function createBackupModule(config?: BackupModuleConfig): ModuleImpl {
  return {
    def,
    api: {},
    daily: { async driveExport(ctx) { const status = await scheduleDriveExport(ctx, resolve(ctx.env, config)); if (status !== 'queued') console.info('backup daily export: ' + status); } },
    jobs: { [BACKUP_EXPORT_JOB]: async (job, ctx) => runDriveExport(job, ctx, resolve(ctx.env, config)) },
  };
}
export const module: ModuleImpl = createBackupModule();
