# Native Odoo Community engine feasibility spike

Status: experimental, not a production proposal. Based on main, independent of PRs 241–243. ADR 0001 rejected a previous Owl navbar island with stubbed services; this spike explicitly tests a different approach: use the **unmodified upstream view/ORM/field machinery and test runner**, rather than copying a partial dependency closure. It does not supersede ADR 0001 or add Owl to the shipped app.

Upstream pinned to the exact Odoo Community 19 commit already recorded in Wahy's ControlPanel notice: https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b . The source remains upstream and is fetched at CI time. Odoo is LGPL-3.0; retain upstream LICENSE/COPYRIGHT and corresponding-source/build instructions if distributing an adapted engine. Existing Wahy notices are unchanged.

## What is actually tested

1. Node contract tests for explicit integer-to-Wahy ID mapping, read projection, field-level PATCH with expected_updated_at, acknowledged response, stale version and restricted changes. These are synthetic transport tests, not the deployed worker.
2. Upstream HOOT mountView with an XML form, upstream FormController/Renderer/Compiler/registry and RelationalModel. Override only wahy.teacher web_read and web_save with the bridge. Unrelated view metadata and services use Odoo's official MockServer. Save and discard are tested through real native UI. No production React route changes.
3. The CI runner uses a disposable PostgreSQL database and Python Odoo **for building/serving the original assets and running the test framework**. It does not prove standalone asset boot, absence of an Odoo runtime in production, connection to the real Wahy Worker, or CSP compatibility.

Wahy source contract: src/modules/teachers/ui/client.ts and validation.ts. Only ordinary name/weekly-limit changes are accepted by the experimental bridge; gender and active are readonly in this view. Teacher account/subjects/languages are not editable in the spike. Actual permission enforcement remains a server responsibility, not the test fixture. IDs are explicit fixture mappings, never production mappings.

## Authenticated Worker/D1 coverage

The integration suite sends the bridge requests to the regular Worker routes in workerd, using actual sign-in, session cookies, migrated local D1 and synthetic users. Tests cover field-level PATCH, a single audit row with authenticated actor and before/after values, cross-user concurrency, scoped teacher access, read-only profile roles, missing/revoked sessions, and a fault injected after a real successful write. A stale retry must return conflict and preserve the committed values. The browser HOOT test still uses synthetic transport and is separate from this Worker evidence.

A frozen-clock Worker/D1 test reproduces a committed profile edit that kept its original `updated_at`. This invalidated optimistic versioning even though the write itself succeeded. Teacher profile edits, default join URL changes and emergency suspension now advance the row version in the same SQL statement as the write. The regression checks conflict handling and version advancement for all three paths with the clock held fixed.

Run locally: `npx vitest run test/odoo-native-teacher.test.ts`.

## Standalone strict CSP probe

Run `CHROME_BIN=/path/to/chrome node experiments/odoo-native/owl-csp.test.mjs /path/to/pinned/odoo` after `npm ci`. The loopback server serves the literal Pages policy from `public/_headers` in both browser passes. The test bundles the pinned FormCompiler's dependency closure and uses the stock module loader to register the pinned Owl. Native FormCompiler successfully turns a fixed form layout into QWeb. The subsequent runtime template path, `useViewCompiler → xml → App.getTemplate`, hits an enforced browser CSP violation. The very same compiler output, translated into a static template factory in the build process, renders Arabic text under the original CSP. Neither browser pass needs Python or PostgreSQL. The sample has no field widget and uses only fixture record flags, so this establishes the compiler boundary, not a standalone FormRenderer or WebClient. The 46-module compiler-only bundle excludes the complete web client, SCSS, localization assets and mail.

The upstream FormRenderer constructs a template identifier from the view XML at runtime. Precompiling the shipped static templates using the existing ControlPanel Vite plugin cannot cover this path. A finite set of resolved form variants with build-time code generation can work for a fixed view, but runtime view inheritance, context-dependent variants, lazy bundles and extension code need explicit support. A renderer integration in the shipped application requires a new ADR under ADR 0001. See [runtime and staging decision](RUNTIME.md).

## Next decision gates

- Join the separate HOOT and Worker proofs with an authenticated browser-to-Worker test.
- Evaluate the complete dependency and asset closure, establish static asset delivery, and provide compatible session/view services without Python/PG in the deployed architecture.
- Test pager, navigation, relational fields, chatter, responsive UI, and urgent save policies. Do not silently enable unload writes or translate arbitrary ORM methods into privileged requests.
- Only then compare cost and maintenance to the current React architecture; do not merge the spike or deploy automatically.

Run pure contract checks: node --test experiments/odoo-native/teacher_adapter.test.mjs
CI workflow: .github/workflows/odoo-native-spike.yml.
