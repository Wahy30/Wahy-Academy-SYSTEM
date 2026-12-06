# Architecture B–I — combined review candidate (not a release)
Base: fda276e904433048b6c110d781af2f036179cb30. Date: 2026-12-06. This candidate combines exact file blobs from the eight independent architecture PRs. No main, staging, production or integration ref is changed. PR #64 (progress reports) is deliberately excluded because its separate review is pending.

| Phase | PR | Source head | Files | Scope |
|---|---|---|---:|---|
| B | #65 | `08e6a80a0ebc6a1f5342689da6038fc1e22a12e5` | 13 | statement lists, pipeline grouped board, teachers/trials/tasks main lists |
| C | #66 | `fe86758b6d60556d0c0ff5f4e7d811bd3c235790` | 4 | shared control panel action guards and grouping |
| D | #70 | `3bc820a41aa0fb0bf8508d4b9475b190e455f474` | 3 | shared date widget |
| E | #68 | `f7101658813473bda46e9be8f4beab2c52188618` | 5 | weekly labels |
| F | #67 | `25b100bafc11d09f7e2507816d5f90955143cbe9` | 8 | shared chart presentation and test fixes |
| G | #69 | `5ed4ecb7063c35a44dc010a502b47e7b09d14351` | 6 | core config group/client ownership |
| H | #71 | `9a92ed1cddb9b1cbd60c85f87b9cef3c440aee67` | 2 | backend inventory and executable route-level matrix |
| I | #72 | `3dac48b518189d2f8d22007b295c30c17d4223de` | 1 | all registered route/top-level source inventory |

All earlier phase heads passed independent CI. The newer B/H/I commits and this combined candidate require their own CI; do not treat earlier green runs as proof for changed heads. No direct path overlap among 42 source changes. Candidate tree assembled from existing blob SHAs, not reconstructed code.

## Pending acceptance — do not mark phases closed
- B: remaining legacy DataTable/raw/specialized tables, including users and accounting reports; preserve empty/permission behavior and row actions.
- C: remaining toolbar registration/filter/pager adoption; check interaction with B and navigation.
- D: remaining field/dialog/loading/draft inventory and adoption.
- E: actual shared calendar/schedule presentation, not just weekday labels.
- F: dashboard metric/period/report presentation remaining.
- G: remove temporary dependency on billing CSS through a reviewed extraction; settings layout and print/export inventory/migration.
- H: resource-level own/team scopes, write ownership, financial concurrency, body validation, outbox/privacy, schema/query plans.
- I: nested record/tab/dialog inventory, adoption, full route and visual QA. 40 route keys and 39 direct files mapped at baseline; not 40 visually certified screens.
- Independent Codex review, integrated CI on exact candidate SHA, screenshots at 390/768/1440 and 1533/1534 form-container widths, and reviewer approval before integration merge. No local build/browser execution performed. No database migration or production action.

## Review order
Review B/C interaction first; then D/E/F/G; H checks and I inventory; evaluate combined diff and CI. Reconcile with separate progress-report PR #64 before integration. Reject any change that weakens accounting, authorization, test assertions, or existing responsive behavior. Record exact tested SHA and outstanding findings. Do not deploy.
