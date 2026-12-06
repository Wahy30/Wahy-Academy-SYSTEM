// npm run qa:all — fresh local DB, start Worker + UI, run flows, UI crawl, PDF and the API matrix, write qa/out/report.html.
// Nothing here talks to staging or production, and nothing here calls an AI model.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ROOT, OUT_DIR } from './config.mjs';
import { serve } from './serve-local.mjs';
import { runFlows } from './flows.mjs';
import { runUi } from './ui.mjs';
import { runMatrix } from './api-matrix.mjs';
import { writeReport } from './report.mjs';

const only = new Set((process.env.QA_ONLY ?? 'flows,ui,api').split(','));
rmSync(OUT_DIR, { recursive: true, force: true }); mkdirSync(OUT_DIR, { recursive: true });
const started = new Date();
console.log('1/5 building manifest from the code registry');
execFileSync('npx', ['esbuild', 'qa/manifest.ts', '--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${OUT_DIR}/manifest.mjs`, '--alias:cloudflare:workers=./qa/shims/cloudflare.js'], { cwd: ROOT, stdio: 'inherit' });
const manifest = (await import(pathToFileURL(`${OUT_DIR}/manifest.mjs`).href)).manifest();
console.log('2/5 fresh local database + one account per role');
execFileSync('node', ['qa/setup-local.mjs'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
const server = await serve();
const result = { started: started.toISOString(), sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim(), roles: manifest.roles, routes: manifest.routes.length };
try {
  console.log('3/5 daily write flows'); result.flows = await runFlows(); const ids = result.flows.ids;
  if (only.has('ui')) { console.log('4/5 every screen × every role × 2 widths + PDF'); result.ui = await runUi({ manifest, ids, out: OUT_DIR }); }
  if (only.has('api')) { console.log('5/5 API matrix'); result.api = await runMatrix({ manifest, ids }); }
} finally { server.stop(); }
result.finished = new Date().toISOString();
writeFileSync(`${OUT_DIR}/results.json`, JSON.stringify({ ...result, manifest: { roles: manifest.roles, pages: manifest.pages } }, null, 1));
const summary = writeReport(result, manifest, OUT_DIR);
console.log(summary.line); console.log('report:', `${OUT_DIR}/report.html`);
process.exit(summary.blocking ? 1 : 0);
