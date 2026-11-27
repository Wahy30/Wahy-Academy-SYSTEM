# Owner decisions — privacy review addendum

This file is new on the isolated reports successor; it records only the P1–P3 decisions requested in this review. It does not replace or reconcile the existing `docs/DECISIONS.md` register or decisions on the accounting branch. Claude Code should reconcile identifiers at integration. Evidence: [INTEGRATION-HANDOFF.md §8](INTEGRATION-HANDOFF.md#8-field-level-privacy-questions-p1p3--claude-code--owner-decision-unconfirmed). Source base: `438ec15fc90d37f51eb0fc0577659e0dddb1803b`. Reconfirmed on accepted reports-2 HEAD `08bc43dc689f64b0f17bdb1463360e6026a785c3`.

## Field-level privacy P1–P3

| ID | Decision needed | Suggested default (UNCONFIRMED) | Decision owner / implementation | Status |
|---|---|---|---|---|
| P1 | Which roles can read stage-move free-text notes? | Owner/admin; omit history[].note for every role without an explicit read grant. Marketing no; sales own and coordinator only if operational need and exact scope approved. | Owner confirms; Claude Code implements field gate. | Open — unconfirmed |
| P2 | Which roles can read teacher trial report free-text plan? | Owner/admin and assigned teacher own proposed; omit report.plan on list/detail for all roles without explicit grant. Marketing no; confirm sales/coordinator need and scope without expanding trial-row access. | Owner confirms; Claude Code implements both projections. | Open — unconfirmed |
| P3 | Which roles can read parent email, family/child/objection notes and qualification answers? | Owner/admin proposed full; omit these fields without explicit grants. Marketing no; sales own and coordinator only if necessary and specifically approved. Preserve permitted structured keys and existing phone rules. | Owner confirms field-by-field matrix; Claude Code implements scoped DTOs. | Open — unconfirmed |

Approve separately for each ID: exact fields, role, row/ownership scope, legitimate purpose, environment, approver/date and evidence. A broad families.read or trials.read permission, a UI hiding a field, or registry erasure classification is not by itself approval to expose the field. These are proposed restrictive defaults, not active permissions or code changes. Existing tests reviewed; the new exclusion assertions have not been run. No real data used.
