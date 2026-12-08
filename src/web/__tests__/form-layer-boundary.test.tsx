// @vitest-environment node
// Form View architectural guard: existing Vite 8 parser (TS 7 has no classic compiler API).
import { existsSync, readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync, resolveConfig } from 'vite';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const slash = (p: string) => p.split(sep).join('/');
const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.d.ts'];
// الأساس (طبقة ٠): بيانات ومسارات وثوابت. الملفات دي اتضافت بعد ما الحارس اتكتب، وكانت بتطلع
// «unclassified web source» — وده اللي كان بيخلي الاستيراد منها يبان «upward».
// قاعدة (٨ ديسمبر ٢٠٢٦): أي ملف جديد تحت src/web لازم يتسجّل في الطبقة بتاعته في الجداول اللي تحت **قبل**
// ما أي ملف يستورد منه — التسجيل جزء من نفس الكوميت اللي بيضيف الملف.
// السبب: الطبقة بتتحدد بالاسم من الجداول دي، والملف اللي مش مسجّل بيطلع «unclassified web source»
// (شوف التعليق فوق)، فأي استيراد منه بيتحسب «upward» والحارس يفشل — وده مش عيب في الملف المستورد
// ولا في المستورد، الناقص هو السطر هنا. آخر مرة اتكررت: actions/AddButton.tsx اتسجل في ecd923e9
// بعد ما طلع مخالفتين (unclassified + upward من actions/index.ts)، والملف نفسه مكانش فيه عيب.
const foundation = new Set(['access.ts','api.ts','design-tokens.ts','directory.ts','error-text.ts','format.ts','hash-route.ts','labels.ts','local-drafts.ts','logout-pending.ts','resource-cache.ts','routes.ts','shell/sections.ts','useMutation.ts','useResource.ts','use-panel-history.ts']);
const composition = new Set(['App.tsx','Home.tsx','OwnerDashboard.tsx','PublicPages.tsx','main.tsx','ownerDashboard.css']);
// عناصر واجهة مشتركة (طبقة ١): بتستورد الأساس بس، وأي طبقة أعلى بتستوردها.
const globals = new Set(['dialog.tsx','pending.tsx','notice.tsx','components.tsx','ViewContainer.tsx','ViewContainer.css','ControlPanel.tsx','Navigation.tsx','icons.tsx','search.tsx','disabled-reason.tsx','unsaved-prompt.tsx','AppLauncher.tsx','AppLauncher.css','control-panel.css','styles.css',
  'page-title.tsx','page-description.ts','reason-lines.ts','nav-guard.tsx','Breadcrumbs.tsx','ScreenTitle.tsx','StatePanel.tsx','StatusNotice.tsx',
  'actions/ActionButton.tsx','actions/ResumeAfterReview.tsx','actions/AddButton.tsx','actions/RefreshButton.tsx','actions/LinkButton.tsx','actions/index.ts','status/StatusPill.tsx','status/tones.ts','status-bar/StatusBar.tsx','ribbon/StateRibbon.tsx',
  'routes/resolve.ts',
  // (inventory ٨ ديسمبر ٢٠٢٦) بدائيات الإدخال المشتركة (TextField/FormField/CheckField/RadioField/TextArea/
  // PasswordField) هي كنترولات عامة زي StatusPill وActionButton — أي واجهة في طبقة ١ بتحتاجها (dialog،
  // search، ListView، FilterControls). مكانها في الملف مش هو اللي يحدد طبقتها: طبقة ٢ تفضل للتخطيط
  // (FormSheet/FormView/notebook/statusbar) اللي بيعتمد على طبقة ١. الاستيراد يبقى من الملف نفسه
  // مش من `form/index.ts`، لأن البرميل بيصدّر التخطيط كمان.
  'form/FormField.tsx','form/TextField.tsx','form/TextArea.tsx','form/CheckField.tsx','form/RadioField.tsx','form/PasswordField.tsx',
  // (inventory) ملفات الإقلاع في جذر src/web: بتشتغل قبل/حول التطبيق، مش جواه، ومابتعتمدش على أي كلاس أعلى.
  'boot-recovery.ts','page-error-boundary.tsx',
  // (inventory ٨ ديسمبر ٢٠٢٦) تقويم التاريخ المشترك: كومبوننت عرضي زي dialog/components — بيستورد
  // الأساس (labels, shared/months) وملف الستايل بس، وcomponents.tsx بيركّبه. مش بيركّب حاجة فوقه.
  'date-picker.tsx']);
