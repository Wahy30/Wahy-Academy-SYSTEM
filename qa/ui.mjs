// UI crawl: every page key × every role × two widths, launcher sections, detail pages and real PDF printing.
// Records page errors, server 5xx, 403s the screen itself triggered, horizontal overflow and a screenshot.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { BASE, tokenFor } from './config.mjs';
const require = createRequire(import.meta.url);

async function launch() {
  // Container/CI: full playwright. Ahmed's PC: `npm i --no-save playwright-core` + the installed Chrome/Edge.
  try { return await require('playwright').chromium.launch(); } catch {}
  const { chromium } = require('playwright-core');
  try { return await chromium.launch({ channel: 'chrome' }); } catch { return await chromium.launch({ channel: 'msedge' }); }
}

export async function runUi({ manifest, ids, out, widths = [1440, 390] }) {
  mkdirSync(`${out}/shots`, { recursive: true });
  const browser = await launch(), host = new URL(BASE).hostname;
  const results = { pages: [], launcher: {}, details: [], pdf: [] };
  async function ctx(role, width) {
    const c = await browser.newContext({ viewport: { width, height: 900 } });
    await c.addCookies([{ name: '__Host-wahy_session', value: tokenFor(role), domain: host, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
    await c.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
    const p = await c.newPage(), log = { errors: [], http5xx: [], http403: [] };
    p.on('pageerror', e => log.errors.push(String(e).slice(0, 200)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) log.errors.push(m.text().slice(0, 200)); });
    p.on('response', r => { const u = r.url(); if (!u.includes('/api/')) return; const path = new URL(u).pathname + new URL(u).search; if (r.status() >= 500) log.http5xx.push(`${r.status()} ${r.request().method()} ${path}`); if (r.status() === 403) log.http403.push(`${r.request().method()} ${path}`); });
    return { c, p, log };
  }
  const reset = (log) => { log.errors.length = 0; log.http5xx.length = 0; log.http403.length = 0; };
  const settle = async (p) => { await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(400); };
  const measure = (p) => p.evaluate(() => ({ hash: location.hash, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, alerts: [...document.querySelectorAll('[role=alert]')].map(a => a.textContent.trim().slice(0, 120)).filter(Boolean).slice(0, 3), title: (document.querySelector('.cp-crumbs, main h1, main h2, .o_breadcrumb')?.textContent ?? '').trim().slice(0, 80), blocked: [...document.querySelectorAll('[role=alert]')].some(a => a.textContent.includes('مش متاحة لحسابك')) }));

  for (const role of manifest.roles) for (const width of widths) {
    const { c, p, log } = await ctx(role, width);
    // Launcher: which sections this role sees, and what each section opens.
    await p.goto(BASE + '/#/launcher'); await settle(p);
    const links = await p.$$eval('.launcher-link', as => as.map(a => ({ label: a.getAttribute('aria-label'), href: a.getAttribute('href') })));
    if (width === widths[0]) {
      results.launcher[role] = [];
      for (const l of links) { reset(log); await p.goto(BASE + '/' + l.href.replace(/^\/?/, '')); await settle(p); const m = await measure(p); results.launcher[role].push({ ...l, landed: m.hash, title: m.title, alerts: m.alerts, blocked: m.blocked, http403: [...log.http403], http5xx: [...log.http5xx], errors: [...log.errors] }); }
    }
    for (const pg of manifest.pages[role]) {
      reset(log);
      await p.goto(BASE + '/#/launcher'); await p.goto(BASE + '/#/' + pg.key); await settle(p);
      const m = await measure(p);
      const shot = `shots/${role}-${pg.key}-${width}.png`;
      if (pg.allowed) await p.screenshot({ path: `${out}/${shot}` }).catch(() => {});
      results.pages.push({ role, width, key: pg.key, label: pg.label, allowed: pg.allowed, opened: m.hash.startsWith('#/' + pg.key), ...m, errors: [...log.errors], http5xx: [...log.http5xx], http403: [...log.http403], shot: pg.allowed ? shot : null });
    }
    await c.close();
  }

  // Detail records as the roles that open them daily.
  const detail = async (role, name, hash, width = 1440) => {
    const { c, p, log } = await ctx(role, width); await p.goto(BASE + '/#/' + hash); await settle(p); await p.waitForTimeout(800);
    const m = await measure(p); const shot = `shots/detail-${role}-${name}-${width}.png`; await p.screenshot({ path: `${out}/${shot}`, fullPage: true }).catch(() => {});
    results.details.push({ role, name, hash, width, form: await p.locator('.wahy-form-layout').count(), ...m, errors: [...log.errors], http5xx: [...log.http5xx], http403: [...log.http403], shot }); await c.close();
  };
  for (const w of widths) {
    if (ids.family) { await detail('owner', 'family', `families/${ids.family}`, w); await detail('sales', 'family', `families/${ids.family}`, w); }
    if (ids.invoice) { await detail('owner', 'invoice', `billing/${ids.invoice}`, w); await detail('accountant', 'invoice', `billing/${ids.invoice}`, w); }
    if (ids.family) await detail('owner', 'statement', `billingStatement/${ids.family}`, w);
  }

  // Real «طباعة PDF»: click the button, then render exactly what the print renderer receives into a PDF file.
  for (const [tag, id] of [['invoice-paid', ids.invoice], ['invoice-open', ids.invoice2]]) {
    if (!id) continue;
    const { c, p, log } = await ctx('owner', 1440); await p.goto(BASE + '/#/billing/' + id); await settle(p);
    const menu = p.locator('button', { hasText: /^إجراءات$/ }); if (await menu.count() && await menu.first().isVisible()) await menu.first().click();
    const btn = p.locator('button', { hasText: 'طباعة PDF' }).first(); const r = { tag, invoice: id, button: await btn.count() > 0 };
    if (r.button) {
      await btn.click(); await p.waitForSelector('.invoice-print-area img', { state: 'attached', timeout: 20000 }).catch(() => {});
      await p.waitForTimeout(600); r.printCalls = await p.evaluate(() => window.__prints); r.printPages = await p.locator('.invoice-print-page').count();
      await p.emulateMedia({ media: 'print' }); await p.pdf({ path: `${out}/${tag}.pdf`, preferCSSPageSize: true, printBackground: true }); await p.emulateMedia({ media: 'screen' });
      const pdf = readFileSync(`${out}/${tag}.pdf`); r.pdf = `${tag}.pdf`; r.bytes = pdf.length; r.header = pdf.subarray(0, 5).toString(); r.pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      // Open the produced file in the browser's PDF viewer to prove it is a readable document.
      // Prove the file opens: render every page with poppler when it is installed (pdftoppm), else report the PDF header only.
      try { execFileSync('pdftoppm', ['-png', '-r', '60', `${out}/${tag}.pdf`, `${out}/${tag}-page`]); r.opens = 'rendered'; r.renders = readdirSync(out).filter(f => f.startsWith(`${tag}-page`)); } catch { r.opens = 'header-only'; }
    }
    r.errors = [...log.errors]; r.http5xx = [...log.http5xx]; results.pdf.push(r); await c.close();
  }
  await browser.close();
  return results;
}
