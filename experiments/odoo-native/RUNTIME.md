# Runtime and staging decision

**NOT READY FOR STAGING.** The upstream FormRenderer passes each loaded XML architecture to useViewCompiler. The stock Owl compiler creates the resulting template with Function, which Pages CSP blocks. The browser probe observes an enforced script-src violation for that path and renders a fixed native-compiled layout using a precompiled factory under the same policy. The evidence constrains the unchanged runtime path. It leaves a build-time integration possible for a defined set of views.

## Native component inventory

| Community addon | Native functionality present at the pin | Evidence and work remaining |
| --- | --- | --- |
| `web` | WebClient, Navbar, Community app/menu selector, Action service, view loading, ControlPanel, breadcrumbs, search bar, filters, group-by, favorites, pager, view switcher | Source reviewed. Booting the shell requires action/menu, session, routing, view metadata, preference and bundle contracts. Community menu selection is the comparison target for an app launcher. |
| `web` | Form, List, Kanban, Calendar, relational model, Many2one, One2many, Many2many | Native HOOT exercises a FormController, FormRenderer, field registration, RelationalModel, save and discard. CSP probe executes compiler and renders one fixed layout. List/Kanban/Calendar and relational data contracts remain unverified. |
| `web` | Dialogs, dropdowns, notifications, dirty state and action navigation guards, responsive layouts | Core UI and action infrastructure are present. Full navigation, network errors, responsive behavior and RTL parity need end-to-end verification. |
| `mail` | Activity view, Chatter, attachments and activities | The Community addon depends on base, base_setup, bus, web_tour and html_editor. Requires Wahy-backed message, attachment, activity and subscription contracts with per-record authorization. No mail runtime has been mounted in the spike. |

## Integration contract

- The Worker resolves Wahy sessions and permissions. Menu visibility and view metadata are presentation hints. Every record operation still goes through the owning module's normal Worker route and permission checks.
- The existing bridge accepts only the explicit experimental model, mapped ID and web_read/web_save. Its read projection excludes account and financial fields. A save sends the previous record version and explicitly edited fields, checks the receipt and never retries automatically. Conflicts and ambiguous outcomes require a fresh read and a user decision. Integer mappings currently belong to each fixture. A real integration needs a stable mapping across authorized queries and relations.
- A future shared transport must explicitly map each supported model and method to existing owned contracts. Keep ORM context, domain queries, relation commands, preferences and chatter behind typed validation and record-level authorization. Generic forwarding of arbitrary model names or ORM method names is outside the contract.
- The native client loads menus via /web/webclient/load_menus, action metadata via /web/action/load, views through get_views, ORM through /web/dataset/call_kw, lazy bundles via /web/bundle and translations via /web/webclient/translations. The spike does not supply these APIs. Extracting manifest order, platform templates, CSS/SCSS assets, RTL transforms, translations and lazy chunks requires a reproducible build and an inventory of runtime lookups. The latest probe uses upstream JS dependency resolution for the compiler only.
- Preserve the pinned upstream license, authorship and notices, a reproducible source/build path for redistributed bundles and any adaptations, and the licenses of included fonts and libraries. Neither the probe nor the current deployment build distributes a new Odoo bundle.

## Options for the ADR

| Option | Fit under current requirements |
| --- | --- |
| Stock runtime with dynamic view XML | Fails enforced Wahy CSP in Chromium. Hosting asset builds elsewhere does not remove client-side compilation. |
| Build-time resolution of named Wahy views and QWeb templates | The fixed-layout experiment supports this path. Requires a defined view variant set, deterministic template identity, a way to bind factories in native renderers, and handling for downstream extensions, lazy chunks and locale. Keep all data and authorization in the Worker. |
| Fork the QWeb execution path to interpret the compiler output | Unproven. Would need compatible expression semantics, component behavior, performance and ongoing upstream rebase coverage. Higher maintenance than binding factories for a fixed set. |
| Existing React integration under ADR 0001 | Retains the shipping behavior and existing CSP. The existing route can serve as a baseline and fallback during any separately approved experiment. |

## Teachers baseline and release gate

Before replacing the route, compare against the existing Teacher client and Worker services for pagination/search/filtering, profile creation and full edits, validation and duplicate handling, suspensions/activation, account linking, subject/language relations, recurring availability and occurrence time zones, rates and audit/chatter where authorized. The current spike covers existing-record reads, name and weekly limit updates, two readonly fields in HOOT, authenticated role checks for profile read/write, conflict and lost acknowledgement. It omits the remaining workflows, a browser-to-Worker session and data path, live interruption mid-request, assets and UI comparisons, performance, responsive layout and RTL behavior beyond Arabic rendering in the probe.

## Staging and rollback

After a new ADR and completion of the release gate, prepare a commit-pinned candidate in isolation. Pass the full matrix and compare the native screens against Community at the same pin. Capture CI receipts for the exact commit. Confirm asset sources and notices, unchanged CSP, no Odoo/Python/PostgreSQL runtime requests, and bounded browser cold-load size and latency. Deploy only after separate authorization to an isolated Staging configuration with synthetic users and test D1. Retain the existing Teachers route as fallback. Smoke-test role isolation, session revocation, concurrent updates, acknowledgement loss and complete Teacher workflows before broadening access.

Record the previous Pages and Worker deployment IDs and schema compatibility before any rollout. If smoke tests fail, disable the candidate entry point and restore the previously verified versions as needed. Validate the standard Teachers route and reconcile any ambiguous saves from the audit log and a fresh read. The current spike has no schema changes, so no data rollback is part of restoring it. Any future incompatible D1 migration requires its own reviewed recovery plan. No Staging actions were executed by this spike.
