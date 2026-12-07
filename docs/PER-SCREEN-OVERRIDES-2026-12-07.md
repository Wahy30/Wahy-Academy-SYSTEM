# Per-screen CSS overrides — inventory (7 Dec 2026)

Pinned to `eeb40a9f` (branch `instinct/odoo-header-order-2026-12-07`).
Trigger: Ahmed's rule after the invoice-list bug — «مفيش ترقيع، مفيش override على مستوى شاشة، الإصلاح في الكومبوننت المشترك».
The rule he named, `.billing-screen .list-view .lv-table { table-layout: fixed }` inside `@media (min-width: 1024px)` in `src/web/styles.css`, is already gone in `eeb40a9f` (the list work removed it). This file inventories the rest.

## What counted

A rule is **screen-scoped** when at least one of its selectors is scoped by a screen root class (`.billing-screen`, `.invoice-screen`, `.invoice-route`, `.expense-screen`, `.payroll-screen`, `.reports-screen`, `.decision-screen`, `.followup-screen`, `.config-form`, `.billing-form`, `.billing-dialog`, `.sales-form`, `.import-screen`, `.old-chat-screen`, `.meta-connection-form`, `.settings-screen`, `.permissions-screen`, …).

Of those, a rule is an **override** when it reaches past the screen's own classes into something the screen does not own:
- a shared component class — `.wahy-form*`, `.wahy-notebook*`, `.chatter*`, `.screen-heading`, `.screen-filters`, `.screen-actions`, `.screen-badge`, `.table-scroll`, `.screen-table-scroll`, `.lv-*`, `.section-tabs`, `.primary-action`;
- or a bare element inside the scope — `button`, `input`, `select`, `textarea`, `label`, `fieldset`, `legend`, `table`, `th`, `td`, `h2`, `h3`, `small`, `details`, `summary`, `p`.

A rule that only styles the screen's own classes (`.billing-panel`, `.invoice-grid`, `.payroll-card`, `.reports-metric`, `.import-fields`) is **screen-local layout**, not an override. It stays.

## Totals

| | count |
|---|---|
| CSS files | 27 |
| rules (blocks) | 1,793 |
| screen-scoped rules | 275 |
| of those: overrides of shared components / bare elements | **160** |
| of those: screen-local layout (own classes only) | 115 |
| rules carrying `!important` | 21 (51 declarations) |
| …of those, `!important` used to beat a shared rule | 13 rules |
| …`!important` that is print isolation / reduced-motion / shell navbar | 4 rules |
| …`!important` on `html`/`body`/`main` (out of bounds) | 4 rules |

Per file (override-type rules):

| file | rules |
|---|---|
| `src/modules/billing/ui/billing.css` | 100 |
| `src/web/styles.css` | 21 |
| `src/modules/reports/ui/reports.css` | 17 |
| `src/web/config.css` | 5 |
| `src/modules/imports/ui/import.css` | 5 |
| `src/modules/reports/ui/decisionMetrics.css` | 4 |
| `src/modules/meta/ui/metaConnection.css` | 3 |
| `src/web/form/form.css` | 2 |
| `src/modules/billing/ui/expenses.css` | 1 |
| `src/modules/imports/ui/old-chat.css` | 1 |
| `src/web/list/list.css` | 1 |

## Why it got this bad: four layers over the same properties

The same handful of properties (heading size, input height, button height, table header/padding/row height, panel chrome, tab widget) is declared in four successive passes. Later passes only exist to undo earlier ones.

1. **Per-module base** — `billing.css:1-96`, `reports.css:1-85`, `config.css:1-17`. Each module invented its own heading size, 44px controls, warm beige palette (`#49391d`, `#e6d8bd`, `#cdbfa5`).
2. **Cross-screen "theme" paste** — `billing.css:98-157` and `reports.css:87-123` are the *same 26-selector block pasted into both modules*, re-declaring the same selectors with token colours and 29px headings. Both files carry `.billing-screen`, `.reports-screen` and `.followup-screen` selectors, so each module ships rules for screens it does not render.
3. **Third pass in `styles.css:275-306`** — `:is(.config-form, .billing-screen, …)` resets the palette, then restates heading/input/button/tabs/panels again with different values (`1.55rem`, 40px), plus two compound hacks (`.config-panel.config-form fieldset`, `.billing-panel.billing-form fieldset`) whose only job is to out-specify the module rules.
4. **Per-screen compact modes** — `billing.css:368-456` (`.invoice-route` + `.invoice-screen`, ~58 rules, inputs 32px, buttons 30-32px, field rows 28px) and `styles.css:534-568` (`.invoice-route` tables/totals). These shrink the shared form component from outside, which is exactly the pattern Ahmed banned.

Cascade note (corrected 7 Dec, measured on staging): the deployed build ships **one bundle** (`assets/index-C7iwlLFc.js`), so every stylesheet is in the document on every route and the order is whatever the bundler emitted — there is no per-route lazy CSS. Module rules still win ties against `styles.css` (measured: `.billing-screen .screen-heading h2` renders 29px from `billing.css:99`, not the 1.55rem in `styles.css:282`), and the duplicated blocks exist because a later module file was pasted over an earlier one.

Measured facts that change the plan (staging, 1600×810, CSSOM deletion on the live page):
- Layer 2 is **live**, not dead. Deleting `billing.css:98-133` from the page flips billing to layer 1: heading 29→32px, colour `#49391d`, inputs `#2D2416`. So it can only be deleted after a carrier reproduces its values.
- `.screen-heading h2` is **visually hidden everywhere** by `styles.css:590` (`.screen-heading > div > h2` → 1×1px, `clip-path: inset(50%)`); the visible page title lives in the control panel. Confirmed on `#/settings`, `#/families`, `#/teachers` (rect 0-1px, `clip-path: inset(50%)`). So every per-screen heading size rule is visually dead, and unifying `.screen-heading h2` to one size changes nothing on screen.
- Route audit of `.screen-heading h2`: 24.8px on settings, families, teachers, trials, conversations, pipeline, broadcasts, decisionMetrics, systemHealth; 32px on staff; absent on imports and permissions.

