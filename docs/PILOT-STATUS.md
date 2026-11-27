# Wahy Academy — pilot status

**27 November 2026 — docs-refresh-3.** Technical snapshot only. Verification and independent review verdicts are reported by the engineer; ChatGPT did not execute a new verification run. Ahmed (the user, not a legal owner) supplied the status update. Every row is a technical decision, owner unconfirmed.

Money logic reviewed by ChatGPT only, not an independent human review. Nothing was merged, nothing deployed, and there is no owner approval. Independent review verdicts apply to the exact listed commits and reviewed scope, not to a combined system, legal or financial acceptance, or later revisions.

## Verified heads

| Branch (`pilot/`) | Full commit SHA | Status | Independent review verdict | Decision status |
|---|---|---|---|---|
| accounting-review-3 | `014c4b90fe9ac559b7bda2c20e115e24e66749e4` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| reports-18 | `a23572be2a5a594f11a6f77a972b004565394316` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| reports-19 | `04d9caec46dd312f38d58ad4b326587a55016f2a` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| screen-billing-1 | `c268fdb22879b7cf5a6bbe368d321e68f8045b9e` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | technical decision, owner unconfirmed |
| screen-reports-1 | `6d1907addfc6c402a5572b2587fd2ad074f9ca2f` | verified by the engineer; independent review verdict as noted | no blocker; code read only, no browser check by the reviewer | technical decision, owner unconfirmed |
| accounting-review-4 | `0728e5cfdda23913264e91a241df4faeb5912ca4` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| reports-20 | `2df77dd045aa9cdc8fdb1ed7f75cad89b9eeace9` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| accounting-review-5 | `a80c2be1a5c1761e2ffc50568cfade3ebec1d33a` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| reports-21 | `7b61af06659cf4912ec6d807803a2b1d354cc335` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| reports-22 | `8f3827706439792cdca3473cf47bbff1740c7064` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| accounting-review-6 | `02fcea8a61c3a203c208b5c4d610ba9fd3b5a78d` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| screen-tasks-1 | `8cd0de55bad964b68c3ed0c67b2ec37356121144` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| accounting-review-7 | `ef19c8f471744750b7a4788165bfe5cbd61719d3` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| accounting-review-8 | `92aba5937d21bcfe55fc5a4d940eb442c54b3055` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| screen-funnel-1 | `fa41e9672aafd6f137c17894b23bbc77a8f5aa7d` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| docs-refresh-2 | `b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0` | verified by the engineer; independent review verdict as noted | no blocker | technical decision, owner unconfirmed |
| polish-1 | `a1be8ebe61e7d94683f8d85c6ea35ae9449224f9` | verified by the engineer; independent review verdict as noted | no blocker; rendering inferred from code, engineer-reported renders only | technical decision, owner unconfirmed |
| screen-students-2 | `ab99b3104120c74fa5b0781ca7b2d6725b21f227` | verified by the engineer; independent review verdict as noted | no blocker; test gaps closed in polish-2b baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | technical decision, owner unconfirmed |
| accounting-review-9 | `99c7d2aa3d802231bbe205c86bece07e73230267` | verified by the engineer; independent review verdict as noted | no blocker; owner-attribution wording fixed in accounting-review-10, stress file not reproduced by the reviewer | technical decision, owner unconfirmed |
| accounting-review-10 | `71d69b5c882b208608f27ffa299f5a8f38b46dd9` | verified by the engineer; independent review verdict as noted | no blocker; follow-up done in accounting-review-11 cb78df75066c6f5c4e86beb7d6cebb5a0c878b49 | technical decision, owner unconfirmed |
| accounting-review-11 | `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` | verified by the engineer; independent review verdict as noted | docs only, no blocker | technical decision, owner unconfirmed |
| polish-2b | `baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922` | verified by the engineer; independent review verdict as noted | no blocker; 4 minor test gaps closed in polish-2c | technical decision, owner unconfirmed |
| polish-2c | `249b3823c37cd094b311169c99edb004d01174e5` | verified by the engineer; independent review verdict as noted | no blocker; docs and tests only; based on baa76ef9aa8bcc1dc94ca71155c80adb7d9a8922 | technical decision, owner unconfirmed |
| polish-2d | `6fc2e210a49883aa9431d96d7a1e307e6c340f14` | verified by the engineer; independent review verdict as noted | no blocker; docs only; one INTEGRATION-HANDOFF sentence reworded; based on polish-2c 249b3823c37cd094b311169c99edb004d01174e5 | technical decision, owner unconfirmed |

## Integration notes

- The students-2 test gaps (own scope, null never 0) were closed in polish-2b. The 4 test gaps (focus-trap survivors) belong to the polish-2b navigation chain (closed in polish-2c), not to students-2.
- The accounting-review-10 verdict remains no blocker for its reviewed scope; the follow-up was done in accounting-review-11, whose independent review found no blocker (docs only).
- No independent render check exists for any screen; only engineer-reported renders.
- Known screen-tasks-1 integration item: GET /families/lost returns next_step to every families.read user within the existing authorized row scope. Field gating is UI-side only; review server-side projection for real integration. technical decision, owner unconfirmed.

## Historical documentation

The requested accounting-review-11 base does not contain these status/proposal files. This snapshot supersedes the head-status table in [the historical PILOT-STATUS](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/b61c2e50b937be9f4e4ca48dd5aefa19c3ca52d0/docs/PILOT-STATUS.md). Historical decision registers, migration analysis, evidence and open integration gates remain available through those pinned documents; they are not refreshed or revalidated by this snapshot.

See [MERGE-ORDER-PROPOSAL.md](MERGE-ORDER-PROPOSAL.md) for the scope and limitations of the integration proposal.