function layer(p: string): number {
  if (/^src\/(shared|contracts)\//.test(p)) return 0;
  if (p === 'src/web/tokens.css' || foundation.has(p.replace(/^src\/web\//,''))) return 0;
  // أي ملف ستايل في src/web طبقة ١: الستايل مفيش فيه منطق، وتصنيفه بالملف كان بيطلع «upward» كل ما
  // كومبوننت جديد يستورد ملفه. tokens.css فوق ده فاضل طبقة ٠.
  if (p.startsWith('src/web/') && p.endsWith('.css')) return 1;
  if (/^src\/web\/(shell|list|charts|documents|schedule|odoo-control-panel|control-panel|form\/notebook)\//.test(p) || globals.has(p.replace(/^src\/web\//,''))) return 1;
  if (p.startsWith('src/web/form/')) return 2;
  // App/Home/PublicPages and feature/server modules are not shared UI; do not make
  // existing feature-to-feature dependencies a migration prerequisite.
  return 3;
}
type Ast = { type?: string; [k: string]: unknown };
type Dependency = { specifier: string; typeOnly: boolean };
const obj = (v: unknown): Ast | undefined => v && typeof v === 'object' && !Array.isArray(v) ? v as Ast : undefined;
function literal(v: unknown): string | undefined {
  const n = obj(v);
  if (typeof n?.value === 'string') return n.value;
  if (n?.type === 'TSLiteralType') return literal(n.literal);
  if (n?.type === 'TemplateLiteral' && Array.isArray(n.expressions) && !n.expressions.length && Array.isArray(n.quasis)) {
    const value = obj(obj(n.quasis[0])?.value); if (typeof value?.cooked === 'string') return value.cooked;
  }
  return undefined;
}
function dependencies(path: string, source: string): { imports: Dependency[]; problems: string[] } {
  const parsed = parseSync(path, source), imports: Dependency[] = [], problems: string[] = [];
  if (parsed.errors.length) throw new Error(path + ': parser errors: ' + JSON.stringify(parsed.errors));
  function add(value: unknown, typeOnly: boolean) {
    const specifier = literal(value);
    if (specifier === undefined) problems.push(path + ': nonliteral module dependency');
    else imports.push({ specifier, typeOnly });
  }
  function visit(value: unknown): void {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    const n = obj(value); if (!n) return;
    if (n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') {
      if (n.source) {
        const specs = Array.isArray(n.specifiers) ? n.specifiers : [];
        add(n.source, n.importKind === 'type' || n.exportKind === 'type' || (specs.length > 0 && specs.every(s => obj(s)?.importKind === 'type' || obj(s)?.exportKind === 'type')));
      }
    } else if (n.type === 'ImportExpression') add(n.source, false);
    else if (n.type === 'TSImportType') add(n.source ?? n.argument, true);
    else if (n.type === 'TSExternalModuleReference') add(n.expression, false);
    else if (n.type === 'CallExpression') {
      const callee = obj(n.callee), args = Array.isArray(n.arguments) ? n.arguments : [];
      if (callee?.type === 'Import' || (callee?.type === 'Identifier' && callee.name === 'require')) add(args[0], false);
      if (callee?.type === 'MemberExpression' && obj(callee.object)?.type === 'MetaProperty' && (obj(callee.property)?.name === 'glob' || literal(callee.property) === 'glob')) problems.push(path + ': import.meta.glob is not allowed in shared layers; use explicit imports');
    }
    for (const child of Object.values(n)) if (typeof child === 'object') visit(child);
  }
  visit(parsed.program);
  return { imports, problems };
}
type Alias = { find: string | RegExp; replacement: string };
type TsPaths = { base: string; paths: Record<string,string[]> };
function readTsPaths(config: string, seen = new Set<string>()): TsPaths {
  if (seen.has(config)) throw new Error('tsconfig extends cycle: ' + config);
  seen.add(config);
  const json = JSON.parse(readFileSync(config,'utf8')) as { extends?: string; compilerOptions?: { baseUrl?: string; paths?: Record<string,string[]> } };
  if (json.extends && !json.extends.startsWith('.')) throw new Error('Review non-relative tsconfig extends before changing the guard');
  const inherited = json.extends ? readTsPaths(resolve(dirname(config),json.extends),seen) : { base: dirname(config), paths: {} };
  const opts = json.compilerOptions;
  return { base: opts?.baseUrl ? resolve(dirname(config),opts.baseUrl) : opts?.paths ? dirname(config) : inherited.base, paths: opts?.paths ?? inherited.paths };
}
const manifest = JSON.parse(readFileSync(join(root,'package.json'),'utf8')) as { dependencies?: Record<string,unknown>; devDependencies?: Record<string,unknown> };
const packages = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})]);
const external = (s: string) => s.startsWith('node:') || packages.has(s.startsWith('@') ? s.split('/').slice(0,2).join('/') : s.split('/')[0]!);
function resolveDependency(from: string, specifier: string, aliases: readonly Alias[], ts: TsPaths): string | null {
  const spec = specifier.split(/[?#]/)[0]!;
  function file(base: string): string | undefined {
    const candidates = [base, ...extensions.map(e => base + e), ...extensions.map(e => join(base,'index' + e))];
    for (const candidate of candidates) if (existsSync(candidate) && statSync(candidate).isFile()) {
      const p = slash(relative(root,realpathSync(candidate)));
      if (p === '..' || p.startsWith('../')) throw new Error(from + ': dependency escapes repo: ' + specifier);
      return p;
    }
  }
  const alias = aliases.find(a => typeof a.find === 'string' ? spec === a.find || spec.startsWith(a.find + '/') : new RegExp(a.find.source,a.find.flags.replace(/[gy]/g,'')).test(spec));
  if (alias) {
    const mapped = spec.replace(alias.find,alias.replacement);
    const target = file(isAbsolute(mapped) ? mapped : resolve(root,mapped));
    if (target) return target;
    if (external(mapped)) return null;
    throw new Error(from + ': unresolved Vite alias ' + specifier);
  }
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const target = file(spec.startsWith('/') ? resolve(root,'.' + spec) : resolve(root,dirname(from),spec));
    if (target) return target;
    throw new Error(from + ': unresolved local import ' + specifier);
  }
  const entries = Object.entries(ts.paths).sort(([a],[b]) => Number(b.indexOf('*') < 0) - Number(a.indexOf('*') < 0) || b.split('*')[0]!.length - a.split('*')[0]!.length);
  for (const [pattern,targets] of entries) {
    const [prefix,suffix] = pattern.split('*');
    const wildcard = pattern.includes('*'), matches = wildcard ? spec.startsWith(prefix!) && spec.endsWith(suffix ?? '') && spec.length >= prefix!.length + (suffix?.length ?? 0) : spec === pattern;
    if (!matches) continue;
    const part = wildcard ? spec.slice(prefix!.length,spec.length-(suffix?.length ?? 0)) : '';
    for (const target of targets) { const p = file(resolve(ts.base,target.replaceAll('*',part))); if (p) return p; }
    throw new Error(from + ': unresolved TS alias ' + specifier);
  }
  const baseTarget = file(resolve(ts.base,spec));
  if (baseTarget) return baseTarget;
  if (external(spec)) return null;
  throw new Error(from + ': unresolved dependency ' + specifier);
}
type Edge = { from: string; to: string; typeOnly: boolean };
function upward(edge: Edge): boolean {
  // Existing server contract imports only the Env type; no runtime dependency.
  if (edge.typeOnly && edge.from === 'src/contracts/module.ts' && edge.to === 'src/worker/env.ts') return false;
  return layer(edge.from) < layer(edge.to);
}
function cycles(edges: readonly Edge[]): string[] {
  const graph = new Map<string,string[]>(), done = new Set<string>(), stack = new Set<string>(), path: string[] = [], found: string[] = [];
  for (const e of edges) if (!e.typeOnly && layer(e.from) < 3 && layer(e.to) < 3) graph.set(e.from,[...(graph.get(e.from) ?? []),e.to]);
  function visit(node: string) {
    if (stack.has(node)) { found.push([...path.slice(path.indexOf(node)),node].join(' -> ')); return; }
    if (done.has(node)) return;
    stack.add(node); path.push(node);
    for (const child of graph.get(node) ?? []) visit(child);
    path.pop(); stack.delete(node); done.add(node);
  }
  for (const node of graph.keys()) visit(node);
  return found;
}
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir,name);
    if (name === '__tests__' || name === 'odoo-ported') return [];
    return statSync(p).isDirectory() ? files(p) : /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(name) && !/\.(?:test|spec|d)\.[cm]?[jt]sx?$/.test(name) ? [slash(relative(root,p))] : [];
  });
}
it('rejects upward imports, re-exports, type imports, literal dynamic imports, aliases and runtime cycles in the managed UI layers', async () => {
  const config = await resolveConfig({ root, configFile: join(root,'vite.config.ts') },'serve','test');
  const ts = readTsPaths(join(root,'tsconfig.web.json'));
  const sources = ['src/web','src/shared','src/contracts'].flatMap(p => files(join(root,p)));
  const managed = sources.filter(p => layer(p) < 3);
  const errors = sources.filter(p => p.startsWith('src/web/') && layer(p) === 3 && !composition.has(p.replace('src/web/','')) && p !== 'src/web/test-setup.ts').map(p => 'unclassified web source: ' + p), edges: Edge[] = [];
  for (const from of managed) {
    const parsed = dependencies(from,readFileSync(join(root,from),'utf8')); errors.push(...parsed.problems);
    for (const dep of parsed.imports) {
      try { const to = resolveDependency(from,dep.specifier,config.resolve.alias,ts); if (to) edges.push({ from,to,typeOnly:dep.typeOnly }); }
      catch (e) { errors.push(String(e)); }
    }
  }
  errors.push(...edges.filter(upward).map(e => 'upward: ' + e.from + ' -> ' + e.to), ...cycles(edges).map(c => 'cycle: ' + c));
  expect(errors).toEqual([]);
});
it('guard rejects deliberate violations and handles current relative, barrel and alias resolution', () => {
  const from = 'src/web/form/FormSheet.tsx', forbidden = 'src/modules/billing/ui/invoice/InvoicePageScreen.tsx', ts = { base: root, paths: { '@feature/*': ['src/modules/*'] } };
  const parsed = dependencies(from,"import type { T } from '@feature/billing/ui/invoice/InvoicePageScreen'; export { X } from '../../modules/billing/ui/invoice/InvoicePageScreen'; const y = import('@feature/billing/ui/invoice/InvoicePageScreen'); const z = import(name);");
  expect(parsed.imports.map(d => d.typeOnly)).toEqual([true,false,false]); expect(parsed.problems).toHaveLength(1);
  for (const d of parsed.imports) { const to = resolveDependency(from,d.specifier,[],ts); expect(to).toBe(forbidden); expect(upward({from,to:to!,typeOnly:d.typeOnly})).toBe(true); }
  expect(resolveDependency(from,'@form/index',[{find:'@form',replacement:join(root,'src/web/form')}],ts)).toBe('src/web/form/index.ts');
  expect(resolveDependency(from,'./index',[],ts)).toBe('src/web/form/index.ts');
  const a = 'src/web/form/FormSheet.tsx', b = 'src/web/form/index.ts';
  expect(cycles([{from:a,to:b,typeOnly:false},{from:b,to:a,typeOnly:false}])).toHaveLength(1);
  expect(cycles([{from:a,to:b,typeOnly:true},{from:b,to:a,typeOnly:false}])).toEqual([]);
});

it('control-panel contracts and parts never depend on shell, even through type-only imports or aliases', async () => {
  const dir = 'src/web/control-panel/', sources = files(join(root,dir));
  expect(sources).toContain(dir + 'types.ts');
  const config = await resolveConfig({ root, configFile: join(root,'vite.config.ts') },'serve','test');
  const ts = readTsPaths(join(root,'tsconfig.web.json'));
  const errors: string[] = [];
  for (const from of sources) {
    expect(layer(from)).toBe(1);
    const parsed = dependencies(from,readFileSync(join(root,from),'utf8')); errors.push(...parsed.problems);
    for (const dep of parsed.imports) {
      const to = resolveDependency(from,dep.specifier,config.resolve.alias,ts);
      if (to?.startsWith('src/web/shell/')) errors.push(from + ' -> ' + to);
    }
  }
  expect(errors).toEqual([]);
});