## Clusters (what each overrides, whether a shared rule could carry it, what breaks if removed)

**G1 — Screen heading (`billing.css:5,6,99,131`; `reports.css:5,89,121`; `styles.css:282`).**
Sets `font-size` (29px / `clamp(1.45rem,2.4vw,2rem)` / 1.55rem), colour and letter-spacing on `.screen-heading h2`.
Carrier: yes — `.screen-heading h2` in `styles.css:136` already owns margin; one shared size belongs there.
Breaks if removed alone: headings fall back to the global `h2` 1.55rem with no per-screen consistency; billing/reports currently render 29px, decision 1.55rem.

**G2 — Form controls inside screens (`billing.css:22,112,205,233,260,285`; `reports.css:17,103`; `config.css:8`; `styles.css:286`; `payroll/invoice/expense :is(input…)` blocks at `billing.css:186,234,261`).**
Sets `min-height` (40/44/32), `border-color` (`var(--border)` / `#8A7B65` / `#cdbfa5`), radius and width on `input/select/textarea`.
Carrier: yes — `input, select, textarea` in `styles.css:69` is the shared control rule.
Breaks if removed: control height and border colour change per screen (44px on billing, 40px elsewhere); invoice compact mode fields grow to 44px and the invoice form gains ~12px per row.

**G3 — Buttons (`billing.css:8,113`; `reports.css:11`; `decisionMetrics.css:13`; `config.css:7`; `styles.css:287`; `list.css:58`; `billing.css:206,238,368,408,456`).**
Sets `min-height` 30/32/38/42/44 and weight on `button`.
Carrier: yes — `button` in `styles.css:55` (40px).
Breaks if removed: every screen's buttons jump to 40px; the invoice action bar and notebook tabs grow.

**G4 — Secondary/danger button variants (`styles.css:63-66`, `billing.css:25,111`, `invoice-secondary` at `billing.css:208,438`, `config-secondary`, `followup-secondary`).**
Four module-specific class names for one visual variant, each needing `!important` to beat the per-screen rules above.
Carrier: yes — one `.secondary` / `.danger` in `styles.css`.
Breaks if removed: secondary buttons fall back to solid brand green.

**G5 — Tables (`billing.css:30-50,116-126,140,146`; `reports.css:48-53,111-117`; `styles.css:294-296`).**
`table-layout`, sticky `thead`, `th` background/padding, `td` padding/font-size 14px, row height 60px, hover colour, `white-space` per cell — scoped to `.billing-scroll`, `.reports-desktop-reasons`, `.followup-desktop`.
Carrier: yes — `table`/`th`/`td` in `styles.css:148-150` and `.lv-*` in `list.css` are the shared table layer.
Breaks if removed: header stops sticking, rows lose the 60px rhythm, billing/reports/followup tables drift apart again. This is the same class of bug Ahmed just hit on the invoice list.

**G6 — Tab widget (`styles.css:288-291`; `billing.css:9-11,109-111`; `reports.css:9-11,101-103`).**
One pill tab strip styled four times (`.billing-tabs`, `.reports-tabs`, `.old-chat-tabs`, `.section-tabs`).
Carrier: yes — `.section-tabs` exists and is identical.
Breaks if removed: tabs lose their pressed state and padding.

**G7 — Panels/cards (`billing.css:11,101`; `reports.css:12,91`; `config.css:1`; `styles.css:283`).**
`.billing-panel`, `.reports-panel`, `.config-panel` each re-declare surface/border/radius/padding/shadow.
Carrier: yes — `.card` in `styles.css:78`.
Breaks if removed: panels lose their card chrome.

**G8 — `.invoice-route` + `.invoice-screen` compact form (`billing.css:368-456`; `styles.css:534-568`).**
58 rules that shrink the shared form component: `.wahy-form-content` gap 8px, `.wahy-form-grid-tracks` row-gap 2px, `.wahy-form-field` 28px rows, `.wahy-form-field-label` .88rem, `.wahy-form-state-actions` 30px buttons, `.wahy-notebook-tab` 30px, plus table/totals/credit-lot compacting.
Carrier: **not as-is.** The right carrier is a density variant on the form component (`data-density="compact"` on `FormViewLayout`/`FormSheet`, with the numbers living in `form.css`), not a screen selector. This is the biggest single block and the one that most needs the component-level fix.
Breaks if removed: the invoice form returns to full-size rows and stops fitting 1600×810; that is a regression, so it must not be removed before the variant exists.

**G9 — `.expense-screen .billing-money` (`billing.css:249`).**
Screen-scoped override of a module-shared class (`white-space: normal; overflow-wrap: anywhere`).
Carrier: yes — put it on `.billing-money` itself.
Breaks if removed: long amounts in the expense screen overflow again.

**G10 — `payroll/invoice/expense` accessibility block (`billing.css:186-192,233-238,260-265`).**
The identical 7-rule block (`:focus-visible` outline, `:is(input…)` 44px + `#8A7B65` border, `:is(button,summary)` 44px, `:is(fieldset,section,…)` `min-inline-size:0`/`overflow-wrap`, `:is(bdi,summary)`, mobile `screen-heading>div`, mobile `screen-actions>button`) copied three times, once per screen.
Carrier: yes — it is generic control/touch-target behaviour, belongs in `styles.css`/`form.css` unscoped.
Breaks if removed: focus rings and touch targets drop on those screens.

**G11 — `.config-form` (`config.css:5-11,17,26-27`).**
Form chrome (input 40px `#cdbfa5`/`#border-strong`, fieldset grid, legend, footer) and `.config-upload` with 7 `!important` declarations to beat the shared `button` rule.
Carrier: yes — `form.css`/`styles.css`; `.config-upload` should use `.secondary`.
Breaks if removed: settings forms lose fieldset spacing; the upload button turns solid green.

