---
doc: navbar-v2-phase
phase: Navbar restructure (V2)
date: 2026-12-06
base_commit: 9517d14a1c2a4b9164a413ff54cd6736535909c2
branch: instinct/navbar-v2-2026-12-06
patch_sha256: 09c3aca327740084cfd988b42f2da7a240ccb8f22880ba4632bfbf53b03779bf
diffstat: 9 files, +180/−59
author_of_patch: ChatGPT
status: draft PR open, not merged, owner approval pending
merged_to_main: false
deployed_to_staging: false
---

# Navbar V2 — shell bar restructure

Documentation only. No migration, permission, money or deployment change.

## What changed

The assistant trigger moved out of a viewport-fixed element and into the shell
bar itself, sharing one flex container with the profile. The assistant panel
became a portal on `body` so it is not trapped inside the bar's stacking
context.

Constraints this phase had to satisfy, and does:

1. One shared shell component for every bar (regular bar and the launcher bar
   both render from `ShellBar`).
2. No `position: fixed` on the assistant trigger.
3. No reserved space tied to an element that lives outside the bar.
4. `--shell-fab-slot` removed entirely — the temporary variable introduced by
   the layout fixes is gone.

Files: `src/web/shell/ShellBar.tsx`, `src/web/App.tsx`,
`src/modules/assistant/ui/AssistantChat.tsx`,
`src/modules/assistant/ui/assistantChat.css`, `src/web/styles.css`, plus four
test files (`ui-fixes-5dec`, `shell-sticky`, `shell-escape`, and the new
`shell-composition`).

## Review notes and status

| # | Note | Status |
|---|---|---|
| 1 | Section name must be guaranteed structurally (`flex: 0 0 auto` + wrap), not by a pixel threshold | closed — no threshold left in the code |
| 2 | Real-browser measurement on V2 (earlier sweep measured V1) | closed — measured at ten widths, see below |
| 3 | `.launcher-bar` specificity was fragile under the same customisation | closed — scoped as `.shell-bar.launcher-bar` |
| 4 | `aria-label` on the panel toggle disagreed with the visible text (WCAG 2.5.3) | closed — label matches the visible text |
| 5 | `role="presentation"` used inside a `menu` | closed — replaced with `none` + `aria-hidden` on the user name inside the menu |
| 6 | Portal clicks could bubble into the bar (`onClickCapture`) | closed — isolated with a `contains` check |
| 7 | `removeProperty` for `--shell-bar-h` was undocumented and untested | closed — documented and covered by a test |
| 8 | Worker suite must run in CI before merge | **open** — this branch exists to run it; merge stays blocked until it is green and the owner approves |

## Measured results

Local build (`build:web`) served against captured staging read-only API
payloads, headless Chrome, one screenshot set per width.

- Bar height **46px, one row**, at 320 / 345 / 346 / 390 / 480 / 481 / 768 /
  900 / 901 / 1440. `--shell-bar-h` matches the rendered height at every width.
- Section name never clipped and never wrapped: scroll width equals client
  width at all ten widths (134px at 320, 204px at 390). `«المبيعات والعملاء»`
  is the longest section label in the app and was the test case.
- `.control-panel` sits exactly under the bar: computed `top` **46px** before
  and after a 400px page scroll at 390 / 768 / 1440. Sticky table headers land
  in the same positions as before the patch.
- Assistant panel is a **portal on `body` at z-index 70**, not covered by any
  element, stays open across navigation, and unsent typed text survives the
  navigation (320 / 390 / 1440).
- Zero horizontal overflow and zero bar-child collisions at all ten widths.
  At ≤480 the home and panel-toggle controls are icon-only with the labels
  hidden; from 481 the labels return.
- Web suite on the patched tree: **2451 / 2451 tests passing, 0 failures**
  (185 files).

## Decisions recorded tonight (owner)

- The launcher bar keeps its current heights: **34px on desktop, 46px on
  mobile**. Not changed by this phase.
- The system-update alert stays **above** the assistant panel on purpose, so a
  live system warning is never hidden by the assistant.

## Gates before merge

1. CI and Tests (sharded) green on this branch — worker suite included.
2. Owner approval. Nothing is merged, squashed or deployed until then.
