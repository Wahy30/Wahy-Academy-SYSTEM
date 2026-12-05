# Form View — phase 1 (unmounted foundation)

Base: 6b4642865a17e3c16faaa9d7dc985b6f349758fa. Scope: new form primitives and additive tokens only. No live screen imports them yet.

## Boundaries
- Foundation: existing ../tokens.css (additive form variables; existing brand/list variables unchanged).
- Layer 1: notebook/Notebook.tsx and its CSS. It has no dependency on Layer 2; import it directly.
- Layer 2: FormViewLayout, FormSheet, FormGrid, FormField and form.css; index.ts exports only these primitives.
- Layer 3: existing feature pages and Chatter remain unchanged. A feature passes permitted actions and chatter via statusbar/aside slots; no import from feature modules inside this folder. ShellBar/PanelHost remain the application composition root.
- No new registry, context provider, API, data contract, or runtime dependency.

## Usage contract
- FormViewLayout accepts the sheet as children and optional statusbar/aside React nodes. Omit an unauthorized or unavailable aside (null), rather than passing a component that internally returns null; a passed nonempty node reserves the slot. It does not own record state, permissions, or submission.
- The outer split is physically left/right (form/aside), regardless of content direction; content supports RTL and LTR. Statusbar stays over the form only. A missing aside makes the entire width available. FormSheet alone is capped at 1140px. Global main padding stays untouched in this phase; the later shared integration must make the form receive the intended available width.
- CSS container queries use actual available inline width: >=1534px split 2:1; >=768px two 6-track groups can sit beside one another; below 768px all groups are full width. Breakpoints are declared once in form.css because CSS custom properties cannot be used in size query conditions. Values are not duplicated in JS. No responsive DOM branches, resize listeners or remounts.
- FormGrid takes keyed content groups; omit span for full width. A positive integer span is clamped by CSS to the central track count. Each primitive can be mounted independently. Large tables should use the existing table-scroll wrapper inside a full-width item.
- FormField is presentational; inputs remain controlled by their owning page. Give controls their existing IDs and pass htmlFor; if help/error is present the caller sets aria-describedby to the applicable <input-id>-help / <input-id>-error and sets aria-invalid/required on the actual control. No nested forms or implicit submission.
- Notebook is extracted from the controlled content-tab pattern in InvoicePageScreen.tsx:220–223. Supply only allowed tabs, a unique key per tab, activeKey and onChange. No fallback automatically selects a newly visible/hidden tab: the feature reconciles activeKey with its allowed list. An invalid/disabled selection renders no content (fail closed); inactive content is not mounted, to avoid eager effects/requests. Arrow keys move focus (RTL aware), Home/End move to endpoints, Enter/Space activate the focused button. Resize does not affect active content. Distinct instances use unique ARIA IDs.
- No production migration or CSS override in phase 1. FormStatusbar extraction, Chatter fixes, architectural guard and invoice integration are later gated work, not in this commit.

## Review / acceptance for Instinct (not executed by the author)
1. Run the existing web typecheck, full tests and build on this exact commit, including design-tokens tests.
2. Mount a temporary review fixture with all four primitives and Notebook (and another independent fixture without statusbar/aside); do not deploy the fixture. Inspect layout at container widths 390, 767, 768, 1024, 1280, 1533, 1534, 1920, 2560, 3840 and zoom 50–200%. Verify no page horizontal overflow, right-side chatter, 2:1 split only at the threshold, sheet capped, and one-column groups below 768px. Verify grid spans, including an oversized span, in the supported browser; ensure no implicit overflowing tracks. Verify RTL and LTR.
3. Type into a field and aside, choose a Notebook tab, resize across both thresholds: same DOM nodes and values, no effects/requests from width changes. Change a form token in a temporary fixture and confirm two independent forms respond.
4. Notebook: independent mount, tab clicks and native keyboard activation, RTL arrow focus, Home/End, focus return, disabled/removed active key, unique ARIA links for multiple instances, no inactive content mount. Check focus and accessibility. FormField: verify label association and help/error IDs.
5. Compare existing invoice creation, invoice details, and family detail/list before/after for visual and functional regressions; no live screen should be affected by new unreferenced components/additive tokens. Review diff for the four locked files and all server/data/accounting/permission code (must remain untouched).
6. Stop at this commit until review and CI results are accepted.
