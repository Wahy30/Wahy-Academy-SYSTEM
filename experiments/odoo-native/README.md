# Native Odoo Community engine feasibility spike

Status: experimental, not a production proposal. Based on main, independent of PRs 241–243. ADR 0001 rejected a previous Owl navbar island with stubbed services; this spike explicitly tests a different approach: use the **unmodified upstream view/ORM/field machinery and test runner**, rather than copying a partial dependency closure. It does not supersede ADR 0001 or add Owl to the shipped app.

Upstream pinned to the exact Odoo Community 19 commit already recorded in Wahy's ControlPanel notice: https://github.com/odoo/odoo/tree/fc67ef99bcb976458629c24727af7bba8279d62b . The source remains upstream and is fetched at CI time. Odoo is LGPL-3.0; retain upstream LICENSE/COPYRIGHT and corresponding-source/build instructions if distributing an adapted engine. Existing Wahy notices are unchanged.

## What is actually tested

1. Node contract tests for explicit integer-to-Wahy ID mapping, read projection, full PATCH body with expected_updated_at, acknowledged response, stale version and restricted changes. These are synthetic transport tests, not the deployed worker.
2. Upstream HOOT mountView with an XML form, upstream FormController/Renderer/Compiler/registry and RelationalModel. Override only wahy.teacher web_read and web_save with the bridge. Unrelated view metadata and services use Odoo's official MockServer. Save and discard are tested through real native UI. No production React route changes.
3. The CI runner uses a disposable PostgreSQL database and Python Odoo **for building/serving the original assets and running the test framework**. It does not prove standalone asset boot, absence of an Odoo runtime in production, connection to the real Wahy Worker, or CSP compatibility.

Wahy source contract: src/modules/teachers/ui/client.ts and validation.ts. Only ordinary name/weekly-limit changes are accepted by the experimental bridge; gender and active are readonly in this view. Teacher account/subjects/languages are not editable in the spike. Actual permission enforcement remains a server responsibility, not the test fixture. IDs are explicit fixture mappings, never production mappings.

## Next decision gates

- First confirm both real HOOT tests execute and pass (explicit log markers prevent an empty selection from passing).
- Then replace the synthetic transport with a local Wahy Worker/D1 test fixture, with authentication, scoped authorization, conflict and uncertain-write tests.
- Measure complete dependency/asset closure, test strict CSP (native Odoo dynamically compiles XML using Owl; current Wahy forbids eval), establish static asset delivery and compatible session/view services without Python/PG in the deployed architecture.
- Test pager, navigation, relational fields, chatter, responsive UI, and urgent save policies. Do not silently enable unload writes or translate arbitrary ORM methods into privileged requests.
- Only then compare cost and maintenance to the current React architecture; do not merge the spike or deploy automatically.

Run pure contract checks: node --test experiments/odoo-native/teacher_adapter.test.mjs
CI workflow: .github/workflows/odoo-native-spike.yml.
