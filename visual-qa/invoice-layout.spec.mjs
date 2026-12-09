import { test, expect } from '@playwright/test';

async function openInvoice(page, state, width, height) {
  await page.setViewportSize({ width, height });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/visual-qa.html?state=' + state);
  await page.locator('.wahy-form-sheet').waitFor();
  await page.waitForFunction(() =>
    !document.querySelector('.control-panel-fallback') &&
    document.fonts.status === 'loaded' &&
    document.querySelector('.wahy-odoo-panel') &&
    document.querySelector('.wahy-form-statusbar-slot')
  );
  return pageErrors;
}

async function geometry(page) {
  return page.evaluate(() => {
    const rect = selector => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      documentWidth: document.documentElement.scrollWidth,
      documentHeight: document.documentElement.scrollHeight,
      bodyWidth: document.body.scrollWidth,
      shell: rect('.shell-bar'),
      panel: rect('.wahy-odoo-panel'),
      form: rect('.wahy-form-view'),
      sheet: rect('.wahy-form-sheet'),
      title: rect('.invoice-title-wrap h3'),
      titleHit: (() => { const el = document.querySelector('.invoice-title-wrap h3'); if (!el) return false; const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= innerHeight) return false; const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === el || el.contains(hit)); })(),
      status: rect('.wahy-form-statusbar-slot'),
      chatter: rect('.wahy-form-aside'),
    };
  });
}

function expectNoHorizontalOverflow(metrics) {
  expect(metrics.documentWidth, 'document must not overflow the viewport horizontally').toBeLessThanOrEqual(metrics.viewport.width + 1);
  expect(metrics.bodyWidth, 'body must not overflow the viewport horizontally').toBeLessThanOrEqual(metrics.viewport.width + 1);
  expect(metrics.panel).not.toBeNull();
  expect(metrics.form).not.toBeNull();
  expect(metrics.sheet).not.toBeNull();
  expect(metrics.form.height, 'record layout must own real vertical space, not collapse while its children overflow').toBeGreaterThan(200);
  expect(metrics.status.height, 'record status bar must have visible height').toBeGreaterThan(0);
  expect(metrics.sheet.height, 'form sheet must not be collapsed').toBeGreaterThan(200);
  expect(metrics.sheet.y, 'form sheet must begin inside the viewport, not below a clipped parent').toBeLessThan(metrics.viewport.height - 20);
  expect(metrics.titleHit, 'invoice title must be actually hit-testable, not merely present in clipped layout').toBe(true);
  expect(metrics.panel.y).toBeGreaterThanOrEqual(metrics.shell.bottom - 1);
  expect(metrics.form.y).toBeGreaterThanOrEqual(metrics.panel.bottom - 1);
  expect(metrics.sheet.width).toBeLessThanOrEqual(metrics.viewport.width + 1);
}

test('issued invoice — desktop 1440×900', async ({ page }, testInfo) => {
  const errors = await openInvoice(page, 'issued', 1440, 900);
  const metrics = await geometry(page);
  console.log('Visual QA geometry', JSON.stringify(metrics));
  expectNoHorizontalOverflow(metrics);
  await expect(page.locator('.o_control_panel_navigation .o_cp_switch_buttons')).toBeVisible();
  await expect(page.locator('.control-panel-listbar .o_cp_switch_buttons')).toHaveCount(0);
  const recordPager = page.locator('nav[aria-label="التنقل بين السجلات"]');
  await expect(recordPager).toContainText('1 / 2');
  await expect(recordPager).toContainText('من نتائج الصفحة المفتوحة');
  expect(await page.locator('.wahy-form-aside .chatter').count()).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('issued-desktop-1440.png'), fullPage: false, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('issued invoice — laptop 1366×768', async ({ page }, testInfo) => {
  const errors = await openInvoice(page, 'issued', 1366, 768);
  const metrics = await geometry(page);
  expectNoHorizontalOverflow(metrics);
  await page.screenshot({ path: testInfo.outputPath('issued-laptop-1366.png'), fullPage: false, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('issued invoice — tablet 900×1024', async ({ page }, testInfo) => {
  const errors = await openInvoice(page, 'issued', 900, 1024);
  const metrics = await geometry(page);
  expectNoHorizontalOverflow(metrics);
  await page.screenshot({ path: testInfo.outputPath('issued-tablet-900.png'), fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('draft invoice — mobile 390×844 and CogMenu stays inside viewport', async ({ page }, testInfo) => {
  const errors = await openInvoice(page, 'draft', 390, 844);
  let metrics = await geometry(page);
  expectNoHorizontalOverflow(metrics);
  await page.screenshot({ path: testInfo.outputPath('draft-mobile-390.png'), fullPage: true, animations: 'disabled' });

  const viewMenu = page.locator('.o_control_panel_navigation details.wahy-odoo-dropdown');
  await expect(viewMenu).toBeVisible();
  await viewMenu.locator('summary').click();
  await expect(viewMenu.getByRole('button', { name: 'قائمة' })).toBeVisible();
  await expect(viewMenu.getByRole('button', { name: 'نموذج' })).toBeVisible();
  await viewMenu.locator('summary').click();
  await expect(page.locator('nav[aria-label="التنقل بين السجلات"]')).toHaveCount(0);
  const trigger = page.locator('.o_control_panel_breadcrumbs_actions summary[aria-label="إجراءات السجل"]');
  await expect(page.locator('.o_control_panel_breadcrumbs_actions').getByRole('button', { name: 'تعديل المسودة' })).toBeVisible();
  await expect(page.locator('.wahy-odoo-actions').getByRole('button', { name: 'تعديل المسودة' })).toHaveCount(0);
  await expect(trigger).toBeVisible();
  await trigger.click();
  const menu = page.locator('body > .row-menu-panel');
  await expect(menu).toBeVisible();
  const menuBox = await menu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390);
  expect(menuBox.y).toBeGreaterThanOrEqual(0);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(844);
  await expect(menu.getByRole('menuitem', { name: 'إخفاء المسودة' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('draft-mobile-cog-menu.png'), fullPage: false, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('issued invoice — mobile 360×800 workflow action sheet stays inside viewport', async ({ page }, testInfo) => {
  const errors = await openInvoice(page, 'issued', 360, 800);
  const metrics = await geometry(page);
  await expect(page.locator('nav[aria-label="التنقل بين السجلات"]')).toContainText('1 / 2');
  expectNoHorizontalOverflow(metrics);
  const toggle = page.getByRole('button', { name: 'إجراءات', exact: true });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const actions = page.locator('.wahy-form-state-actions');
  await expect(actions).toBeVisible();
  const box = await actions.boundingBox();
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  for (const button of await actions.locator('button').all()) {
    const buttonBox = await button.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(buttonBox.x).toBeGreaterThanOrEqual(0);
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(360);
  }
  await page.screenshot({ path: testInfo.outputPath('issued-mobile-actions.png'), fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});
