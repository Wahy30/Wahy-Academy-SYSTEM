// Starts the Worker (wrangler dev, local D1 in qa/.state) and the Vite UI, waits until both answer.
// Exported for run.mjs; run directly to keep them up for manual browsing: node qa/serve-local.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { API_PORT, WEB_PORT, STATE_DIR, ROOT } from './config.mjs';

const wait = async (url, ms = 120000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const r = await fetch(url); if (r.status < 500) return; } catch {} await new Promise(r => setTimeout(r, 800)); }
  throw new Error('timeout waiting for ' + url);
};
export async function serve() {
  const env = { ...process.env, CI: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
  const api = spawn('npx', ['wrangler', 'dev', '--local', '--persist-to', STATE_DIR, '--port', String(API_PORT), '--ip', '127.0.0.1', '--var', 'BUILD_SHA:0000000qa000'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] });
  const web = spawn('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let apiErr = ''; api.stderr.on('data', d => { apiErr = (apiErr + d).slice(-4000); });
  const stop = () => { api.kill('SIGTERM'); web.kill('SIGTERM'); };
  process.on('exit', stop);
  try { await wait(`http://127.0.0.1:${API_PORT}/api/health`); await wait(`http://127.0.0.1:${WEB_PORT}/`); }
  catch (e) { stop(); throw new Error(e.message + '\n' + apiErr); }
  return { stop, apiLog: () => apiErr };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(); console.log(`QA local up: UI http://localhost:${WEB_PORT} · API http://127.0.0.1:${API_PORT}`); setInterval(() => {}, 1 << 30); }
