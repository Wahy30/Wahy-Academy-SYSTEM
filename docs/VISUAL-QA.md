# Visual QA

The browser QA harness mounts the real ShellBar, ControlPanel, invoice FormViewLayout, FormStatusbar/StatusBar, FormSheet and Chatter with deterministic, synthetic API fixtures. It is an additional Vite entry built only by `vite.visual-qa.config.ts`; the normal production build does not include `visual-qa.html`.

The GitHub Actions workflow runs Chromium against the built assets at 1440×900, 1366×768, 900×1024, 390×844 and 360×800. It checks:
- the shell, control panel and record form appear in the expected vertical order;
- no horizontal overflow escapes the viewport;
- the record CogMenu stays inside the mobile viewport;
- the issued-invoice record pager shows only the fixture's actual loaded-page set, while draft/direct screens do not invent neighbors;
- the Odoo-native view switcher is in the navigation slot (desktop button group and mobile dropdown), not inside the pager;
- the workflow action sheet and its buttons stay inside the mobile viewport;
- no uncaught browser page errors occur;
- screenshots are retained as a workflow artifact for review.

## Screenshot baseline policy

This first pass is deliberately **visual smoke QA**, not pixel-diff regression yet. No screenshot baseline is generated or updated automatically. The screenshots from the first successful CI run must be reviewed against the accepted Odoo/Wahy layout before committing approved baselines. Only then should `toHaveScreenshot` comparisons be enabled. Automatically accepting screenshots from the same PR that changes the UI would hide regressions.

Local CI-equivalent commands (Node 22):
```sh
npm ci
npm install --no-save --package-lock=false @playwright/test@1.65.2
npx playwright install chromium
npm run build:web
npx vite build --config vite.visual-qa.config.ts
npx playwright test --config=playwright.config.mjs
```

The fixture API returns synthetic data only. It does not call staging or production, does not use secrets, and does not exercise write endpoints.
