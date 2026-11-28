# System design and review principles

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**
Standing requirement relayed via Main from Ahmed (the user, not a legal owner), 2026-11-28 10:45. This is a technical design direction, not legal-owner approval.

## One connected system
- One canonical source for each fact, one owning module for writes, one shared accounting journal, one coherent user workflow.
- Prefer a generic screen and a typed data-driven catalog over screens, tables, routes or conditionals per department/type. Adding a department using an existing capability must need configuration, not code.
- Reuse existing services, query helpers, UI primitives, tests and recorded decisions. Inspect pinned code and schema first; extend rather than rewrite. Preserve API contracts and historical facts; cite any replaced decision with reason.
- A single screen need not mean a single physical table. Use a small typed facade over compatible existing storage; no duplicate authoritative records, dual-write or shadow accounting.
- New behavior that actually changes security, accounting or lifecycle semantics needs an explicit reviewed capability, not arbitrary executable configuration or a new permission bypass.

## Review checklist
- What already exists? Who owns the source and mutation? Can existing read projections and transaction primitives be reused?
- Can a fictional new department/type be configured and appear end-to-end without a new code branch, route, migration or translation constant?
- Is authorization enforced server-side, including object ownership, live actor checks, transactional race guards and least-privilege projections? UI hiding is not authorization.
- Are financial amounts integer minor units, separate by currency, reconciled to one posted source, and corrections append-only? Unknown is null/«غير متاح», never guessed zero.
- Are history, personal information, audit, events/jobs, exports and reporting protected? New catalog flags must not silently reclassify historical entries.
- Do Arabic RTL, accessible names, loading/empty/error states, retries, mobile layout and bounded reads reuse shared components?
- Are existing guard tests unchanged or strengthened, and new tests cover fake data, future catalog entries, idempotency, concurrent changes, authorization and incomplete sources?
- Implement in small independently reviewable commits. Record assumptions, exact base/SHA, tests actually run, and remaining release gates. No dependency or production action just to simplify a design.

No financial or privacy exception is implied by the extensibility principle.
