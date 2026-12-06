// Arabic RTL HTML report + a one-line summary. "blocking" = a real failure (5xx, a leak, a broken daily flow, a page error).
import { writeFileSync } from 'node:fs';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const badge = (ok, t) => `<span class="b ${ok ? 'ok' : 'bad'}">${esc(t)}</span>`;

export function writeReport(result, manifest, out) {
  const flows = result.flows?.steps ?? [], ui = result.ui ?? { pages: [], launcher: {}, details: [], pdf: [] }, api = result.api ?? [];
  const flowFails = flows.filter(s => !s.ok);
  const pageIssues = ui.pages.filter(p => p.allowed && (p.errors.length || p.http5xx.length || p.overflow || !p.opened));
  const page403 = ui.pages.filter(p => p.allowed && p.http403.length);
  const hiddenOpened = ui.pages.filter(p => !p.allowed && p.opened && !p.blocked);
  const apiBy = (v) => api.filter(r => r.verdict === v);
  const leaks = apiBy('LEAK_allowed_without_grant'), s5 = apiBy('server_error'), unauth = apiBy('unauthenticated');
  const stricter = apiBy('stricter_than_grant'), early = apiBy('checks_input_before_permission');
  const launcherDead = Object.entries(ui.launcher).flatMap(([role, ls]) => ls.filter(l => l.blocked || l.http403.length || l.http5xx.length || l.errors.length).map(l => ({ role, ...l })));
  const detailIssues = ui.details.filter(d => d.errors.length || d.http5xx.length || d.http403.length || d.overflow);
  const pdfBad = ui.pdf.filter(p => !p.button || p.header !== '%PDF-' || !p.pdfPages);
  const blocking = flowFails.length + hiddenOpened.length + leaks.length + s5.length + unauth.length + pageIssues.filter(p => p.errors.length || p.http5xx.length).length + pdfBad.length;
  const line = `QA ${blocking ? 'FAIL' : 'PASS'} · launcher dead-ends ${launcherDead.length} · UI-asks-forbidden ${page403.length} · flows ${flows.length - flowFails.length}/${flows.length} · pages ${ui.pages.filter(p => p.allowed).length} opened, ${pageIssues.length} with issues · API ${api.length} calls: ${s5.length} 5xx, ${leaks.length} leaks, ${stricter.length} stricter-than-grant · PDF ${ui.pdf.length - pdfBad.length}/${ui.pdf.length}`;

  const sec = [];
  sec.push(`<h2>الملخص</h2><p class="sum">${esc(line)}</p><p>SHA: <code>${esc(result.sha)}</code> · ${esc(result.started)} → ${esc(result.finished)} · الأدوار: ${esc(result.roles.join('، '))} · routes مسجلة: ${result.routes}</p>`);
  sec.push(`<h2>١. المسارات اليومية (كتابة فعلية على قاعدة محلية)</h2>` + table(['المسار', 'الخطوة', 'الدور', 'الطلب', 'النتيجة', 'ms'], flows.map(s => [esc(s.flow), esc(s.name), esc(s.role), `<code>${esc(s.method)} ${esc(s.path)}</code>`, badge(s.ok, s.status) + (s.error ? `<div class="err">${esc(s.error)}</div>` : ''), s.ms])));
  sec.push(`<h2>٢. الأمان: مسموح من غير صلاحية / 5xx / من غير دخول</h2>` + (leaks.length + s5.length + unauth.length ? table(['الحكم', 'الدور', 'الطلب', 'الصلاحية', 'الرد'], [...leaks, ...s5, ...unauth].map(r => [badge(false, r.verdict), esc(r.role), `<code>${esc(r.method)} ${esc(r.path)}</code>`, esc(r.permission), `${r.status} ${esc(r.error ?? '')}`])) : '<p>' + badge(true, 'مفيش') + '</p>'));
  sec.push(`<h2>٣. السيرفر أشد من مصفوفة الصلاحيات (الدور عنده المفتاح والسيرفر بيرفض)</h2><p>مش بالضرورة عيب: بوابات إضافية بالدور. محتاج قرار لو الواجهة بتعرض الزرار للدور ده.</p>` + table(['الدور', 'الطلب', 'المفتاح'], stricter.map(r => [esc(r.role), `<code>${esc(r.method)} ${esc(r.path)}</code>`, esc(r.permission)])));
  sec.push(`<h2>٤. طلبات بترد بغير 403 لدور ملوش صلاحية (بتتحقق من المدخلات قبل الصلاحية)</h2>` + table(['الدور', 'الطلب', 'الرد'], early.map(r => [esc(r.role), `<code>${esc(r.method)} ${esc(r.path)}</code>`, `${r.status} ${esc(r.error ?? '')}`])));
  sec.push(`<h2>٥. الشاشات: أخطاء أو تمدد أو مفتحتش</h2>` + table(['الدور', 'العرض', 'الشاشة', 'اتفتحت', 'تمدد', 'أخطاء/5xx', 'لقطة'], pageIssues.map(p => [esc(p.role), p.width, `${esc(p.label)} <code>${esc(p.key)}</code>`, badge(p.opened, p.opened ? 'أيوه' : p.hash), p.overflow ? badge(false, `${p.sw}/${p.cw}`) : '', esc([...p.errors, ...p.http5xx].join(' | ')), p.shot ? `<a href="${esc(p.shot)}">صورة</a>` : ''])));
  sec.push(`<h2>٦. الواجهة بتطلب حاجة السيرفر بيرفضها للدور (403 جوه شاشة مسموحة)</h2>` + table(['الدور', 'العرض', 'الشاشة', 'الطلبات المرفوضة'], page403.map(p => [esc(p.role), p.width, esc(p.label), `<code>${esc([...new Set(p.http403)].join(' · '))}</code>`])));
  sec.push(`<h2>٧-أ. أقسام بتظهر للدور في الشاشة الرئيسية وبتفتح على صفحة «مش متاحة لحسابك»</h2>` + table(['الدور', 'القسم', 'فتح على'], launcherDead.map(l => [esc(l.role), esc(l.label), `<code>${esc(l.landed)}</code> ${esc(l.title)} ${esc([...new Set(l.http403)].join(' · '))}`])));
  sec.push(`<h2>٧. أقسام الشاشة الرئيسية لكل دور</h2>` + Object.entries(ui.launcher).map(([role, ls]) => `<h3>${esc(role)}</h3>` + table(['القسم', 'فتح على', 'تنبيهات', '403', '5xx/أخطاء'], ls.map(l => [esc(l.label), `<code>${esc(l.landed)}</code> ${esc(l.title)}`, esc(l.alerts.join(' | ')), esc([...new Set(l.http403)].join(' · ')), esc([...l.http5xx, ...l.errors].join(' | '))]))).join(''));
  sec.push(`<h2>٨. شاشات ممنوعة على الدور بس اتفتحت بالرابط المباشر</h2>` + table(['الدور', 'الشاشة', 'العنوان'], hiddenOpened.filter(p => p.width === 1440).map(p => [esc(p.role), `${esc(p.label)} <code>${esc(p.key)}</code>`, esc(p.title)])));
  sec.push(`<h2>٩. سجلات مفتوحة (أسرة، فاتورة، كشف حساب)</h2>` + table(['الدور', 'السجل', 'العرض', 'فورم', 'ملاحظات', 'لقطة'], ui.details.map(d => [esc(d.role), esc(d.name), d.width, d.form, esc([...d.errors, ...d.http5xx, ...d.http403.map(x => '403 ' + x), d.overflow ? `overflow ${d.sw}/${d.cw}` : ''].filter(Boolean).join(' | ')), `<a href="${esc(d.shot)}">صورة</a>`])));
  sec.push(`<h2>١٠. طباعة PDF حقيقية</h2>` + table(['الفاتورة', 'الزرار', 'صفحات الطباعة', 'PDF', 'صفحات الملف', 'يتفتح', 'أخطاء'], ui.pdf.map(p => [esc(p.tag), badge(p.button, p.button ? 'موجود' : 'مش موجود'), p.printPages ?? '', p.pdf ? `<a href="${esc(p.pdf)}">${esc(p.pdf)}</a> ${p.bytes} bytes ${esc(p.header)}` : '', p.pdfPages ?? '', esc(p.opens) + (p.renders ?? []).map(f => ` <a href="${esc(f)}">${esc(f)}</a>`).join(''), esc([...(p.errors ?? []), ...(p.http5xx ?? [])].join(' | '))])));
  sec.push(`<h2>١١. كل الشاشات (للمراجعة بالصور)</h2>` + table(['الدور', 'العرض', 'الشاشة', 'مسموحة', 'اتفتحت', 'لقطة'], ui.pages.map(p => [esc(p.role), p.width, esc(p.label), p.allowed ? 'أيوه' : '—', p.opened ? 'أيوه' : esc(p.hash), p.shot ? `<a href="${esc(p.shot)}">صورة</a>` : ''])));
  const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>تقرير QA — ${esc(result.sha.slice(0, 12))}</title><style>body{font-family:Tajawal,Cairo,system-ui,sans-serif;margin:24px;color:#1b1b1b}table{border-collapse:collapse;width:100%;margin:8px 0 24px;font-size:13px}th,td{border:1px solid #ddd;padding:4px 6px;vertical-align:top;text-align:start}th{background:#f4f4f4;position:sticky;top:0}code{direction:ltr;unicode-bidi:embed;font-size:12px}.b{padding:1px 6px;border-radius:8px;font-size:12px}.ok{background:#e3f6e8;color:#14532d}.bad{background:#fde2e1;color:#7f1d1d}.err{color:#7f1d1d;font-size:12px}.sum{font-weight:700}</style><h1>تقرير QA الشامل (لوكال)</h1>${sec.join('\n')}</html>`;
  writeFileSync(`${out}/report.html`, html);
  return { line, blocking };
}