**G12 — `form.css:74,76` — `.billing-screen .wahy-form-aside .chatter .chatter-tabs button` with `!important`.**
Exact duplicate of the unqualified rule beside it in the same declaration block (same declarations, only the screen qualifier added). Pure specificity ballast, and the only place a screen class appears inside the shared form stylesheet.
Carrier: already there.
Breaks if removed: nothing — the twin rule keeps the declarations (verify specificity of any competing `.chatter-tabs button` rule before deleting).

**G13 — `styles.css:306-307` — `.config-panel.config-form fieldset`, `.billing-panel.billing-form fieldset`.**
Compound screen selectors whose only purpose is to out-specify `billing.css:64` and `config.css:9`.
Carrier: yes, once those module rules are gone.
Breaks if removed now: fieldsets keep the module border/radius instead of the flat Odoo look.

**G14 — Older modules with their own palette (`import.css:1` mega-rule, `old-chat.css:2-3`, `metaConnection.css:10-14`, `settings.css:2`, `permissions.css:2`, `decisionMetrics.css:3-13,28-30`).**
`import.css` sets `#145747` on headings and buttons, its own focus outline and input widths; the rest are small per-screen restatements of control sizes.
Carrier: yes — tokens + shared controls.
Breaks if removed: the import screen reverts to brand green instead of its old teal.

**G15 — `list.css:58` — `.sales-column button, .sales-row button, .sales-form button { min-height: 38px }`.**
A screen/section-scoped button height sitting inside the shared list stylesheet.
Carrier: yes — density belongs on the shared button.
Breaks if removed: sales kanban cards' buttons grow 2px.

## `!important` inventory

Full list in the appendix (21 rules, 51 declarations). Classification:

- **Beats a shared rule (13 rules, must go):** `config.css:26-27` (`.config-upload`, 7), `styles.css:63-66` (secondary/danger variants, 4 rules), `styles.css:208` (`.sales-card-title`), `styles.css:295` (`.billing-scroll th`), `form.css:74,76` (chatter tabs, screen-qualified duplicate).
- **Legitimate, keep:** `assistantChat.css:73` (`prefers-reduced-motion`), `billing.css:351-352` (print isolation).
- **Out of bounds (touches `html`/`body`/`main` or the shell):** `billing.css:351` (`html, body` inside `@media print`), `list.css:284-285` (`html[data-layout="list"] main table …`), `styles.css:304` (global `label:has(…)`), `styles.css:309,310,370,381` (`button.ref-link`), `styles.css:599` (`.o_main_navbar`).

## Removal plan (one commit per group, shared carrier first)

1. **Shared carriers** (no deletions): `.screen-heading h2` size, control height/border, `.secondary`/`.danger`, table header/row rhythm, `.section-tabs`, `.card` for panels, `.billing-money` wrapping, the generic focus/touch-target block. Commit on its own so the diff is provably additive.
2. **Delete shadowed duplicates** (zero visual change): the cross-screen paste in `reports.css:87-123` (billing.css keeps the live copy for now), `form.css` screen-qualified chatter duplicates, `styles.css:306-307` once step 1 lands.
3. **Delete `billing.css:98-157`** once step 1 carries its declarations — this is where the duplicated palette lives.
4. **Form density variant** (`data-density="compact"`) in `form.css`, then delete `billing.css:368-456` and the `.invoice-screen`/`.invoice-route` compact rules in `styles.css`.
5. **Per-screen control/button/table leftovers** (`invoice-screen`, `expense-screen`, `payroll-screen`, `reports-screen`, `config-form`, `decision-screen`, `meta-connection-form`, `old-chat-screen`, `import-screen`).
6. **`!important` sweep** on the 13 rules above, after their carriers exist.
7. **Guard test** in `list-layout-guards.test.tsx` style: fail if any selector scoped to a screen root class reaches a shared component class or a bare control/table element, and fail on `!important` outside the print/reduced-motion allowlist.

## Out of bounds (not touched)

`html`, `body`, `.app-shell`, `.content`, `main`, the shell navbar, and `@media print` isolation. `billing.css:351-352` and `list.css:284-285` are listed above for completeness and stay.

## Appendix A — all 160 override-type rules

