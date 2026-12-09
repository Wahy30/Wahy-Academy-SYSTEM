import { test, expect } from '@playwright/test';

test('staff department filter supports real keyboard selection in the control panel', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/visual-qa.html?screen=staff');
  await expect(page.getByText('عامل الإدارة', { exact: true })).toBeVisible();
  await expect(page.getByText('عامل المبيعات', { exact: true })).toHaveCount(0);
  const filter = page.locator('.control-panel-filter-menu');
  await filter.locator('summary').click();
  const box = filter.getByRole('combobox', { name: 'القسم', exact: true });
  await expect(box).toBeVisible();
  await box.fill('المبي');
  const options = page.getByRole('listbox', { name: 'القسم', exact: true }).getByRole('option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveText('المبيعات');
  await page.screenshot({ path: testInfo.outputPath('staff-department-search.png') });
  await box.press('Enter');
  await expect(page.getByText('عامل المبيعات', { exact: true })).toBeVisible();
  await expect(page.getByText('عامل الإدارة', { exact: true })).toHaveCount(0);
  await expect(box).toHaveValue('المبيعات');
  expect(errors).toEqual([]);
});