| # | location | selector | what it sets |
|---|----------|----------|--------------|
| 1 | `billing/ui/billing.css:5` | `.billing-screen .screen-heading, .billing-form .screen-heading` | margin: 0; gap: 1rem; |
| 2 | `billing/ui/billing.css:6` | `.billing-screen .screen-heading h2` | font-size: clamp(1.45rem, 2.4vw, 2rem); letter-spacing: -.025em; color: #49391d; |
| 3 | `billing/ui/billing.css:7` | `.billing-intro, .billing-panel-heading p, .billing-form header p` | margin: .25rem 0 0; color: #6d604e; |
| 4 | `billing/ui/billing.css:8` | `.billing-screen button, .billing-form button` | min-height: 42px; font-weight: 600; |
| 5 | `billing/ui/billing.css:20` | `.billing-screen .screen-filters` | justify-content: space-between; align-items: end; margin-block-end: 1rem; |
| 6 | `billing/ui/billing.css:21` | `.billing-screen label, .billing-dialog label` | font-size: .89rem; font-weight: 600; color: #514534; |
| 7 | `billing/ui/billing.css:22` | `.billing-screen input, .billing-screen select, .billing-form input, .billing-form select, .billing-dialog select, .bill…` | font: inherit; width: 100%; min-height: 44px; padding: .65rem .75rem; background: #fff; border: 1px solid #cd… |
| 8 | `billing/ui/billing.css:23` | `.billing-screen .screen-filters label` | flex: 0 1 20rem; |
| 9 | `billing/ui/billing.css:24` | `.billing-dialog textarea` | min-height: 6rem; resize: vertical; |
| 10 | `billing/ui/billing.css:25` | `.billing-secondary, .billing-screen button.billing-secondary` | background: #fff; color: #644817; border: 1px solid #d9c69e; border-radius: 9px; padding: .45rem .85rem; |
| 11 | `billing/ui/billing.css:64` | `.billing-form form, .billing-form fieldset, .billing-dialog` | display: grid; gap: .9rem; |
| 12 | `billing/ui/billing.css:65` | `.billing-form fieldset` | border: 1px solid #e6d8bd; border-radius: 12px; padding: 1rem; margin: .75rem 0 0; |
| 13 | `billing/ui/billing.css:66` | `.billing-form legend` | color: #594322; font-weight: 700; padding-inline: .35rem; |
| 14 | `billing/ui/billing.css:76` | `.billing-dialog .billing-scroll table` | min-width: 26rem; |
| 15 | `billing/ui/billing.css:77` | `.billing-dialog p, .billing-gap p` | margin: 0; |
| 16 | `billing/ui/billing.css:78 *(@media (max-width: 600px))*` | `.billing-screen .screen-heading > div` | width: 100%; |
| 17 | `billing/ui/billing.css:78 *(@media (max-width: 600px))*` | `.billing-screen .screen-heading .screen-actions button` | flex: 1 1 auto; |
| 18 | `billing/ui/billing.css:78 *(@media (max-width: 600px))*` | `.billing-form fieldset` | padding: .7rem; |
| 19 | `billing/ui/billing.css:78 *(@media (max-width: 600px))*` | `.billing-screen .screen-filters label` | flex: 1 1 100%; |
| 20 | `billing/ui/billing.css:100` | `.billing-screen .screen-heading h2,.billing-form .screen-heading h2,.reports-screen .screen-heading h2,.followup-screen…` | font-size:29px; color:var(--ink); line-height:1.35; |
| 21 | `billing/ui/billing.css:101` | `.billing-panel h3,.reports-screen h3,.followup-screen h3` | color:var(--ink); |
| 22 | `billing/ui/billing.css:102` | `.billing-panel,.billing-summary>div,.billing-row-card,.billing-form fieldset,.reports-panel,.reports-gaps,.reports-metr…` | background:var(--surface); border-color:var(--border); |
| 23 | `billing/ui/billing.css:104` | `.billing-intro,.billing-panel-heading p,.billing-form header p,.billing-id,.billing-unavailable,.billing-unavailable-in…` | color:var(--muted); font-size:13px; |
| 24 | `billing/ui/billing.css:105` | `.billing-screen small,.billing-form small,.billing-dialog small,.reports-screen small,.followup-screen small` | font-size:13px; |
| 25 | `billing/ui/billing.css:112` | `.billing-secondary,.billing-screen button.billing-secondary,.followup-screen button.followup-secondary` | color:var(--primary); border-color:var(--border); background:var(--surface); |
| 26 | `billing/ui/billing.css:113` | `.billing-screen input,.billing-screen select,.billing-form input,.billing-form select,.billing-dialog select,.billing-d…` | border-color:var(--border); color:var(--ink); |
| 27 | `billing/ui/billing.css:114` | `.billing-screen button,.billing-form button,.billing-dialog button,.sales-column button,.sales-row button,.sales-form b…` | min-height:44px; |
| 28 | `billing/ui/billing.css:116` | `.billing-screen .screen-badge,.reports-screen .screen-badge` | white-space:normal; overflow-wrap:anywhere; |
| 29 | `billing/ui/billing.css:132 *(@media(max-width:640px))*` | `.billing-screen .screen-heading h2,.billing-form .screen-heading h2,.reports-screen .screen-heading h2,.followup-screen…` | font-size:24px; |
| 30 | `billing/ui/billing.css:177` | `.payroll-form fieldset` | border:0; padding:0; margin:0 0 1rem; min-width:0; |
| 31 | `billing/ui/billing.css:184` | `.payroll-screen .screen-actions` | flex-wrap:wrap; |
| 32 | `billing/ui/billing.css:185 *(@media(max-width:600px))*` | `.payroll-screen .screen-actions>button` | flex:1 1 100%; |
| 33 | `billing/ui/billing.css:191 *(@media(max-width:640px))*` | `.payroll-screen .screen-heading>div` | min-inline-size:0; max-inline-size:100%; |
| 34 | `billing/ui/billing.css:191 *(@media(max-width:640px))*` | `.payroll-screen .screen-actions>button` | flex:1 1 100%; |
| 35 | `billing/ui/billing.css:192` | `.payroll-screen :is(.payroll-grid,.payroll-card,.payroll-review,.payroll-form fieldset)` | box-sizing:border-box; |
| 36 | `billing/ui/billing.css:193` | `.payroll-screen .billing-row-details summary` | padding-block:.55rem; |
| 37 | `billing/ui/billing.css:196` | `.invoice-screen .screen-heading` | margin:0; |
| 38 | `billing/ui/billing.css:197` | `.invoice-screen .screen-heading p,.invoice-note` | font-size:13px; color:var(--muted); margin:.3rem 0; |
| 39 | `billing/ui/billing.css:204` | `.invoice-screen fieldset` | min-width:0; margin:0; padding:0; border:0; display:grid; gap:.8rem; |
| 40 | `billing/ui/billing.css:205` | `.invoice-screen label` | display:grid; gap:.35rem; min-width:0; font-size:14px; |
| 41 | `billing/ui/billing.css:206` | `.invoice-screen input:not([type=checkbox]),.invoice-screen select` | min-width:0; width:100%; min-height:44px; border-color:var(--border); box-sizing:border-box; color:var(--ink); |
| 42 | `billing/ui/billing.css:207` | `.invoice-screen button` | min-height:44px; white-space:normal; |
| 43 | `billing/ui/billing.css:208` | `.invoice-screen button.invoice-secondary` | background:var(--surface); color:var(--primary); border:1px solid var(--border); |
| 44 | `billing/ui/billing.css:215` | `.invoice-screen details` | color:var(--muted); font-size:13px; overflow-wrap:anywhere; |
| 45 | `billing/ui/billing.css:216` | `.invoice-screen details summary` | cursor:pointer; min-height:44px; padding-block:.55rem; box-sizing:border-box; color:var(--primary); |
| 46 | `billing/ui/billing.css:232 *(@media(max-width:640px))*` | `.invoice-screen .screen-heading h2` | font-size:24px; |
| 47 | `billing/ui/billing.css:238 *(@media(max-width:640px))*` | `.invoice-screen .screen-heading>div` | min-inline-size:0; max-inline-size:100%; |
| 48 | `billing/ui/billing.css:238 *(@media(max-width:640px))*` | `.invoice-screen .screen-actions>button` | flex:1 1 100%; |
| 49 | `billing/ui/billing.css:239` | `.invoice-screen,.invoice-panel,.invoice-line,.invoice-state,.invoice-summary,.invoice-screen fieldset` | grid-template-columns:minmax(0,1fr); box-sizing:border-box; |
| 50 | `billing/ui/billing.css:242 *(@media(max-width:640px))*` | `.invoice-screen .invoice-actions>button` | flex:1 1 100%; |
| 51 | `billing/ui/billing.css:252` | `.expense-screen .expense-values dt` | color:var(--muted);font-size:13px |
| 52 | `billing/ui/billing.css:253` | `.expense-screen .expense-values dd` | margin:0;overflow-wrap:anywhere |
| 53 | `billing/ui/billing.css:255` | `.expense-screen .expense-identifiers summary` | cursor:pointer |
| 54 | `billing/ui/billing.css:258` | `.expense-screen .expense-review .screen-actions` | flex-wrap:wrap |
| 55 | `billing/ui/billing.css:259 *(@media(max-width:640px))*` | `.expense-screen .screen-actions>button` | flex:1 1 auto |
| 56 | `billing/ui/billing.css:259 *(@media(max-width:640px))*` | `.expense-screen .billing-form-footer .screen-actions` | width:100% |
| 57 | `billing/ui/billing.css:265 *(@media(max-width:640px))*` | `.expense-screen .screen-heading>div` | min-inline-size:0; max-inline-size:100%; |
| 58 | `billing/ui/billing.css:265 *(@media(max-width:640px))*` | `.expense-screen .screen-actions>button` | flex:1 1 100%; |
| 59 | `billing/ui/billing.css:266` | `.expense-screen :is(.expense-record,.expense-review,.expense-state,.billing-form fieldset)` | grid-template-columns:minmax(0,1fr); box-sizing:border-box; |
| 60 | `billing/ui/billing.css:267` | `.expense-screen .expense-identifiers summary` | padding-block:.55rem; |
| 61 | `billing/ui/billing.css:268 *(@media(max-width:640px))*` | `.expense-screen .billing-form-footer>button` | width:100%; |
| 62 | `billing/ui/billing.css:372` | `.invoice-route .wahy-form-state-actions > :is(button, a)` | min-height: 30px; padding: .2rem .75rem; font-size: .82rem; |
| 63 | `billing/ui/billing.css:373` | `.invoice-route .wahy-form-content` | gap: 8px; |
| 64 | `billing/ui/billing.css:374` | `.invoice-route .invoice-title-wrap h3` | margin: 0; font-size: 1.45rem; font-weight: 700; line-height: 1.3; |
| 65 | `billing/ui/billing.css:375` | `.invoice-route .wahy-form-content > p` | margin: 0; font-size: .9rem; |
| 66 | `billing/ui/billing.css:377` | `.invoice-route .wahy-form-grid-tracks` | row-gap: 2px; |
| 67 | `billing/ui/billing.css:378` | `.invoice-route .wahy-form-field` | align-items: center; min-block-size: 28px; |
| 68 | `billing/ui/billing.css:379` | `.invoice-route .wahy-form-field-label` | color: var(--ink-2); |
| 69 | `billing/ui/billing.css:384 *(@media (min-width: 641px))*` | `.invoice-route .invoice-lines thead th` | font-size: .8rem; |
| 70 | `billing/ui/billing.css:385 *(@media (min-width: 641px))*` | `.invoice-route table > thead > tr::before, .invoice-route table > tbody > tr::before` | padding-block: 5px; |
| 71 | `billing/ui/billing.css:387 *(@media (min-width: 641px))*` | `.invoice-route .wahy-form-content .invoice-totals` | inline-size: min(100%, 380px); margin: 6px 0 0; margin-inline-start: auto; padding: 2px 0; border: 0; border-… |
| 72 | `billing/ui/billing.css:388 *(@media (min-width: 641px))*` | `.invoice-route .wahy-form-content .invoice-totals > div` | padding-block: 3px; border-block-end: 0; |
| 73 | `billing/ui/billing.css:389 *(@media (min-width: 641px))*` | `.invoice-route .wahy-form-content .invoice-totals > div:last-child` | margin-block-start: 3px; padding-block-start: 6px; border-block-start: 1px solid var(--border-strong); |
| 74 | `billing/ui/billing.css:391` | `.invoice-route .wahy-form-content .invoice-totals > div:last-child dd` | font-size: 1.05rem; |
| 75 | `billing/ui/billing.css:393` | `.invoice-route .invoice-credit-lots h4, .invoice-route .invoice-balances h4` | margin: 0 0 4px; font-size: .9rem; |
| 76 | `billing/ui/billing.css:399` | `.invoice-route .invoice-balances > h4` | flex: 1 0 100%; |
| 77 | `billing/ui/billing.css:400` | `.invoice-route .invoice-balances > p` | margin: 0; font-size: .85rem; |
| 78 | `billing/ui/billing.css:401` | `.invoice-route .wahy-notebook` | margin-block-start: 6px; |
| 79 | `billing/ui/billing.css:402` | `.invoice-route .wahy-notebook-tabs .wahy-notebook-tab` | min-block-size: 30px; padding: .2rem .8rem; |
| 80 | `billing/ui/billing.css:403` | `.invoice-route .wahy-notebook-panel > p` | margin: 8px 2px; color: var(--muted); |
| 81 | `billing/ui/billing.css:406` | `.invoice-route .wahy-form-content > :is(form, div).screen-actions` | display: flex; flex-wrap: wrap; align-items: end; gap: 8px 12px; margin: 0 0 4px; padding: 10px 12px; border:… |
| 82 | `billing/ui/billing.css:407` | `.invoice-route .wahy-form-content > .screen-actions label` | display: grid; gap: 2px; font-size: .82rem; |
| 83 | `billing/ui/billing.css:408` | `.invoice-route .wahy-form-content > .screen-actions :is(input, select)` | min-height: 30px; padding-block: 2px; |
| 84 | `billing/ui/billing.css:409` | `.invoice-route .wahy-form-content > .screen-actions button` | min-height: 30px; padding: .15rem .8rem; |
| 85 | `billing/ui/billing.css:410` | `.invoice-route .wahy-form-content > .screen-actions > p` | flex: 1 0 100%; margin: 0; |
| 86 | `billing/ui/billing.css:432` | `.invoice-screen .wahy-form-sheet, .invoice-screen .wahy-form-notices-slot` | max-inline-size: var(--wahy-form-sheet-max-width); |
| 87 | `billing/ui/billing.css:433` | `.invoice-screen .wahy-form-content > h3` | margin: 0; font-size: 1.45rem; font-weight: 700; |
| 88 | `billing/ui/billing.css:434` | `.invoice-screen .wahy-form-content` | gap: 10px; |
| 89 | `billing/ui/billing.css:439 *(@media (min-width: 641px))*` | `.invoice-screen button:is(.primary-action, .invoice-secondary)` | justify-self: start; inline-size: auto; padding: .25rem 1rem; |
| 90 | `billing/ui/billing.css:440 *(@media (min-width: 641px))*` | `.invoice-screen fieldset` | gap: 10px; |
| 91 | `billing/ui/billing.css:441 *(@media (min-width: 641px))*` | `.invoice-screen fieldset > .invoice-terms` | order: 1; |
| 92 | `billing/ui/billing.css:442 *(@media (min-width: 641px))*` | `.invoice-screen fieldset > .primary-action` | order: 2; |
| 93 | `billing/ui/billing.css:443 *(@media (min-width: 641px))*` | `.invoice-screen .wahy-form-grid-tracks` | row-gap: 6px; |
| 94 | `billing/ui/billing.css:444 *(@media (min-width: 641px))*` | `.invoice-screen .wahy-form-field` | align-items: center; |
| 95 | `billing/ui/billing.css:445 *(@media (min-width: 641px))*` | `.invoice-screen .wahy-form-field-label` | font-size: .88rem; |
| 96 | `billing/ui/billing.css:451 *(@media (min-width: 641px))*` | `.invoice-screen .invoice-line label:not(.invoice-choice)` | display: inline-flex; align-items: center; gap: 6px; font-size: .85rem; |
| 97 | `billing/ui/billing.css:452 *(@media (min-width: 641px))*` | `.invoice-screen .invoice-line label:not(.invoice-choice) :is(input, select)` | inline-size: 9rem; |
| 98 | `billing/ui/billing.css:454 *(@media (min-width: 641px))*` | `.invoice-screen .invoice-line details summary` | min-height: 0; padding-block: 2px; |
| 99 | `billing/ui/billing.css:456 *(@media (min-width: 641px))*` | `.invoice-screen .invoice-terms h4` | font-size: .85rem; |
| 100 | `billing/ui/billing.css:457 *(@media (min-width: 641px))*` | `.invoice-screen .invoice-actions button` | min-height: 32px; padding: .25rem 1rem; |
| 101 | `billing/ui/expenses.css:4` | `.expense-screen .wahy-form-sheet .expense-record` | min-inline-size:0; |
| 102 | `imports/ui/import.css:1` | `.import-screen h2,.import-screen h3` | color:#145747 |
| 103 | `imports/ui/import.css:1` | `.import-fields select,.import-screen input` | min-width:0;max-width:100% |
| 104 | `imports/ui/import.css:1` | `.import-screen button:focus-visible,.import-screen select:focus-visible,.import-screen input:focus-visible` | outline:3px solid #145747;outline-offset:2px |
| 105 | `imports/ui/import.css:1` | `.import-screen button:not(.link)` | background:#145747;color:#fff |
| 106 | `imports/ui/import.css:1` | `.import-screen input[type=file]` | width:100% |
| 107 | `imports/ui/old-chat.css:3` | `.old-chat-screen h2,.old-chat-screen h3,.old-chat-screen h4,.old-chat-screen p` | margin-block:0 .55rem;line-height:1.65 |
| 108 | `meta/ui/metaConnection.css:11` | `.meta-connection-form label,.meta-connection-form input` | min-width:0; width:100%; box-sizing:border-box; |
| 109 | `meta/ui/metaConnection.css:12` | `.meta-connection-form input,.meta-connection-actions button,.meta-connection-form button` | min-height:44px; |
| 110 | `meta/ui/metaConnection.css:14` | `.meta-connection-actions button,.meta-connection-form button` | max-width:100%; white-space:normal; overflow-wrap:anywhere; |
| 111 | `reports/ui/decisionMetrics.css:4` | `.decision-screen .screen-heading > div` | min-width: 0; |
| 112 | `reports/ui/decisionMetrics.css:5` | `.decision-screen .screen-heading p, .decision-screen .hint` | margin-block: .35rem; |
| 113 | `reports/ui/decisionMetrics.css:13` | `.decision-screen button` | min-height: 44px; |
| 114 | `reports/ui/decisionMetrics.css:29` | `.decision-screen .decision-metric--unavailable .screen-badge` | grid-column: 1 / -1; justify-self: start; font-size: .75rem; padding: .05rem .45rem; |
| 115 | `reports/ui/reports.css:5` | `.reports-screen .screen-heading` | margin: 0; gap: .8rem; |
| 116 | `reports/ui/reports.css:6` | `.reports-screen .screen-heading h2` | color: #49391d; font-size: clamp(1.45rem,2.4vw,2rem); letter-spacing: -.025em; |
| 117 | `reports/ui/reports.css:12` | `.reports-screen button` | min-height: 44px; font-weight: 600; |
| 118 | `reports/ui/reports.css:15` | `.reports-screen h3` | margin: 0; color: #594322; font-size: 1.13rem; |
| 119 | `reports/ui/reports.css:16` | `.reports-screen .screen-filters` | align-items: end; gap: .75rem; |
| 120 | `reports/ui/reports.css:17` | `.reports-screen label` | color: #514534; font-size: .89rem; font-weight: 600; flex: 1 1 10rem; |
| 121 | `reports/ui/reports.css:18` | `.reports-screen input` | min-height: 44px; width: 100%; padding: .65rem .75rem; border: 1px solid #cdbfa5; border-radius: 9px; color: … |
| 122 | `reports/ui/reports.css:19` | `.reports-screen .screen-filters` | max-width: 46rem; |
| 123 | `reports/ui/reports.css:81 *(@media (max-width: 640px))*` | `.reports-screen .screen-filters label,.reports-screen .screen-filters button` | flex: 1 1 100%; |
| 124 | `reports/ui/reports.css:90` | `.billing-screen .screen-heading h2,.billing-form .screen-heading h2,.reports-screen .screen-heading h2,.followup-screen…` | font-size:29px; color:var(--ink); line-height:1.35; |
| 125 | `reports/ui/reports.css:91` | `.billing-panel h3,.reports-screen h3,.followup-screen h3` | color:var(--ink); |
| 126 | `reports/ui/reports.css:92` | `.billing-panel,.billing-summary>div,.billing-row-card,.billing-form fieldset,.reports-panel,.reports-gaps,.reports-metr…` | background:var(--surface); border-color:var(--border); |
| 127 | `reports/ui/reports.css:95` | `.billing-intro,.billing-panel-heading p,.billing-form header p,.billing-id,.billing-unavailable,.billing-unavailable-in…` | color:var(--muted); font-size:13px; |
| 128 | `reports/ui/reports.css:96` | `.billing-screen small,.billing-form small,.billing-dialog small,.reports-screen small,.followup-screen small` | font-size:13px; |
| 129 | `reports/ui/reports.css:104` | `.billing-screen input,.billing-screen select,.billing-form input,.billing-form select,.billing-dialog select,.billing-d…` | border-color:var(--border); color:var(--ink); |
| 130 | `reports/ui/reports.css:106` | `.billing-screen .screen-badge,.reports-screen .screen-badge` | white-space:normal; overflow-wrap:anywhere; |
| 131 | `reports/ui/reports.css:122 *(@media(max-width:640px))*` | `.billing-screen .screen-heading h2,.billing-form .screen-heading h2,.reports-screen .screen-heading h2,.followup-screen…` | font-size:24px; |
| 132 | `web/config.css:5` | `.config-panel-heading p,.config-form header p` | margin:.25rem 0 0;color:var(--muted);font-size:13px; |
| 133 | `web/config.css:8` | `.config-form button` | font-weight:600; |
| 134 | `web/config.css:9` | `.config-form input,.config-form select` | font:inherit;width:100%;min-height:40px;padding:.65rem .75rem;background:#fff;border:1px solid var(--border-s… |
| 135 | `web/config.css:10` | `.config-form fieldset` | display:grid;gap:.9rem;min-inline-size:0; |
| 136 | `web/config.css:11` | `.config-form legend` | font-weight:700; |
| 137 | `web/form/form.css:74` | `.wahy-form-aside .chatter .chatter-tabs button, .billing-screen .wahy-form-aside .chatter .chatter-tabs button` | min-height: 32px; padding: .3rem .8rem; border: 0 !important; border-block-end: 2px solid transparent !import… |
| 138 | `web/form/form.css:76` | `.wahy-form-aside .chatter .chatter-tabs button[aria-pressed=true], .billing-screen .wahy-form-aside .chatter .chatter-t…` | color: var(--brand) !important; border-block-end-color: var(--brand) !important; |
| 139 | `web/list/list.css:60` | `.sales-column button, .sales-row button, .sales-form button` | min-height: 38px; |
| 140 | `web/styles.css:195` | `.sales-form fieldset` | border: 0; margin: 0; padding: 0; min-inline-size: 0; |
| 141 | `web/styles.css:199` | `.sales-form textarea` | min-height: 5rem; resize: vertical; |
| 142 | `web/styles.css:228` | `.coordination-subscriptions :is(.lesson-action-form, .subscription-booking-form, .subscription-lifecycle-form, .conflic…` | min-height: 5.5rem; resize: vertical; |
| 143 | `web/styles.css:229` | `.coordination-subscriptions .subscription-booking-form fieldset` | display: grid; gap: .65rem; |
| 144 | `web/styles.css:269` | `.task-workspace .screen-heading h3,.task-workspace .sales-form h3` | margin:0; |
| 145 | `web/styles.css:282` | `.billing-screen .screen-heading h2, .billing-form .screen-heading h2, .reports-screen .screen-heading h2, .followup-scr…` | font-size: 1.55rem; color: var(--ink); |
| 146 | `web/styles.css:284` | `.config-panel h3, .config-form legend, .billing-panel h3, .billing-form legend` | color: var(--ink); |
| 147 | `web/styles.css:285` | `.billing-screen label, .billing-dialog label, .billing-field-label` | color: var(--ink-2); |
| 148 | `web/styles.css:286` | `.billing-screen input, .billing-screen select, .billing-form input, .billing-form select, .billing-dialog select, .bill…` | border-color: var(--border-strong); border-radius: var(--radius); min-height: 40px; |
| 149 | `web/styles.css:287` | `.config-form button, .billing-screen button, .billing-form button, .billing-dialog button` | min-height: var(--control-min-h, 40px); |
| 150 | `web/styles.css:306` | `.config-panel.config-form fieldset, .billing-panel.billing-form fieldset` | border: 0; padding: 0; margin: 0; |
| 151 | `web/styles.css:307` | `.config-panel.config-form legend, .billing-panel.billing-form legend` | font-size: 1.1rem; padding: 0; margin-bottom: .75rem; |
| 152 | `web/styles.css:553` | `.invoice-route table td, .invoice-route table th` | white-space: nowrap; |
| 153 | `web/styles.css:558` | `.invoice-route .table-scroll > table` | width: 100%; |
| 154 | `web/styles.css:565` | `.invoice-route .invoice-totals dt` | color: var(--muted); font-size: .87rem; font-weight: 600; min-inline-size: 0; |
| 155 | `web/styles.css:566` | `.invoice-route .invoice-totals dd` | margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; min-inline-size: 0; overflow-wrap: anywhere; |
| 156 | `web/styles.css:567` | `.invoice-route .invoice-totals > div:last-child dd` | font-size: 1.15rem; |
| 157 | `web/styles.css:672` | `.report-page dt` | font-size: .78rem; color: var(--muted, #5b6472); margin: 0 0 .15rem; |
| 158 | `web/styles.css:673` | `.report-page dd` | margin: 0; font-weight: 600; |
| 159 | `web/styles.css:676` | `.report-page .report-form label` | display: flex; flex-direction: column; gap: .25rem; font-size: .9rem; |
| 160 | `web/styles.css:677` | `.report-page .report-form label:nth-of-type(n+4), .report-page .report-form .screen-actions` | grid-column: 1 / -1; |

## Appendix B — all 21 `!important` rules

| # | location | selector | !important declarations |
|---|----------|----------|-------------------------|
| 1 | `assistant/ui/assistantChat.css:73 (@media (prefers-reduced-m…)` | `.assistant-panel, .assistant-bubble, .assistant-fab::after, .assistant-bubble.typing span` | animation: none !important |
| 2 | `billing/ui/billing.css:351 (@media print)` | `html, body` | margin:0 !important; padding:0 !important; background:#fff !important; min-height:0 !important; height:auto !important |
| 3 | `billing/ui/billing.css:352 (@media print)` | `body > :not(.invoice-print-area)` | display:none !important |
| 4 | `web/config.css:26` | `.config-upload` | background:var(--surface)!important; color:var(--ink-2)!important; border:1px solid var(--border-strong)!important |
| 5 | `web/config.css:27` | `.config-upload:hover:not(:disabled)` | background:var(--surface-2)!important; border-color:var(--brand)!important; color:var(--brand)!important |
| 6 | `web/form/form.css:74` | `.wahy-form-aside .chatter .chatter-tabs button, .billing-screen .wahy-form-aside .chatter .chatter-tabs button` | border: 0 !important; border-block-end: 2px solid transparent !important; border-radius: 0 !important; background: transparent !i… |
| 7 | `web/form/form.css:76` | `.wahy-form-aside .chatter .chatter-tabs button[aria-pressed=true], .billing-screen .wahy-form-aside .chatter …` | color: var(--brand) !important; border-block-end-color: var(--brand) !important |
| 8 | `web/list/list.css:284 (@media (min-width: 701px))` | `html[data-layout="list"] main table :is(th, td):first-child` | padding-inline-start: 1rem !important |
| 9 | `web/list/list.css:285 (@media (min-width: 701px))` | `html[data-layout="list"] main table :is(th, td):last-child` | padding-inline-end: 1rem !important |
| 10 | `web/styles.css:63` | `.config-secondary, button.config-secondary, .billing-secondary, .invoice-secondary, button.billing-secondary,…` | background: var(--surface) !important; color: var(--ink-2) !important; border: 1px solid var(--border-strong) !important |
| 11 | `web/styles.css:64` | `.config-secondary:hover:not(:disabled), .billing-secondary:hover:not(:disabled), .invoice-secondary:hover:not…` | background: var(--surface-2) !important; border-color: var(--brand) !important; color: var(--brand) !important |
| 12 | `web/styles.css:65` | `.billing-danger, button.billing-danger, button.danger` | background: var(--surface) !important; color: var(--danger) !important; border: 1px solid #efc4bf !important |
| 13 | `web/styles.css:66` | `.billing-danger:hover:not(:disabled), button.danger:hover:not(:disabled)` | background: var(--danger-soft) !important |
| 14 | `web/styles.css:208` | `.sales-card-title` | padding-inline-start: 0 !important; min-height: auto !important |
| 15 | `web/styles.css:295` | `.billing-scroll th` | background: var(--surface-2) !important; color: var(--muted) !important |
| 16 | `web/styles.css:304` | `label:has(> input[type=checkbox]), label:has(> input[type=radio])` | flex: 0 0 auto !important |
| 17 | `web/styles.css:309` | `button.ref-link` | font-size: .74rem !important; font-weight: 600 !important; padding: .2rem .45rem !important; min-height: 28px !important; border:… |
| 18 | `web/styles.css:310` | `button.ref-link:hover:not(:disabled)` | background: var(--brand-soft) !important; border-color: #bcd8cf !important |
| 19 | `web/styles.css:370 (@media (max-width: 640px))` | `button.ref-link` | min-height: 44px !important |
| 20 | `web/styles.css:381` | `button.ref-link.id-label` | font-size: 0 !important; max-width: none !important; overflow: visible !important |
| 21 | `web/styles.css:599` | `.o_main_navbar .o_menu_sections` | display: flex !important; flex-direction: row !important |
